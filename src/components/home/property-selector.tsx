import { ChevronDown } from 'lucide-react-native';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Colors } from '@/constants/theme';

type PropertySelectorProps = {
  selectedLabel: string;
  hasProperties: boolean;
  onPress: () => void;
};

export function PropertySelector({
  selectedLabel,
  hasProperties,
  onPress,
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
        style={[styles.value, !hasProperties && styles.emptyValue]}>
        {selectedLabel}
      </Text>
      <ChevronDown
        size={16}
        color={hasProperties ? Colors.light.textSecondary : Colors.light.textMuted}
        strokeWidth={2}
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
    minHeight: 28,
    gap: 4,
    paddingTop: 2,
    paddingBottom: 2,
  },
  value: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  emptyValue: {
    color: Colors.light.textSecondary,
  },
  pressed: {
    opacity: 0.68,
  },
});
