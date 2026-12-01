import { findMatches } from './matching';
import { findCompanyId, findInvoices, findTransactions, saveMatches } from './repository';

export async function runAutoMatching(
  companySiren: string,
): Promise<{ eligible: number; matched: number }> {
  const companyId = await findCompanyId(companySiren);
  const transactions = await findTransactions(companyId);
  const invoices = await findInvoices(companyId);

  const { eligible, matches } = findMatches(transactions, invoices);
  const matched = await saveMatches(matches);

  return { eligible, matched };
}
