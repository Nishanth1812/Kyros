import type { Transaction } from '../storage';
import { getMonthScope, shiftMonth } from './analytics';
import { checkedAdd } from './money';
import { budgetHorizon } from './budgetHorizon';

export function dashboardSpending(transactions: Transaction[], now: Date, cap: number | null) {
  const scope = getMonthScope(now);
  const previousScope = shiftMonth(scope, -1);
  const today = `${scope.dateFrom.slice(0, 8)}${String(now.getDate()).padStart(2, '0')}`;
  const previousEnd = `${previousScope.dateFrom.slice(0, 8)}${String(Math.min(now.getDate(), Number(previousScope.dateTo.slice(8)))).padStart(2, '0')}`;
  let spent = 0;
  let previous = 0;
  for (const transaction of transactions) {
    if (transaction.type !== 'expense') continue;
    if (transaction.date >= scope.dateFrom && transaction.date <= today) spent = checkedAdd(spent, transaction.amountMinor);
    if (transaction.date >= previousScope.dateFrom && transaction.date <= previousEnd) previous = checkedAdd(previous, transaction.amountMinor);
  }
  const horizon = budgetHorizon(now, cap === null ? 0 : cap - spent);
  return {
    spent, previous, daysLeft: horizon.daysLeft,
    safePerDay: cap === null ? null : horizon.safePerDayMinor,
    percent: cap !== null && cap > 0 ? Math.round(spent / cap * 100) : null,
    pacingPercent: previous > 0 ? Math.round((spent - previous) / previous * 100) : null,
  };
}
