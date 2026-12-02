import { expect, test } from "bun:test";
import { budgetHorizon, budgetSummary } from "../src/lib/budgetHorizon";

test("daily allowance includes today and never suggests spending an overspend", () => {
  expect(budgetHorizon(new Date(2024, 1, 28), 1001)).toEqual({
    daysLeft: 2,
    safePerDayMinor: 500,
  });
  expect(budgetHorizon(new Date(2024, 1, 29), -100)).toEqual({
    daysLeft: 1,
    safePerDayMinor: 0,
  });
});

test("summary totals only active monthly expenses and active goal savings", () => {
  const recurring = [
    { isActive: true, type: 'expense', frequency: 'monthly', amountMinor: 12500 },
    { isActive: true, type: 'expense', frequency: 'weekly', amountMinor: 500 },
    { isActive: false, type: 'expense', frequency: 'monthly', amountMinor: 700 },
    { isActive: true, type: 'income', frequency: 'monthly', amountMinor: 900 },
  ] as const;
  const goals = [{ status: 'active', currentSavedMinor: 4000 }, { status: 'completed', currentSavedMinor: 8000 }] as const;
  expect(budgetSummary(recurring, goals)).toEqual({ fixedOutflowMinor: 12500, savingsMinor: 4000 });
  expect(() => budgetSummary([{ isActive: true, type: 'expense', frequency: 'monthly', amountMinor: Number.MAX_SAFE_INTEGER }, { isActive: true, type: 'expense', frequency: 'monthly', amountMinor: 1 }], [])).toThrow();
});
