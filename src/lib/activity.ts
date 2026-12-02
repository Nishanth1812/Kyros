import { checkedAdd } from './money';

type ActivityItem = { date: string; type: 'income' | 'expense'; amountMinor: number };

export function groupActivityByDate<T extends ActivityItem>(items: readonly T[]) {
  const groups = new Map<string, { date: string; total: number; data: T[] }>();
  for (const item of items) {
    let group = groups.get(item.date);
    if (!group) {
      group = { date: item.date, total: 0, data: [] };
      groups.set(item.date, group);
    }
    group.data.push(item);
    group.total = checkedAdd(group.total, item.type === 'income' ? item.amountMinor : -item.amountMinor);
  }
  return [...groups.values()].sort((a, b) => b.date.localeCompare(a.date));
}
