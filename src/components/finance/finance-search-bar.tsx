import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';

type FinanceSearchBarProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  accessibilityLabel?: string;
  onPressFilter?: () => void;
  hasActiveFilters?: boolean;
  filterAccessibilityLabel?: string;
};

export function FinanceSearchBar({
  value,
  onChangeText,
  placeholder,
  accessibilityLabel,
  onPressFilter,
  hasActiveFilters = false,
  filterAccessibilityLabel = 'Open filters',
}: FinanceSearchBarProps) {
  const hasValue = value.length > 0;

  return (
    <View style={styles.row}>
      <View style={styles.container}>
        <Search size={18} color={Colors.light.textSecondary} strokeWidth={2} />
        <TextInput
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={Colors.light.textMuted}
          returnKeyType="search"
          autoCorrect={false}
          autoCapitalize="none"
          accessibilityLabel={accessibilityLabel ?? placeholder}
          style={styles.input}
        />
        {hasValue ? (
          <Pressable
            onPress={() => onChangeText('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.textSecondary} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      {onPressFilter ? (
        <Pressable
          onPress={onPressFilter}
          accessibilityRole="button"
          accessibilityLabel={
            hasActiveFilters
              ? `${filterAccessibilityLabel}, filters active`
              : filterAccessibilityLabel
          }
          style={({ pressed }) => [
            styles.filterButton,
            hasActiveFilters && styles.filterButtonActive,
            pressed && styles.pressed,
          ]}>
          <SlidersHorizontal
            size={20}
            color={hasActiveFilters ? Colors.light.primary : Colors.light.text}
            strokeWidth={1.9}
          />
          {hasActiveFilters ? <View style={styles.filterActiveDot} /> : null}
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  container: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 46,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.three,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  clearButton: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterButton: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    position: 'relative',
  },
  filterButtonActive: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  filterActiveDot: {
    position: 'absolute',
    top: 9,
    right: 9,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Colors.light.primary,
  },
  pressed: {
    opacity: 0.7,
  },
});
