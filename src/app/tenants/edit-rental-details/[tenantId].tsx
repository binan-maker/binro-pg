import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  IndianRupee,
  User,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import {
  CustomDurationModal,
  TenantDurationSheet,
  TenantOptionSheet,
  type SimpleOption,
} from '@/components/tenants/tenant-picker-sheets';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  useKeyboardAwareForm,
  type FocusableInputRef,
} from '@/components/ui/keyboard-aware-form';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_TENANTS } from '@/data/mock-home-data';
import { formatPaiseAsRupeesString, parseRentPerBedToPaise } from '@/lib/room-form';
import {
  AGREEMENT_PERIOD_PRESETS,
  LOCK_IN_PERIOD_PRESETS,
  NOTICE_PERIOD_PRESETS,
  TENANT_RENTAL_TYPE_OPTIONS,
  filterMoneyInput,
} from '@/lib/tenant-form';
import type { TenantDuration, TenantRentalType } from '@/types/home';
import {
  formatShortDate,
  getTodayDateString,
  isValidDateString,
} from '@/utils/finance';
import {
  formatInrNumberForInput,
  resolveTenantMoveOutDate,
  validateEditRentalDetailsInput,
  type EditRentalDetailsField,
  type EditRentalDetailsFormErrors,
} from '@/utils/tenant-details';

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

const RENTAL_TYPE_OPTIONS: readonly SimpleOption[] = TENANT_RENTAL_TYPE_OPTIONS.map((value) => ({
  value,
  label: value,
}));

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

type DurationTarget = 'lockIn' | 'notice' | 'agreement';

function FocusTrackedInput({
  inputRef,
  onFocus,
  onBlur,
  ...rest
}: React.ComponentProps<typeof TextInput> & { inputRef: FocusableInputRef }) {
  const { scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();

  return (
    <TextInput
      ref={inputRef}
      onFocus={(event) => {
        scrollInputIntoView(inputRef);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        clearFocusedInput(inputRef);
        onBlur?.(event);
      }}
      {...rest}
    />
  );
}

function ReadOnlyField({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.halfField}>
      <Text style={styles.label}>{label}</Text>
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${label}: ${value}. Read-only`}
        accessibilityState={{ disabled: true }}
        style={styles.readOnlyInput}>
        <Text style={styles.readOnlyText} numberOfLines={1} ellipsizeMode="tail">
          {value}
        </Text>
      </View>
    </View>
  );
}

function MoveOutDatePickerModal({
  visible,
  value,
  minDate,
  onSelect,
  onClear,
  onClose,
}: {
  visible: boolean;
  value: string;
  minDate?: string;
  onSelect: (dateString: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  if (!visible) return null;
  return (
    <MoveOutDatePickerModalBody
      value={value}
      minDate={minDate}
      onSelect={onSelect}
      onClear={onClear}
      onClose={onClose}
    />
  );
}

function MoveOutDatePickerModalBody({
  value,
  minDate,
  onSelect,
  onClear,
  onClose,
}: {
  value: string;
  minDate?: string;
  onSelect: (dateString: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const today = getTodayDateString();
  const validMinDate = minDate && isValidDateString(minDate) ? minDate : undefined;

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
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const todayDisabled = Boolean(validMinDate && today < validMinDate);

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.modalBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close calendar"
        />
        <View style={styles.calendarCard} accessibilityViewIsModal>
          <View style={styles.calendarHeader}>
            <View style={styles.calendarTitleRow}>
              <Calendar size={18} color={Colors.light.primary} strokeWidth={2} />
              <Text style={styles.calendarTitle}>Move-out Date</Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close calendar"
              style={({ pressed }) => [styles.calendarCloseBtn, pressed && styles.pressed]}>
              <X size={16} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
          </View>

          <View style={styles.monthRow}>
            <Pressable
              onPress={handlePrevMonth}
              accessibilityRole="button"
              accessibilityLabel="Previous month"
              style={({ pressed }) => [styles.monthNavBtn, pressed && styles.pressed]}>
              <ChevronLeft size={18} color={Colors.light.text} strokeWidth={2} />
            </Pressable>
            <Text style={styles.monthTitle}>
              {MONTH_NAMES[viewMonth]} {viewYear}
            </Text>
            <Pressable
              onPress={handleNextMonth}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              style={({ pressed }) => [styles.monthNavBtn, pressed && styles.pressed]}>
              <ChevronRight size={18} color={Colors.light.text} strokeWidth={2} />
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
              const isDisabled = Boolean(validMinDate && cellDate < validMinDate);
              const selected = value === cellDate;
              return (
                <Pressable
                  key={cellDate}
                  disabled={isDisabled}
                  onPress={() => {
                    onSelect(cellDate);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={cellDate}
                  accessibilityState={{ selected, disabled: isDisabled }}
                  style={({ pressed }) => [
                    styles.dayCell,
                    selected && styles.dayCellSelected,
                    pressed && !isDisabled && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.dayText,
                      isDisabled && styles.dayTextDisabled,
                      selected && styles.dayTextSelected,
                    ]}>
                    {day}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.calendarFooterRow}>
            <Pressable
              onPress={() => {
                onClear();
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel="Clear move-out date"
              style={({ pressed }) => [styles.calendarSecondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.calendarSecondaryBtnText}>Clear Date</Text>
            </Pressable>
            <Pressable
              disabled={todayDisabled}
              onPress={() => {
                onSelect(today);
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel="Use today as move-out date"
              accessibilityState={{ disabled: todayDisabled }}
              style={({ pressed }) => [
                styles.calendarPrimaryBtn,
                todayDisabled && styles.calendarBtnDisabled,
                pressed && !todayDisabled && styles.pressed,
              ]}>
              <Text style={styles.calendarPrimaryBtnText}>Use Today</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function rawMoneyFromTenant(value: number | undefined, paise: number | undefined): string {
  if (typeof paise === 'number' && Number.isSafeInteger(paise) && paise >= 0) {
    return formatPaiseAsRupeesString(paise);
  }
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    const parsed = parseRentPerBedToPaise(value);
    return parsed.valid ? parsed.formatted : String(value);
  }
  return '';
}

export default function EditRentalDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tenantId?: string }>();
  const tenantId = typeof params.tenantId === 'string' ? params.tenantId : '';

  const { isDemoMode, properties, tenants, updateTenant } = usePropertySelection();

  const tenant = useMemo(() => {
    if (!tenantId) return null;
    if (!isDemoMode && MOCK_TENANT_IDS.has(tenantId)) return null;
    return tenants.find((item) => item.id === tenantId) ?? null;
  }, [isDemoMode, tenantId, tenants]);

  const propertyName = useMemo(() => {
    if (!tenant) return '';
    return properties.find((property) => property.id === tenant.propertyId)?.name ?? 'Property';
  }, [properties, tenant]);

  const [moveOutDate, setMoveOutDate] = useState('');
  const [lockInPeriod, setLockInPeriod] = useState<TenantDuration | null>(null);
  const [noticePeriod, setNoticePeriod] = useState<TenantDuration | null>(null);
  const [rentAmountRaw, setRentAmountRaw] = useState('');
  const [rentFocused, setRentFocused] = useState(false);
  const [securityDepositRaw, setSecurityDepositRaw] = useState('');
  const [depositFocused, setDepositFocused] = useState(false);
  const [agreementPeriod, setAgreementPeriod] = useState<TenantDuration | null>(null);
  const [rentalType, setRentalType] = useState<TenantRentalType | ''>('');

  const [errors, setErrors] = useState<EditRentalDetailsFormErrors>({});
  const [moveOutPickerOpen, setMoveOutPickerOpen] = useState(false);
  const [durationSheetTarget, setDurationSheetTarget] = useState<DurationTarget | null>(null);
  const [customDurationTarget, setCustomDurationTarget] = useState<DurationTarget | null>(null);
  const [rentalTypeSheetOpen, setRentalTypeSheetOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const initializedTenantIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const shouldGoBackOnNoticeCloseRef = useRef(false);

  const rentInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);
  const depositInputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (!tenant) return;
    if (initializedTenantIdRef.current === tenant.id) return;
    initializedTenantIdRef.current = tenant.id;

    setMoveOutDate(resolveTenantMoveOutDate(tenant) ?? '');
    setLockInPeriod(tenant.lockInPeriod ?? null);
    setNoticePeriod(tenant.noticePeriod ?? null);
    setRentAmountRaw(rawMoneyFromTenant(tenant.rentAmount, tenant.rentAmountPaise));
    setSecurityDepositRaw(
      rawMoneyFromTenant(tenant.securityDeposit, tenant.securityDepositPaise)
    );
    setAgreementPeriod(tenant.agreementPeriod ?? null);
    setRentalType(tenant.rentalType ?? '');
    setErrors({});
  }, [tenant]);

  const clearFieldError = useCallback((field: EditRentalDetailsField) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const applyDuration = useCallback(
    (target: DurationTarget | null, duration: TenantDuration | null) => {
      if (!target) return;
      if (target === 'lockIn') {
        setLockInPeriod(duration);
        clearFieldError('lockInPeriod');
      } else if (target === 'notice') {
        setNoticePeriod(duration);
        clearFieldError('noticePeriod');
      } else {
        setAgreementPeriod(duration);
        clearFieldError('agreementPeriod');
      }
    },
    [clearFieldError]
  );

  const activeDurationTitle =
    durationSheetTarget === 'lockIn'
      ? 'Lock-in Period'
      : durationSheetTarget === 'notice'
        ? 'Notice Period'
        : 'Agreement Period';

  const activeDurationPresets =
    durationSheetTarget === 'lockIn'
      ? LOCK_IN_PERIOD_PRESETS
      : durationSheetTarget === 'notice'
        ? NOTICE_PERIOD_PRESETS
        : AGREEMENT_PERIOD_PRESETS;

  const activeDurationValue =
    durationSheetTarget === 'lockIn'
      ? lockInPeriod
      : durationSheetTarget === 'notice'
        ? noticePeriod
        : agreementPeriod;

  const handleSave = useCallback(() => {
    if (!tenant || savingRef.current) return;
    Keyboard.dismiss();

    const validation = validateEditRentalDetailsInput({
      joiningDate: tenant.joiningDate,
      moveOutDate,
      lockInPeriod,
      noticePeriod,
      rentAmount: rentAmountRaw,
      securityDeposit: securityDepositRaw,
      agreementPeriod,
      rentalType,
    });

    if (!validation.valid) {
      setErrors(validation.errors);
      if (validation.firstInvalidField === 'rentAmount') {
        rentInputRef.current?.focus();
      } else if (validation.firstInvalidField === 'securityDeposit') {
        depositInputRef.current?.focus();
      }
      return;
    }

    savingRef.current = true;
    setIsSaving(true);
    setErrors({});

    try {
      const result = updateTenant(tenant.id, validation.patch);
      if (!result.ok) {
        shouldGoBackOnNoticeCloseRef.current = false;
        setNotice({
          title: 'Could Not Save Rental Details',
          message: result.message || 'Unable to update rental details. Please try again.',
        });
        savingRef.current = false;
        setIsSaving(false);
        return;
      }

      shouldGoBackOnNoticeCloseRef.current = true;
      setNotice({
        title: 'Rental Details Updated',
        message: 'The updated rental details have been saved.',
      });
    } catch {
      shouldGoBackOnNoticeCloseRef.current = false;
      setNotice({
        title: 'Could Not Save Rental Details',
        message: 'An unexpected error occurred while saving your changes. Please try again.',
      });
      savingRef.current = false;
      setIsSaving(false);
    }
  }, [
    agreementPeriod,
    lockInPeriod,
    moveOutDate,
    noticePeriod,
    rentAmountRaw,
    rentalType,
    securityDepositRaw,
    tenant,
    updateTenant,
  ]);

  const handleCloseNotice = useCallback(() => {
    const goBack = shouldGoBackOnNoticeCloseRef.current;
    shouldGoBackOnNoticeCloseRef.current = false;
    setNotice(null);
    if (goBack) {
      router.back();
    }
  }, [router]);

  if (!tenant) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="editRentalEmptyBgGrad" />
        <View style={styles.header}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              Edit Rental Details
            </Text>
          </View>
        </View>
        <View style={styles.missingBody}>
          <User size={40} color={Colors.light.primary} strokeWidth={1.6} />
          <Text style={styles.missingTitle}>Tenant not found</Text>
          <Text style={styles.missingText}>
            This tenant may have been deleted, checked out, or is unavailable in the current workspace.
          </Text>
          <Pressable
            onPress={() => router.replace('/(tabs)/tenants')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.missingBackBtn, pressed && styles.pressed]}>
            <Text style={styles.missingBackBtnText}>Back to Tenants</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const displayedRent = rentFocused
    ? rentAmountRaw
    : formatInrNumberForInput(rentAmountRaw);
  const displayedDeposit = depositFocused
    ? securityDepositRaw
    : formatInrNumberForInput(securityDepositRaw);
  const joiningDateDisplay = tenant.joiningDate ? formatShortDate(tenant.joiningDate) : '—';
  const moveOutDisplay = moveOutDate ? formatShortDate(moveOutDate) : '';
  const bottomBarPadding = Math.max(insets.bottom, 12);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="editRentalBgGrad" />
      <View style={styles.header}>
        <View style={styles.headerInner}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Back to Tenant Profile"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.1} />
          </Pressable>
          <Text style={styles.headerTitle} numberOfLines={1}>
            Edit Rental Details
          </Text>
        </View>
      </View>

      <KeyboardAwareForm bottomSafeAreaInset={0} keyboardVerticalOffset={0}>
        <KeyboardAwareScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}>
          <View style={styles.formInner}>
            <View style={styles.fieldsWrap}>
              {/* Row 1 — Property and Room Number (Read-only) */}
              <View style={styles.rowFields}>
                <ReadOnlyField label="Property" value={propertyName || '—'} />
                <ReadOnlyField label="Room Number" value={tenant.roomNumber || '—'} />
              </View>

              {/* Row 2 — Joining Date (Read-only) and Move-out Date (Editable) */}
              <View style={styles.rowFields}>
                <ReadOnlyField label="Joining Date" value={joiningDateDisplay} />

                <View style={styles.halfField}>
                  <Text style={styles.label}>Move-out Date</Text>
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setMoveOutPickerOpen(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Select Move-out Date"
                    style={({ pressed }) => [
                      styles.selectInput,
                      errors.moveOutDate && styles.inputError,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.selectValue,
                        !moveOutDisplay && styles.selectPlaceholder,
                      ]}
                      numberOfLines={1}>
                      {moveOutDisplay || 'Not set'}
                    </Text>
                    <Calendar
                      size={16}
                      color={Colors.light.textSecondary}
                      strokeWidth={2}
                    />
                  </Pressable>
                  {errors.moveOutDate ? (
                    <Text style={styles.errorText}>{errors.moveOutDate}</Text>
                  ) : null}
                </View>
              </View>

              {/* Row 3 — Lock-in Period and Notice Period */}
              <View style={styles.rowFields}>
                <View style={styles.halfField}>
                  <Text style={styles.label}>Lock-in Period</Text>
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setDurationSheetTarget('lockIn');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Select Lock-in Period"
                    style={({ pressed }) => [
                      styles.selectInput,
                      errors.lockInPeriod && styles.inputError,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.selectValue,
                        !lockInPeriod && styles.selectPlaceholder,
                      ]}
                      numberOfLines={1}>
                      {lockInPeriod?.label ?? 'Select'}
                    </Text>
                    <ChevronDown
                      size={17}
                      color={Colors.light.textSecondary}
                      strokeWidth={2}
                    />
                  </Pressable>
                  {errors.lockInPeriod ? (
                    <Text style={styles.errorText}>{errors.lockInPeriod}</Text>
                  ) : null}
                </View>

                <View style={styles.halfField}>
                  <Text style={styles.label}>Notice Period</Text>
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setDurationSheetTarget('notice');
                    }}
                    accessibilityRole="button"
                    accessibilityLabel="Select Notice Period"
                    style={({ pressed }) => [
                      styles.selectInput,
                      errors.noticePeriod && styles.inputError,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.selectValue,
                        !noticePeriod && styles.selectPlaceholder,
                      ]}
                      numberOfLines={1}>
                      {noticePeriod?.label ?? 'Select'}
                    </Text>
                    <ChevronDown
                      size={17}
                      color={Colors.light.textSecondary}
                      strokeWidth={2}
                    />
                  </Pressable>
                  {errors.noticePeriod ? (
                    <Text style={styles.errorText}>{errors.noticePeriod}</Text>
                  ) : null}
                </View>
              </View>

              {/* Row 4 — Rent Amount */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Rent Amount</Text>
                <View
                  style={[
                    styles.moneyInputWrap,
                    errors.rentAmount && styles.inputError,
                  ]}>
                  <IndianRupee
                    size={16}
                    color={Colors.light.textSecondary}
                    strokeWidth={2.1}
                  />
                  <FocusTrackedInput
                    inputRef={rentInputRef}
                    value={displayedRent}
                    onFocus={() => setRentFocused(true)}
                    onBlur={() => setRentFocused(false)}
                    onChangeText={(text) => {
                      setRentAmountRaw(filterMoneyInput(text));
                      clearFieldError('rentAmount');
                    }}
                    placeholder="0"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="decimal-pad"
                    returnKeyType="next"
                    onSubmitEditing={() => depositInputRef.current?.focus()}
                    accessibilityLabel="Rent Amount"
                    style={styles.moneyInput}
                  />
                </View>
                {errors.rentAmount ? (
                  <Text style={styles.errorText}>{errors.rentAmount}</Text>
                ) : null}
              </View>

              {/* Row 5 — Security Deposit */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Security Deposit</Text>
                <View
                  style={[
                    styles.moneyInputWrap,
                    errors.securityDeposit && styles.inputError,
                  ]}>
                  <IndianRupee
                    size={16}
                    color={Colors.light.textSecondary}
                    strokeWidth={2.1}
                  />
                  <FocusTrackedInput
                    inputRef={depositInputRef}
                    value={displayedDeposit}
                    onFocus={() => setDepositFocused(true)}
                    onBlur={() => setDepositFocused(false)}
                    onChangeText={(text) => {
                      setSecurityDepositRaw(filterMoneyInput(text));
                      clearFieldError('securityDeposit');
                    }}
                    placeholder="0"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="decimal-pad"
                    returnKeyType="done"
                    accessibilityLabel="Security Deposit"
                    style={styles.moneyInput}
                  />
                </View>
                {errors.securityDeposit ? (
                  <Text style={styles.errorText}>{errors.securityDeposit}</Text>
                ) : null}
              </View>

              {/* Row 6 — Agreement Period */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Agreement Period</Text>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setDurationSheetTarget('agreement');
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Select Agreement Period"
                  style={({ pressed }) => [
                    styles.selectInput,
                    errors.agreementPeriod && styles.inputError,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.selectValue,
                      !agreementPeriod && styles.selectPlaceholder,
                    ]}
                    numberOfLines={1}>
                    {agreementPeriod?.label ?? 'Select agreement period'}
                  </Text>
                  <ChevronDown
                    size={17}
                    color={Colors.light.textSecondary}
                    strokeWidth={2}
                  />
                </Pressable>
                {errors.agreementPeriod ? (
                  <Text style={styles.errorText}>{errors.agreementPeriod}</Text>
                ) : null}
              </View>

              {/* Row 7 — Rental Type */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Rental Type</Text>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setRentalTypeSheetOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Select Rental Type"
                  style={({ pressed }) => [
                    styles.selectInput,
                    errors.rentalType && styles.inputError,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.selectValue,
                      !rentalType && styles.selectPlaceholder,
                    ]}
                    numberOfLines={1}>
                    {rentalType || 'Select rental type'}
                  </Text>
                  <ChevronDown
                    size={17}
                    color={Colors.light.textSecondary}
                    strokeWidth={2}
                  />
                </Pressable>
                {errors.rentalType ? (
                  <Text style={styles.errorText}>{errors.rentalType}</Text>
                ) : null}
              </View>
            </View>
          </View>
        </KeyboardAwareScrollView>

        {/* Bottom Primary Save Button */}
        <View style={[styles.footer, { paddingBottom: bottomBarPadding }]}>
          <View style={styles.footerInner}>
            <Pressable
              onPress={handleSave}
              disabled={isSaving}
              accessibilityRole="button"
              accessibilityLabel="Save Changes"
              accessibilityState={{ busy: isSaving, disabled: isSaving }}
              style={({ pressed }) => [
                styles.saveButton,
                isSaving && styles.saveButtonDisabled,
                pressed && !isSaving && styles.pressed,
              ]}>
              {isSaving ? (
                <ActivityIndicator size="small" color={Colors.light.surface} />
              ) : (
                <Text style={styles.saveButtonText}>Save Changes</Text>
              )}
            </Pressable>
          </View>
        </View>
      </KeyboardAwareForm>

      <MoveOutDatePickerModal
        visible={moveOutPickerOpen}
        value={moveOutDate}
        minDate={tenant.joiningDate}
        onSelect={(date) => {
          setMoveOutDate(date);
          clearFieldError('moveOutDate');
        }}
        onClear={() => {
          setMoveOutDate('');
          clearFieldError('moveOutDate');
        }}
        onClose={() => setMoveOutPickerOpen(false)}
      />

      <TenantDurationSheet
        visible={durationSheetTarget !== null}
        title={activeDurationTitle}
        presets={activeDurationPresets}
        selected={activeDurationValue}
        allowClear={durationSheetTarget === 'agreement'}
        onSelect={(duration) => applyDuration(durationSheetTarget, duration)}
        onRequestCustom={() => setCustomDurationTarget(durationSheetTarget)}
        onClose={() => setDurationSheetTarget(null)}
      />

      <CustomDurationModal
        visible={customDurationTarget !== null}
        title={
          customDurationTarget === 'lockIn'
            ? 'Custom Lock-in Period'
            : customDurationTarget === 'notice'
              ? 'Custom Notice Period'
              : 'Custom Agreement Period'
        }
        allowZero={customDurationTarget === 'lockIn'}
        initialUnit={customDurationTarget === 'notice' ? 'days' : 'months'}
        onCancel={() => setCustomDurationTarget(null)}
        onSave={(duration) => applyDuration(customDurationTarget, duration)}
      />

      <TenantOptionSheet
        visible={rentalTypeSheetOpen}
        title="Rental Type"
        options={RENTAL_TYPE_OPTIONS}
        selectedValue={rentalType}
        onSelect={(value) => {
          setRentalType(value as TenantRentalType);
          clearFieldError('rentalType');
        }}
        onClose={() => setRentalTypeSheetOpen(false)}
      />

      <ActionNoticeModal notice={notice} onClose={handleCloseNotice} />
    </SafeAreaView>
  );
}

const READ_ONLY_BG = '#F1F5F9';

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  header: {
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
    alignItems: 'center',
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    minHeight: 54,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
    flexShrink: 0,
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 18.5,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    alignItems: 'center',
    paddingTop: 20,
    paddingBottom: 28,
  },
  formInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
  },
  fieldsWrap: {
    gap: 16,
  },
  fieldGroup: {
    gap: 6,
  },
  rowFields: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  halfField: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  readOnlyInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    borderRadius: 12,
    backgroundColor: READ_ONLY_BG,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  readOnlyText: {
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  selectInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectValue: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  selectPlaceholder: {
    color: Colors.light.textMuted,
  },
  moneyInputWrap: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 8,
  },
  moneyInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
    paddingVertical: 10,
    fontVariant: ['tabular-nums'],
  },
  inputError: {
    borderColor: Colors.light.expenseText,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 16,
    color: Colors.light.expenseText,
  },
  footer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingTop: 12,
    paddingHorizontal: Spacing.three,
    alignItems: 'center',
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  saveButton: {
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButtonDisabled: {
    opacity: 0.7,
  },
  saveButtonText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  calendarCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
  calendarTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  calendarCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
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
    borderColor: Colors.light.outline,
    alignItems: 'center',
    justifyContent: 'center',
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
    fontSize: 13,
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
  calendarFooterRow: {
    flexDirection: 'row',
    gap: 10,
  },
  calendarSecondaryBtn: {
    flex: 1,
    minHeight: 42,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarSecondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  calendarPrimaryBtn: {
    flex: 1,
    minHeight: 42,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarPrimaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  calendarBtnDisabled: {
    opacity: 0.45,
  },
  missingBody: {
    flex: 1,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: 10,
  },
  missingTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  missingText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 300,
  },
  missingBackBtn: {
    marginTop: 8,
    minHeight: 46,
    paddingHorizontal: 22,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  missingBackBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
