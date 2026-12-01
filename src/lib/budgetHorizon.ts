import { checkedAdd } from './money';
import type { FinancialGoal, RecurringTransaction } from '../storage/types';

/** Allowance includes today, so the last day still has a meaningful value. */
export function budgetHorizon(now: Date, remainingMinor: number) {
  const daysLeft =
    new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() -
    now.getDate() +
    1;
  return {
    daysLeft,
    safePerDayMinor: Math.floor(Math.max(0, remainingMinor) / daysLeft),
  };
}


export function budgetSummary(
  recurring: readonly Pick<RecurringTransaction, 'isActive' | 'type' | 'frequency' | 'amountMinor'>[],
  goals: readonly Pick<FinancialGoal, 'status' | 'currentSavedMinor'>[],
) {
  return {
    fixedOutflowMinor: recurring.filter(item => item.isActive && item.type === 'expense' && item.frequency === 'monthly').reduce((total, item) => checkedAdd(total, item.amountMinor), 0),
    savingsMinor: goals.filter(goal => goal.status === 'active').reduce((total, goal) => checkedAdd(total, goal.currentSavedMinor), 0),
  };
}
