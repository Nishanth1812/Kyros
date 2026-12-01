import type { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';
import {
  type CompositeNavigationProp,
  useNavigation,
} from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '../components/Icon';
import EditTransactionModal from '../components/EditTransactionModal';
import { AppHeader, Card, CurrencyAmount, ProgressBar } from '../components/DesignSystem';
import { currentMonthBounds } from '../lib/dates';
import { designColors } from '../theme/theme';
import { summarizeTransactions } from '../lib/summaries';
import {
  EmptyState,
  ErrorBanner,
  ErrorView,
  LoadingView,
} from '../components/StateViews';
import TransactionFiltersBar from '../components/TransactionFilters';
import TransactionList from '../components/TransactionList';
import { formatDisplayDate } from '../lib/dates';
import { formatMinorUnits } from '../lib/money';
import {
  filterTransactions,
  type TransactionFilters,
} from '../lib/transactionFilters';
import {
  filterTransactionsByQueryAndTags,
  parseTags,
} from '../lib/transactionSearch';
import type { RootStackParamList, RootTabParamList } from '../navigation/types';
import type { NewTransactionInput, Transaction } from '../storage';
import { useTransactions } from '../state/TransactionsContext';
import { responsivePageWidthStyle, touchTargetStyle } from '../theme/layout';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { type ThemeColors, fontSize, radius, spacing } from '../theme/theme';

type Navigation = CompositeNavigationProp<
  BottomTabNavigationProp<RootTabParamList, 'History'>,
  NativeStackNavigationProp<RootStackParamList>
>;

function toMessage(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : 'Something went wrong. Please try again.';
}

function entryLabel(count: number): string {
  return `${count} ${count === 1 ? 'entry' : 'entries'} · newest first`;
}

function hasActiveFilters(filters: TransactionFilters): boolean {
  return (
    filters.type !== undefined ||
    filters.categoryId !== undefined ||
    !!filters.dateFrom ||
    !!filters.dateTo
  );
}

export default function HistoryScreen() {
  const {
    transactions,
    categories,
    status,
    error,
    refresh,
    updateTransaction,
    deleteTransaction,
    addCategory,
  } = useTransactions();
  const navigation = useNavigation<Navigation>();
  const styles = useThemedStyles(createStyles);
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const design = designColors[isDark ? 'dark' : 'light'];
  const [showFilters, setShowFilters] = useState(false);
  const month = currentMonthBounds(new Date());
  const monthSummary = summarizeTransactions(transactions, categories, month.dateFrom, month.dateTo);
  const monthOutflow = monthSummary.periodExpenseMinor;
  const previousMonth = currentMonthBounds(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1));
  const previousOutflow = summarizeTransactions(transactions, categories, previousMonth.dateFrom, previousMonth.dateTo).periodExpenseMinor;
  const change = previousOutflow ? ((monthOutflow - previousOutflow) / previousOutflow * 100).toFixed(1) : null;
  const segmentColors = [design.action, design.growth, '#64748B', '#D97706', '#8B5CF6'];
  const [refreshing, setRefreshing] = useState(false);
  const [filters, setFilters] = useState<TransactionFilters>({});
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [editing, setEditing] = useState<Transaction | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  }, [refresh]);

  // Derive the visible rows from the shared context data. An incomplete or
  // reversed date range is ignored rather than collapsing the list into a
  // false "no matches" state while the user is still typing.
  const { baseFiltered, filterError } = useMemo(() => {
    try {
      return { baseFiltered: filterTransactions(transactions, filters), filterError: null };
    } catch (cause) {
      const { dateFrom, dateTo, ...rest } = filters;
      return {
        baseFiltered: filterTransactions(transactions, rest),
        filterError: toMessage(cause),
      };
    }
  }, [transactions, filters]);

  // Tag chips describe the set the user is already browsing, so they react to
  // the type/category/date filters but not to the selected tag itself. A
  // selected tag stays visible even if the filters changed underneath it so it
  // can always be tapped off.
  const availableTags = useMemo(() => {
    const seen = new Set<string>();
    const tags: string[] = [];
    for (const transaction of baseFiltered) {
      for (const tag of parseTags(transaction.description)) {
        const key = tag.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        tags.push(tag);
      }
    }
    tags.sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
    if (selectedTag !== null && !seen.has(selectedTag.toLowerCase())) {
      tags.unshift(selectedTag);
    }
    return tags;
  }, [baseFiltered, selectedTag]);

  const visible = useMemo(
    () =>
      filterTransactionsByQueryAndTags(
        baseFiltered,
        categories,
        query,
        selectedTag ?? undefined
      ),
    [baseFiltered, categories, query, selectedTag]
  );

  const searching = query.trim() !== '' || selectedTag !== null;
  const active = hasActiveFilters(filters) || searching;

  const handleDelete = useCallback((transaction: Transaction) => {
    Alert.alert(
      'Delete transaction',
      `Delete this ${transaction.type} of ${formatMinorUnits(
        transaction.amountMinor
      )} on ${formatDisplayDate(transaction.date)}? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setActionError(null);
              try {
                // The context reloads after a successful delete, so this screen
                // does not need a second refresh here.
                await deleteTransaction(transaction.id);
              } catch (cause) {
                setActionError(toMessage(cause));
              }
            })();
          },
        },
      ]
    );
  }, [deleteTransaction]);

  const handleEditSubmit = async (input: NewTransactionInput) => {
    if (!editing) return;
    // updateTransaction already reloads the context lists.
    await updateTransaction(editing.id, input);
  };

  const clearFilters = () => setFilters({});

  const clearSearch = () => {
    setQuery('');
    setSelectedTag(null);
  };

  const clearAll = () => {
    clearFilters();
    clearSearch();
  };

  const toggleTag = (tag: string) => {
    setSelectedTag((current) =>
      current !== null && current.toLowerCase() === tag.toLowerCase() ? null : tag
    );
  };

  // The filter controls live in the list header so they scroll away with the
  // rows instead of permanently taking height away from the transaction list.
  // `listInset` cancels the list's own horizontal padding so these blocks keep
  // the same alignment they had as direct children of the screen.
  const listHeader = (
    <View style={styles.listInset}>
      <View style={styles.searchRow}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={`Search ${transactions.length} transactions...`}
          placeholderTextColor={colors.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search transactions"
          accessibilityHint="Filters history by description, category name, or amount"
          style={[{ fontFamily: 'Inter-400' }, styles.searchInput]}
        />
        {query.length > 0 ? (
          <Pressable
            onPress={() => setQuery('')}
            accessibilityRole="button"
            accessibilityLabel="Clear search text"
            style={({ pressed }) => [
              styles.clearSearchButton,
              pressed ? styles.pressed : null,
            ]}
          >
            <Icon name="close" color={colors.textSecondary} size={20} />
          </Pressable>
        ) : null}
      </View>

      {availableTags.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.tagScroll}
          contentContainerStyle={styles.tagScrollContent}
          accessibilityRole="radiogroup"
          accessibilityLabel="Filter by hashtag"
        >
          {availableTags.map((tag) => {
            const selected =
              selectedTag !== null &&
              selectedTag.toLowerCase() === tag.toLowerCase();
            return (
              <Pressable
                key={tag}
                onPress={() => toggleTag(tag)}
                accessibilityRole="radio"
                accessibilityLabel={`Filter by ${tag}`}
                accessibilityHint="Toggles this hashtag filter"
                accessibilityState={{ selected }}
                style={({ pressed }) => [
                  styles.tagChip,
                  selected ? styles.tagChipSelected : null,
                  pressed ? styles.pressed : null,
                ]}
              >
                <Text
                  style={[{ fontFamily: 'Inter-400' }, [
                    styles.tagText,
                    selected ? styles.tagTextSelected : null,
                  ]]}
                  numberOfLines={1}
                >
                  {tag}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 16, gap: 8, paddingBottom: 8 }}>
        {[
          { label: `All ${transactions.length}`, onPress: () => setFilters({}), selected: !hasActiveFilters(filters) },
          { label: 'This Month', onPress: () => setFilters(month), selected: filters.dateFrom === month.dateFrom && filters.dateTo === month.dateTo },
          { label: 'Inflow', onPress: () => setFilters({ type: 'income' }), selected: filters.type === 'income' },
          { label: 'Outflow', onPress: () => setFilters({ type: 'expense' }), selected: filters.type === 'expense' },
          { label: 'Filters', onPress: () => setShowFilters(!showFilters), selected: showFilters },
        ].map(chip => <Pressable key={chip.label} onPress={chip.onPress} accessibilityRole="button" accessibilityState={{ selected: chip.selected }} style={[styles.quickChip, { justifyContent: 'center', paddingHorizontal: 14, borderRadius: 24, backgroundColor: chip.selected ? design.text : design.inset }]}><Text style={[{ fontFamily: 'Inter-400' }, { color: chip.selected ? design.canvas : design.text, fontSize: 12, fontFamily: 'Inter-600' }]}>{chip.label}</Text></Pressable>)}
      </ScrollView>
      <Card style={{ marginHorizontal: 16, marginTop: 8, marginBottom: 8 }}>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: design.muted, fontSize: 11, fontFamily: 'Inter-700', letterSpacing: 0.5 }]}>{new Date().toLocaleString('en-IN', { month: 'long' }).toUpperCase()} OUTFLOW</Text>
        <CurrencyAmount amountMinor={monthOutflow} style={{ marginTop: 10 }} />
        <Text style={[{ fontFamily: 'Inter-400' }, { color: design.muted, marginTop: 8, fontSize: 12 }]}>{new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate()} days{change !== null ? ` · ${Number(change) > 0 ? '+' : ''}${change}% vs last month` : ''}</Text>
        <View style={{ marginTop: 16 }}><ProgressBar value={monthOutflow ? 1 : 0} segments={monthSummary.expenseByCategory.map((item, index) => ({ value: item.amountMinor / monthOutflow, color: segmentColors[index % segmentColors.length] }))} /></View>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>{monthSummary.expenseByCategory.map((item, index) => <Text key={item.categoryId} style={[{ fontFamily: 'Inter-400' }, { color: design.muted, fontSize: 12 }]}><Text style={[{ fontFamily: 'Inter-400' }, { color: segmentColors[index % segmentColors.length] }]}>● </Text>{item.categoryName} {Math.round(item.amountMinor / monthOutflow * 100)}%</Text>)}</View>
      </Card>
      {showFilters ? <TransactionFiltersBar
        categories={categories}
        value={filters}
        onChange={setFilters}
        onClear={clearFilters}
        active={hasActiveFilters(filters)}
      /> : null}


    </View>
  );

  const noMatches = (
    <View
      style={[styles.centered, styles.listInset]}
      accessible
      accessibilityLabel="No transactions match the current search and filters"
    >
      <Text style={[{ fontFamily: 'Inter-400' }, styles.stateTitle]} accessibilityRole="header">
        No matches
      </Text>
      <Text style={[{ fontFamily: 'Inter-400' }, styles.stateText]}>
        {searching
          ? 'No transactions match this search. Try a different word or hashtag, or clear the search to see all entries.'
          : 'No transactions match these filters. Try different filters or clear them to see all entries.'}
      </Text>
      {filterError ? (
        <Text style={[{ fontFamily: 'Inter-400' }, styles.filterError]} accessibilityRole="alert">
          {filterError}
        </Text>
      ) : null}
      <Pressable
        onPress={clearAll}
        accessibilityRole="button"
        accessibilityLabel="Clear search and filters"
        style={({ pressed }) => [styles.button, pressed ? styles.buttonPressed : null]}
      >
        <Text style={[{ fontFamily: 'Inter-400' }, styles.buttonText]}>Clear search and filters</Text>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.screen}>
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <AppHeader onProfilePress={() => navigation.navigate('Settings')} />

      </View>

      {status === 'loading' ? <LoadingView /> : null}
      {status === 'error' ? (
        <ErrorView
          message={error ?? 'Unknown error.'}
          onRetry={() => void refresh()}
        />
      ) : null}
      {status === 'ready' ? (
        <>
          {error ? <ErrorBanner message={error} /> : null}
          {actionError ? <ErrorBanner message={actionError} /> : null}

          {transactions.length === 0 ? (
            <EmptyState onAdd={() => navigation.navigate('AddTransaction')} />
          ) : (
            <TransactionList
              transactions={visible}
              refreshing={refreshing}
              onRefresh={handleRefresh}
              onEdit={setEditing}
              onDelete={handleDelete}
              header={listHeader}
              emptyComponent={noMatches}
            />
          )}
        </>
      ) : null}

      <EditTransactionModal
        transaction={editing}
        categories={categories.filter((category) => !category.isArchived || category.id === editing?.categoryId)}
        onClose={() => setEditing(null)}
        onSubmit={(input) => handleEditSubmit(input)}
        onCreateCategory={addCategory}
      />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    quickChip: { ...touchTargetStyle },
    screen: {
      flex: 1,
      backgroundColor: colors.background,
    },
    // The list content is horizontally padded; undo that for blocks that
    // already carry their own page-width/padding styles.
    listInset: {
      marginHorizontal: -spacing.md,
    },
    header: {
      ...responsivePageWidthStyle,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
    },
    searchRow: {
      ...responsivePageWidthStyle,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      marginBottom: spacing.md,
    },
    searchInput: {
      flex: 1,
      minHeight: 48,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceElevated,
      paddingHorizontal: spacing.md,
      fontSize: fontSize.body,
      color: colors.textPrimary,
    },
    sectionTitle: {
      ...responsivePageWidthStyle,
      paddingHorizontal: spacing.md,
      marginBottom: spacing.sm,
      fontSize: fontSize.small,
      fontFamily: 'Inter-700',
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      color: colors.text,
    },
    clearSearchButton: {
      ...touchTargetStyle,
      marginLeft: spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
    },
    tagScroll: {
      ...responsivePageWidthStyle,
      flexGrow: 0,
      paddingHorizontal: spacing.md,
      marginBottom: spacing.md,
    },
    tagScrollContent: {
      gap: spacing.sm,
      paddingRight: spacing.md,
    },
    tagChip: {
      ...touchTargetStyle,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tagChipSelected: {
      backgroundColor: colors.subtleGreen,
      borderColor: colors.primary,
    },
    tagText: {
      fontSize: fontSize.small,
      fontFamily: 'Inter-600',
      color: colors.textSecondary,
    },
    tagTextSelected: {
      color: colors.primary,
    },
    pressed: {
      opacity: 0.7,
    },
    centered: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: spacing.xl,
      paddingBottom: spacing.xxl,
    },
    stateTitle: {
      marginTop: spacing.md,
      fontSize: fontSize.heading,
      fontFamily: 'Inter-700',
      color: colors.textPrimary,
      textAlign: 'center',
    },
    stateText: {
      marginTop: spacing.sm,
      fontSize: fontSize.body,
      lineHeight: 22,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    filterError: {
      marginTop: spacing.sm,
      fontSize: fontSize.small,
      color: colors.danger,
      textAlign: 'center',
    },
    button: {
      ...touchTargetStyle,
      marginTop: spacing.xl,
      borderRadius: radius.md,
      backgroundColor: colors.primary,
      paddingHorizontal: spacing.xl,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonPressed: {
      backgroundColor: colors.primaryDark,
    },
    buttonText: {
      color: colors.onPrimary,
      fontSize: fontSize.body,
      fontFamily: 'Inter-700',
    },
  });
