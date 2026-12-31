import { Search, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import type { SelectOption } from '@/types/profile-support';

type ProfileOptionSheetProps<T extends string> = {
  visible: boolean;
  title: string;
  options: readonly SelectOption<T>[];
  selectedValue: T | null | undefined;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  onSelect: (value: T) => void;
  onClose: () => void;
};

export function ProfileOptionSheet<T extends string>({
  visible,
  title,
  options,
  selectedValue,
  searchable = false,
  searchPlaceholder = 'Search options...',
  emptyText = 'No matching options found.',
  onSelect,
  onClose,
}: ProfileOptionSheetProps<T>) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(trimmed) ||
        (opt.description?.toLowerCase().includes(trimmed) ?? false)
    );
  }, [options, query]);

  const handleClose = () => {
    setQuery('');
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={handleClose}
      backdropAccessibilityLabel={`Close ${title}`}
      sheetStyle={[
        styles.sheet,
        {
          maxHeight: Math.max(320, Math.round(height * 0.74)),
          paddingBottom: Math.max(insets.bottom, 16) + 10,
        },
      ]}>
      <View style={styles.handle} />
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <Pressable
          onPress={handleClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={15} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      {searchable ? (
        <View style={styles.searchWrap}>
          <Search size={17} color={Colors.light.textMuted} strokeWidth={2} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={searchPlaceholder}
            placeholderTextColor={Colors.light.textDisabled}
            style={styles.searchInput}
            autoCorrect={false}
          />
          {query.length > 0 ? (
            <Pressable
              onPress={() => setQuery('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear search">
              <X size={16} color={Colors.light.textMuted} strokeWidth={2} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        {filtered.length === 0 ? (
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyText}>{emptyText}</Text>
          </View>
        ) : (
          filtered.map((opt) => {
            const selected = opt.value === selectedValue;
            return (
              <Pressable
                key={opt.value}
                onPress={() => {
                  onSelect(opt.value);
                  handleClose();
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                style={({ pressed }) => [
                  styles.optionRow,
                  selected && styles.optionRowSelected,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.optionTextWrap}>
                  <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                    {opt.label}
                  </Text>
                  {opt.description ? (
                    <Text style={styles.optionDesc}>{opt.description}</Text>
                  ) : null}
                </View>
                <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                  {selected ? <View style={styles.radioInner} /> : null}
                </View>
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 64,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primaryLight,
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
    flexShrink: 1,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.text,
    paddingVertical: 8,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  listContent: {
    paddingBottom: Spacing.two,
    gap: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  optionRowSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  optionTextWrap: {
    flex: 1,
    gap: 2,
  },
  optionLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  optionLabelSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  optionDesc: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 1.75,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.light.primary,
  },
  emptyWrap: {
    paddingVertical: 28,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
    color: Colors.light.textMuted,
  },
  pressed: {
    opacity: 0.72,
  },
});
