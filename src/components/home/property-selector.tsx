import { ChevronDown } from 'lucide-react-native';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Colors } from '@/constants/theme';

type PropertySelectorProps = {
  selectedLabel: string;
  hasProperties: boolean;
  onPress: () => void;
  onDarkHeader?: boolean;
};

export function PropertySelector({
  selectedLabel,
  hasProperties,
  onPress,
  onDarkHeader = false,
}: PropertySelectorProps) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={{ top: 4, bottom: 8, left: 0, right: 8 }}
      accessibilityRole="button"
      accessibilityLabel={
        hasProperties
          ? `Property: ${selectedLabel}. Tap to change property.`
          : 'Add Property. Tap to add your first property.'
      }
      style={({ pressed }) => [styles.container, pressed && styles.pressed]}>
      <Text
        numberOfLines={1}
        style={[
          styles.value,
          !hasProperties && styles.emptyValue,
          onDarkHeader && (hasProperties ? styles.valueLight : styles.emptyValueLight),
        ]}>
        {selectedLabel}
      </Text>
      <ChevronDown
        size={15}
        color={
          onDarkHeader
            ? hasProperties
              ? 'rgba(255, 255, 255, 0.92)'
              : 'rgba(255, 255, 255, 0.8)'
            : '#000000'
        }
        strokeWidth={2.2}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    minHeight: 20,
    gap: 4,
    paddingTop: 0,
    paddingBottom: 0,
  },
  value: {
    flexShrink: 1,
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '500',
    color: '#000000',
  },
  emptyValue: {
    color: Colors.light.textSecondary,
  },
  valueLight: {
    color: '#FFFFFF',
  },
  emptyValueLight: {
    color: 'rgba(255, 255, 255, 0.86)',
  },
  pressed: {
    opacity: 0.68,
  },
});
