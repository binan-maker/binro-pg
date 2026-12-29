import {
  AlertCircle,
  BedSingle,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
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
  OTHER_CITY_LABEL,
  searchCitiesForState,
  searchIndianStates,
  type LocationState,
} from '@/lib/locations';
import {
  BILLING_CYCLE_DAY_OPTIONS,
  MAX_CUSTOM_DURATION_VALUE,
  TENANT_DURATION_UNITS,
  createCustomDuration,
  getBillingCyclePreview,
  type SelectableRoomOption,
} from '@/lib/tenant-form';
import type {
  MockProperty,
  RentBillingCycleType,
  TenantDuration,
  TenantDurationUnit,
} from '@/types/home';
import { getTodayDateString, isValidDateString } from '@/utils/finance';

const SHEET_HANDOFF_DELAY_MS = 220;

const PROPERTY_SHEET_COLORS = {
  scrim: Colors.light.scrim,
  background: Colors.light.surface,
  handle: Colors.light.primaryLight,
  title: Colors.light.text,
  closeStroke: Colors.light.text,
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

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'] as const;
const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

function useDelayedModalHandoff(
  visible: boolean,
  onAfterClose: () => void
) {
  const pendingRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const flushHandoff = useCallback(() => {
    if (!pendingRef.current) return;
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

function BottomSheetShell({
  visible,
  title,
  subtitle,
  onClose,
  onDismiss,
  maxHeightRatio = 0.72,
  children,
  footer,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  onDismiss?: () => void;
  maxHeightRatio?: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = Math.max(320, Math.round(height * maxHeightRatio));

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
/*                       Generic Single-Select Sheet                          */
/* -------------------------------------------------------------------------- */

export type SimpleOption = {
  value: string;
  label: string;
  subtitle?: string;
};

export function TenantOptionSheet({
  visible,
  title,
  subtitle,
  options,
  selectedValue,
  onSelect,
  onClose,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  options: readonly SimpleOption[];
  selectedValue: string;
  onSelect: (value: string) => void;
  onClose: () => void;
}) {
  return (
    <BottomSheetShell
      visible={visible}
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      maxHeightRatio={0.62}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {options.map((option, index) => {
          const selected = option.value === selectedValue;
          const isLast = index === options.length - 1;
          return (
            <Pressable
              key={option.value}
              onPress={() => {
                onSelect(option.value);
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
              <View style={styles.optionTextWrap}>
                <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                  {option.label}
                </Text>
                {option.subtitle ? (
                  <Text style={styles.optionSubtitle}>{option.subtitle}</Text>
                ) : null}
              </View>
              <RadioDot selected={selected} />
            </Pressable>
          );
        })}
      </ScrollView>
    </BottomSheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                      State & City Sheets (India LGD)                       */
/* -------------------------------------------------------------------------- */

export function TenantStateSheet({
  visible,
  selectedStateCode,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selectedStateCode: string;
  onSelect: (state: LocationState) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const results = useMemo(() => searchIndianStates(query), [query]);

  const handleClose = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  return (
    <BottomSheetShell
      visible={visible}
      title="Select State"
      subtitle="India"
      onClose={handleClose}
      maxHeightRatio={0.8}>
      <View style={styles.searchWrap}>
        <Search size={16} color={Colors.light.textSecondary} strokeWidth={2} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search state or union territory..."
          placeholderTextColor={Colors.light.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          style={styles.searchInput}
        />
        {query.length > 0 ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <X size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {results.length > 0 ? (
          results.map((state, index) => {
            const selected = state.code === selectedStateCode;
            const isLast = index === results.length - 1;
            return (
              <Pressable
                key={state.code}
                onPress={() => {
                  onSelect(state);
                  handleClose();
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
                  {state.name}
                </Text>
                <RadioDot selected={selected} />
              </Pressable>
            );
          })
        ) : (
          <Text style={styles.emptySearchText}>
            No states match &ldquo;{query.trim()}&rdquo;.
          </Text>
        )}
      </ScrollView>
    </BottomSheetShell>
  );
}

export function TenantCitySheet({
  visible,
  stateCode,
  stateName,
  selectedCity,
  isCustomCity,
  onSelectCity,
  onSelectOther,
  onClose,
}: {
  visible: boolean;
  stateCode: string;
  stateName: string;
  selectedCity: string;
  isCustomCity: boolean;
  onSelectCity: (city: string) => void;
  onSelectOther: () => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const results = useMemo(
    () => (stateCode ? searchCitiesForState(stateCode, query) : []),
    [stateCode, query]
  );

  const handleClose = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  return (
    <BottomSheetShell
      visible={visible}
      title="Select City"
      subtitle={stateName || 'Choose a state first'}
      onClose={handleClose}
      maxHeightRatio={0.8}>
      <View style={styles.searchWrap}>
        <Search size={16} color={Colors.light.textSecondary} strokeWidth={2} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search city or town..."
          placeholderTextColor={Colors.light.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          style={styles.searchInput}
        />
        {query.length > 0 ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <X size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {results.map((city) => {
          const selected = !isCustomCity && selectedCity === city;
          return (
            <Pressable
              key={city}
              onPress={() => {
                onSelectCity(city);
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
                {city}
              </Text>
              <RadioDot selected={selected} />
            </Pressable>
          );
        })}

        <Pressable
          onPress={() => {
            onSelectOther();
            handleClose();
          }}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.otherActionRow,
            pressed && styles.pressed,
          ]}>
          <View style={styles.optionTextWrap}>
            <Text style={styles.otherActionTitle}>{OTHER_CITY_LABEL}</Text>
            <Text style={styles.otherActionSubtitle}>Type a city or town manually</Text>
          </View>
          <Plus size={18} color={Colors.light.primary} strokeWidth={2.2} />
        </Pressable>
      </ScrollView>
    </BottomSheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                   Property Sheet (Single Property Only)                    */
/* -------------------------------------------------------------------------- */

export function TenantPropertySelectionSheet({
  visible,
  properties,
  selectedPropertyId,
  onSelect,
  onAddNewProperty,
  onClose,
}: {
  visible: boolean;
  properties: readonly MockProperty[];
  selectedPropertyId: string;
  onSelect: (propertyId: string) => void;
  onAddNewProperty: () => void;
  onClose: () => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = Math.max(320, Math.round(height * 0.72));
  const { scheduleHandoff, cancelHandoff, flushHandoff } = useDelayedModalHandoff(
    visible,
    onAddNewProperty
  );

  const handleClose = useCallback(() => {
    cancelHandoff();
    onClose();
  }, [cancelHandoff, onClose]);

  const handlePressAddNew = useCallback(() => {
    scheduleHandoff();
    onClose();
  }, [scheduleHandoff, onClose]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onDismiss={flushHandoff}
      onRequestClose={handleClose}>
      <View style={styles.propBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleClose}
          accessibilityLabel="Close property selector"
        />

        <View
          accessibilityViewIsModal
          style={[
            styles.propSheet,
            {
              maxHeight: sheetMaxHeight,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            },
          ]}>
          <View style={styles.propHandle} />

          <View style={styles.propHeader}>
            <Text style={styles.propHeading} accessibilityRole="header">
              Select property
            </Text>
            <Pressable
              onPress={handleClose}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Close Select property sheet"
              style={({ pressed }) => [styles.propCloseBtn, pressed && styles.pressed]}>
              <X size={15} color={PROPERTY_SHEET_COLORS.closeStroke} strokeWidth={2.2} />
            </Pressable>
          </View>

          {properties.length > 0 ? (
            <ScrollView
              showsVerticalScrollIndicator={false}
              style={styles.listScroll}
              contentContainerStyle={styles.propListContent}>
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
                    style={({ pressed }) => [styles.propRow, pressed && styles.pressed]}>
                    <View style={styles.propIconWrap}>
                      <Building2
                        size={19}
                        color={PROPERTY_SHEET_COLORS.propertyIconStroke}
                        strokeWidth={1.5}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[styles.propTitle, selected && styles.propTitleSelected]}>
                      {property.name}
                    </Text>
                    <View
                      style={[
                        styles.propRadioOuter,
                        selected && styles.propRadioOuterSelected,
                      ]}>
                      {selected ? <View style={styles.propRadioInner} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.propEmpty}>
              <View style={styles.propEmptyIcon}>
                <Building2
                  size={24}
                  color={PROPERTY_SHEET_COLORS.propertyIconStroke}
                  strokeWidth={1.6}
                />
              </View>
              <Text style={styles.propEmptyTitle}>No properties yet</Text>
              <Text style={styles.propEmptySubtitle}>
                Add a property first before assigning a tenant.
              </Text>
            </View>
          )}

          <Pressable
            onPress={handlePressAddNew}
            accessibilityRole="button"
            accessibilityLabel="Add New Property"
            style={({ pressed }) => [styles.propAddBtn, pressed && styles.pressed]}>
            <CirclePlus size={19} color={PROPERTY_SHEET_COLORS.addButtonText} strokeWidth={1.7} />
            <Text style={styles.propAddBtnText}>Add New Property</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                    Searchable Available Room Sheet                         */
/* -------------------------------------------------------------------------- */

export function TenantRoomSelectionSheet({
  visible,
  propertyName,
  roomOptions,
  selectedRoomId,
  onSelect,
  onClose,
}: {
  visible: boolean;
  propertyName: string;
  roomOptions: readonly SelectableRoomOption[];
  selectedRoomId: string;
  onSelect: (option: SelectableRoomOption) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return roomOptions;
    return roomOptions.filter((item) => {
      const hay = `${item.room.roomNumber} ${item.room.floor}`.toLowerCase();
      return hay.includes(q);
    });
  }, [query, roomOptions]);

  const handleClose = useCallback(() => {
    setQuery('');
    onClose();
  }, [onClose]);

  return (
    <BottomSheetShell
      visible={visible}
      title="Select Room"
      subtitle={propertyName ? `Available rooms in ${propertyName}` : 'Rooms with free beds'}
      onClose={handleClose}
      maxHeightRatio={0.78}>
      <View style={styles.searchWrap}>
        <Search size={16} color={Colors.light.textSecondary} strokeWidth={2} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search room number or floor..."
          placeholderTextColor={Colors.light.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          style={styles.searchInput}
        />
        {query.length > 0 ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8}>
            <X size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {roomOptions.length === 0 ? (
          <View style={styles.emptyBlock}>
            <BedSingle size={26} color={Colors.light.textSecondary} strokeWidth={1.7} />
            <Text style={styles.emptyBlockTitle}>No available rooms</Text>
            <Text style={styles.emptyBlockText}>
              {propertyName
                ? `All rooms in ${propertyName} are currently full or no rooms have been added yet.`
                : 'Select a property first to see available rooms.'}
            </Text>
          </View>
        ) : filtered.length === 0 ? (
          <Text style={styles.emptySearchText}>
            No available rooms match &ldquo;{query.trim()}&rdquo;.
          </Text>
        ) : (
          filtered.map((item, index) => {
            const selected = item.room.id === selectedRoomId;
            const isLast = index === filtered.length - 1;
            return (
              <Pressable
                key={item.room.id}
                onPress={() => {
                  onSelect(item);
                  handleClose();
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                style={({ pressed }) => [
                  styles.optionRow,
                  !isLast && styles.optionDivider,
                  selected && styles.optionRowSelected,
                  pressed && styles.pressed,
                ]}>
                <View style={styles.optionTextWrap}>
                  <Text style={[styles.optionLabel, selected && styles.optionLabelSelected]}>
                    Room {item.room.roomNumber}
                  </Text>
                  <Text style={styles.optionSubtitle}>
                    {item.room.floor} · {item.freeBeds} of {item.totalBeds}{' '}
                    {item.totalBeds === 1 ? 'bed' : 'beds'} free
                  </Text>
                </View>
                <RadioDot selected={selected} />
              </Pressable>
            );
          })
        )}
      </ScrollView>
    </BottomSheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                      Duration Picker & Custom Modal                        */
/* -------------------------------------------------------------------------- */

export function TenantDurationSheet({
  visible,
  title,
  presets,
  selected,
  allowClear = false,
  onSelect,
  onRequestCustom,
  onClose,
}: {
  visible: boolean;
  title: string;
  presets: readonly TenantDuration[];
  selected: TenantDuration | null;
  allowClear?: boolean;
  onSelect: (duration: TenantDuration | null) => void;
  onRequestCustom: () => void;
  onClose: () => void;
}) {
  const { scheduleHandoff, cancelHandoff, flushHandoff } = useDelayedModalHandoff(
    visible,
    onRequestCustom
  );

  const handleClose = useCallback(() => {
    cancelHandoff();
    onClose();
  }, [cancelHandoff, onClose]);

  const handlePressOther = useCallback(() => {
    scheduleHandoff();
    onClose();
  }, [scheduleHandoff, onClose]);

  return (
    <BottomSheetShell
      visible={visible}
      title={title}
      onClose={handleClose}
      onDismiss={flushHandoff}
      maxHeightRatio={0.72}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}>
        {allowClear ? (
          <Pressable
            onPress={() => {
              onSelect(null);
              handleClose();
            }}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected === null }}
            style={({ pressed }) => [
              styles.optionRow,
              styles.optionDivider,
              selected === null && styles.optionRowSelected,
              pressed && styles.pressed,
            ]}>
            <Text style={[styles.optionLabel, selected === null && styles.optionLabelSelected]}>
              None (Optional)
            </Text>
            <RadioDot selected={selected === null} />
          </Pressable>
        ) : null}

        {presets.map((preset) => {
          const isMatch =
            selected !== null &&
            !selected.isCustom &&
            selected.value === preset.value &&
            selected.unit === preset.unit;
          return (
            <Pressable
              key={`${preset.value}-${preset.unit}`}
              onPress={() => {
                onSelect(preset);
                handleClose();
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: isMatch }}
              style={({ pressed }) => [
                styles.optionRow,
                styles.optionDivider,
                isMatch && styles.optionRowSelected,
                pressed && styles.pressed,
              ]}>
              <Text style={[styles.optionLabel, isMatch && styles.optionLabelSelected]}>
                {preset.label}
              </Text>
              <RadioDot selected={isMatch} />
            </Pressable>
          );
        })}

        {selected?.isCustom ? (
          <Pressable
            onPress={handleClose}
            accessibilityRole="radio"
            accessibilityState={{ checked: true }}
            style={({ pressed }) => [
              styles.optionRow,
              styles.optionDivider,
              styles.optionRowSelected,
              pressed && styles.pressed,
            ]}>
            <View style={styles.customRowWrap}>
              <Text style={[styles.optionLabel, styles.optionLabelSelected]}>
                {selected.label}
              </Text>
              <Text style={styles.customTag}>Custom</Text>
            </View>
            <RadioDot selected />
          </Pressable>
        ) : null}

        <Pressable
          onPress={handlePressOther}
          accessibilityRole="button"
          style={({ pressed }) => [styles.otherActionRow, pressed && styles.pressed]}>
          <View style={styles.optionTextWrap}>
            <Text style={styles.otherActionTitle}>Other</Text>
            <Text style={styles.otherActionSubtitle}>Enter a custom whole number duration</Text>
          </View>
          <Plus size={18} color={Colors.light.primary} strokeWidth={2.2} />
        </Pressable>
      </ScrollView>
    </BottomSheetShell>
  );
}

export function CustomDurationModal({
  visible,
  title,
  allowZero = false,
  initialUnit = 'months',
  onCancel,
  onSave,
}: {
  visible: boolean;
  title: string;
  allowZero?: boolean;
  initialUnit?: TenantDurationUnit;
  onCancel: () => void;
  onSave: (duration: TenantDuration) => void;
}) {
  if (!visible) return null;
  return (
    <CustomDurationModalBody
      title={title}
      allowZero={allowZero}
      initialUnit={initialUnit}
      onCancel={onCancel}
      onSave={onSave}
    />
  );
}

function CustomDurationModalBody({
  title,
  allowZero,
  initialUnit,
  onCancel,
  onSave,
}: {
  title: string;
  allowZero: boolean;
  initialUnit: TenantDurationUnit;
  onCancel: () => void;
  onSave: (duration: TenantDuration) => void;
}) {
  const [rawValue, setRawValue] = useState('');
  const [unit, setUnit] = useState<TenantDurationUnit>(initialUnit);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = () => {
    const result = createCustomDuration(rawValue, unit, allowZero);
    if (!result.valid) {
      setError(result.error);
      return;
    }
    onSave(result.duration);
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
          accessibilityLabel="Cancel custom duration"
        />
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <Text style={styles.dialogTitle} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.dialogSubtitle}>
            Enter a whole number ({allowZero ? '0' : '1'}–{MAX_CUSTOM_DURATION_VALUE}) and choose a unit.
          </Text>

          <TextInput
            value={rawValue}
            onChangeText={(text) => {
              setRawValue(text.replace(/[^0-9]/g, '').slice(0, 3));
              if (error) setError(null);
            }}
            placeholder={allowZero ? 'e.g. 0 or 4' : 'e.g. 4'}
            placeholderTextColor={Colors.light.textSecondary}
            keyboardType="number-pad"
            maxLength={3}
            autoFocus
            style={[styles.dialogInput, Boolean(error) && styles.dialogInputError]}
          />

          <View style={styles.unitRow}>
            {TENANT_DURATION_UNITS.map((item) => {
              const selected = unit === item.value;
              return (
                <Pressable
                  key={item.value}
                  onPress={() => setUnit(item.value)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  style={({ pressed }) => [
                    styles.unitChip,
                    selected && styles.unitChipSelected,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.unitChipText,
                      selected && styles.unitChipTextSelected,
                    ]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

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
              <Text style={styles.dialogPrimaryText}>Set Duration</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                     Joining Date Picker (No Future Dates)                  */
/* -------------------------------------------------------------------------- */

export function TenantDatePickerModal({
  visible,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: string;
  onSelect: (dateString: string) => void;
  onClose: () => void;
}) {
  if (!visible) return null;
  return (
    <TenantDatePickerModalBody value={value} onSelect={onSelect} onClose={onClose} />
  );
}

function TenantDatePickerModalBody({
  value,
  onSelect,
  onClose,
}: {
  value: string;
  onSelect: (dateString: string) => void;
  onClose: () => void;
}) {
  const today = getTodayDateString();
  const initialDate = useMemo(() => {
    if (isValidDateString(value)) {
      const [y, m] = value.split('-').map(Number);
      return { year: y, month: m - 1 };
    }
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [value]);

  const [viewYear, setViewYear] = useState(initialDate.year);
  const [viewMonth, setViewMonth] = useState(initialDate.month);

  const [todayYear, todayMonth] = today.split('-').map(Number);
  const isAtCurrentMonth = viewYear === todayYear && viewMonth === todayMonth - 1;

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: (number | null)[] = [];
    for (let i = 0; i < firstDay; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) cells.push(d);
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (isAtCurrentMonth) return;
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.centeredBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.calendarCard} accessibilityViewIsModal>
          <View style={styles.calendarHeader}>
            <View style={styles.calendarTitleRow}>
              <Calendar size={18} color={Colors.light.primary} strokeWidth={2} />
              <Text style={styles.dialogTitle}>Joining Date</Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
              <X size={16} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
          </View>

          <View style={styles.monthRow}>
            <Pressable
              onPress={handlePrevMonth}
              style={({ pressed }) => [styles.monthNavBtn, pressed && styles.pressed]}>
              <ChevronLeft size={18} color={Colors.light.text} strokeWidth={2} />
            </Pressable>
            <Text style={styles.monthTitle}>
              {MONTH_NAMES[viewMonth]} {viewYear}
            </Text>
            <Pressable
              onPress={handleNextMonth}
              disabled={isAtCurrentMonth}
              style={({ pressed }) => [
                styles.monthNavBtn,
                isAtCurrentMonth && styles.monthNavBtnDisabled,
                pressed && !isAtCurrentMonth && styles.pressed,
              ]}>
              <ChevronRight
                size={18}
                color={isAtCurrentMonth ? Colors.light.borderStrong : Colors.light.text}
                strokeWidth={2}
              />
            </Pressable>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((day) => (
              <Text key={day} style={styles.weekday}>
                {day}
              </Text>
            ))}
          </View>

          <View style={styles.daysGrid}>
            {calendarCells.map((day, index) => {
              if (day === null) {
                return <View key={`empty-${index}`} style={styles.dayCell} />;
              }
              const cellDate = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
              const isFuture = cellDate > today;
              const selected = value === cellDate;
              return (
                <Pressable
                  key={cellDate}
                  disabled={isFuture}
                  onPress={() => {
                    onSelect(cellDate);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled: isFuture }}
                  style={({ pressed }) => [
                    styles.dayCell,
                    selected && styles.dayCellSelected,
                    pressed && !isFuture && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.dayText,
                      isFuture && styles.dayTextDisabled,
                      selected && styles.dayTextSelected,
                    ]}>
                    {day}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={() => {
              onSelect(today);
              onClose();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.todayBtn, pressed && styles.pressed]}>
            <Text style={styles.todayBtnText}>Select Today</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                    Rent Billing Cycle (1-31 + Month End)                   */
/* -------------------------------------------------------------------------- */

export function BillingCycleSheet({
  visible,
  cycleType,
  cycleDay,
  joiningDate,
  onSelectDay,
  onSelectMonthEnd,
  onClose,
}: {
  visible: boolean;
  cycleType: RentBillingCycleType | '';
  cycleDay: number | null;
  joiningDate: string;
  onSelectDay: (day: number) => void;
  onSelectMonthEnd: () => void;
  onClose: () => void;
}) {
  const preview = getBillingCyclePreview(cycleType, cycleDay, joiningDate);

  return (
    <BottomSheetShell
      visible={visible}
      title="Rent Billing Cycle"
      subtitle="Choose a monthly billing day (1–31) or Month End"
      onClose={onClose}
      maxHeightRatio={0.82}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        style={styles.listScroll}
        contentContainerStyle={styles.billingContent}>
        <Pressable
          onPress={() => {
            onSelectMonthEnd();
            onClose();
          }}
          accessibilityRole="radio"
          accessibilityState={{ checked: cycleType === 'month_end' }}
          style={({ pressed }) => [
            styles.monthEndRow,
            cycleType === 'month_end' && styles.monthEndRowSelected,
            pressed && styles.pressed,
          ]}>
          <View style={styles.optionTextWrap}>
            <Text
              style={[
                styles.monthEndTitle,
                cycleType === 'month_end' && styles.optionLabelSelected,
              ]}>
              Month End
            </Text>
            <Text style={styles.optionSubtitle}>
              Always bills on the last day of each month (28/29 Feb, 30 or 31)
            </Text>
          </View>
          <RadioDot selected={cycleType === 'month_end'} />
        </Pressable>

        <Text style={styles.gridLabel}>Or select day of month (1–31)</Text>
        <View style={styles.daysNumberGrid}>
          {BILLING_CYCLE_DAY_OPTIONS.map((day) => {
            const selected = cycleType === 'day_of_month' && cycleDay === day;
            return (
              <Pressable
                key={day}
                onPress={() => {
                  onSelectDay(day);
                  onClose();
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                style={({ pressed }) => [
                  styles.dayNumberBtn,
                  selected && styles.dayNumberBtnSelected,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.dayNumberText,
                    selected && styles.dayNumberTextSelected,
                  ]}>
                  {day}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {preview ? (
          <View style={styles.previewBox}>
            <Text style={styles.previewBoxText}>{preview}</Text>
          </View>
        ) : null}
      </ScrollView>
    </BottomSheetShell>
  );
}

/* -------------------------------------------------------------------------- */
/*                     Confirm Delete Extra Due Modal                         */
/* -------------------------------------------------------------------------- */

export function ConfirmDeleteDueModal({
  visible,
  label,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  label: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onCancel}>
      <View style={styles.centeredBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <Text style={styles.dialogTitle} accessibilityRole="header">
            Remove Extra Due?
          </Text>
          <Text style={styles.dialogSubtitle}>
            Remove &ldquo;{label}&rdquo; from this tenant? Any entered details for this due will be cleared.
          </Text>
          <View style={styles.dialogActions}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dialogSecondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.dialogSecondaryText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              accessibilityRole="button"
              style={({ pressed }) => [styles.dialogDangerBtn, pressed && styles.pressed]}>
              <Text style={styles.dialogPrimaryText}>Remove</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    backgroundColor: Colors.light.surface,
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
    backgroundColor: Colors.light.primaryLight,
    opacity: 0.75,
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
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
    minHeight: 52,
    paddingHorizontal: Spacing.two,
    paddingVertical: 12,
    borderRadius: 10,
  },
  optionDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  optionRowSelected: {
    backgroundColor: Colors.light.primaryMuted,
  },
  optionTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  optionLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '400',
    color: Colors.light.text,
  },
  optionLabelSelected: {
    fontWeight: '600',
    color: Colors.light.primary,
  },
  optionSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.6,
    borderColor: Colors.light.borderStrong,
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
  emptySearchText: {
    paddingVertical: Spacing.four,
    fontSize: 13.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  emptyBlock: {
    alignItems: 'center',
    paddingVertical: Spacing.four,
    paddingHorizontal: Spacing.three,
    gap: 6,
  },
  emptyBlockTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptyBlockText: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  otherActionRow: {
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
  otherActionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  otherActionSubtitle: {
    fontSize: 12,
    color: Colors.light.textSecondary,
  },
  customRowWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customTag: {
    fontSize: 11.5,
    lineHeight: 15.5,
    fontWeight: '600',
    color: Colors.light.primary,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  // Property Sheet (matching Home PropertySelectionSheet style, without All Properties)
  propBackdrop: {
    flex: 1,
    backgroundColor: PROPERTY_SHEET_COLORS.scrim,
    justifyContent: 'flex-end',
  },
  propSheet: {
    width: '100%',
    backgroundColor: PROPERTY_SHEET_COLORS.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  propHandle: {
    alignSelf: 'center',
    width: 72,
    height: 4,
    borderRadius: 2,
    backgroundColor: PROPERTY_SHEET_COLORS.handle,
    marginBottom: 16,
  },
  propHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
  },
  propHeading: {
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '500',
    color: PROPERTY_SHEET_COLORS.title,
  },
  propCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: PROPERTY_SHEET_COLORS.closeStroke,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propListContent: {
    paddingTop: 6,
    paddingBottom: 14,
    gap: 8,
  },
  propRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 54,
    paddingVertical: 8,
  },
  propIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: PROPERTY_SHEET_COLORS.propertyIconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    lineHeight: 21,
    color: PROPERTY_SHEET_COLORS.rowText,
  },
  propTitleSelected: {
    fontWeight: '600',
    color: PROPERTY_SHEET_COLORS.rowTextSelected,
  },
  propRadioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: PROPERTY_SHEET_COLORS.radioUnselected,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propRadioOuterSelected: {
    borderWidth: 1.75,
    borderColor: PROPERTY_SHEET_COLORS.radioSelected,
  },
  propRadioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: PROPERTY_SHEET_COLORS.radioSelected,
  },
  propEmpty: {
    alignItems: 'center',
    paddingVertical: 28,
    gap: 6,
  },
  propEmptyIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: PROPERTY_SHEET_COLORS.propertyIconBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  propEmptyTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: PROPERTY_SHEET_COLORS.rowTextSelected,
  },
  propEmptySubtitle: {
    fontSize: 13.5,
    color: PROPERTY_SHEET_COLORS.emptyText,
    textAlign: 'center',
  },
  propAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    width: '100%',
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: PROPERTY_SHEET_COLORS.addButtonBg,
    borderWidth: 1,
    borderColor: PROPERTY_SHEET_COLORS.addButtonBorder,
    marginTop: 8,
  },
  propAddBtnText: {
    fontSize: 15,
    fontWeight: '500',
    color: PROPERTY_SHEET_COLORS.addButtonText,
  },
  // Centered dialogs
  centeredBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  dialogCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  dialogTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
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
  unitRow: {
    flexDirection: 'row',
    gap: 8,
  },
  unitChip: {
    flex: 1,
    minHeight: 42,
    paddingVertical: 8,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unitChipSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  unitChipText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  unitChipTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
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
    color: Colors.light.expenseText,
  },
  dialogActions: {
    flexDirection: 'row',
    gap: 10,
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
  dialogDangerBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.expense,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogPrimaryText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  // Calendar
  calendarCard: {
    width: '100%',
    maxWidth: 360,
    alignSelf: 'center',
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  monthRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthNavBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: Colors.light.background,
    borderWidth: 1,
    borderColor: Colors.light.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthNavBtnDisabled: {
    opacity: 0.5,
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  weekRow: {
    flexDirection: 'row',
  },
  weekday: {
    flex: 1,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  daysGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  dayCell: {
    width: '14.28%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
  },
  dayCellSelected: {
    backgroundColor: Colors.light.primary,
  },
  dayText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  dayTextDisabled: {
    color: Colors.light.textDisabled,
  },
  dayTextSelected: {
    color: Colors.light.surface,
    fontWeight: '600',
  },
  todayBtn: {
    minHeight: 44,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  // Billing cycle
  billingContent: {
    paddingVertical: Spacing.two,
    gap: Spacing.three,
  },
  monthEndRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.three,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
  },
  monthEndRowSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  monthEndTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  gridLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  daysNumberGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  dayNumberBtn: {
    width: '12.2%',
    minWidth: 40,
    aspectRatio: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayNumberBtnSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  dayNumberText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  dayNumberTextSelected: {
    color: Colors.light.surface,
    fontWeight: '600',
  },
  previewBox: {
    backgroundColor: Colors.light.primaryMuted,
    borderRadius: 12,
    padding: 12,
  },
  previewBoxText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.primary,
    fontWeight: '500',
  },
  pressed: {
    opacity: 0.72,
  },
});
