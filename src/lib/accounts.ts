import type { Account, Transaction } from '../storage/types';
import { checkedAdd } from './money';

export function accountBalance(account: Account, transactions: readonly Transaction[]): number {
  return transactions.reduce((sum, t) => t.accountId === account.id && t.date >= account.openingDate ? checkedAdd(sum, t.type === 'income' ? t.amountMinor : -t.amountMinor) : sum, account.openingBalanceMinor);
}
export function netWorth(accounts: readonly Account[], transactions: readonly Transaction[]): number {
  return accounts.reduce((sum, a) => checkedAdd(sum, accountBalance(a, transactions)), 0);
}
export function grossAssets(accounts: readonly Account[], transactions: readonly Transaction[]): number {
  return accounts.reduce((sum, a) => checkedAdd(sum, Math.max(0, accountBalance(a, transactions))), 0);
}
export function totalLiabilities(accounts: readonly Account[], transactions: readonly Transaction[]): number {
  return accounts.reduce((sum, a) => checkedAdd(sum, Math.min(0, accountBalance(a, transactions))), 0);
}
export function groupTotals(accounts: readonly Account[], transactions: readonly Transaction[]) {
  const totals = { liquid: 0, investment: 0, credit: 0 };
  for (const account of accounts) { const group = account.kind === 'investment' ? 'investment' : account.kind === 'credit' ? 'credit' : 'liquid'; totals[group] = checkedAdd(totals[group], accountBalance(account, transactions)); }
  return totals;
}
export function creditUtilisationPct(accounts: readonly Account[], transactions: readonly Transaction[]): number | null {
  const credit = accounts.filter(a => a.kind === 'credit');
  const limit = credit.reduce((sum, a) => checkedAdd(sum, a.creditLimitMinor ?? 0), 0);
  return limit > 0 ? credit.reduce((sum, a) => checkedAdd(sum, Math.max(0, -accountBalance(a, transactions))), 0) / limit * 100 : null;
}
export function netWorthDelta30d(accounts: readonly Account[], transactions: readonly Transaction[], asOfDate: string) {
  const start = new Date(`${asOfDate}T00:00:00Z`); start.setUTCDate(start.getUTCDate() - 29);
  const from = start.toISOString().slice(0, 10);
  const byId = new Map(accounts.map(a => [a.id, a]));
  const delta = transactions.reduce((sum, t) => { const a = t.accountId == null ? undefined : byId.get(t.accountId); return a && t.date >= from && t.date <= asOfDate && t.date >= a.openingDate ? checkedAdd(sum, t.type === 'income' ? t.amountMinor : -t.amountMinor) : sum; }, 0);
  const previous = checkedAdd(netWorth(accounts, transactions), -delta);
  return { deltaMinor: delta, percent: previous === 0 ? null : delta / previous * 100 };
}
