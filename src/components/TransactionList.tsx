import { SectionList, RefreshControl, Text, View, Pressable } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { groupActivityByDate } from '../lib/activity';
import { formatDisplayDate, todayISO } from '../lib/dates';
import { formatMinorUnits } from '../lib/money';
import type { RootStackParamList } from '../navigation/types';
import type { Transaction } from '../storage';
import { useTransactions } from '../state/TransactionsContext';
import { useTheme } from '../theme/ThemeContext';
import { designColors } from '../theme/theme';
import { Icon } from './Icon';
import type { ReactElement } from 'react';

export default function TransactionList({ transactions, refreshing, onRefresh, header, emptyComponent }: {
  transactions: Transaction[]; refreshing: boolean; onRefresh: () => void;
  onEdit: (transaction: Transaction) => void; onDelete: (transaction: Transaction) => void;
  header?: ReactElement; emptyComponent?: ReactElement;
}) {
  const { isDark, colors } = useTheme();
  const c = designColors[isDark ? 'dark' : 'light'];
  const { categories, accounts } = useTransactions();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const today = todayISO();
  return <SectionList
    sections={groupActivityByDate(transactions)}
    keyExtractor={(item) => String(item.id)}
    stickySectionHeadersEnabled={false}
    contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingBottom: 32 }}
    ListHeaderComponent={header} ListEmptyComponent={emptyComponent}
    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[colors.primary]} tintColor={colors.primary} />}
    renderSectionHeader={({ section }) => <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 22, marginBottom: 12, gap: 8 }}>
      <Text accessibilityRole="header" style={[{ fontFamily: 'Inter-400' }, { color: c.text, fontFamily: 'Inter-700', fontSize: 15, flex: 1 }]}>{section.date === today ? 'TODAY, ' : ''}{formatDisplayDate(section.date).toUpperCase()}  <Text style={[{ fontFamily: 'Inter-400' }, { color: c.muted, fontSize: 11 }]}>{section.data.length} TXNs</Text></Text>
      <Text style={[{ fontFamily: 'Inter-400' }, { color: section.total >= 0 ? colors.income : colors.expense, fontFamily: 'Inter-700' }]}>{section.total >= 0 ? '+' : '−'}{formatMinorUnits(Math.abs(section.total))}</Text>
    </View>}
    renderItem={({ item }) => {
      const category = categories.find(x => x.id === item.categoryId);
      const account = accounts.find(x => x.id === item.accountId);
      return <Pressable accessibilityRole="button" accessibilityLabel={`View ${item.description || category?.name || 'transaction'}, ${formatMinorUnits(item.amountMinor)}`} onPress={() => navigation.navigate('TransactionDetail', { transactionId: item.id })} style={{ minHeight: 84, marginBottom: 8, padding: 14, borderRadius: 16, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: c.border }}>
        <View style={{ width: 44, height: 44, borderRadius: 12, backgroundColor: c.inset, justifyContent: 'center', alignItems: 'center' }}><Icon name="receipt_long" color={c.action} /></View>
        <View style={{ flex: 1 }}><Text numberOfLines={1} style={[{ fontFamily: 'Inter-400' }, { color: c.text, fontSize: 15, fontFamily: 'Inter-700' }]}>{item.description || category?.name || 'Transaction'}</Text><Text numberOfLines={1} style={[{ fontFamily: 'Inter-400' }, { color: c.muted, fontSize: 12, marginTop: 5 }]}>{account?.name ?? 'Unlinked'} · {category?.name ?? 'Uncategorized'}</Text></View>
        <Text style={[{ fontFamily: 'Inter-400' }, { color: item.type === 'income' ? colors.income : c.text, fontFamily: 'Inter-700', fontSize: 15 }]}>{item.type === 'income' ? '+' : '−'}{formatMinorUnits(item.amountMinor)}</Text>
      </Pressable>;
    }}
  />;
}
