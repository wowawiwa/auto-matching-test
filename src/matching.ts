// Amounts are in whole cents, and dates are "YYYY-MM-DD", so comparisons are exact.

export type Transaction = {
  id: string;
  amountInCents: number;
  date: string;
  label: string;
  reference: string;
  status: 'Booked' | 'Pending';
  isDeleted: boolean;
  isMatched: boolean;
};

export type Invoice = {
  id: string;
  supplierName: string | null;
  invoiceNumber: string;
  taxFreeTotalInCents: number;
  vatInCents: number;
  dueDate: string | null;
  status: 'Pending' | 'ToPay' | 'Paid' | 'Cancelled';
  isDeleted: boolean;
  isMatched: boolean;
};

export type Match = {
  transactionId: string;
  invoiceId: string;
};

/**
 * Finds the matches between the transactions and invoices of one company.
 * Matches a transaction only when the text points to one invoice that no other transaction points to.
 */
export function findMatches(
  transactions: Transaction[],
  invoices: Invoice[],
): { eligible: number; matches: Match[] } {
  const eligibleTransactions = transactions.filter(isEligibleTransaction);
  const invoicesByTotal = groupByTotal(invoices.filter(isEligibleInvoice));

  const matches = eligibleTransactions.flatMap((transaction) => {
    const candidates = (invoicesByTotal.get(-transaction.amountInCents) ?? []).filter((invoice) =>
      isDueDateInRange(transaction, invoice),
    );
    const found = findInvoicesByText(transaction, candidates);
    return found.length === 1 ? [{ transactionId: transaction.id, invoiceId: found[0].id }] : [];
  });

  return { eligible: eligibleTransactions.length, matches: removeSharedInvoices(matches) };
}

function isEligibleTransaction({ amountInCents, status, isDeleted, isMatched }: Transaction) {
  return amountInCents < 0 && status === 'Booked' && !isDeleted && !isMatched;
}

function isEligibleInvoice({ status, isDeleted, isMatched }: Invoice) {
  return (status === 'Pending' || status === 'ToPay') && !isDeleted && !isMatched;
}

/** Avoids comparing every transaction with every invoice. */
function groupByTotal(invoices: Invoice[]): Map<number, Invoice[]> {
  const groups = new Map<number, Invoice[]>();
  for (const invoice of invoices) {
    const total = invoice.taxFreeTotalInCents + invoice.vatInCents;
    const group = groups.get(total);
    if (group) group.push(invoice);
    else groups.set(total, [invoice]);
  }
  return groups;
}

const DAY_IN_MS = 24 * 60 * 60 * 1000;

/** The invoice must be due between 3 days before and 30 days after the transaction. */
function isDueDateInRange({ date }: Transaction, { dueDate }: Invoice): boolean {
  if (dueDate === null) return false;

  // JavaScript reads "YYYY-MM-DD" dates as UTC, so the server's time zone has no effect.
  const days = (Date.parse(dueDate) - Date.parse(date)) / DAY_IN_MS;
  return days >= -3 && days <= 30;
}

/** Uses the strongest evidence available: reference, then invoice number in the label, then supplier name. */
function findInvoicesByText(
  { label, reference }: Transaction,
  candidates: Invoice[],
): Invoice[] {
  const normalizedReference = normalize(reference);
  if (normalizedReference) {
    // A reference that fits no candidate probably points to another invoice, so don't try the label.
    return candidates.filter(
      ({ invoiceNumber }) => normalize(invoiceNumber) === normalizedReference,
    );
  }

  const byNumber = candidates.filter(({ invoiceNumber }) =>
    containsWords(label, normalize(invoiceNumber)),
  );
  if (byNumber.length > 0) return byNumber;

  return candidates.filter(({ supplierName }) =>
    containsWords(label, normalizeSupplierName(supplierName ?? '')),
  );
}

/** When several transactions point to the same invoice, none of them is matched. */
function removeSharedInvoices(matches: Match[]): Match[] {
  const claims = new Map<string, number>();
  for (const { invoiceId } of matches) {
    claims.set(invoiceId, (claims.get(invoiceId) ?? 0) + 1);
  }
  return matches.filter(({ invoiceId }) => claims.get(invoiceId) === 1);
}

/** Compares whole words, so "SFR" isn't found in "SFRI". Empty text never matches. */
function containsWords(text: string, normalizedWords: string): boolean {
  return normalizedWords !== '' && ` ${normalize(text)} `.includes(` ${normalizedWords} `);
}

/** "Bureau Vallée" -> "bureau vallee", "F-2026-001" -> "f 2026 001" */
function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const SUPPLIER_NAME_ENDINGS = new Set(['sas', 'sasu', 'sarl', 'sa', 'eurl', 'france']);

/** "Docusign France" -> "docusign". Always keeps at least one word. */
function normalizeSupplierName(name: string): string {
  const words = normalize(name).split(' ');
  while (words.length > 1 && SUPPLIER_NAME_ENDINGS.has(words[words.length - 1])) {
    words.pop();
  }
  return words.join(' ');
}
