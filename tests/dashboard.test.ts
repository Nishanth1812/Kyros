import { expect, it } from 'bun:test';
import { dashboardSpending } from '../src/lib/dashboard';
import type { Transaction } from '../src/storage';

const expense = (date: string, amountMinor: number): Transaction => ({ id: amountMinor, type: 'expense', amountMinor, date, categoryId: 1, description: null, createdAt: 1 });
it('compares equal elapsed days, excludes future transactions, and computes remaining daily budget', () => {
  expect(dashboardSpending([expense('2026-12-02', 400), expense('2026-12-03', 900), expense('2026-11-02', 200), expense('2026-11-03', 1000)], new Date(2026, 11, 2), 1000)).toEqual({ spent: 400, previous: 200, daysLeft: 30, safePerDay: 20, percent: 40, pacingPercent: 100 });
});
it('handles an absent budget and no previous spending', () => {
  expect(dashboardSpending([], new Date(2026, 1, 28), null)).toEqual({ spent: 0, previous: 0, daysLeft: 1, safePerDay: null, percent: null, pacingPercent: null });
});
