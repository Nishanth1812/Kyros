import { memo, useCallback, type ReactElement } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  View,
  type ListRenderItemInfo,
} from 'react-native';

import type { Transaction } from '../storage';
import { responsivePageWidthStyle } from '../theme/layout';
import { useTheme, useThemedStyles } from '../theme/ThemeContext';
import { type ThemeColors, spacing } from '../theme/theme';
import TransactionRow from './TransactionRow';

const TransactionSeparator = memo(function TransactionSeparator() {
  const styles = useThemedStyles(createStyles);
  return <View style={styles.separator} />;
});

const TransactionList = memo(function TransactionList({
  transactions,
  refreshing,
  onRefresh,
  onEdit,
  onDelete,
  header,
  emptyComponent,
}: {
  transactions: Transaction[];
  refreshing: boolean;
  onRefresh: () => void;
  onEdit: (transaction: Transaction) => void;
  onDelete: (transaction: Transaction) => void;
  /** Scrolls with the rows so filters never permanently steal list height. */
  header?: ReactElement;
  /** Shown between the header and the rows when nothing matches. */
  emptyComponent?: ReactElement;
}) {
  const styles = useThemedStyles(createStyles);
  const { colors } = useTheme();
  const keyExtractor = useCallback((item: Transaction) => String(item.id), []);
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<Transaction>) => (
      <TransactionRow transaction={item} onEdit={onEdit} onDelete={onDelete} />
    ),
    [onEdit, onDelete]
  );

  return (
    <FlatList
      style={styles.list}
      data={transactions}
      keyExtractor={keyExtractor}
      renderItem={renderItem}
      ItemSeparatorComponent={TransactionSeparator}
      contentContainerStyle={styles.content}
      ListHeaderComponent={header}
      ListEmptyComponent={emptyComponent}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          colors={[colors.primary]}
          tintColor={colors.primary}
        />
      }
      accessibilityLabel="Saved transactions, newest first"
    />
  );
});

export default TransactionList;

const createStyles = (colors: ThemeColors) => StyleSheet.create({
  list: {
    flex: 1,
  },
  content: {
    ...responsivePageWidthStyle,
    flexGrow: 1,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xxl,
  },
  separator: {
    height: spacing.md,
  },
});
