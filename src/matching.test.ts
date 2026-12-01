import { describe, expect, it } from 'vitest';
import { findMatches, type Invoice, type Transaction } from './matching';

// By default, the transaction and invoice match.
const transaction = (values: Partial<Transaction> = {}): Transaction => ({
  id: 'tx',
  amountInCents: -615_40,
  date: '2026-03-29',
  label: 'VIR ACME',
  reference: '',
  status: 'Booked',
  isDeleted: false,
  isMatched: false,
  ...values,
});

const invoice = (values: Partial<Invoice> = {}): Invoice => ({
  id: 'invoice',
  supplierName: 'Acme',
  invoiceNumber: 'F-2026-00001',
  taxFreeTotalInCents: 512_83,
  vatInCents: 102_57,
  dueDate: '2026-03-29',
  status: 'ToPay',
  isDeleted: false,
  isMatched: false,
  ...values,
});

const matchedInvoice = (tx: Partial<Transaction>, invoices: Partial<Invoice>[]) =>
  findMatches([transaction(tx)], invoices.map(invoice)).matches[0]?.invoiceId;

describe('findMatches', () => {
  it('matches a transaction with its invoice', () => {
    expect(findMatches([transaction()], [invoice()])).toEqual({
      eligible: 1,
      matches: [{ transactionId: 'tx', invoiceId: 'invoice' }],
    });
  });

  describe('eligibility', () => {
    it.each<[string, Partial<Transaction>]>([
      ['incoming', { amountInCents: 615_40 }],
      ['pending', { status: 'Pending' }],
      ['deleted', { isDeleted: true }],
      ['already matched', { isMatched: true }],
    ])('ignores %s transactions', (_, values) => {
      expect(findMatches([transaction(values)], [invoice()])).toEqual({ eligible: 0, matches: [] });
    });

    it.each<[string, Partial<Invoice>]>([
      ['cancelled', { status: 'Cancelled' }],
      ['paid', { status: 'Paid' }],
      ['deleted', { isDeleted: true }],
      ['already matched', { isMatched: true }],
    ])('ignores %s invoices', (_, values) => {
      expect(matchedInvoice({}, [values])).toBeUndefined();
    });

    it('accepts pending invoices', () => {
      expect(matchedInvoice({}, [{ status: 'Pending' }])).toBe('invoice');
    });
  });

  describe('amount and due date', () => {
    it('does not match amounts that differ by one cent', () => {
      expect(matchedInvoice({ amountInCents: -615_41 }, [{}])).toBeUndefined();
    });

    // 29 March 2026 is when the clocks change in Paris.
    it.each([
      { due: '4 days before', dueDate: '2026-03-25', expected: undefined },
      { due: '3 days before', dueDate: '2026-03-26', expected: 'invoice' },
      { due: '30 days after', dueDate: '2026-04-28', expected: 'invoice' },
      { due: '31 days after', dueDate: '2026-04-29', expected: undefined },
      { due: 'on an unknown date from', dueDate: null, expected: undefined },
    ])('invoice due $due the transaction: $expected', ({ dueDate, expected }) => {
      expect(matchedInvoice({}, [{ dueDate }])).toBe(expected);
    });
  });

  describe('evidence order', () => {
    const atlassian = [
      { id: 'a', invoiceNumber: 'F-2026-00134', supplierName: 'Atlassian' },
      { id: 'b', invoiceNumber: 'F-2026-13310', supplierName: 'Atlassian' },
    ];

    it('uses the reference first', () => {
      expect(
        matchedInvoice(
          { reference: 'F-2026-00134', label: 'CB ATLASSIAN F-2026-13310' },
          atlassian,
        ),
      ).toBe('a');
    });

    it('does not use the label when the reference fits no candidate', () => {
      expect(
        matchedInvoice({ reference: 'F-2026-99999', label: 'CB ATLASSIAN' }, [atlassian[0]]),
      ).toBeUndefined();
    });

    it('prefers an invoice number in the label to a supplier name', () => {
      expect(matchedInvoice({ label: 'CB ATLASSIAN F-2026-00134' }, atlassian)).toBe('a');
    });
  });

  describe('supplier name', () => {
    it.each([
      ['ignores endings', 'PRLV SEPA DOCUSIGN', 'Docusign France'],
      ['ignores case and accents', 'CB BUREAU VALLEE', 'Bureau Vallée'],
    ])('%s', (_, label, supplierName) => {
      expect(matchedInvoice({ label }, [{ supplierName }])).toBe('invoice');
    });

    it('compares whole words', () => {
      expect(
        matchedInvoice({ label: 'VIR TRANSFERT SFRI SARL' }, [
          { id: 'sfr', supplierName: 'SFR' },
          { id: 'sfri', supplierName: 'SFRI SARL' },
        ]),
      ).toBe('sfri');
    });

    it('ignores missing names and empty invoice numbers', () => {
      expect(
        matchedInvoice({ label: 'PRLV SEPA SAGE' }, [
          { id: 'unknown', supplierName: null },
          { id: 'qonto', supplierName: 'Qonto', invoiceNumber: '' },
          { id: 'sage', supplierName: 'Sage SAS' },
        ]),
      ).toBe('sage');
    });
  });

  describe('no match when in doubt', () => {
    it('needs text evidence, even with a single candidate', () => {
      expect(matchedInvoice({ label: 'PRLV SEPA ASSURANCE' }, [{}])).toBeUndefined();
    });

    it('does not choose between several invoices', () => {
      expect(matchedInvoice({}, [{ id: 'a' }, { id: 'b' }])).toBeUndefined();
    });

    it('does not choose between transactions that point to the same invoice', () => {
      const { matches } = findMatches(
        [
          transaction({ id: 'tx1' }),
          transaction({ id: 'tx2' }),
          transaction({ id: 'tx3', label: 'PRLV SAGE' }),
        ],
        [invoice({ id: 'acme' }), invoice({ id: 'sage', supplierName: 'Sage SAS' })],
      );

      expect(matches).toEqual([{ transactionId: 'tx3', invoiceId: 'sage' }]);
    });
  });
});
