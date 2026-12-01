# Critique

Ranked by production impact: wrong accounting records first, especially when they're hard to notice or undo. Missed matches and operational issues come next.

Critical:
- Overwrites past matchings
    - Consequence: If there's a customer's correction (hypothetical!) it can be lost without them knowing. In a test, the job replaced a manual match with Lyreco by Bureau Vallée, with no warning.
- Matches a single invoice to multiple transactions
    - Consequence: an invoice looks paid several times, which can hide a real double payment. Another invoice can also look unpaid. 26 transactions share 13 invoices.
- Matches invoices and transactions that should be excluded
    - Consequence: the accounts contain invalid records. For example, €450 received from a customer is recorded as paying a supplier invoice. The job also matches 5 deleted transactions, 29 cancelled invoices and 12 deleted invoices.
- Guesses when unsure: picks an invoice even with no text evidence or when several fit equally well.
    - Example: `FACT 0512` fits both Bureau Vallée and Lyreco, but the job picks Bureau Vallée.
    - Consequence: a guess is saved as a real match, so the wrong invoice can look paid.
- Misreads the evidence: treats partial words and empty values as evidence, and gives an invoice number no more weight than a supplier name.
    - Example: SFRI is matched to SFR.
    - Consequence: a payment can be linked to the wrong invoice, even when the right one is clear.
- Timezones aren't considered
    - Consequence: the same data gives different results depending on the server's time zone, so moving the job can change the accounts. 57 transactions get a different result in Paris and UTC. In Paris, 11 matches are outside the allowed dates.
- Untested, untrustable
    - Consequence: the matching can break without any test failing, so wrong matches can reach customers. The two existing tests only cover small helper functions.

High:
- SQL injection. Only high here because I assume internal usage. Otherwise it would be critical.
    - Consequence: if untrusted users could choose the SIREN, they might be able to read, change or delete other companies' data.
- Inexact amounts cause missed or wrong matches
    - Consequence: customers have to match valid payments by hand. Because of floating-point errors, 107 eligible transactions stay unmatched even though at least one possible invoice has the exact amount (some may still be ambiguous). From €131,072, `real` can also make different amounts look equal and cause wrong matches.
- DB can be corrupted with wrong references
    - Consequence: a transaction can point to an invoice that doesn't exist. It looks matched, but has no invoice behind it.
- Silent issues: the job can exit successfully even when there have been some errors. "skip" is a misnomer and it uses console.log rather than console.error.
    - Consequence: monitoring based on the exit code sees a success, so missing matches can go unnoticed. One missing supplier name can also prevent a transaction from being matched to any invoice.
- Two companies with the same SIREN number
    - Consequence: the job uses the first one returned, so it can process the wrong company without warning.
- Performance issues: Explodes NxM
    - Consequence: runs get slower and put more load on the DB as data grows.

# Note

Left undone:
- Each run loads the company's full history. We could load only unmatched data and limit the period.
- Database tests: the queries, company separation, amount and date conversions, and saving have no automated tests. A mistake there could cause wrong matches while all the tests still pass.
- Duplicate transactions (same `account_id` and `remote_id`) are treated as separate transactions. If both point to the same invoice in one run, neither is matched. If one arrives after the other is matched, it could be matched to another invoice.
- Some DB constraints are missing. That's because of how the seed is. The seed contains a transaction with an unknown account and a duplicate transaction, so a foreign key on `account_id` or a unique `(account_id, remote_id)` would break `db:reset`. The `company_id` foreign keys would need to be deferrable, because the seed inserts companies last.
- Introduce warnings, e.g. for invoices that have been matched but are cancelled or deleted.
- Rejected matches: if a customer removes a match, the next run can add it back.

Ask product:
- Invoices:
    - Should we treat Pending and ToPay differently?
    - Confirm Cancelled or Paid shouldn't be matched, nor those that are deleted. What does Paid mean?
- Transactions:
    - Only consider "Booked" transactions?
    - Confirm that deleting a transaction should free its invoice.
- What should we do with invoices that have no due date? For now, we don't match them.
- Should we remember matches that customers reject?
- Currencies / multi-payments / ...

Build next:
- Build a golden set of transactions and invoices.
- Add "to confirm" matches for customers to review
- Save why each transaction was matched or left unmatched
- Concurrency management
- Build a list of confirmed supplier aliases

# Design choices

- Match only with clear evidence, rather than using a score
    - The original job always picked the invoice with the best score, even when the evidence was weak or wrong. The score compared invoices with each other, but didn't show whether the best one was reliable enough. Its 100-point text bonus was arbitrary and treated an invoice number like a supplier name.
    - We use ordered rules instead because they're easier to explain and let us leave a transaction unmatched when in doubt. A missed match is better than a wrong one.
    - Amount and date aren't enough, because several invoices can fit. The text must also point to a single invoice.
    - We check the most specific evidence first: the reference, then the invoice number in the label, then the supplier name. The name comes last because a supplier can have several invoices.
    - If a reference fits no possible invoice, we stop, because the transaction probably pays another invoice.
    - If several invoices fit, or several transactions point to the same invoice, we don't match, because choosing one would be a guess.
    - We use supplier names because references alone give only 66 matches on the seed, compared with 219 when we use both. This doesn't measure accuracy: we'd need a golden set for that.
- Matching rules in TypeScript rather than SQL
    - The biggest risk is a wrong match. With all the rules except the company filter in one pure function, a single test can use one transaction and two invoices to check the amount, date and text rules together, and that the job doesn't guess.
    - SQL is a good fit for the amount and date rules, and would load less data. But the text rules are easier to write and test in TypeScript, so using both would split the logic.
    - With about 35,000 invoices, the job takes about 0.5 s, so I chose to keep the rules together. If loading the data becomes a problem, I'd move the simple filters to SQL first and keep the final decision in TypeScript.
- Deleting a transaction does not free its invoice automatically.
    - The code that deletes it must clear its match in the same update, and a `CHECK` enforces this. Reason: more explicit, and a mistake causes an error instead of silently blocking the invoice. Before deploying, update that code (it isn't in this repo), stop the old job, then clean up existing data.
- Status whitelist
    - Only `Pending` and `ToPay` invoices are eligible: the code lists the allowed statuses rather than the excluded ones. Reason: a new status is excluded until we explicitly allow it. A missed match is better than a wrong one.
