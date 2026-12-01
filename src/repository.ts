import { z } from 'zod';
import { db } from './db';
import type { Invoice, Match, Transaction } from './matching';

// Queries only read and save data. The matching rules are in matching.ts.
// Amounts are converted to cents in SQL. float8 represents these whole numbers exactly, and z.int() checks them.

const companySchema = z.object({ id: z.string() });

const transactionSchema = z.object({
  id: z.string(),
  amountInCents: z.int(),
  date: z.iso.date(),
  label: z.string(),
  reference: z.string(),
  status: z.enum(['Booked', 'Pending']),
  isDeleted: z.boolean(),
  isMatched: z.boolean(),
});

const invoiceSchema = z.object({
  id: z.string(),
  supplierName: z.string().nullable(),
  invoiceNumber: z.string(),
  taxFreeTotalInCents: z.int(),
  vatInCents: z.int(),
  dueDate: z.iso.date().nullable(),
  status: z.enum(['Pending', 'ToPay', 'Paid', 'Cancelled']),
  isDeleted: z.boolean(),
  isMatched: z.boolean(),
});

export async function findCompanyId(siren: string): Promise<string> {
  const { rows } = await db.query('select id from company where siren = $1', [siren]);
  if (rows.length === 0) throw new Error(`No company found with SIREN ${siren}`);

  return companySchema.parse(rows[0]).id;
}

export async function findTransactions(companyId: string): Promise<Transaction[]> {
  const { rows } = await db.query(
    `select
       t.id,
       (t.amount * 100)::float8 as "amountInCents",
       to_char(t.date, 'YYYY-MM-DD') as "date",
       t.label,
       t.reference,
       t.status,
       t.deleted_at is not null as "isDeleted",
       t.matched_invoice_id is not null as "isMatched"
     from transaction t
     join account a on a.id = t.account_id
     where a.company_id = $1`,
    [companyId],
  );
  return z.array(transactionSchema).parse(rows);
}

export async function findInvoices(companyId: string): Promise<Invoice[]> {
  const { rows } = await db.query(
    `select
       i.id,
       i.supplier_name as "supplierName",
       i.invoice_number as "invoiceNumber",
       (i.tax_free_total * 100)::float8 as "taxFreeTotalInCents",
       (i.vat_amount * 100)::float8 as "vatInCents",
       to_char(i.due_date, 'YYYY-MM-DD') as "dueDate",
       i.invoice_status as "status",
       i.deleted_at is not null as "isDeleted",
       exists (select 1 from transaction t where t.matched_invoice_id = i.id) as "isMatched"
     from buying_invoice i
     where i.company_id = $1`,
    [companyId],
  );
  return z.array(invoiceSchema).parse(rows);
}

/** Saves all matches in one statement, so either all of them are saved or none. Never overwrites a match. */
export async function saveMatches(matches: Match[]): Promise<number> {
  const { rowCount } = await db.query(
    `update transaction t
     set matched_invoice_id = m.invoice_id
     from unnest($1::uuid[], $2::uuid[]) as m(transaction_id, invoice_id)
     where t.id = m.transaction_id
       and t.matched_invoice_id is null`,
    [matches.map((m) => m.transactionId), matches.map((m) => m.invoiceId)],
  );
  return rowCount ?? 0;
}
