import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import CategoryBreakdownChart from '../components/CategoryBreakdownChart';
import MonthlyTrendChart from '../components/MonthlyTrendChart';
import {
  calculateMonthAnalytics,
  calculateMultiMonthTrends,
  getMonthScope,
  shiftMonth,
  type MonthScope,
} from '../lib/analytics';
import { todayISO } from '../lib/dates';
import { formatMinorUnits } from '../lib/money';
import type { RootStackParamList } from '../navigation/types';
import { useTransactions } from '../state/TransactionsContext';
import { responsivePageContentStyle, responsivePageWidthStyle } from '../theme/layout';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { type ThemeColors, fontSize, radius, spacing } from '../theme/theme';
import { touchTargetStyle } from '../theme/layout';

type Props = NativeStackScreenProps<RootStackParamList, 'Analytics'>;

export default function AnalyticsScreen({ navigation, route }: Props) {
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { transactions, categories } = useTransactions();
  // One stable "today" per local calendar day: the current-month scope and the
  // elapsed-days divisor both roll over at local midnight, and the expensive
  // derivations below only rerun when their inputs actually change.
  const todayKey = todayISO();
  const currentScope = useMemo(() => getMonthScope(new Date()), [todayKey]);
  const [scope, setScope] = useState<MonthScope>(
    () => route.params?.initialScope ?? currentScope
  );

  const categoryMap = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  );
  const analytics = useMemo(
    () => calculateMonthAnalytics(transactions, categories, scope, new Date(), categoryMap),
    [transactions, categories, scope, categoryMap, todayKey]
  );
  const trends = useMemo(
    () =>
      calculateMultiMonthTrends(
        transactions,
        6,
        new Date(scope.year, scope.month - 1, 1)
      ),
    [transactions, scope]
  );

  const isCurrentMonth = scope.year === currentScope.year && scope.month === currentScope.month;

  const content = (
    <View style={styles.screen}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.headerTextContainer}>
          <Text style={styles.title} accessibilityRole="header">
            Financial Analytics
          </Text>
          <Text style={styles.subtitle}>Historical trends and spending insights</Text>
        </View>
        <Pressable
          onPress={() => navigation.goBack()}
          accessible
          accessibilityRole="button"
          accessibilityLabel="Back to previous screen"
          style={({ pressed }) => [
            styles.closeButton,
            pressed ? styles.closeButtonPressed : null,
          ]}
        >
          <Text style={styles.closeText}>← Back</Text>
        </Pressable>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[responsivePageContentStyle, { paddingTop: spacing.md }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Month Selector Bar */}
        <View style={styles.monthNavCard}>
          <Pressable
            onPress={() => setScope((prev) => shiftMonth(prev, -1))}
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel="Previous month"
            accessibilityHint="Navigates to the previous calendar month"
            style={({ pressed }) => [
              styles.navButton,
              pressed ? styles.navButtonPressed : null,
            ]}
          >
            <Text style={styles.navArrow}>◀</Text>
          </Pressable>

          <View style={styles.monthLabelContainer}>
            <Text style={styles.monthLabelText}>{scope.label}</Text>
            {!isCurrentMonth && (
              <Pressable
                onPress={() => setScope(currentScope)}
                accessible={true}
                accessibilityRole="button"
                accessibilityLabel="Jump to current month"
                style={styles.todayPill}
              >
                <Text style={styles.todayPillText}>Current Month</Text>
              </Pressable>
            )}
          </View>

          <Pressable
            onPress={() => setScope((prev) => shiftMonth(prev, 1))}
            disabled={isCurrentMonth}
            accessible={true}
            accessibilityRole="button"
            accessibilityLabel="Next month"
            accessibilityHint={isCurrentMonth ? 'Disabled, currently on latest month' : 'Navigates to the next calendar month'}
            style={({ pressed }) => [
              styles.navButton,
              isCurrentMonth && styles.navButtonDisabled,
              pressed && !isCurrentMonth ? styles.navButtonPressed : null,
            ]}
          >
            <Text style={[styles.navArrow, isCurrentMonth && styles.navArrowDisabled]}>
              ▶
            </Text>
          </Pressable>
        </View>

        {/* 6-Month Trend Overview */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>6-Month Spending & Income Trend</Text>
          <Text style={styles.cardSubtitle}>
            Income and expenses for the last 6 months. Both bars share the scale
            shown below the legend; tap a month to see its summary.
          </Text>
          <MonthlyTrendChart
            trends={trends}
            selectedMonth={scope.month}
            selectedYear={scope.year}
            onSelectMonth={(point) => {
              setScope(getMonthScope(new Date(point.year, point.month - 1, 1)));
            }}
          />
        </View>

        {/* Key Month Metrics Grid */}
        <View style={styles.statsGrid}>
          <View style={styles.statBox}>
            <Text
              style={styles.statValue}
              accessible
              accessibilityLabel={`Daily average spend ${formatMinorUnits(
                analytics.dailyAverageExpenseMinor
              )}`}
            >
              {formatMinorUnits(analytics.dailyAverageExpenseMinor)}
            </Text>
            <Text style={styles.statLabel}>Daily Avg Spend</Text>
          </View>

          <View style={styles.statBox}>
            <Text
              style={styles.statValue}
              accessible
              accessibilityLabel={`Savings rate ${
                analytics.savingsRate === null
                  ? 'Not available'
                  : `${analytics.savingsRate} percent`
              }`}
            >
              {analytics.savingsRate === null
                ? 'Not available'
                : `${analytics.savingsRate}%`}
            </Text>
            <Text style={styles.statLabel}>Savings Rate</Text>
          </View>

          <View style={styles.statBox}>
            <Text
              style={styles.statValue}
              numberOfLines={1}
              accessible
              accessibilityLabel={`Top expense category ${
                analytics.topExpenseCategory ? analytics.topExpenseCategory.name : 'none'
              }`}
            >
              {analytics.topExpenseCategory ? analytics.topExpenseCategory.name : '—'}
            </Text>
            <Text style={styles.statLabel}>Top Category</Text>
          </View>
        </View>

        {/* Selected Month Income vs Expense Summary Card */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>{scope.label} Summary</Text>
          <View style={styles.summaryRow}>
            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>Total Income</Text>
              <Text
                style={[styles.summaryAmount, styles.incomeColor]}
                accessible
                accessibilityLabel={`Total income ${formatMinorUnits(
                  analytics.totalIncomeMinor
                )}`}
              >
                +{formatMinorUnits(analytics.totalIncomeMinor)}
              </Text>
            </View>
            <View style={styles.summaryDivider} />
            <View style={styles.summaryItem}>
              <Text style={styles.summaryLabel}>Total Expenses</Text>
              <Text
                style={[styles.summaryAmount, styles.expenseColor]}
                accessible
                accessibilityLabel={`Total expenses ${formatMinorUnits(
                  analytics.totalExpenseMinor
                )}`}
              >
                −{formatMinorUnits(analytics.totalExpenseMinor)}
              </Text>
            </View>
          </View>
        </View>

        {/* Category Breakdown Proportional Chart */}
        <View style={styles.card}>
          <Text style={styles.cardTitle}>Category Spending Distribution</Text>
          <Text style={styles.cardSubtitle}>
            Exact amounts and share of total expenses by category in {scope.label}.
            {' '}Total: {formatMinorUnits(analytics.totalExpenseMinor)}
          </Text>
          <CategoryBreakdownChart
            breakdown={analytics.categoryBreakdown}
            totalExpenseMinor={analytics.totalExpenseMinor}
          />
        </View>
      </ScrollView>
    </View>
  );

  return content;
}

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    ...responsivePageWidthStyle,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.background,
  },
  headerTextContainer: {
    flex: 1,
  },
  title: {
    fontSize: fontSize.heading,
    fontWeight: '700',
    color: colors.text,
  },
  subtitle: {
    fontSize: fontSize.caption,
    color: colors.textMuted,
    marginTop: 2,
  },
  closeButton: {
    ...touchTargetStyle,
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: radius.sm,
  },
  closeButtonPressed: {
    opacity: 0.7,
  },
  closeText: {
    fontSize: fontSize.body,
    fontWeight: '700',
    color: colors.primary,
  },
  scroll: {
    flex: 1,
  },
  monthNavCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.sm,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  navButton: {
    ...touchTargetStyle,
    minHeight: 48,
    minWidth: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
  },
  navButtonPressed: {
    backgroundColor: colors.subtleGreen,
  },
  navButtonDisabled: {
    opacity: 0.3,
  },
  navArrow: {
    fontSize: fontSize.body,
    fontWeight: '700',
    color: colors.primary,
  },
  navArrowDisabled: {
    color: colors.textMuted,
  },
  monthLabelContainer: {
    alignItems: 'center',
  },
  monthLabelText: {
    fontSize: fontSize.body,
    fontWeight: '700',
    color: colors.text,
  },
  todayPill: {
   ...touchTargetStyle,
    ...touchTargetStyle,
    marginTop: 4,
    backgroundColor: colors.subtleGreen,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
    justifyContent: 'center',
  },
  todayPillText: {
    fontSize: fontSize.caption,
    fontWeight: '700',
    color: colors.primary,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTitle: {
    fontSize: fontSize.label,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.7,
    marginBottom: spacing.sm,
  },
  cardSubtitle: {
    fontSize: fontSize.caption,
    color: colors.textMuted,
    marginBottom: spacing.md,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  statBox: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: radius.md,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderColor: colors.border,
  },
  statValue: {
    fontSize: fontSize.label,
    fontWeight: '700',
    color: colors.text,
  },
  statLabel: {
    fontSize: fontSize.caption,
    textTransform: 'uppercase',
    fontWeight: '600',
    color: colors.textMuted,
    marginTop: spacing.xs,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    marginTop: spacing.xs,
  },
  summaryItem: {
    alignItems: 'flex-start',
    flex: 1,
    paddingHorizontal: spacing.sm,
  },
  summaryDivider: {
    width: 1,
    height: 36,
    backgroundColor: colors.border,
  },
  summaryLabel: {
    fontSize: fontSize.caption,
    color: colors.textMuted,
    marginBottom: 4,
  },
  summaryAmount: {
    fontSize: fontSize.heading,
    fontWeight: '700',
  },
  incomeColor: {
    color: colors.income,
  },
  expenseColor: {
    color: colors.expense,
  },
});
