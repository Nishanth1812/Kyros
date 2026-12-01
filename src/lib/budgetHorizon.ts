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
