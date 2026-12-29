import { Building2, CirclePlus, LayoutGrid, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors } from '@/constants/theme';
import { ALL_PROPERTIES_ID, type MockProperty } from '@/types/home';

type PropertySelectionSheetProps = {
  visible: boolean;
  properties: readonly MockProperty[];
  selectedPropertyId: string;
  onClose: () => void;
  onSelect: (propertyId: string) => void;
  onAddNewProperty: () => void;
};

const SHEET_DISMISS_DELAY_MS = 220;

const SHEET_COLORS = {
  scrim: Colors.light.scrim,
  background: Colors.light.surface,
  handle: Colors.light.primaryLight,
  title: Colors.light.text,
  closeStroke: Colors.light.text,
  allIconBg: Colors.light.text,
  propertyIconBg: Colors.light.primaryMuted,
  propertyIconStroke: Colors.light.primary,
  rowText: Colors.light.text,
  rowTextSelected: Colors.light.primary,
  radioUnselected: Colors.light.borderStrong,
  radioSelected: Colors.light.primary,
  addButtonBg: Colors.light.surface,
  addButtonBorder: Colors.light.primaryBorder,
  addButtonText: Colors.light.primary,
  emptyText: Colors.light.textSecondary,
} as const;

export function PropertySelectionSheet({
  visible,
  properties,
  selectedPropertyId,
  onClose,
  onSelect,
  onAddNewProperty,
}: PropertySelectionSheetProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = Math.max(320, Math.round(height * 0.72));

  const pendingAddPropertyRef = useRef(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushPendingAddProperty = useCallback(() => {
    if (!pendingAddPropertyRef.current) {
      return;
    }
    pendingAddPropertyRef.current = false;
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    onAddNewProperty();
  }, [onAddNewProperty]);

  useEffect(() => {
    if (visible) {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      return;
    }

    if (pendingAddPropertyRef.current) {
      // iOS triggers Modal.onDismiss reliably; Android and web fall back to this timer
      // so the selection sheet finishes closing before the Add Property modal appears.
      const delay = Platform.OS === 'ios' ? 400 : SHEET_DISMISS_DELAY_MS;
      dismissTimerRef.current = setTimeout(() => {
        flushPendingAddProperty();
      }, delay);
    }

    return () => {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, [visible, flushPendingAddProperty]);

  const handleClose = useCallback(() => {
    pendingAddPropertyRef.current = false;
    onClose();
  }, [onClose]);

  const handlePressAddNewProperty = useCallback(() => {
    pendingAddPropertyRef.current = true;
    onClose();
  }, [onClose]);

  const hasProperties = properties.length > 0;
  const isAllSelected = selectedPropertyId === ALL_PROPERTIES_ID;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onDismiss={flushPendingAddProperty}
      onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityLabel="Close property selector"
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: sheetMaxHeight,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            },
          ]}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <Text style={styles.heading} accessibilityRole="header">
              Select property
            </Text>
            <Pressable
              onPress={handleClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close Select property sheet"
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <X size={15} color={SHEET_COLORS.closeStroke} strokeWidth={2.2} />
            </Pressable>
          </View>

          {hasProperties ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={styles.listScroll}
              contentContainerStyle={styles.listContent}>
              <Pressable
                onPress={() => {
                  onSelect(ALL_PROPERTIES_ID);
                  handleClose();
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: isAllSelected }}
                style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                <View style={styles.allIconWrap}>
                  <LayoutGrid size={18} color={Colors.light.surface} strokeWidth={1.8} />
                </View>
                <Text
                  numberOfLines={1}
                  style={[styles.optionTitle, isAllSelected && styles.optionTitleSelected]}>
                  All Properties
                </Text>
                <RadioIndicator selected={isAllSelected} />
              </Pressable>

              {properties.map((property) => {
                const selected = selectedPropertyId === property.id;
                return (
                  <Pressable
                    key={property.id}
                    onPress={() => {
                      onSelect(property.id);
                      handleClose();
                    }}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    style={({ pressed }) => [styles.optionRow, pressed && styles.pressed]}>
                    <View style={styles.propertyIconWrap}>
                      <Building2
                        size={19}
                        color={SHEET_COLORS.propertyIconStroke}
                        strokeWidth={1.5}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[styles.optionTitle, selected && styles.optionTitleSelected]}>
                      {property.name}
                    </Text>
                    <RadioIndicator selected={selected} />
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconWrap}>
                <Building2
                  size={24}
                  color={SHEET_COLORS.propertyIconStroke}
                  strokeWidth={1.6}
                />
              </View>
              <Text style={styles.emptyTitle}>No properties yet</Text>
              <Text style={styles.emptySubtitle}>
                Add your first property to get started.
              </Text>
            </View>
          )}

          <Pressable
            onPress={handlePressAddNewProperty}
            accessibilityRole="button"
            accessibilityLabel="Add New Property"
            style={({ pressed }) => [styles.addButton, pressed && styles.addButtonPressed]}>
            <CirclePlus size={19} color={SHEET_COLORS.addButtonText} strokeWidth={1.7} />
            <Text style={styles.addButtonText}>Add New Property</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function RadioIndicator({ selected }: { selected: boolean }) {
  return (
    <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
      {selected ? <View style={styles.radioInner} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: SHEET_COLORS.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    backgroundColor: SHEET_COLORS.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  handle: {
    alignSelf: 'center',
    width: 72,
    height: 4,
    borderRadius: 2,
    backgroundColor: SHEET_COLORS.handle,
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
  },
  heading: {
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '500',
    color: SHEET_COLORS.title,
  },
  closeButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: SHEET_COLORS.closeStroke,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  listScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  listContent: {
    paddingTop: 6,
    paddingBottom: 14,
    gap: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 54,
    paddingVertical: 8,
    backgroundColor: 'transparent',
  },
  allIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: SHEET_COLORS.allIconBg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  propertyIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: SHEET_COLORS.propertyIconBg,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  optionTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '400',
    color: SHEET_COLORS.rowText,
  },
  optionTitleSelected: {
    fontWeight: '600',
    color: SHEET_COLORS.rowTextSelected,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: SHEET_COLORS.radioUnselected,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderWidth: 1.75,
    borderColor: SHEET_COLORS.radioSelected,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: SHEET_COLORS.radioSelected,
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 16,
    gap: 6,
  },
  emptyIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: SHEET_COLORS.propertyIconBg,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: SHEET_COLORS.rowTextSelected,
  },
  emptySubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: SHEET_COLORS.emptyText,
    textAlign: 'center',
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    width: '100%',
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: SHEET_COLORS.addButtonBg,
    borderWidth: 1,
    borderColor: SHEET_COLORS.addButtonBorder,
    marginTop: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  addButtonPressed: {
    opacity: 0.78,
  },
  addButtonText: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: SHEET_COLORS.addButtonText,
  },
  pressed: {
    opacity: 0.65,
  },
});
