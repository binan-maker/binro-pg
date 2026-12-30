import { ChevronDown } from 'lucide-react-native';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Colors, ControlDepth } from '@/constants/theme';

type PropertyFilterPillProps = {
  label: string;
  onPress: () => void;
  muted?: boolean;
};

/**
 * Shared property selector pill used in Finance, Tenants, and Property headers
 * for consistent sizing, borders, and typography across tabs.
 */
export function PropertyFilterPill({
  label,
  onPress,
  muted = false,
}: PropertyFilterPillProps) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 4 }}
      accessibilityRole="button"
      accessibilityLabel={`Property: ${label}. Tap to change property.`}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
      <Text
        style={[styles.label, muted && styles.labelMuted]}
        numberOfLines={1}
        ellipsizeMode="tail">
        {label}
      </Text>
      <ChevronDown
        size={15}
        color={Colors.light.textSecondary}
        strokeWidth={2.2}
        style={styles.chevron}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexShrink: 1,
    minWidth: 0,
    maxWidth: '60%',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.96)',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.headerDivider,
    ...ControlDepth,
  },
  label: {
    flexShrink: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  labelMuted: {
    color: Colors.light.textSecondary,
    fontWeight: '500',
  },
  chevron: {
    flexShrink: 0,
  },
  pressed: {
    opacity: 0.72,
  },
});
