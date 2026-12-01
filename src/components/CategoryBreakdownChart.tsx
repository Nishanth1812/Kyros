import { StyleSheet, Text, View } from 'react-native';

import type { CategorySpendingBreakdown } from '../lib/analytics';
import { formatMinorUnits } from '../lib/money';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { type ThemeColors, fontSize, radius, spacing } from '../theme/theme';

export function getBreakdownPalette(colors: ThemeColors, isDark: boolean): string[] {
  const extras = isDark
    ? ['#A78BFA', '#2DD4BF', '#FB923C', '#94A3B8']
    : ['#7C3AED', '#0F766E', '#C2410C', '#475569'];
  return [
    colors.primary,
    colors.income,
    colors.warning,
    colors.expense,
    ...extras,
  ];
}

export interface CategoryBreakdownChartProps {
  breakdown: CategorySpendingBreakdown[];
  totalExpenseMinor: number;
}

/** Exact category name, share and amount for TalkBack. */
export function formatCategoryAccessibilityLabel(
  item: CategorySpendingBreakdown
): string {
  return `${item.name}: ${item.percentage} percent of expenses, ${formatMinorUnits(
    item.amountMinor
  )}`;
}

/** The ranked rows below the segmented bar carry the exact category values. */
export function formatBreakdownSummaryLabel(
  breakdown: CategorySpendingBreakdown[]
): string {
  return `Spending distribution across ${breakdown.length} categories. Exact amounts are listed below.`;
}

export default function CategoryBreakdownChart({
  breakdown,
  totalExpenseMinor,
}: CategoryBreakdownChartProps) {
  const styles = useThemedStyles(createStyles);
  const { colors, isDark } = useTheme();
  const palette = getBreakdownPalette(colors, Boolean(isDark));
  if (breakdown.length === 0 || totalExpenseMinor === 0) {
    return (
      <View
        style={styles.emptyContainer}
        accessible={true}
        accessibilityRole="text"
        accessibilityLabel="No expenses recorded for this period"
      >
        <Text style={styles.emptyText}>No expenses recorded for this month</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Proportional Segmented Bar */}
      <View
        style={styles.segmentedBar}
        accessible={true}
        accessibilityRole="image"
        accessibilityLabel={formatBreakdownSummaryLabel(breakdown)}
      >
        {breakdown.map((item, index) => {
          const color = palette[index % palette.length];
          const flex = Math.max(item.percentage, 2);
          return (
            <View
              key={item.categoryId}
              style={[
                styles.segment,
                { backgroundColor: color, flex },
                index === 0 && styles.firstSegment,
                index === breakdown.length - 1 && styles.lastSegment,
              ]}
            />
          );
        })}
      </View>

      {/* Ranked Category List: names, percentages and amounts are all text. */}
      <View style={styles.list}>
        {breakdown.map((item, index) => {
          const color = palette[index % palette.length];

          return (
            <View
              key={item.categoryId}
              style={styles.categoryRow}
              accessible={true}
              accessibilityRole="summary"
              accessibilityLabel={formatCategoryAccessibilityLabel(item)}
            >
              <View style={styles.categoryLeft}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={styles.categoryName} numberOfLines={2}>
                  {item.name}
                </Text>
              </View>

              <View style={styles.categoryRight}>
                <Text style={styles.percentageText}>{item.percentage}%</Text>
                <Text style={styles.amountText}>{formatMinorUnits(item.amountMinor)}</Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  container: {
    marginTop: spacing.sm,
  },
  segmentedBar: {
    height: 14,
    flexDirection: 'row',
    borderRadius: radius.pill,
    overflow: 'hidden',
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  segment: {
    height: '100%',
  },
  firstSegment: {
    borderTopLeftRadius: radius.pill,
    borderBottomLeftRadius: radius.pill,
  },
  lastSegment: {
    borderTopRightRadius: radius.pill,
    borderBottomRightRadius: radius.pill,
  },
  list: {
    gap: spacing.sm,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
    minHeight: 36,
  },
  categoryLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: spacing.sm,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: spacing.sm,
  },
  categoryName: {
    fontSize: fontSize.body,
    fontWeight: '500',
    color: colors.text,
    flexShrink: 1,
  },
  categoryRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  percentageText: {
    fontSize: fontSize.small,
    fontWeight: '600',
    color: colors.textMuted,
    minWidth: 38,
    textAlign: 'right',
  },
  amountText: {
    fontSize: fontSize.body,
    fontWeight: '700',
    color: colors.text,
    minWidth: 80,
    textAlign: 'right',
  },
  emptyContainer: {
    paddingVertical: spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyText: {
    fontSize: fontSize.body,
    color: colors.textMuted,
    fontStyle: 'italic',
  },
});
