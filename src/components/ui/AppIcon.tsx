import { type ColorValue, type StyleProp, type ViewStyle } from 'react-native';
import { type AndroidSymbol, type SFSymbol, SymbolView } from 'expo-symbols';

import { IconSizes, IconSizeToken } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

interface IconMapping {
  android: AndroidSymbol;
  web: AndroidSymbol;
  ios: SFSymbol;
}

const APP_ICON_MAP = {
  home: { android: 'home', web: 'home', ios: 'house' },
  rooms: { android: 'meeting_room', web: 'meeting_room', ios: 'door.left.hand.open' },
  bed: { android: 'bed', web: 'bed', ios: 'bed.double' },
  tenants: { android: 'group', web: 'group', ios: 'person.2' },
  person: { android: 'person', web: 'person', ios: 'person' },
  payments: { android: 'payments', web: 'payments', ios: 'banknote' },
  rupee: { android: 'currency_rupee', web: 'currency_rupee', ios: 'indianrupeesign.circle' },
  reports: { android: 'bar_chart', web: 'bar_chart', ios: 'chart.bar' },
  staff: { android: 'manage_accounts', web: 'manage_accounts', ios: 'person.badge.key' },
  settings: { android: 'settings', web: 'settings', ios: 'gearshape' },
  building: { android: 'apartment', web: 'apartment', ios: 'building.2' },
  chevronRight: { android: 'chevron_right', web: 'chevron_right', ios: 'chevron.right' },
  chevronLeft: { android: 'chevron_left', web: 'chevron_left', ios: 'chevron.left' },
  back: { android: 'arrow_back', web: 'arrow_back', ios: 'chevron.left' },
  edit: { android: 'edit_square', web: 'edit_square', ios: 'square.and.pencil' },
  phone: { android: 'call', web: 'call', ios: 'phone' },
  close: { android: 'close', web: 'close', ios: 'xmark' },
  check: { android: 'check', web: 'check', ios: 'checkmark' },
  warning: { android: 'warning', web: 'warning', ios: 'exclamationmark.triangle' },
  error: { android: 'error', web: 'error', ios: 'exclamationmark.circle' },
  info: { android: 'info', web: 'info', ios: 'info.circle' },
  shield: { android: 'verified_user', web: 'verified_user', ios: 'checkmark.shield' },
  lock: { android: 'lock', web: 'lock', ios: 'lock' },
  schedule: { android: 'schedule', web: 'schedule', ios: 'clock' },
  refresh: { android: 'refresh', web: 'refresh', ios: 'arrow.clockwise' },
  add: { android: 'add', web: 'add', ios: 'plus' },
  share: { android: 'share', web: 'share', ios: 'square.and.arrow.up' },
} as const satisfies Record<string, IconMapping>;

export type AppIconName = keyof typeof APP_ICON_MAP;

export interface AppIconProps {
  name: AppIconName;
  size?: IconSizeToken | number;
  color?: ColorValue;
  style?: StyleProp<ViewStyle>;
}

export function AppIcon({ name, size = 'md', color, style }: AppIconProps) {
  const { colors } = useTheme();
  const resolvedSize = typeof size === 'number' ? size : IconSizes[size];
  const resolvedColor = color ?? colors.textPrimary;
  const mapping = APP_ICON_MAP[name];

  return (
    <SymbolView
      name={mapping}
      size={resolvedSize}
      tintColor={resolvedColor}
      style={style}
    />
  );
}
