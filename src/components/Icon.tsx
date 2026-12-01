import { Text } from 'react-native';
import { iconCodepoints, type IconName } from './iconCodepoints';

export type { IconName } from './iconCodepoints';

/** Decorative icon: give its enclosing interactive control an accessibility label. */
export function Icon({ name, size = 24, color }: { name: IconName; size?: number; color: string }) {
  return <Text accessible={false} importantForAccessibility="no" style={{ fontFamily: 'MaterialSymbolsOutlined', fontSize: size, lineHeight: size, color, includeFontPadding: false }}>{iconCodepoints[name]}</Text>;
}
