import { Building2, Plus, X } from 'lucide-react-native';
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

import { Colors, Spacing } from '@/constants/theme';
import { formatPropertySubtitle } from '@/lib/property-form';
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
  const sheetMaxHeight = Math.max(360, Math.round(height * 0.54));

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
      onDismiss={flushPendingAddProperty}
      onRequestClose={handleClose}>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityLabel="Close property selector"
        />

        <View
          style={[
            styles.sheet,
            {
              maxHeight: sheetMaxHeight,
              paddingBottom: Math.max(insets.bottom, Spacing.three),
            },
          ]}>
          <View style={styles.handle} />

          <View style={styles.header}>
            <Text style={styles.heading}>Select Property</Text>
            <Pressable
              onPress={handleClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close Select Property sheet"
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <X size={20} color={Colors.light.textSecondary} strokeWidth={2} />
            </Pressable>
          </View>

          {hasProperties ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.listContent}>
              <Pressable
                onPress={() => {
                  onSelect(ALL_PROPERTIES_ID);
                  handleClose();
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: isAllSelected }}
                style={({ pressed }) => [
                  styles.optionRow,
                  isAllSelected && styles.optionRowSelected,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.optionText}>
                  <Text style={[styles.optionTitle, isAllSelected && styles.optionTitleSelected]}>
                    All Properties
                  </Text>
                  <Text style={styles.optionSubtitle}>
                    Combined view ({properties.length}{' '}
                    {properties.length === 1 ? 'property' : 'properties'})
                  </Text>
                </View>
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
                    style={({ pressed }) => [
                      styles.optionRow,
                      selected && styles.optionRowSelected,
                      pressed && styles.pressed,
                    ]}>
                    <View style={styles.optionText}>
                      <Text style={[styles.optionTitle, selected && styles.optionTitleSelected]}>
                        {property.name}
                      </Text>
                      <Text style={styles.optionSubtitle}>
                        {formatPropertySubtitle(property)}
                      </Text>
                    </View>
                    <RadioIndicator selected={selected} />
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.emptyState}>
              <View style={styles.emptyIconWrap}>
                <Building2 size={26} color={Colors.light.primary} strokeWidth={1.8} />
              </View>
              <Text style={styles.emptyTitle}>No properties yet</Text>
              <Text style={styles.emptySubtitle}>
                Add your first PG or hostel property to view rooms, tenants, and finances.
              </Text>
            </View>
          )}

          <Pressable
            onPress={handlePressAddNewProperty}
            accessibilityRole="button"
            accessibilityLabel="Add New Property"
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}>
            <Plus size={18} color={Colors.light.surface} strokeWidth={2.2} />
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
    backgroundColor: 'rgba(17, 24, 28, 0.4)',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    backgroundColor: Colors.light.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.border,
    marginBottom: Spacing.three,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  heading: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingVertical: Spacing.three,
    gap: Spacing.two,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: Colors.light.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
  },
  optionRowSelected: {
    backgroundColor: Colors.light.primaryMuted,
    borderColor: Colors.light.primary,
  },
  optionText: {
    flex: 1,
  },
  optionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  optionTitleSelected: {
    color: Colors.light.primary,
  },
  optionSubtitle: {
    marginTop: 2,
    fontSize: 12,
    color: Colors.light.textSecondary,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: '#CBD5E1',
    alignItems: 'center',
    justifyContent: 'center',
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
  emptyState: {
    alignItems: 'center',
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.three,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.three,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
    marginBottom: Spacing.one,
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    height: 48,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    marginTop: Spacing.two,
  },
  addButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
