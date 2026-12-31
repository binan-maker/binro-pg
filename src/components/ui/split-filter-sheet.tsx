import { Check, X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandedSheetBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';

export type SplitFilterCategory = {
  id: string;
  label: string;
  isActive?: boolean;
};

type SplitFilterSheetProps = {
  visible: boolean;
  title: string;
  categories: readonly SplitFilterCategory[];
  activeCategoryId: string;
  onSelectCategory: (id: string) => void;
  onReset: () => void;
  onApply: () => void;
  onClose: () => void;
  canReset?: boolean;
  applyLabel?: string;
  children: ReactNode;
};

export function SplitFilterSheet({
  visible,
  title,
  categories,
  activeCategoryId,
  onSelectCategory,
  onReset,
  onApply,
  onClose,
  canReset = true,
  applyLabel = 'Apply filters',
  children,
}: SplitFilterSheetProps) {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 14);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable
          style={styles.backdrop}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={`Close ${title}`}
        />

        <View style={[styles.sheet, { paddingBottom: bottomPadding }]}>
          <BrandedSheetBackground gradientId="splitFilterSheetBgGrad" />
          <View style={styles.handleWrap}>
            <View style={styles.handle} />
          </View>

          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
              <X size={20} color={Colors.light.text} strokeWidth={2} />
            </Pressable>
          </View>

          <View style={styles.body}>
            <View style={styles.leftRail}>
              <ScrollView showsVerticalScrollIndicator={false}>
                {categories.map((cat) => {
                  const selected = activeCategoryId === cat.id;
                  return (
                    <Pressable
                      key={cat.id}
                      onPress={() => onSelectCategory(cat.id)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      style={({ pressed }) => [
                        styles.railItem,
                        selected && styles.railItemActive,
                        pressed && styles.pressed,
                      ]}>
                      {selected ? <View style={styles.railIndicator} /> : null}
                      <Text
                        style={[styles.railLabel, selected && styles.railLabelActive]}
                        numberOfLines={2}>
                        {cat.label}
                      </Text>
                      {cat.isActive && !selected ? <View style={styles.railDot} /> : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>

            <ScrollView
              style={styles.rightPane}
              contentContainerStyle={styles.rightPaneContent}
              showsVerticalScrollIndicator={false}>
              {children}
            </ScrollView>
          </View>

          <View style={styles.footer}>
            <Pressable
              onPress={onReset}
              disabled={!canReset}
              accessibilityRole="button"
              accessibilityLabel="Reset filters"
              style={({ pressed }) => [styles.resetBtn, pressed && canReset && styles.pressed]}>
              <Text style={[styles.resetText, !canReset && styles.resetTextDisabled]}>Reset</Text>
            </Pressable>

            <Pressable
              onPress={onApply}
              accessibilityRole="button"
              accessibilityLabel={applyLabel}
              style={({ pressed }) => [styles.applyBtn, pressed && styles.applyBtnPressed]}>
              <Text style={styles.applyText}>{applyLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

export function SplitFilterSectionHeader({
  title,
  subtitle,
  actionLabel,
  onAction,
}: {
  title: string;
  subtitle?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeader}>
      <View style={styles.sectionHeaderText}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {actionLabel && onAction ? (
        <Pressable
          onPress={onAction}
          hitSlop={8}
          accessibilityRole="button"
          style={({ pressed }) => [pressed && styles.pressed]}>
          <Text style={styles.sectionAction}>{actionLabel}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function SplitFilterRadioRow({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
      <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
        {selected ? <View style={styles.radioInner} /> : null}
      </View>
      <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

export function SplitFilterCheckboxRow({
  label,
  checked,
  onPress,
}: {
  label: string;
  checked: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      style={({ pressed }) => [styles.optionRow, styles.optionRowBorder, pressed && styles.pressed]}>
      <View style={[styles.checkboxBox, checked && styles.checkboxBoxChecked]}>
        {checked ? <Check size={14} color={Colors.light.surface} strokeWidth={3} /> : null}
      </View>
      <Text style={[styles.optionLabel, checked && styles.optionLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: Colors.light.scrim,
  },
  sheet: {
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '78%',
    minHeight: '62%',
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
      },
      android: { elevation: 16 },
    }),
  },
  handleWrap: {
    backgroundColor: 'transparent',
    alignItems: 'center',
    paddingTop: 10,
    paddingBottom: 6,
  },
  handle: {
    width: 68,
    height: 4,
    borderRadius: 999,
    backgroundColor: Colors.light.primary,
  },
  header: {
    backgroundColor: 'transparent',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.four,
    paddingTop: 6,
    paddingBottom: 14,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: 'transparent',
  },
  leftRail: {
    width: 128,
    backgroundColor: 'rgba(255, 255, 255, 0.48)',
    borderRightWidth: 1,
    borderRightColor: Colors.light.border,
  },
  railItem: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
    paddingLeft: 14,
    paddingRight: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  railItemActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
  },
  railIndicator: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    width: 3.5,
    backgroundColor: Colors.light.primary,
  },
  railLabel: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    flex: 1,
  },
  railLabelActive: {
    color: Colors.light.text,
    fontWeight: '700',
  },
  railDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.light.primary,
    marginLeft: 6,
  },
  rightPane: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  rightPaneContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
    paddingBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionHeaderText: {
    flex: 1,
    paddingRight: 8,
  },
  sectionTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 0.7,
    color: Colors.light.textMuted,
    textTransform: 'uppercase',
  },
  sectionSubtitle: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.textMuted,
    marginTop: 2,
  },
  sectionAction: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 13,
  },
  optionRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.surface,
  },
  radioOuterSelected: {
    borderColor: Colors.light.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.light.primary,
  },
  checkboxBox: {
    width: 21,
    height: 21,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.light.surface,
  },
  checkboxBoxChecked: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  optionLabel: {
    fontSize: 14.5,
    fontWeight: '500',
    color: Colors.light.text,
    flex: 1,
  },
  optionLabelSelected: {
    fontWeight: '600',
    color: Colors.light.text,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
    backgroundColor: 'transparent',
  },
  resetBtn: {
    paddingHorizontal: 18,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetText: {
    fontSize: 14.5,
    fontWeight: '700',
    color: Colors.light.textSecondary,
  },
  resetTextDisabled: {
    color: Colors.light.textDisabled,
  },
  applyBtn: {
    flex: 1,
    backgroundColor: Colors.light.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnPressed: {
    backgroundColor: Colors.light.primaryAccent,
  },
  applyText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
