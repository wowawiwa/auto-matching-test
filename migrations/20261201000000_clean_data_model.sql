alter table company
  alter column siren set not null,
  alter column name set not null,
  add constraint company_siren_key unique (siren);

alter table account
  alter column company_id set not null,
  alter column iban set not null;

-- Cast through text: a direct real -> numeric cast only keeps 6 significant digits.
alter table buying_invoice
  alter column company_id set not null,
  alter column invoice_number set not null,
  alter column tax_free_total type numeric(12, 2) using tax_free_total::text::numeric,
  alter column tax_free_total set not null,
  alter column vat_amount type numeric(12, 2) using vat_amount::text::numeric,
  alter column vat_amount set not null,
  alter column due_date type date using due_date::date,
  alter column invoice_status set not null,
  add constraint buying_invoice_status_check
    check (invoice_status in ('Pending', 'ToPay', 'Paid', 'Cancelled'));

alter table transaction
  alter column account_id set not null,
  alter column remote_id set not null,
  alter column amount type numeric(12, 2) using amount::text::numeric,
  alter column amount set not null,
  alter column label set not null,
  alter column reference set not null,
  alter column status set not null,
  alter column date set not null,
  add constraint transaction_status_check check (status in ('Booked', 'Pending')),
  -- An invoice can only be matched to one transaction.
  add constraint transaction_matched_invoice_id_key unique (matched_invoice_id),
  add constraint transaction_matched_invoice_id_fkey
    foreign key (matched_invoice_id) references buying_invoice (id),
  -- Deleting a transaction must also clear its match, to free the invoice.
  add constraint transaction_deleted_has_no_match_check
    check (deleted_at is null or matched_invoice_id is null);
