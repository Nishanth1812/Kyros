import { expect, test } from "bun:test";
import { budgetHorizon } from "../src/lib/budgetHorizon";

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
