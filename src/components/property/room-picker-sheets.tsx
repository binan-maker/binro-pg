import {
  AlertCircle,
  Camera,
  Check,
  ImagePlus,
  Plus,
  Search,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Colors, Spacing } from '@/constants/theme';
import {
  BED_OPTIONS,
  BUILT_IN_AMENITIES,
  BUILT_IN_FLOORS,
  MAX_CUSTOM_AMENITIES_PER_PROPERTY,
  MAX_CUSTOM_AMENITY_LENGTH,
  OTHER_FLOOR_LABEL,
  deduplicateAmenities,
  formatBedsLabel,
  validateCustomFloorInput,
} from '@/lib/room-form';

const SHEET_HANDOFF_DELAY_MS = 220;

const SHEET_THEME = {
  scrim: Colors.light.scrim,
  surface: Colors.light.surface,
  softBg: Colors.light.primaryMuted,
  divider: Colors.light.border,
  handle: Colors.light.primaryLight,
  radioIdle: Colors.light.borderStrong,
} as const;

function useDelayedModalHandoff(
  visible: boolean,
  onAfterClose: () => void
): {
  scheduleHandoff: () => void;
  cancelHandoff: () => void;
  flushHandoff: () => void;
} {
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flushHandoff = useCallback(() => {
    if (!pendingRef.current) {
      return;
    }
    pendingRef.current = false;
    clearTimer();
    onAfterClose();
  }, [clearTimer, onAfterClose]);

  const cancelHandoff = useCallback(() => {
    pendingRef.current = false;
    clearTimer();
  }, [clearTimer]);

  const scheduleHandoff = useCallback(() => {
    pendingRef.current = true;
  }, []);

  useEffect(() => {
    if (visible) {
      clearTimer();
      return;
    }
    if (pendingRef.current) {
      // Android and web do not always emit Modal.onDismiss reliably.
      const delay = Platform.OS === 'ios' ? 400 : SHEET_HANDOFF_DELAY_MS;
      timerRef.current = setTimeout(flushHandoff, delay);
    }
    return clearTimer;
  }, [visible, clearTimer, flushHandoff]);

  return { scheduleHandoff, cancelHandoff, flushHandoff };
}

function RadioDot({ selected }: { selected: boolean }) {
  return (
    <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
      {selected ? <View style={styles.radioInner} /> : null}
    </View>
  );
}

function CheckboxBox({ selected }: { selected: boolean }) {
  return (
    <View style={[styles.checkboxOuter, selected && styles.checkboxOuterSelected]}>
      {selected ? <Check size={13} color={Colors.light.surface} strokeWidth={2.8} /> : null}
    </View>
  );
}

type SheetShellProps = {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onDismiss?: () => void;
  maxHeightRatio?: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
};

function BottomSheetShell({
  visible,
  title,
  subtitle,
  onClose,
  onDismiss,
  maxHeightRatio = 0.72,
  children,
  footer,
}: SheetShellProps) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = Math.max(300, Math.round(height * maxHeightRatio));

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onDismiss={onDismiss}
      onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel={`Close ${title}`}
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.sheet,
            {
              maxHeight: sheetMaxHeight,
              paddingBottom: Math.max(insets.bottom, Spacing.three) + 4,
            },
          ]}>
          <View style={styles.handle} />

          <View style={styles.sheetHeader}>
            <View style={styles.sheetHeadingWrap}>
              <Text style={styles.sheetTitle} accessibilityRole="header" numberOfLines={1}>
                {title}
              </Text>
              {subtitle ? (
                <Text style={styles.sheetSubtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              ) : null}
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Close ${title} sheet`}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <X size={16} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
          </View>

          {children}
          {footer}
        </View>
      </View>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Beds Selector                                */
/* -------------------------------------------------------------------------- */

export function BedsSelectionSheet({
  visible,
  selectedBeds,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selectedBeds: number | null;
  onSelect: (count: number) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheetShell
      visible={visible}
      title="No. of Beds"
      onClose={onClose}
      maxHeightRatio={0.68}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {BED_OPTIONS.map((count, index) => {
          const selected = selectedBeds === count;
          const isLast = index === BED_OPTIONS.length - 1;
          return (
            <Pressable
              key={count}
              onPress={() => {
                onSelect(count);
                onClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              style={({ pressed }) => [
                styles.optionRow,
                !isLast && styles.optionDivider,
                selected && styles.optionRowSelected,
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                {formatBedsLabel(count)}
              </Text>
              <RadioDot selected={selected} />
            </Pressable>
          );
        })}
      </ScrollView>
    </BottomSheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Floor Selector                               */
/* -------------------------------------------------------------------------- */

export function FloorSelectionSheet({
  visible,
  selectedFloor,
  configuredCustomFloor,
  onSelect,
  onRequestOtherFloor,
  onClose,
}: {
  visible: boolean;
  selectedFloor: string;
  configuredCustomFloor: string | null;
  onSelect: (floor: string) => void;
  onRequestOtherFloor: () => void;
  onClose: () => void;
}) {
  const { scheduleHandoff, cancelHandoff, flushHandoff } = useDelayedModalHandoff(
    visible,
    onRequestOtherFloor
  );

  const handleClose = useCallback(() => {
    cancelHandoff();
    onClose();
  }, [cancelHandoff, onClose]);

  const handlePressOtherFloor = useCallback(() => {
    if (configuredCustomFloor) {
      return;
    }
    scheduleHandoff();
    onClose();
  }, [configuredCustomFloor, scheduleHandoff, onClose]);

  return (
    <BottomSheetShell
      visible={visible}
      title="Select Floor"
      onClose={handleClose}
      onDismiss={flushHandoff}
      maxHeightRatio={0.76}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {BUILT_IN_FLOORS.map((floor) => {
          const selected = selectedFloor === floor;
          return (
            <Pressable
              key={floor}
              onPress={() => {
                onSelect(floor);
                handleClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              style={({ pressed }) => [
                styles.optionRow,
                styles.optionDivider,
                selected && styles.optionRowSelected,
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                {floor}
              </Text>
              <RadioDot selected={selected} />
            </Pressable>
          );
        })}

        {configuredCustomFloor ? (
          <Pressable
            onPress={() => {
              onSelect(configuredCustomFloor);
              handleClose();
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: selectedFloor === configuredCustomFloor }}
            style={({ pressed }) => [
              styles.optionRow,
              styles.optionDivider,
              selectedFloor === configuredCustomFloor && styles.optionRowSelected,
              pressed && styles.pressed,
            ]}>
            <View style={styles.customFloorRowText}>
              <Text
                style={[
                  styles.optionLabel,
                  selectedFloor === configuredCustomFloor && styles.optionLabelSelected,
                ]}>
                {configuredCustomFloor}
              </Text>
              <Text style={styles.customTag}>Custom</Text>
            </View>
            <RadioDot selected={selectedFloor === configuredCustomFloor} />
          </Pressable>
        ) : null}

        <Pressable
          onPress={handlePressOtherFloor}
          disabled={Boolean(configuredCustomFloor)}
          accessibilityRole="button"
          accessibilityState={{ disabled: Boolean(configuredCustomFloor) }}
          accessibilityLabel={
            configuredCustomFloor
              ? `${OTHER_FLOOR_LABEL}. Already configured as ${configuredCustomFloor} for this property.`
              : OTHER_FLOOR_LABEL
          }
          style={({ pressed }) => [
            styles.otherFloorRow,
            Boolean(configuredCustomFloor) && styles.otherFloorRowDisabled,
            pressed && !configuredCustomFloor && styles.pressed,
          ]}>
          <View style={styles.otherFloorLeft}>
            <Text
              style={[
                styles.otherFloorLabel,
                Boolean(configuredCustomFloor) && styles.otherFloorLabelDisabled,
              ]}>
              {OTHER_FLOOR_LABEL}
            </Text>
            <Text style={styles.otherFloorHint}>
              {configuredCustomFloor
                ? `Configured as ${configuredCustomFloor} (1 custom floor per property).`
                : 'Enter a custom floor number (0–200).'}
            </Text>
          </View>
          {!configuredCustomFloor ? (
            <Plus size={18} color={Colors.light.primary} strokeWidth={2.2} />
          ) : null}
        </Pressable>
      </ScrollView>
    </BottomSheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                             Custom Floor Modal                             */
/* -------------------------------------------------------------------------- */

export function CustomFloorModal({
  visible,
  configuredCustomFloor,
  onCancel,
  onSetFloor,
}: {
  visible: boolean;
  configuredCustomFloor: string | null;
  onCancel: () => void;
  onSetFloor: (rawFloor: string) => { ok: true; value: string } | { ok: false; error: string };
}) {
  if (!visible) {
    return null;
  }

  return (
    <CustomFloorModalBody
      configuredCustomFloor={configuredCustomFloor}
      onCancel={onCancel}
      onSetFloor={onSetFloor}
    />
  );
}

function CustomFloorModalBody({
  configuredCustomFloor,
  onCancel,
  onSetFloor,
}: {
  configuredCustomFloor: string | null;
  onCancel: () => void;
  onSetFloor: (rawFloor: string) => { ok: true; value: string } | { ok: false; error: string };
}) {
  const [floorText, setFloorText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    const check = validateCustomFloorInput(floorText);
    if (!check.valid) {
      setError(check.error);
      return;
    }
    const result = onSetFloor(floorText);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onCancel();
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.centeredBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onCancel}
          accessibilityLabel="Cancel custom floor"
        />

        <View style={styles.dialogCard} accessibilityViewIsModal>
          <Text style={styles.dialogTitle} accessibilityRole="header">
            Other Floor
          </Text>
          <Text style={styles.dialogSubtitle}>
            {configuredCustomFloor
              ? `Custom floor is already set to ${configuredCustomFloor} for this property.`
              : 'Enter a whole floor number from 0 to 200. Only one custom floor can be configured per property.'}
          </Text>

          <TextInput
            value={floorText}
            onChangeText={(text) => {
              setFloorText(text.replace(/[^0-9]/g, '').slice(0, 3));
              if (error) setError(null);
            }}
            placeholder="0–200"
            placeholderTextColor={Colors.light.textSecondary}
            keyboardType="number-pad"
            maxLength={3}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
            accessibilityLabel="Custom floor number"
            style={[styles.dialogInput, Boolean(error) && styles.dialogInputError]}
          />

          {error ? (
            <View style={styles.inlineErrorRow} accessibilityRole="alert">
              <AlertCircle size={13.5} color={Colors.light.expense} strokeWidth={2.2} />
              <Text style={styles.inlineErrorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.dialogActions}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dialogSecondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.dialogSecondaryText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={handleSubmit}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dialogPrimaryBtn, pressed && styles.pressed]}>
              <Text style={styles.dialogPrimaryText}>Set Floor</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                             Amenities Selector                             */
/* -------------------------------------------------------------------------- */

export function AmenitiesSelectionSheet({
  visible,
  selectedAmenities,
  customAmenities,
  onChangeSelected,
  onRequestAddCustomAmenity,
  onClose,
}: {
  visible: boolean;
  selectedAmenities: readonly string[];
  customAmenities: readonly string[];
  onChangeSelected: (next: string[]) => void;
  onRequestAddCustomAmenity: () => void;
  onClose: () => void;
}) {
  const [searchQuery, setSearchQuery] = useState('');

  const { scheduleHandoff, cancelHandoff, flushHandoff } = useDelayedModalHandoff(
    visible,
    onRequestAddCustomAmenity
  );

  const allAmenities = useMemo(
    () => deduplicateAmenities([...BUILT_IN_AMENITIES, ...customAmenities, ...selectedAmenities]),
    [customAmenities, selectedAmenities]
  );

  const customLowerSet = useMemo(
    () => new Set(customAmenities.map((item) => item.toLowerCase())),
    [customAmenities]
  );

  const builtInLowerSet = useMemo(
    () => new Set(BUILT_IN_AMENITIES.map((item) => item.toLowerCase())),
    []
  );

  const filteredAmenities = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return allAmenities;
    }
    return allAmenities.filter((item) => item.toLowerCase().includes(query));
  }, [allAmenities, searchQuery]);

  const selectedLowerSet = useMemo(
    () => new Set(selectedAmenities.map((item) => item.toLowerCase())),
    [selectedAmenities]
  );

  const toggleAmenity = useCallback(
    (name: string) => {
      const lower = name.toLowerCase();
      if (selectedLowerSet.has(lower)) {
        onChangeSelected(selectedAmenities.filter((item) => item.toLowerCase() !== lower));
      } else {
        onChangeSelected([...selectedAmenities, name]);
      }
    },
    [onChangeSelected, selectedAmenities, selectedLowerSet]
  );

  const handleClose = useCallback(() => {
    setSearchQuery('');
    cancelHandoff();
    onClose();
  }, [cancelHandoff, onClose]);

  const handlePressAddYourOwn = useCallback(() => {
    setSearchQuery('');
    scheduleHandoff();
    onClose();
  }, [scheduleHandoff, onClose]);

  const limitReached = customAmenities.length >= MAX_CUSTOM_AMENITIES_PER_PROPERTY;

  return (
    <BottomSheetShell
      visible={visible}
      title="Amenities"
      subtitle={
        selectedAmenities.length > 0
          ? `${selectedAmenities.length} selected`
          : 'Select all that apply'
      }
      onClose={handleClose}
      onDismiss={flushHandoff}
      maxHeightRatio={0.82}
      footer={
        <View style={styles.amenitiesFooter}>
          <Pressable
            onPress={handlePressAddYourOwn}
            accessibilityRole="button"
            accessibilityLabel="Add Your Own amenity"
            style={({ pressed }) => [styles.addOwnRow, pressed && styles.pressed]}>
            <Plus size={17} color={Colors.light.primary} strokeWidth={2.3} />
            <Text style={styles.addOwnText}>Add Your Own</Text>
            <Text style={styles.addOwnCount}>
              {customAmenities.length}/{MAX_CUSTOM_AMENITIES_PER_PROPERTY}
            </Text>
          </Pressable>
          {limitReached ? (
            <Text style={styles.limitNote}>
              Maximum of {MAX_CUSTOM_AMENITIES_PER_PROPERTY} custom amenities reached for this
              property.
            </Text>
          ) : null}
          <Pressable
            onPress={handleClose}
            accessibilityRole="button"
            style={({ pressed }) => [styles.doneButton, pressed && styles.pressed]}>
            <Text style={styles.doneButtonText}>Done</Text>
          </Pressable>
        </View>
      }>
      <View style={styles.searchWrap}>
        <Search size={16} color={Colors.light.textSecondary} strokeWidth={2} />
        <TextInput
          value={searchQuery}
          onChangeText={setSearchQuery}
          placeholder="Search amenities..."
          placeholderTextColor={Colors.light.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel="Search amenities"
          style={styles.searchInput}
        />
        {searchQuery.length > 0 ? (
          <Pressable
            onPress={() => setSearchQuery('')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear amenity search">
            <X size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {filteredAmenities.length > 0 ? (
          filteredAmenities.map((item, index) => {
            const lower = item.toLowerCase();
            const selected = selectedLowerSet.has(lower);
            const isCustom = customLowerSet.has(lower) || !builtInLowerSet.has(lower);
            const isLast = index === filteredAmenities.length - 1;
            return (
              <Pressable
                key={lower}
                onPress={() => toggleAmenity(item)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                style={({ pressed }) => [
                  styles.optionRow,
                  !isLast && styles.optionDivider,
                  selected && styles.optionRowSelected,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.customFloorRowText}>
                  <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                    {item}
                  </Text>
                  {isCustom ? <Text style={styles.customTag}>Custom</Text> : null}
                </View>
                <CheckboxBox selected={selected} />
              </Pressable>
            );
          })
        ) : (
          <View style={styles.emptySearchState}>
            <Text style={styles.emptySearchText}>No amenities match &ldquo;{searchQuery.trim()}&rdquo;.</Text>
          </View>
        )}
      </ScrollView>
    </BottomSheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                            Custom Amenity Modal                            */
/* -------------------------------------------------------------------------- */

export function CustomAmenityModal({
  visible,
  onCancel,
  onAddAmenity,
}: {
  visible: boolean;
  onCancel: () => void;
  onAddAmenity: (rawName: string) => { ok: true; value: string } | { ok: false; error: string };
}) {
  if (!visible) {
    return null;
  }

  return <CustomAmenityModalBody onCancel={onCancel} onAddAmenity={onAddAmenity} />;
}

function CustomAmenityModalBody({
  onCancel,
  onAddAmenity,
}: {
  onCancel: () => void;
  onAddAmenity: (rawName: string) => { ok: true; value: string } | { ok: false; error: string };
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    const result = onAddAmenity(name);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onCancel();
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}>
      <KeyboardAvoidingView
        style={styles.centeredBackdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onCancel}
          accessibilityLabel="Cancel add amenity"
        />

        <View style={styles.dialogCard} accessibilityViewIsModal>
          <View style={styles.dialogTitleRow}>
            <Text style={styles.dialogTitle} accessibilityRole="header">
              Add Amenity
            </Text>
            <Text style={styles.charCounter}>
              {name.length}/{MAX_CUSTOM_AMENITY_LENGTH}
            </Text>
          </View>

          <TextInput
            value={name}
            onChangeText={(text) => {
              setName(text.slice(0, MAX_CUSTOM_AMENITY_LENGTH));
              if (error) setError(null);
            }}
            placeholder="e.g. Balcony"
            placeholderTextColor={Colors.light.textSecondary}
            maxLength={MAX_CUSTOM_AMENITY_LENGTH}
            autoFocus
            returnKeyType="done"
            onSubmitEditing={handleSubmit}
            accessibilityLabel="Amenity name"
            style={[styles.dialogInput, Boolean(error) && styles.dialogInputError]}
          />

          {error ? (
            <View style={styles.inlineErrorRow} accessibilityRole="alert">
              <AlertCircle size={13.5} color={Colors.light.expense} strokeWidth={2.2} />
              <Text style={styles.inlineErrorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.dialogActions}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dialogSecondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.dialogSecondaryText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={handleSubmit}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dialogPrimaryBtn, pressed && styles.pressed]}>
              <Text style={styles.dialogPrimaryText}>Add</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                             Photo Source Sheet                             */
/* -------------------------------------------------------------------------- */

export function PhotoSourceSheet({
  visible,
  remainingCount,
  onPickGallery,
  onTakePhoto,
  onClose,
}: {
  visible: boolean;
  remainingCount: number;
  onPickGallery: () => void;
  onTakePhoto: () => void;
  onClose: () => void;
}) {
  const pendingActionRef = useRef<'gallery' | 'camera' | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushAction = useCallback(() => {
    const action = pendingActionRef.current;
    if (!action) return;
    pendingActionRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (action === 'gallery') {
      onPickGallery();
    } else {
      onTakePhoto();
    }
  }, [onPickGallery, onTakePhoto]);

  useEffect(() => {
    if (visible) {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    if (pendingActionRef.current) {
      const delay = Platform.OS === 'ios' ? 400 : SHEET_HANDOFF_DELAY_MS;
      timerRef.current = setTimeout(flushAction, delay);
    }
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [visible, flushAction]);

  const handleClose = useCallback(() => {
    pendingActionRef.current = null;
    onClose();
  }, [onClose]);

  const trigger = useCallback(
    (action: 'gallery' | 'camera') => {
      pendingActionRef.current = action;
      onClose();
    },
    [onClose]
  );

  return (
    <BottomSheetShell
      visible={visible}
      title="Add Photo"
      subtitle={`${remainingCount} ${remainingCount === 1 ? 'slot' : 'slots'} remaining · Crop one photo at a time`}
      onClose={handleClose}
      onDismiss={flushAction}
      maxHeightRatio={0.48}>
      <View style={styles.photoSourceList}>
        <Pressable
          onPress={() => trigger('gallery')}
          accessibilityRole="button"
          accessibilityLabel="Choose from Gallery"
          style={({ pressed }) => [styles.photoSourceRow, pressed && styles.pressed]}>
          <View style={styles.photoSourceIconWrap}>
            <ImagePlus size={20} color={Colors.light.primary} strokeWidth={2} />
          </View>
          <View style={styles.photoSourceText}>
            <Text style={styles.photoSourceTitle}>Choose from Gallery</Text>
            <Text style={styles.photoSourceSubtitle}>Pick a photo and crop it before adding</Text>
          </View>
        </Pressable>

        <Pressable
          onPress={() => trigger('camera')}
          accessibilityRole="button"
          accessibilityLabel="Take Photo"
          style={({ pressed }) => [styles.photoSourceRow, pressed && styles.pressed]}>
          <View style={styles.photoSourceIconWrap}>
            <Camera size={20} color={Colors.light.primary} strokeWidth={2} />
          </View>
          <View style={styles.photoSourceText}>
            <Text style={styles.photoSourceTitle}>Take Photo</Text>
            <Text style={styles.photoSourceSubtitle}>Capture with camera and crop before adding</Text>
          </View>
        </Pressable>
      </View>
    </BottomSheetShell>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: SHEET_THEME.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    backgroundColor: SHEET_THEME.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  handle: {
    alignSelf: 'center',
    width: 52,
    height: 4,
    borderRadius: 2,
    backgroundColor: SHEET_THEME.handle,
    opacity: 0.35,
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: SHEET_THEME.divider,
  },
  sheetHeadingWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sheetTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  sheetSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  listScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  listContent: {
    paddingVertical: Spacing.one,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    minHeight: 50,
    paddingHorizontal: Spacing.two,
    paddingVertical: 12,
    borderRadius: 10,
  },
  optionDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  optionRowSelected: {
    backgroundColor: SHEET_THEME.softBg,
  },
  optionLabel: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '400',
    color: Colors.light.text,
  },
  optionLabelSelected: {
    fontWeight: '600',
    color: Colors.light.primary,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.6,
    borderColor: SHEET_THEME.radioIdle,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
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
  checkboxOuter: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.6,
    borderColor: SHEET_THEME.radioIdle,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxOuterSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  customFloorRowText: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customTag: {
    fontSize: 11.5,
    lineHeight: 15.5,
    fontWeight: '600',
    color: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  otherFloorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    marginTop: Spacing.two,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
  },
  otherFloorRowDisabled: {
    backgroundColor: Colors.light.backgroundElement,
  },
  otherFloorLeft: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  otherFloorLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  otherFloorLabelDisabled: {
    color: Colors.light.textSecondary,
  },
  otherFloorHint: {
    fontSize: 12,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.two,
    marginBottom: Spacing.one,
    paddingHorizontal: 12,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.background,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.text,
    paddingVertical: 8,
  },
  emptySearchState: {
    paddingVertical: Spacing.four,
    alignItems: 'center',
  },
  emptySearchText: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  amenitiesFooter: {
    paddingTop: Spacing.two,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    gap: Spacing.two,
  },
  addOwnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 46,
    paddingHorizontal: Spacing.three,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
  },
  addOwnText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  addOwnCount: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  limitNote: {
    fontSize: 12,
    lineHeight: 17,
    color: Colors.light.due,
  },
  doneButton: {
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  centeredBackdrop: {
    flex: 1,
    backgroundColor: SHEET_THEME.scrim,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  dialogCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  dialogTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  dialogTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  charCounter: {
    fontSize: 12,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  dialogSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
  },
  dialogInput: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
  },
  dialogInputError: {
    borderColor: Colors.light.expense,
  },
  inlineErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: -6,
  },
  inlineErrorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  dialogActions: {
    flexDirection: 'row',
    gap: Spacing.two + 2,
    marginTop: 2,
  },
  dialogSecondaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogSecondaryText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  dialogPrimaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogPrimaryText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  photoSourceList: {
    paddingVertical: Spacing.two,
    gap: Spacing.two,
  },
  photoSourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    paddingHorizontal: Spacing.two,
    paddingVertical: 14,
    borderRadius: 14,
    backgroundColor: Colors.light.background,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
  },
  photoSourceIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoSourceText: {
    flex: 1,
    gap: 2,
  },
  photoSourceTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  photoSourceSubtitle: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
  },
  pressed: {
    opacity: 0.72,
  },
});
