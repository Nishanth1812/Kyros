import { Text } from 'react-native';

// Central placeholder until the shared icon component is available.
export function ActivityIcon({ name, color = '#2563EB', size = 20 }: { name: 'search' | 'transaction' | 'back' | 'account'; color?: string; size?: number }) {
  const glyphs = { search: '⌕', transaction: '◈', back: '‹', account: '▣' };
  return <Text accessible={false} style={{ color, fontSize: size }}>{glyphs[name]}</Text>;
}
