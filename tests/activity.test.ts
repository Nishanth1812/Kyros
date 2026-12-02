import { expect, test } from 'bun:test';
import { groupActivityByDate } from '../src/lib/activity';

test('groups dates newest first and calculates signed totals', () => {
  const rows = [
    { date: '2026-11-01', type: 'expense' as const, amountMinor: 100 },
    { date: '2026-11-02', type: 'income' as const, amountMinor: 500 },
    { date: '2026-11-02', type: 'expense' as const, amountMinor: 200 },
  ];
  expect(groupActivityByDate(rows).map(({ date, total, data }) => [date, total, data.length])).toEqual([
    ['2026-11-02', 300, 2], ['2026-11-01', -100, 1],
  ]);
});

test('rejects unsafe daily totals', () => {
  expect(() => groupActivityByDate([{ date: '2026-11-02', type: 'income', amountMinor: Number.MAX_SAFE_INTEGER }, { date: '2026-11-02', type: 'income', amountMinor: 1 }])).toThrow();
});
