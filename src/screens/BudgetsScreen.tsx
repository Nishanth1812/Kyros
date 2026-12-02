import type { BottomTabNavigationProp } from "@react-navigation/bottom-tabs";
import {
  type CompositeNavigationProp,
  useNavigation,
} from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import BudgetForm from "../components/BudgetForm";
import {
  AppHeader,
  Card,
  Pill,
  ProgressBar,
  IconCircle,
  CurrencyAmount,
} from "../components/DesignSystem";
import { budgetHorizon, budgetSummary } from "../lib/budgetHorizon";
import { ErrorBanner, ErrorView, LoadingView } from "../components/StateViews";
import {
  calculateBudgetProgress,
  getBudgetThreshold,
  type BudgetProgress,
} from "../lib/budgetProgress";
import { currentMonthBounds, currentMonthLabel, todayISO } from "../lib/dates";
import { formatMinorUnits } from "../lib/money";
import type { RootStackParamList, RootTabParamList } from "../navigation/types";
import type { Budget, NewBudgetInput } from "../storage";
import { useTransactions } from "../state/TransactionsContext";
import { responsivePageContentStyle, touchTargetStyle } from "../theme/layout";
import { useTheme } from "../theme/ThemeContext";
import { designColors, tokens, spacing } from "../theme/theme";

type Navigation = CompositeNavigationProp<
  BottomTabNavigationProp<RootTabParamList, "Budgets">,
  NativeStackNavigationProp<RootStackParamList>
>;

function toMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : "Something went wrong. Please try again.";
}

interface EditingScope {
  /** Remounts the form whenever a different scope is opened. */
  key: string;
  /** Preselected scope when creating a new limit. */
  categoryId: number | null;
  /** Present only when editing an existing limit. */
  budget?: Budget;
}

export default function BudgetsScreen() {
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const c = designColors[isDark ? "dark" : "light"];
  const navigation = useNavigation<Navigation>();
  const {
    budgets,
    transactions,
    categories,
    goals,
    recurring,
    status,
    error,
    refresh,
    saveBudget,
    deleteBudget,
  } = useTransactions();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [editing, setEditing] = useState<EditingScope | null>(null);

  const expenseCategories = useMemo(
    () =>
      categories.filter(
        (category) =>
          category.type === "expense" &&
          // Archived categories are not offered as new limits, but a limit that
          // already exists stays visible so it can still be edited or removed.
          (!category.isArchived ||
            budgets.some((budget) => budget.categoryId === category.id)),
      ),
    [categories, budgets],
  );
  const overallBudget = budgets.find((budget) => budget.categoryId === null);
  const categoryBudgets = useMemo(() => {
    const byCategory = new Map<number, Budget>();
    for (const budget of budgets) {
      if (budget.categoryId !== null) byCategory.set(budget.categoryId, budget);
    }
    return byCategory;
  }, [budgets]);

  // Recomputed on each render so a refresh after midnight or a month rollover
  // uses the current local calendar. Actuals always come from stored history.
  const now = new Date();
  const bounds = currentMonthBounds(now);
  const { progress, progressError } = useMemo<{
    progress: BudgetProgress[];
    progressError: string | null;
  }>(() => {
    try {
      return {
        progress: calculateBudgetProgress(
          budgets,
          transactions,
          bounds.dateFrom,
          bounds.dateTo,
        ),
        progressError: null,
      };
    } catch (cause) {
      return { progress: [], progressError: toMessage(cause) };
    }
  }, [budgets, transactions, bounds.dateFrom, bounds.dateTo]);
  const progressById = useMemo(
    () => new Map(progress.map((entry) => [entry.id, entry])),
    [progress],
  );
  const overallProgress = overallBudget
    ? progressById.get(overallBudget.id)
    : undefined;

  const formBudget = editing?.budget;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleSave = async (input: NewBudgetInput) => {
    await saveBudget(input);
  };

  const handleDeleteBudget = (budget: Budget): Promise<boolean> => {
    const label =
      budget.categoryId === null
        ? "overall"
        : (categories.find((category) => category.id === budget.categoryId)
            ?.name ?? "category");
    return new Promise((resolve, reject) => {
      let settled = false;
      let removalStarted = false;
      const finish = (removed: boolean) => {
        if (settled) return;
        settled = true;
        resolve(removed);
      };

      Alert.alert(
        "Remove budget",
        `Remove the ${label} monthly limit? This cannot be undone.`,
        [
          { text: "Cancel", style: "cancel", onPress: () => finish(false) },
          {
            text: "Remove",
            style: "destructive",
            onPress: async () => {
              removalStarted = true;
              try {
                await deleteBudget(budget.id);
                finish(true);
              } catch (cause) {
                settled = true;
                reject(cause);
              }
            },
          },
        ],
        {
          cancelable: true,
          onDismiss: () => {
            if (!removalStarted) finish(false);
          },
        },
      );
    });
  };

  const openCreate = (categoryId: number | null) => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setEditing({ key: `create-${categoryId ?? "overall"}`, categoryId });
  };

  const openEdit = (budget: Budget) => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setEditing({
      key: `edit-${budget.id}`,
      categoryId: budget.categoryId,
      budget,
    });
  };

  const activeGoals = goals.filter((goal) => goal.status === "active");
  const upcoming = recurring
    .filter(
      (item) =>
        item.isActive &&
        item.type === "expense" &&
        item.nextDueDate >= todayISO() &&
        item.nextDueDate <= bounds.dateTo,
    )
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate));
  let summary: ReturnType<typeof budgetSummary> | null = null;
  try { summary = budgetSummary(recurring, goals); } catch { /* Keep the rest of the budget usable if totals overflow. */ }
  const horizon = budgetHorizon(now, overallProgress?.remainingMinor ?? 0);
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
  };
  const text = { color: c.text };
  const muted = { color: c.muted };

  return (
    <ScrollView
      ref={scrollRef}
      style={{ flex: 1, backgroundColor: c.canvas }}
      contentContainerStyle={[
        responsivePageContentStyle,
        { paddingTop: insets.top, paddingHorizontal: 16 },
      ]}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => void handleRefresh()}
          colors={[colors.primary]}
          tintColor={colors.primary}
        />
      }
    >
      <AppHeader onProfilePress={() => navigation.navigate("Settings")} />
      <View style={[row, { marginTop: 8, marginBottom: 12 }]}>
        <View style={{ flex: 1 }}>
          <Text style={[{ fontFamily: 'Inter-400' }, [tokens.type.labelSmall, muted]]}>
            FINANCIAL TELEMETRY
          </Text>
          <Text
            accessibilityRole="header"
            style={[{ fontFamily: 'Inter-400' }, [tokens.type.headline, text, { fontFamily: "Inter-700" }]]}
          >
            Budgets &amp; Horizon
          </Text>
        </View>
        <Pill>
          {new Intl.DateTimeFormat("en-IN", { month: "short", year: "2-digit" })
            .format(now)
            .toUpperCase()}
        </Pill>
      </View>
      {status === "loading" ? <LoadingView subject="budgets" /> : null}
      {status === "error" ? (
        <ErrorView
          message={error ?? "Unknown error."}
          onRetry={() => void refresh()}
          subject="budgets"
        />
      ) : null}
      {status === "ready" ? (
        <>
          {error ? <ErrorBanner message={error} /> : null}
          {progressError ? <ErrorBanner message={progressError} /> : null}
          {editing ? (
            <BudgetForm
              key={editing.key}
              categories={expenseCategories}
              initialCategoryId={editing.categoryId}
              initialValues={
                formBudget
                  ? {
                      categoryId: formBudget.categoryId,
                      amountMinor: formBudget.amountMinor,
                    }
                  : undefined
              }
              onSave={handleSave}
              onDelete={
                formBudget ? () => handleDeleteBudget(formBudget) : undefined
              }
              onCancel={() => setEditing(null)}
            />
          ) : null}
          <Card style={{ marginBottom: 20 }}>
            <View style={row}>
              <Text style={[{ fontFamily: 'Inter-400' }, [tokens.type.labelSmall, muted, { flex: 1 }]]}>
                {currentMonthLabel(now).toUpperCase()} BUDGET HORIZON
              </Text>
              {overallProgress ? (
                <Pill
                  color={
                    overallProgress.remainingMinor < 0
                      ? colors.danger
                      : colors.income
                  }
                  backgroundColor={
                    overallProgress.remainingMinor < 0
                      ? colors.subtleRed
                      : colors.subtleGreen
                  }
                >
                  {overallProgress.remainingMinor < 0
                    ? "OVER LIMIT"
                    : "SURPLUS"}
                </Pill>
              ) : null}
            </View>
            {overallProgress && overallBudget ? (
              <>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "baseline",
                    flexWrap: "wrap",
                    marginTop: 8,
                  }}
                >
                  <CurrencyAmount
                    amountMinor={Math.abs(overallProgress.remainingMinor)}
                    style={tokens.type.metric}
                  />
                  <Text style={[{ fontFamily: 'Inter-400' }, [muted, { fontSize: 12, marginLeft: 4 }]]}>
                    {overallProgress.remainingMinor < 0
                      ? "over budget"
                      : "unallocated"}
                  </Text>
                </View>
                <Text style={[{ fontFamily: 'Inter-400' }, [muted, { fontSize: 12, marginTop: 2 }]]}>
                  {overallProgress.remainingMinor < 0
                    ? "Spending exceeded"
                    : "Liquid headspace left of"}{" "}
                  {formatMinorUnits(overallProgress.budgetMinor)} cap
                </Text>
                <View style={[row, { marginTop: 12, marginBottom: 6 }]}>
                  <Text
                    style={[{ fontFamily: 'Inter-400' }, [tokens.type.labelSmall, muted, { flexShrink: 1 }]]}
                  >
                    {formatMinorUnits(overallProgress.spentMinor)} consumed (
                    {getBudgetThreshold(overallProgress).percentUsed}%)
                  </Text>
                  <Text style={[{ fontFamily: 'Inter-400' }, [tokens.type.labelSmall, text]]}>
                    {horizon.daysLeft} Days Remaining
                  </Text>
                </View>
                <ProgressBar
                  value={
                    overallProgress.spentMinor / overallProgress.budgetMinor
                  }
                  height={12}
                  gradient
                />
                <View
                  style={[
                    row,
                    {
                      marginTop: 12,
                      padding: 12,
                      borderRadius: 8,
                      backgroundColor: isDark ? c.inset : colors.subtleGreen,
                    },
                  ]}
                >
                  <IconCircle
                    name="speed"
                    size={32}
                    color={colors.income}
                    backgroundColor={c.card}
                  />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text
                      style={[{ fontFamily: 'Inter-400' }, [tokens.type.labelSmall, { color: colors.income }]]}
                    >
                      RECOMMENDED VELOCITY
                    </Text>
                    <Text style={[{ fontFamily: 'Inter-400' }, [text, { fontFamily: "Inter-700" }]]}>
                      {formatMinorUnits(horizon.safePerDayMinor)}{" "}
                      <Text
                        style={[{ fontFamily: 'Inter-400' }, [muted, { fontFamily: "Inter-400", fontSize: 12 }]]}
                      >
                        / day safe spend
                      </Text>
                    </Text>
                  </View>
                </View>
                <Pressable
                  onPress={() => openEdit(overallBudget)}
                  accessibilityRole="button"
                  accessibilityLabel="Edit overall limit"
                  style={styles.button}
                >
                  <Text style={[{ fontFamily: 'Inter-400' }, { color: c.action, fontFamily: "Inter-700" }]}>
                    Edit overall limit
                  </Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                onPress={() => openCreate(null)}
                accessibilityRole="button"
                accessibilityLabel="Set overall limit"
                style={styles.button}
              >
                <Text style={[{ fontFamily: 'Inter-400' }, { color: c.action, fontFamily: "Inter-700" }]}>
                  Set overall limit
                </Text>
              </Pressable>
            )}
          </Card>
          {summary && (summary.fixedOutflowMinor > 0 || activeGoals.length > 0) ? (
            <View style={{ flexDirection: "row", gap: 8, marginBottom: 20 }}>
              {summary.fixedOutflowMinor > 0 ? <Card style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, padding: 12 }}>
                <IconCircle name="account_balance" size={32} color={c.action} />
                <View style={{ flex: 1 }}><Text style={{ fontFamily: "Inter-400", color: c.muted, fontSize: 12 }}>Fixed Outflows</Text><Text style={{ fontFamily: "SpaceGrotesk-700", color: c.text, fontSize: 15 }}>{formatMinorUnits(summary.fixedOutflowMinor)}</Text><Text style={{ fontFamily: "Inter-400", color: c.muted, fontSize: 11 }}>Monthly recurring</Text></View>
              </Card> : null}
              {activeGoals.length > 0 ? <Card style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8, padding: 12 }}>
                <IconCircle name="savings" size={32} color={colors.income} />
                <View style={{ flex: 1 }}><Text style={{ fontFamily: "Inter-400", color: c.muted, fontSize: 12 }}>Savings Goals</Text><Text style={{ fontFamily: "SpaceGrotesk-700", color: c.text, fontSize: 15 }}>{formatMinorUnits(summary.savingsMinor)}</Text><Text style={{ fontFamily: "Inter-400", color: c.muted, fontSize: 11 }}>Saved in active goals</Text></View>
              </Card> : null}
            </View>
          ) : null}
          {!summary ? <ErrorBanner message="Budget summary totals exceed the supported range." /> : null}
          <View style={[row, { marginBottom: 8 }]}>
            <Text
              accessibilityRole="header"
              style={[{ fontFamily: 'Inter-400' }, [text, { fontSize: 16, fontFamily: "Inter-700" }]]}
            >
              Category Allocations
            </Text>
            <Pill>{categoryBudgets.size} Active</Pill>
          </View>
          <Card style={{ padding: 12, marginBottom: 20 }}>
            {expenseCategories.length === 0 ? (
              <Text style={[{ fontFamily: 'Inter-400' }, muted]}>
                No expense categories yet. Add one from the Add tab to set a
                category limit.
              </Text>
            ) : (
              expenseCategories.map((category, index) => {
                const budget = categoryBudgets.get(category.id);
                const entry = budget ? progressById.get(budget.id) : undefined;
                const threshold = entry ? getBudgetThreshold(entry) : undefined;
                return (
                  <View
                    key={category.id}
                    style={{
                      borderTopWidth: index ? 1 : 0,
                      borderColor: c.border,
                      paddingTop: index ? 12 : 0,
                      marginTop: index ? 12 : 0,
                    }}
                  >
                    <Pressable
                      onPress={() =>
                        budget ? openEdit(budget) : openCreate(category.id)
                      }
                      accessibilityRole="button"
                      accessibilityLabel={
                        budget
                          ? `Edit ${category.name} limit`
                          : `Set ${category.name} limit`
                      }
                      accessibilityHint={
                        entry
                          ? `${formatMinorUnits(entry.spentMinor)} spent of ${formatMinorUnits(entry.budgetMinor)} this month`
                          : undefined
                      }
                      style={[row, styles.target]}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          flex: 1,
                        }}
                      >
                        <IconCircle name="pie_chart" size={32} color={c.text} />
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={[{ fontFamily: 'Inter-400' }, [text, { fontSize: 14, fontFamily: "Inter-700" }]]}
                          >
                            {category.name}
                          </Text>
                          <Text style={[{ fontFamily: 'Inter-400' }, [muted, { fontSize: 12 }]]}>
                            {entry
                              ? `${formatMinorUnits(entry.spentMinor)} spent of ${formatMinorUnits(entry.budgetMinor)} cap`
                              : "Not set"}
                          </Text>
                        </View>
                      </View>
                      <View style={{ alignItems: "flex-end", marginLeft: 8 }}>
                        <Text
                          style={[{ fontFamily: 'Inter-400' }, [text, { fontSize: 15, fontFamily: "Inter-700" }]]}
                        >
                          {threshold ? `${threshold.percentUsed}%` : "Set"}
                        </Text>
                        {entry && threshold ? (
                          <Text
                            style={[{ fontFamily: 'Inter-400' }, {
                              color: threshold.overspentMinor
                                ? colors.danger
                                : colors.income,
                              fontSize: 11,
                              fontFamily: "Inter-600",
                            }]}
                          >
                            {threshold.overspentMinor
                              ? `${formatMinorUnits(threshold.overspentMinor)} over`
                              : `${formatMinorUnits(entry.remainingMinor)} remaining`}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                    {entry && threshold ? (
                      <View style={{ marginTop: 6 }}>
                        <ProgressBar
                          value={entry.spentMinor / entry.budgetMinor}
                          color={
                            threshold.status === "danger"
                              ? c.loss
                              : threshold.status === "warning"
                                ? colors.warning
                                : c.action
                          }
                          height={8}
                        />
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </Card>
          <View style={[row, { marginBottom: 8 }]}>
            <Text
              accessibilityRole="header"
              style={[{ fontFamily: 'Inter-400' }, [text, { fontSize: 16, fontFamily: "Inter-700" }]]}
            >
              Target Vaults
            </Text>
            <Pill>{activeGoals.length} Active</Pill>
            <Pressable
              onPress={() => navigation.navigate("FinancialGoals")}
              accessibilityRole="button"
              accessibilityLabel={`Savings goals${activeGoals.length ? `: ${activeGoals.length} active` : ""}`}
              accessibilityHint="Opens savings goals with targets and contributions"
              style={styles.button}
            >
              <Text style={[{ fontFamily: 'Inter-400' }, { color: c.action, fontFamily: "Inter-700" }]}>Open</Text>
            </Pressable>
          </View>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 20,
            }}
          >
            {activeGoals.length ? (
              activeGoals.map((goal) => (
                <Card
                  key={goal.id}
                  style={{ flexGrow: 1, flexBasis: "45%", padding: 12 }}
                >
                  <IconCircle
                    name="savings"
                    color={c.action}
                    backgroundColor={c.action + "18"}
                  />
                  <Text style={[{ fontFamily: 'Inter-400' }, [text, { fontFamily: "Inter-700", marginTop: 12 }]]}>
                    {goal.title}
                  </Text>
                  <Text style={[{ fontFamily: 'Inter-400' }, [text, { fontFamily: "Inter-700", marginTop: 4 }]]}>
                    {formatMinorUnits(goal.currentSavedMinor)}
                  </Text>
                  <Text style={[{ fontFamily: 'Inter-400' }, [muted, { fontSize: 12, marginBottom: 8 }]]}>
                    Target: {formatMinorUnits(goal.targetAmountMinor)}
                  </Text>
                  <ProgressBar
                    value={goal.currentSavedMinor / goal.targetAmountMinor}
                  />
                </Card>
              ))
            ) : (
              <Card style={{ flex: 1 }}>
                <Text style={[{ fontFamily: 'Inter-400' }, muted]}>
                  Track targets like an emergency fund or a trip.
                </Text>
              </Card>
            )}
          </View>
          {upcoming.length ? (
            <>
              <Text
                accessibilityRole="header"
                style={[{ fontFamily: 'Inter-400' }, [
                  text,
                  { fontSize: 16, fontFamily: "Inter-700", marginBottom: 8 },
                ]]}
              >
                Scheduled Commitments
              </Text>
              <Card style={{ padding: 12, marginBottom: 20 }}>
                {upcoming.map((item) => (
                  <View key={item.id} style={[row, { paddingVertical: 8 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[{ fontFamily: 'Inter-400' }, [text, { fontFamily: "Inter-700" }]]}>
                        {item.description ||
                          categories.find(
                            (category) => category.id === item.categoryId,
                          )?.name ||
                          "Expense"}
                      </Text>
                      <Text style={[{ fontFamily: 'Inter-400' }, [muted, { fontSize: 12 }]]}>
                        {item.nextDueDate}
                      </Text>
                    </View>
                    <Text style={[{ fontFamily: 'Inter-400' }, { color: colors.danger, fontFamily: "Inter-700" }]}>
                      −{formatMinorUnits(item.amountMinor)}
                    </Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
          <Pressable
            onPress={() =>
              overallBudget ? openEdit(overallBudget) : openCreate(null)
            }
            accessibilityRole="button"
            accessibilityLabel="Adjust overall budget"
            style={[
              styles.target,
              {
                backgroundColor: c.action,
                borderRadius: 12,
                alignItems: "center",
                justifyContent: "center",
                padding: 12,
              },
            ]}
          >
            <Text
              style={[{ fontFamily: 'Inter-400' }, {
                color: "#FFFFFF",
                fontFamily: "Inter-700",
                textAlign: "center",
              }]}
            >
              Adjust Overall Budget
            </Text>
          </Pressable>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  button: {
    ...touchTargetStyle,
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  target: { ...touchTargetStyle },
});
