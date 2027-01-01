import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  IndianRupee,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { HEADER_SUBTLE_BLUE_BG } from '@/components/home/home-header';
import {
  BillingCycleSheet,
  ConfirmDeleteDueModal,
  CustomDurationModal,
  TenantCitySheet,
  TenantDatePickerModal,
  TenantDurationSheet,
  TenantOptionSheet,
  TenantPropertySelectionSheet,
  TenantRoomSelectionSheet,
  TenantStateSheet,
} from '@/components/tenants/tenant-picker-sheets';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  useKeyboardAwareForm,
} from '@/components/ui/keyboard-aware-form';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing, Typography } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { MOCK_ROOMS, MOCK_TENANTS } from '@/data/mock-home-data';
import { getIndianStateByCode } from '@/lib/locations';
import { formatPaiseAsRupeesString } from '@/lib/room-form';
import {
  AGREEMENT_PERIOD_PRESETS,
  createEmptyTenantForm,
  DEFAULT_PHONE_COUNTRY_CODE,
  EXTRA_DUE_CATEGORY_OPTIONS,
  filterMoneyInput,
  formatBillingCycleLabel,
  getAvailableRoomsForProperty,
  getBillingCyclePreview,
  getExtraDueDisplayLabel,
  getRoomAvailableBeds,
  hasExtraDueContent,
  LOCK_IN_PERIOD_PRESETS,
  MAX_AREA_LENGTH,
  MAX_CUSTOM_PROFESSION_LENGTH,
  MAX_DUE_CUSTOM_NAME_LENGTH,
  MAX_DUE_DESCRIPTION_LENGTH,
  MAX_EXTRA_DUES_COUNT,
  MAX_PERMANENT_ADDRESS_LENGTH,
  MAX_TENANT_NAME_LENGTH,
  NOTICE_PERIOD_PRESETS,
  PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  sanitizeDigits,
  TENANT_GENDER_OPTIONS,
  TENANT_PROFESSION_OPTIONS,
  TENANT_RENTAL_TYPE_OPTIONS,
  TENANT_STEPS,
  validateTenantStep1,
  validateTenantStep2,
  validateTenantStep3,
  type SelectableRoomOption,
  type TenantFormErrors,
  type TenantFormField,
  type TenantFormStep,
} from '@/lib/tenant-form';
import type {
  AddTenantInput,
  TenantDuration,
  TenantExtraDueCategory,
  TenantExtraDueInput,
  TenantGender,
  TenantProfessionOption,
  TenantRentalType,
} from '@/types/home';
import { formatShortDate, getTodayDateString, isValidDateString } from '@/utils/finance';

const MOCK_ROOM_IDS = new Set(MOCK_ROOMS.map((room) => room.id));
const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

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

const STEP_CIRCLE_SIZE = 28;
const STEP_CONNECTOR_HEIGHT = 1.5;
const STEP_INDICATOR_LABELS: Record<number, string> = {
  1: 'Basic Information',
  2: 'Room & Rent',
  3: 'Money',
};

function TrackedTextInput({ onFocus, onBlur, ...props }: TextInputProps) {
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();

  return (
    <TextInput
      ref={inputRef}
      {...props}
      onFocus={(event) => {
        scrollInputIntoView(inputRef);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        clearFocusedInput(inputRef);
        onBlur?.(event);
      }}
    />
  );
}

type DurationTarget = 'lockIn' | 'notice' | 'agreement' | null;

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <View style={styles.errorRow} accessibilityRole="alert">
      <AlertCircle size={13.5} color={Colors.light.expense} strokeWidth={2.2} />
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

function SelectBox({
  value,
  placeholder,
  error,
  disabled = false,
  onPress,
  trailingIcon,
  accessibilityLabel,
}: {
  value: string;
  placeholder: string;
  error?: string;
  disabled?: boolean;
  onPress: () => void;
  trailingIcon?: React.ReactNode;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={() => {
        Keyboard.dismiss();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? placeholder}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.selectBox,
        disabled && styles.selectBoxDisabled,
        Boolean(error) && styles.inputError,
        pressed && !disabled && styles.pressed,
      ]}>
      <Text
        numberOfLines={1}
        ellipsizeMode="tail"
        style={[
          styles.selectText,
          !value && styles.selectPlaceholder,
          disabled && styles.selectTextDisabled,
        ]}>
        {value || placeholder}
      </Text>
      {trailingIcon ?? (
        <ChevronDown
          size={18}
          color={disabled ? Colors.light.textDisabled : Colors.light.textMuted}
          strokeWidth={2}
        />
      )}
    </Pressable>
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
      <View style={styles.calendarBackdrop}>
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

export default function AddTenantScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const params = useLocalSearchParams<{
    propertyId?: string;
    roomId?: string;
    bookingId?: string;
    mode?: string;
    editBookingId?: string;
  }>();

  const { profile } = useAuth();
  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    movedOutTenants,
    bookings,
    openAddPropertyModal,
    addTenant,
    addBooking,
    updateBooking,
  } = usePropertySelection();

  const editBookingId =
    typeof params.editBookingId === 'string' && params.editBookingId.trim()
      ? params.editBookingId.trim()
      : undefined;
  const editingBooking = useMemo(
    () => (editBookingId ? bookings.find((b) => b.id === editBookingId) ?? null : null),
    [bookings, editBookingId]
  );
  const isEditingBooking = Boolean(editBookingId);
  const isBookingMode = params.mode === 'booking' || isEditingBooking;

  const linkedBookingId =
    !isBookingMode && typeof params.bookingId === 'string' && params.bookingId.trim()
      ? params.bookingId.trim()
      : undefined;
  const linkedBooking = useMemo(
    () => (linkedBookingId ? bookings.find((b) => b.id === linkedBookingId) ?? null : null),
    [bookings, linkedBookingId]
  );

  const excludedTenantIds = useMemo(
    () => (isDemoMode ? undefined : MOCK_TENANT_IDS),
    [isDemoMode]
  );

  // Exclude mock rooms in production mode so users only assign real rooms.
  const usableRooms = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return rooms.filter(
      (room) =>
        propertyIds.has(room.propertyId) &&
        (isDemoMode || !MOCK_ROOM_IDS.has(room.id))
    );
  }, [isDemoMode, properties, rooms]);

  // Compute safe initial preselection from route params (e.g. from Room Details).
  const initialDefaults = useMemo(() => {
    const paramPropertyId = typeof params.propertyId === 'string' ? params.propertyId : '';
    const paramRoomId = typeof params.roomId === 'string' ? params.roomId : '';

    const matchedRoom = paramRoomId
      ? usableRooms.find((room) => room.id === paramRoomId) ?? null
      : null;

    if (matchedRoom) {
      const freeBeds = getRoomAvailableBeds({
        room: matchedRoom,
        allRooms: usableRooms,
        tenants,
        movedOutTenants,
        excludedTenantIds,
      });
      const rentPrefill =
        matchedRoom.rentPerBedPaise !== undefined && matchedRoom.rentPerBedPaise > 0
          ? formatPaiseAsRupeesString(matchedRoom.rentPerBedPaise)
          : matchedRoom.rentPerBed !== undefined && matchedRoom.rentPerBed > 0
            ? String(matchedRoom.rentPerBed)
            : '';
      return {
        propertyId: matchedRoom.propertyId,
        roomId: freeBeds > 0 ? matchedRoom.id : '',
        rentAmount: rentPrefill,
      };
    }

    if (paramPropertyId && properties.some((p) => p.id === paramPropertyId)) {
      return { propertyId: paramPropertyId, roomId: '', rentAmount: '' };
    }

    return { propertyId: '', roomId: '', rentAmount: '' };
    // Intentionally evaluated once on screen mount to keep user edits intact.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [step, setStep] = useState<TenantFormStep>(1);
  const [form, setForm] = useState<AddTenantInput>(() => {
    const base = createEmptyTenantForm(initialDefaults);
    const prefillBooking =
      editingBooking && editingBooking.status !== 'cancelled' && !editingBooking.linkedTenantId
        ? editingBooking
        : linkedBooking && linkedBooking.status === 'accepted' && !linkedBooking.linkedTenantId
          ? linkedBooking
          : null;

    if (prefillBooking) {
      const matchedRoom = usableRooms.find((r) => r.id === prefillBooking.roomId);
      const roomValid = matchedRoom && matchedRoom.propertyId === prefillBooking.propertyId;
      return {
        ...base,
        fullName: prefillBooking.fullName,
        phoneCountryCode: prefillBooking.phoneCountryCode || base.phoneCountryCode,
        phoneNumber: prefillBooking.phoneNumber,
        email: prefillBooking.email ?? '',
        gender: prefillBooking.gender ?? '',
        rentalType: prefillBooking.rentalType ?? '',
        propertyId: properties.some((p) => p.id === prefillBooking.propertyId)
          ? prefillBooking.propertyId
          : base.propertyId,
        roomId: roomValid ? matchedRoom.id : base.roomId,
        joiningDate:
          prefillBooking.expectedMoveInDate && isValidDateString(prefillBooking.expectedMoveInDate)
            ? prefillBooking.expectedMoveInDate
            : base.joiningDate,
        rentAmount:
          prefillBooking.expectedRentAmount !== undefined && prefillBooking.expectedRentAmount > 0
            ? String(prefillBooking.expectedRentAmount)
            : base.rentAmount,
        securityDeposit:
          prefillBooking.expectedDepositAmount !== undefined &&
          prefillBooking.expectedDepositAmount > 0
            ? String(prefillBooking.expectedDepositAmount)
            : base.securityDeposit,
      };
    }
    return base;
  });
  const [errors, setErrors] = useState<TenantFormErrors>({});
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const footerBottomPadding = Math.max(insets.bottom, Spacing.three);
  const defaultFooterHeight = 12 + 50 + footerBottomPadding;
  const [footerHeight, setFooterHeight] = useState(defaultFooterHeight);
  const scrollBottomPadding = Math.max(footerHeight, defaultFooterHeight) + Spacing.three;

  useEffect(() => {
    Keyboard.dismiss();
  }, []);

  const savingRef = useRef(false);
  const dueRowCounterRef = useRef(0);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);

  // Sheet / modal states
  const [genderSheetOpen, setGenderSheetOpen] = useState(false);
  const [professionSheetOpen, setProfessionSheetOpen] = useState(false);
  const [stateSheetOpen, setStateSheetOpen] = useState(false);
  const [citySheetOpen, setCitySheetOpen] = useState(false);
  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [roomSheetOpen, setRoomSheetOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [moveOutDatePickerOpen, setMoveOutDatePickerOpen] = useState(false);
  const [rentalTypeSheetOpen, setRentalTypeSheetOpen] = useState(false);
  const [billingCycleSheetOpen, setBillingCycleSheetOpen] = useState(false);
  const [durationSheetTarget, setDurationSheetTarget] = useState<DurationTarget>(null);
  const [customDurationTarget, setCustomDurationTarget] = useState<DurationTarget>(null);
  const [activeDueCategoryId, setActiveDueCategoryId] = useState<string | null>(null);
  const [deleteConfirmDue, setDeleteConfirmDue] = useState<TenantExtraDueInput | null>(null);

  const stackTwoColumn = windowWidth < 350;

  const selectedState = useMemo(
    () => (form.stateCode ? getIndianStateByCode(form.stateCode) : null),
    [form.stateCode]
  );

  const selectedProperty = useMemo(
    () => properties.find((item) => item.id === form.propertyId) ?? null,
    [properties, form.propertyId]
  );

  const availableRoomOptions = useMemo<SelectableRoomOption[]>(
    () =>
      getAvailableRoomsForProperty({
        propertyId: form.propertyId,
        rooms: usableRooms,
        tenants,
        movedOutTenants,
        excludedTenantIds,
      }),
    [excludedTenantIds, form.propertyId, movedOutTenants, tenants, usableRooms]
  );

  const selectedRoom = useMemo(
    () => usableRooms.find((item) => item.id === form.roomId && item.propertyId === form.propertyId) ?? null,
    [form.propertyId, form.roomId, usableRooms]
  );

  const selectedRoomOption = useMemo(
    () => availableRoomOptions.find((item) => item.room.id === form.roomId) ?? null,
    [availableRoomOptions, form.roomId]
  );

  const billingCycleLabel = formatBillingCycleLabel(
    form.rentBillingCycleType,
    form.rentBillingCycleDay
  );
  const isMonthFirstCycle =
    form.rentBillingCycleType === 'day_of_month' && form.rentBillingCycleDay === 1;
  const isCustomCycleSelected =
    Boolean(form.rentBillingCycleType) && !isMonthFirstCycle;
  const billingCyclePreview = getBillingCyclePreview(
    form.rentBillingCycleType,
    form.rentBillingCycleDay,
    form.joiningDate
  );

  const clearFieldError = useCallback((field: TenantFormField) => {
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const clearDueItemError = useCallback((id: string, key: 'category' | 'customName' | 'amount' | 'description') => {
    setErrors((prev) => {
      const existing = prev.extraDueItems?.[id];
      if (!existing?.[key]) return prev;
      const nextItem = { ...existing };
      delete nextItem[key];
      const nextItems = { ...(prev.extraDueItems ?? {}) };
      if (Object.keys(nextItem).length === 0) {
        delete nextItems[id];
      } else {
        nextItems[id] = nextItem;
      }
      const next: TenantFormErrors = { ...prev, extraDueItems: nextItems };
      if (Object.keys(nextItems).length === 0) {
        delete next.extraDues;
      }
      return next;
    });
  }, []);

  const scrollToTop = useCallback(() => {
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  }, []);

  const handleSelectProperty = useCallback(
    (nextPropertyId: string) => {
      setForm((prev) => {
        if (prev.propertyId === nextPropertyId) return prev;
        return {
          ...prev,
          propertyId: nextPropertyId,
          roomId: '',
        };
      });
      clearFieldError('propertyId');
      clearFieldError('roomId');
    },
    [clearFieldError]
  );

  const handleSelectRoom = useCallback(
    (option: SelectableRoomOption) => {
      setForm((prev) => {
        const nextRent =
          !prev.rentAmount.trim() && option.room.rentPerBedPaise && option.room.rentPerBedPaise > 0
            ? formatPaiseAsRupeesString(option.room.rentPerBedPaise)
            : prev.rentAmount;
        return {
          ...prev,
          roomId: option.room.id,
          rentAmount: nextRent,
        };
      });
      clearFieldError('roomId');
      if (option.room.rentPerBedPaise && option.room.rentPerBedPaise > 0) {
        clearFieldError('rentAmount');
      }
    },
    [clearFieldError]
  );

  const handleAddExtraDue = useCallback(() => {
    setForm((prev) => {
      if (prev.extraDues.length >= MAX_EXTRA_DUES_COUNT) {
        return prev;
      }
      dueRowCounterRef.current += 1;
      const newDue: TenantExtraDueInput = {
        id: `extra-due-${Date.now()}-${dueRowCounterRef.current}`,
        category: '',
        customName: '',
        amount: '',
        description: '',
      };
      return { ...prev, extraDues: [...prev.extraDues, newDue] };
    });
    clearFieldError('extraDues');
  }, [clearFieldError]);

  const removeExtraDueById = useCallback((id: string) => {
    setForm((prev) => ({
      ...prev,
      extraDues: prev.extraDues.filter((item) => item.id !== id),
    }));
    setErrors((prev) => {
      if (!prev.extraDueItems?.[id]) return prev;
      const nextItems = { ...prev.extraDueItems };
      delete nextItems[id];
      const next: TenantFormErrors = { ...prev, extraDueItems: nextItems };
      if (Object.keys(nextItems).length === 0) {
        delete next.extraDues;
      }
      return next;
    });
  }, []);

  const handleRequestRemoveDue = useCallback(
    (item: TenantExtraDueInput) => {
      if (hasExtraDueContent(item)) {
        setDeleteConfirmDue(item);
        return;
      }
      removeExtraDueById(item.id);
    },
    [removeExtraDueById]
  );

  const updateExtraDue = useCallback(
    (id: string, patch: Partial<TenantExtraDueInput>) => {
      setForm((prev) => ({
        ...prev,
        extraDues: prev.extraDues.map((item) =>
          item.id === id ? { ...item, ...patch } : item
        ),
      }));
    },
    []
  );

  const handleNext = () => {
    Keyboard.dismiss();
    if (step === 1) {
      const check = validateTenantStep1(form);
      if (!check.valid) {
        setErrors(check.errors);
        return;
      }
      setErrors({});
      setStep(2);
      scrollToTop();
      return;
    }

    if (step === 2) {
      const check = validateTenantStep2(form, {
        properties,
        rooms: usableRooms,
        tenants,
        movedOutTenants,
        excludedTenantIds,
      });
      if (!check.valid) {
        setErrors(check.errors);
        return;
      }
      setErrors({});
      setStep(3);
      scrollToTop();
    }
  };

  const handleBack = () => {
    Keyboard.dismiss();
    if (step === 1) {
      router.back();
      return;
    }
    setStep((prev) => (prev === 3 ? 2 : 1));
    scrollToTop();
  };

  const handleSubmit = () => {
    Keyboard.dismiss();
    if (savingRef.current) return;

    const s3Check = validateTenantStep3(form);
    if (!s3Check.valid) {
      setErrors(s3Check.errors);
      return;
    }

    savingRef.current = true;
    setIsSubmitting(true);

    if (isBookingMode) {
      const actorName =
        [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim() || undefined;
      const bookingInput = {
        propertyId: form.propertyId,
        roomId: form.roomId,
        fullName: form.fullName,
        phoneCountryCode: form.phoneCountryCode,
        phoneNumber: form.phoneNumber,
        email: form.email || undefined,
        gender: form.gender || undefined,
        rentalType: form.rentalType || undefined,
        expectedRentAmount: form.rentAmount || undefined,
        expectedDepositAmount: form.securityDeposit || undefined,
        expectedMoveInDate: form.joiningDate,
        actorName,
      };

      const bookingResult = editBookingId
        ? updateBooking(editBookingId, bookingInput)
        : addBooking(bookingInput);

      if (!bookingResult.ok) {
        savingRef.current = false;
        setIsSubmitting(false);
        if (bookingResult.errors) {
          const mappedErrors: TenantFormErrors = {};
          let targetStep: TenantFormStep | null = null;
          if (bookingResult.errors.fullName) {
            mappedErrors.fullName = bookingResult.errors.fullName;
            targetStep = 1;
          }
          if (bookingResult.errors.phoneNumber) {
            mappedErrors.phoneNumber = bookingResult.errors.phoneNumber;
            targetStep = targetStep ?? 1;
          }
          if (bookingResult.errors.email) {
            mappedErrors.email = bookingResult.errors.email;
            targetStep = targetStep ?? 1;
          }
          if (bookingResult.errors.propertyId) {
            mappedErrors.propertyId = bookingResult.errors.propertyId;
            targetStep = targetStep ?? 2;
          }
          if (bookingResult.errors.roomId) {
            mappedErrors.roomId = bookingResult.errors.roomId;
            targetStep = targetStep ?? 2;
          }
          if (bookingResult.errors.expectedMoveInDate) {
            mappedErrors.joiningDate = bookingResult.errors.expectedMoveInDate;
            targetStep = targetStep ?? 2;
          }
          setErrors(mappedErrors);
          if (targetStep && targetStep !== step) {
            setStep(targetStep);
            scrollToTop();
            return;
          }
        }
        setNotice({
          title: editBookingId ? 'Cannot Update Booking' : 'Cannot Create Booking',
          message: bookingResult.message,
        });
        return;
      }

      savingRef.current = false;
      setIsSubmitting(false);
      router.back();
      return;
    }

    const result = addTenant(
      form,
      linkedBookingId ? { bookingId: linkedBookingId } : undefined
    );
    if (!result.ok) {
      savingRef.current = false;
      setIsSubmitting(false);
      if (result.errors) {
        setErrors(result.errors);
      }
      if (result.firstInvalidStep && result.firstInvalidStep !== step) {
        setStep(result.firstInvalidStep);
        scrollToTop();
      } else {
        setNotice({
          title: 'Cannot Add Tenant',
          message: result.message,
        });
      }
      return;
    }

    savingRef.current = false;
    setIsSubmitting(false);
    router.back();
  };

  const activeDurationValue: TenantDuration | null =
    durationSheetTarget === 'lockIn'
      ? form.lockInPeriod
      : durationSheetTarget === 'notice'
        ? form.noticePeriod
        : durationSheetTarget === 'agreement'
          ? form.agreementPeriod
          : null;

  const activeDurationPresets =
    durationSheetTarget === 'lockIn'
      ? LOCK_IN_PERIOD_PRESETS
      : durationSheetTarget === 'notice'
        ? NOTICE_PERIOD_PRESETS
        : AGREEMENT_PERIOD_PRESETS;

  const activeDurationTitle =
    durationSheetTarget === 'lockIn'
      ? 'Lock-in Period'
      : durationSheetTarget === 'notice'
        ? 'Notice Period'
        : 'Agreement Period';

  const applyDuration = (target: DurationTarget, duration: TenantDuration | null) => {
    if (target === 'lockIn') {
      setForm((prev) => ({ ...prev, lockInPeriod: duration }));
      clearFieldError('lockInPeriod');
    } else if (target === 'notice') {
      setForm((prev) => ({ ...prev, noticePeriod: duration }));
      clearFieldError('noticePeriod');
    } else if (target === 'agreement') {
      setForm((prev) => ({ ...prev, agreementPeriod: duration }));
      clearFieldError('agreementPeriod');
    }
  };

  const activeDueForCategory = form.extraDues.find((item) => item.id === activeDueCategoryId);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="addTenantBgGrad" />
      <KeyboardAwareForm bottomSafeAreaInset={0}>
        {/* Header */}
        <View style={styles.headerWrap}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={handleBack}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={21} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {isEditingBooking ? 'Edit Booking' : isBookingMode ? 'New Booking' : 'Add Tenant'}
            </Text>
          </View>

          <View style={styles.headerDivider} />

          {/* 3-Step Progress Indicator */}
          <View style={styles.stepperInner}>
            <View pointerEvents="none" style={styles.stepConnectorsLayer}>
              {TENANT_STEPS.slice(0, -1).map((item, idx) => {
                const nextStep = TENANT_STEPS[idx + 1];
                const isConnectorActive = step >= nextStep.id;
                return (
                  <View key={`${item.id}-${nextStep.id}`} style={styles.stepConnectorSlot}>
                    <View
                      style={[
                        styles.stepConnectorLine,
                        isConnectorActive && styles.stepConnectorActive,
                      ]}
                    />
                  </View>
                );
              })}
            </View>
            {TENANT_STEPS.map((item) => {
              const isCurrent = step === item.id;
              const isCompleted = step > item.id;
              const canJumpBack = item.id < step;
              const stepHeading = STEP_INDICATOR_LABELS[item.id] ?? item.label;
              return (
                <View key={item.id} style={styles.stepItemWrap}>
                  <Pressable
                    disabled={!canJumpBack}
                    onPress={() => {
                      if (canJumpBack) {
                        Keyboard.dismiss();
                        setStep(item.id);
                        scrollToTop();
                      }
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isCurrent, disabled: !canJumpBack }}
                    style={styles.stepButton}>
                    <View style={styles.stepCircleRow}>
                      <View
                        style={[
                          styles.stepCircle,
                          isCurrent && styles.stepCircleCurrent,
                          isCompleted && styles.stepCircleCompleted,
                          !isCurrent && styles.stepInactive,
                        ]}>
                        {isCompleted ? (
                          <Check size={14} color={Colors.light.primary} strokeWidth={2.6} />
                        ) : (
                          <Text
                            style={[
                              styles.stepNumber,
                              isCurrent && styles.stepNumberActive,
                            ]}>
                            {item.id}
                          </Text>
                        )}
                      </View>
                    </View>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.85}
                      style={[
                        styles.stepLabel,
                        isCurrent && styles.stepLabelCurrent,
                        isCompleted && styles.stepLabelCompleted,
                        !isCurrent && styles.stepInactive,
                      ]}>
                      {stepHeading}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>

        <KeyboardAwareScrollView
          scrollViewRef={scrollViewRef}
          keyboardDismissMode="on-drag"
          style={styles.scrollView}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: scrollBottomPadding },
          ]}>
          <View style={styles.formInner}>
            {step === 1 ? (
              <View style={styles.stepFields}>
                <View style={styles.stepIntro}>
                  <Text style={styles.stepSubHeading}>Basic Information</Text>
                </View>

                {/* 1. Full Name */}
                <View style={styles.field}>
                  <Text style={styles.label}>
                    Full Name <Text style={styles.required}>*</Text>
                  </Text>
                  <TrackedTextInput
                    value={form.fullName}
                    onChangeText={(text) => {
                      setForm((prev) => ({ ...prev, fullName: text }));
                      clearFieldError('fullName');
                    }}
                    placeholder="Enter tenant’s full name"
                    placeholderTextColor={Colors.light.textMuted}
                    autoCapitalize="words"
                    maxLength={MAX_TENANT_NAME_LENGTH}
                    style={[styles.input, Boolean(errors.fullName) && styles.inputError]}
                  />
                  <FieldError message={errors.fullName} />
                </View>

                {/* 2 & 3. Gender and Profession */}
                <View style={styles.twoColRow}>
                  <View style={[styles.field, styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Gender <Text style={styles.required}>*</Text>
                    </Text>
                    <SelectBox
                      value={form.gender}
                      placeholder="Select"
                      accessibilityLabel="Select gender"
                      error={errors.gender}
                      onPress={() => setGenderSheetOpen(true)}
                    />
                    <FieldError message={errors.gender} />
                  </View>

                  <View style={[styles.field, styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Profession <Text style={styles.required}>*</Text>
                    </Text>
                    <SelectBox
                      value={form.profession}
                      placeholder="Select"
                      accessibilityLabel="Select profession"
                      error={errors.profession}
                      onPress={() => setProfessionSheetOpen(true)}
                    />
                    <FieldError message={errors.profession} />
                  </View>
                </View>

                {form.profession === 'Other' ? (
                  <View style={styles.field}>
                    <View style={styles.labelRow}>
                      <Text style={styles.label}>
                        Custom Profession <Text style={styles.required}>*</Text>
                      </Text>
                      <Text style={styles.counter}>
                        {form.customProfession.length}/{MAX_CUSTOM_PROFESSION_LENGTH}
                      </Text>
                    </View>
                    <TrackedTextInput
                      value={form.customProfession}
                      onChangeText={(text) => {
                        setForm((prev) => ({
                          ...prev,
                          customProfession: text.slice(0, MAX_CUSTOM_PROFESSION_LENGTH),
                        }));
                        clearFieldError('customProfession');
                      }}
                      placeholder="Specify profession"
                      placeholderTextColor={Colors.light.textMuted}
                      maxLength={MAX_CUSTOM_PROFESSION_LENGTH}
                      style={[
                        styles.input,
                        Boolean(errors.customProfession) && styles.inputError,
                      ]}
                    />
                    <FieldError message={errors.customProfession} />
                  </View>
                ) : null}

                {/* 4. Phone Number */}
                <View style={styles.field}>
                  <Text style={styles.label}>
                    Phone Number <Text style={styles.required}>*</Text>
                  </Text>
                  <View
                    style={[
                      styles.phoneRow,
                      Boolean(errors.phoneNumber) && styles.inputError,
                    ]}>
                    <View style={styles.countryCodePill}>
                      <Text style={styles.countryCodeText}>
                        {form.phoneCountryCode || DEFAULT_PHONE_COUNTRY_CODE}
                      </Text>
                    </View>
                    <TrackedTextInput
                      value={form.phoneNumber}
                      onChangeText={(text) => {
                        const digits = sanitizeDigits(text, PHONE_DIGIT_LENGTH);
                        setForm((prev) => ({ ...prev, phoneNumber: digits }));
                        clearFieldError('phoneNumber');
                      }}
                      placeholder="10-digit mobile number"
                      placeholderTextColor={Colors.light.textMuted}
                      keyboardType="number-pad"
                      maxLength={PHONE_DIGIT_LENGTH}
                      style={styles.phoneInput}
                    />
                  </View>
                  <FieldError message={errors.phoneNumber} />
                </View>

                {/* 5. Email */}
                <View style={styles.field}>
                  <Text style={styles.label}>Email</Text>
                  <TrackedTextInput
                    value={form.email}
                    onChangeText={(text) => {
                      setForm((prev) => ({ ...prev, email: text }));
                      clearFieldError('email');
                    }}
                    placeholder="Optional email address"
                    placeholderTextColor={Colors.light.textMuted}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={[styles.input, Boolean(errors.email) && styles.inputError]}
                  />
                  <FieldError message={errors.email} />
                </View>

                {/* 6. Permanent Address */}
                <View style={styles.field}>
                  <View style={styles.labelRow}>
                    <Text style={styles.label}>Permanent Address</Text>
                    <Text style={styles.counter}>
                      {form.permanentAddress.length}/{MAX_PERMANENT_ADDRESS_LENGTH}
                    </Text>
                  </View>
                  <TrackedTextInput
                    value={form.permanentAddress}
                    onChangeText={(text) => {
                      setForm((prev) => ({
                        ...prev,
                        permanentAddress: text.slice(0, MAX_PERMANENT_ADDRESS_LENGTH),
                      }));
                      clearFieldError('permanentAddress');
                    }}
                    placeholder="House / street / landmark (optional)"
                    placeholderTextColor={Colors.light.textMuted}
                    multiline
                    textAlignVertical="top"
                    maxLength={MAX_PERMANENT_ADDRESS_LENGTH}
                    style={[
                      styles.input,
                      styles.textArea,
                      Boolean(errors.permanentAddress) && styles.inputError,
                    ]}
                  />
                  <FieldError message={errors.permanentAddress} />
                </View>

                {/* 7 & 8. PIN Code and State */}
                <View style={styles.twoColRow}>
                  <View style={[styles.field, styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      PIN Code
                    </Text>
                    <TrackedTextInput
                      value={form.pincode}
                      onChangeText={(text) => {
                        const digits = sanitizeDigits(text, PINCODE_DIGIT_LENGTH);
                        setForm((prev) => ({ ...prev, pincode: digits }));
                        clearFieldError('pincode');
                      }}
                      placeholder="6-digit PIN"
                      placeholderTextColor={Colors.light.textMuted}
                      keyboardType="number-pad"
                      maxLength={PINCODE_DIGIT_LENGTH}
                      style={[styles.input, Boolean(errors.pincode) && styles.inputError]}
                    />
                    <FieldError message={errors.pincode} />
                  </View>

                  <View style={[styles.field, styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      State
                    </Text>
                    <SelectBox
                      value={selectedState?.name ?? ''}
                      placeholder="Select state"
                      accessibilityLabel="Select state (optional)"
                      error={errors.stateCode}
                      onPress={() => setStateSheetOpen(true)}
                    />
                    <FieldError message={errors.stateCode} />
                  </View>
                </View>

                {/* 9 & 10. City and Area / Locality */}
                <View style={styles.twoColRow}>
                  <View style={[styles.field, styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      City
                    </Text>
                    {form.isCustomCity ? (
                      <View style={styles.customCityWrap}>
                        <TrackedTextInput
                          value={form.city}
                          onChangeText={(text) => {
                            setForm((prev) => ({ ...prev, city: text }));
                            clearFieldError('city');
                          }}
                          placeholder="Enter city"
                          placeholderTextColor={Colors.light.textMuted}
                          style={[
                            styles.input,
                            styles.customCityInput,
                            Boolean(errors.city) && styles.inputError,
                          ]}
                        />
                        <Pressable
                          onPress={() => {
                            Keyboard.dismiss();
                            setForm((prev) => ({ ...prev, city: '', isCustomCity: false }));
                            setCitySheetOpen(true);
                          }}
                          style={({ pressed }) => [styles.changeCityBtn, pressed && styles.pressed]}>
                          <Text style={styles.changeCityText}>List</Text>
                        </Pressable>
                      </View>
                    ) : (
                      <SelectBox
                        value={form.city}
                        placeholder={selectedState ? 'Select city' : 'State first'}
                        accessibilityLabel={
                          selectedState ? 'Select city (optional)' : 'Select a state first'
                        }
                        disabled={!selectedState}
                        error={errors.city}
                        onPress={() => setCitySheetOpen(true)}
                      />
                    )}
                    <FieldError message={errors.city} />
                  </View>

                  <View style={[styles.field, styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Area / Locality
                    </Text>
                    <TrackedTextInput
                      value={form.area}
                      onChangeText={(text) => {
                        setForm((prev) => ({ ...prev, area: text.slice(0, MAX_AREA_LENGTH) }));
                        clearFieldError('area');
                      }}
                      placeholder="Locality"
                      placeholderTextColor={Colors.light.textMuted}
                      maxLength={MAX_AREA_LENGTH}
                      style={[styles.input, Boolean(errors.area) && styles.inputError]}
                    />
                    <FieldError message={errors.area} />
                  </View>
                </View>
              </View>
            ) : null}

            {step === 2 ? (
              <View style={styles.stepFields}>
                <View style={styles.stepIntro}>
                  <Text style={styles.stepSubHeading}>Room &amp; Rent Details</Text>
                </View>

                {/* Row 1: Property & Room Number */}
                <View style={[styles.twoColRow, stackTwoColumn && styles.twoColStacked]}>
                  <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Property <Text style={styles.required}>*</Text>
                    </Text>
                    <SelectBox
                      value={selectedProperty?.name ?? ''}
                      placeholder="Select property"
                      accessibilityLabel="Select property"
                      error={errors.propertyId}
                      onPress={() => setPropertySheetOpen(true)}
                    />
                    <FieldError message={errors.propertyId} />
                  </View>

                  <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Room Number <Text style={styles.required}>*</Text>
                    </Text>
                    <SelectBox
                      value={selectedRoom ? `Room ${selectedRoom.roomNumber}` : ''}
                      placeholder={selectedProperty ? 'Select room' : 'Property first'}
                      accessibilityLabel={
                        selectedRoom && selectedRoomOption
                          ? `Room ${selectedRoom.roomNumber}, ${selectedRoomOption.freeBeds} of ${selectedRoomOption.totalBeds} free`
                          : selectedProperty
                            ? 'Select available room'
                            : 'Select a property first'
                      }
                      disabled={!selectedProperty}
                      error={errors.roomId}
                      onPress={() => setRoomSheetOpen(true)}
                    />
                    <FieldError message={errors.roomId} />
                  </View>
                </View>

                {/* Row 2: Joining Date & Move-out Date */}
                <View style={[styles.twoColRow, stackTwoColumn && styles.twoColStacked]}>
                  <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Joining Date <Text style={styles.required}>*</Text>
                    </Text>
                    <SelectBox
                      value={form.joiningDate ? formatShortDate(form.joiningDate) : ''}
                      placeholder="Select date"
                      accessibilityLabel="Select joining date"
                      error={errors.joiningDate}
                      onPress={() => setDatePickerOpen(true)}
                      trailingIcon={
                        <Calendar size={18} color={Colors.light.primary} strokeWidth={2} />
                      }
                    />
                    <FieldError message={errors.joiningDate} />
                  </View>

                  <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Move-out Date
                    </Text>
                    <SelectBox
                      value={form.moveOutDate ? formatShortDate(form.moveOutDate) : ''}
                      placeholder="Not set"
                      accessibilityLabel="Select Move-out Date"
                      error={errors.moveOutDate}
                      onPress={() => setMoveOutDatePickerOpen(true)}
                      trailingIcon={
                        <Calendar size={18} color={Colors.light.primary} strokeWidth={2} />
                      }
                    />
                    <FieldError message={errors.moveOutDate} />
                  </View>
                </View>

                {/* Row 3: Lock-in Period & Notice Period */}
                <View style={[styles.twoColRow, stackTwoColumn && styles.twoColStacked]}>
                  <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Lock-in Period
                    </Text>
                    <SelectBox
                      value={form.lockInPeriod?.label ?? ''}
                      placeholder="Optional"
                      error={errors.lockInPeriod}
                      onPress={() => setDurationSheetTarget('lockIn')}
                    />
                    <FieldError message={errors.lockInPeriod} />
                  </View>

                  <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                    <Text style={styles.label} numberOfLines={1}>
                      Notice Period
                    </Text>
                    <SelectBox
                      value={form.noticePeriod?.label ?? ''}
                      placeholder="Optional"
                      error={errors.noticePeriod}
                      onPress={() => setDurationSheetTarget('notice')}
                    />
                    <FieldError message={errors.noticePeriod} />
                  </View>
                </View>

                {/* Row 4: Agreement Period (full width) */}
                <View style={styles.field}>
                  <Text style={styles.label}>Agreement Period</Text>
                  <SelectBox
                    value={form.agreementPeriod?.label ?? ''}
                    placeholder="Optional"
                    error={errors.agreementPeriod}
                    onPress={() => setDurationSheetTarget('agreement')}
                  />
                  <FieldError message={errors.agreementPeriod} />
                </View>

                {/* Row 5: Rental Type (full width) */}
                <View style={styles.field}>
                  <Text style={styles.label}>
                    Rental Type <Text style={styles.required}>*</Text>
                  </Text>
                  <SelectBox
                    value={form.rentalType}
                    placeholder="Select"
                    error={errors.rentalType}
                    onPress={() => setRentalTypeSheetOpen(true)}
                  />
                  <FieldError message={errors.rentalType} />
                </View>
              </View>
            ) : null}

            {step === 3 ? (
              <View style={styles.stepFields}>
                <View style={styles.stepIntro}>
                  <Text style={styles.stepSubHeading}>Rent &amp; Money Details</Text>
                </View>

                {/* 1. Rent Amount */}
                <View style={styles.field}>
                  <Text style={styles.label}>
                    Rent Amount <Text style={styles.required}>*</Text>
                  </Text>
                  <View
                    style={[
                      styles.moneyInputWrap,
                      Boolean(errors.rentAmount) && styles.inputError,
                    ]}>
                    <IndianRupee size={16} color={Colors.light.textSecondary} strokeWidth={2.2} />
                    <TextInput
                      value={form.rentAmount}
                      onChangeText={(text) => {
                        setForm((prev) => ({ ...prev, rentAmount: filterMoneyInput(text) }));
                        clearFieldError('rentAmount');
                      }}
                      placeholder="0"
                      placeholderTextColor={Colors.light.textMuted}
                      keyboardType="decimal-pad"
                      style={styles.moneyInput}
                    />
                  </View>
                  <FieldError message={errors.rentAmount} />
                </View>

                {/* 2. Rent Cycle (side-by-side) */}
                <View style={styles.field}>
                  <View style={[styles.twoColRow, stackTwoColumn && styles.twoColStacked]}>
                    <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                      <Text style={styles.label} numberOfLines={1}>
                        Rent Cycle <Text style={styles.required}>*</Text>
                      </Text>
                      <Pressable
                        onPress={() => {
                          Keyboard.dismiss();
                          setForm((prev) => ({
                            ...prev,
                            rentBillingCycleType: 'day_of_month',
                            rentBillingCycleDay: 1,
                          }));
                          clearFieldError('rentBillingCycle');
                        }}
                        accessibilityRole="radio"
                        accessibilityLabel="Rent Cycle Month (1st - 1st)"
                        accessibilityState={{ checked: isMonthFirstCycle }}
                        style={({ pressed }) => [
                          styles.cycleOptionBox,
                          isMonthFirstCycle && styles.cycleOptionBoxSelected,
                          Boolean(errors.rentBillingCycle) && styles.inputError,
                          pressed && styles.pressed,
                        ]}>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.8}
                          style={[
                            styles.cycleOptionText,
                            isMonthFirstCycle && styles.cycleOptionTextSelected,
                          ]}>
                          Month (1st - 1st)
                        </Text>
                      </Pressable>
                    </View>

                    <View style={[styles.field, !stackTwoColumn && styles.halfField]}>
                      <Text style={styles.label} numberOfLines={1}>
                        Custom Cycle Date
                      </Text>
                      <Pressable
                        onPress={() => {
                          Keyboard.dismiss();
                          setBillingCycleSheetOpen(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Select Custom Cycle Date"
                        accessibilityState={{ selected: isCustomCycleSelected }}
                        style={({ pressed }) => [
                          styles.cycleOptionBox,
                          isCustomCycleSelected && styles.cycleOptionBoxSelected,
                          Boolean(errors.rentBillingCycle) && styles.inputError,
                          pressed && styles.pressed,
                        ]}>
                        <Text
                          numberOfLines={1}
                          adjustsFontSizeToFit
                          minimumFontScale={0.78}
                          style={[
                            styles.cycleOptionText,
                            !isCustomCycleSelected && styles.selectPlaceholder,
                            isCustomCycleSelected && styles.cycleOptionTextSelected,
                          ]}>
                          {isCustomCycleSelected ? billingCycleLabel : 'Select date'}
                        </Text>
                        <Calendar size={18} color={Colors.light.primary} strokeWidth={2} />
                      </Pressable>
                    </View>
                  </View>
                  <FieldError message={errors.rentBillingCycle} />
                  {billingCyclePreview ? (
                    <View style={styles.cyclePreview}>
                      <Text style={styles.cyclePreviewText}>{billingCyclePreview}</Text>
                    </View>
                  ) : null}
                </View>

                {/* 3. Security Deposit */}
                <View style={styles.field}>
                  <Text style={styles.label}>
                    Security Deposit <Text style={styles.required}>*</Text>
                  </Text>
                  <View
                    style={[
                      styles.moneyInputWrap,
                      Boolean(errors.securityDeposit) && styles.inputError,
                    ]}>
                    <IndianRupee size={16} color={Colors.light.textSecondary} strokeWidth={2.2} />
                    <TextInput
                      value={form.securityDeposit}
                      onChangeText={(text) => {
                        setForm((prev) => ({
                          ...prev,
                          securityDeposit: filterMoneyInput(text),
                        }));
                        clearFieldError('securityDeposit');
                      }}
                      placeholder="0 (allowed if no deposit)"
                      placeholderTextColor={Colors.light.textMuted}
                      keyboardType="decimal-pad"
                      style={styles.moneyInput}
                    />
                  </View>
                  <FieldError message={errors.securityDeposit} />
                </View>

                {/* 4. Compact Joining Date Summary (read-only) */}
                <View style={styles.summaryStrip}>
                  <Calendar size={15} color={Colors.light.primary} strokeWidth={2} />
                  <Text style={styles.summaryStripLabel}>Joining Date:</Text>
                  <Text style={styles.summaryStripValue}>
                    {form.joiningDate ? formatShortDate(form.joiningDate) : 'Not set'}
                  </Text>
                </View>

                {/* 5. Extra Dues */}
                <View style={styles.extraDuesSection}>
                  <View style={styles.extraDuesHeader}>
                    <Text style={styles.sectionHeading}>Extra Dues (Optional)</Text>
                    <Text style={styles.counter}>
                      {form.extraDues.length}/{MAX_EXTRA_DUES_COUNT}
                    </Text>
                  </View>

                  {form.extraDues.map((due, index) => {
                    const rowErr = errors.extraDueItems?.[due.id];
                    return (
                      <View key={due.id} style={styles.dueCard}>
                        <View style={styles.dueCardHeader}>
                          <Text style={styles.dueCardTitle}>Extra Due #{index + 1}</Text>
                          <Pressable
                            onPress={() => handleRequestRemoveDue(due)}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={`Remove Extra Due ${index + 1}`}
                            style={({ pressed }) => [styles.deleteDueBtn, pressed && styles.pressed]}>
                            <Trash2 size={16} color={Colors.light.expense} strokeWidth={2} />
                          </Pressable>
                        </View>

                        <View style={styles.field}>
                          <Text style={styles.smallLabel}>
                            Category <Text style={styles.required}>*</Text>
                          </Text>
                          <SelectBox
                            value={due.category}
                            placeholder="Select due category"
                            error={rowErr?.category}
                            onPress={() => setActiveDueCategoryId(due.id)}
                          />
                          <FieldError message={rowErr?.category} />
                        </View>

                        {due.category === 'Other' ? (
                          <View style={styles.field}>
                            <View style={styles.labelRow}>
                              <Text style={styles.smallLabel}>
                                Custom Due Name <Text style={styles.required}>*</Text>
                              </Text>
                              <Text style={styles.counter}>
                                {due.customName.length}/{MAX_DUE_CUSTOM_NAME_LENGTH}
                              </Text>
                            </View>
                            <TextInput
                              value={due.customName}
                              onChangeText={(text) => {
                                updateExtraDue(due.id, {
                                  customName: text.slice(0, MAX_DUE_CUSTOM_NAME_LENGTH),
                                });
                                clearDueItemError(due.id, 'customName');
                              }}
                              placeholder="e.g. Key replacement"
                              placeholderTextColor={Colors.light.textMuted}
                              maxLength={MAX_DUE_CUSTOM_NAME_LENGTH}
                              style={[
                                styles.input,
                                Boolean(rowErr?.customName) && styles.inputError,
                              ]}
                            />
                            <FieldError message={rowErr?.customName} />
                          </View>
                        ) : null}

                        <View style={styles.field}>
                          <Text style={styles.smallLabel}>
                            Amount <Text style={styles.required}>*</Text>
                          </Text>
                          <View
                            style={[
                              styles.moneyInputWrap,
                              Boolean(rowErr?.amount) && styles.inputError,
                            ]}>
                            <IndianRupee
                              size={15}
                              color={Colors.light.textSecondary}
                              strokeWidth={2.2}
                            />
                            <TextInput
                              value={due.amount}
                              onChangeText={(text) => {
                                updateExtraDue(due.id, { amount: filterMoneyInput(text) });
                                clearDueItemError(due.id, 'amount');
                              }}
                              placeholder="0"
                              placeholderTextColor={Colors.light.textMuted}
                              keyboardType="decimal-pad"
                              style={styles.moneyInput}
                            />
                          </View>
                          <FieldError message={rowErr?.amount} />
                        </View>

                        <View style={styles.field}>
                          <View style={styles.labelRow}>
                            <Text style={styles.smallLabel}>Description</Text>
                            <Text style={styles.counter}>
                              {due.description.length}/{MAX_DUE_DESCRIPTION_LENGTH}
                            </Text>
                          </View>
                          <TextInput
                            value={due.description}
                            onChangeText={(text) => {
                              updateExtraDue(due.id, {
                                description: text.slice(0, MAX_DUE_DESCRIPTION_LENGTH),
                              });
                              clearDueItemError(due.id, 'description');
                            }}
                            placeholder="Optional notes"
                            placeholderTextColor={Colors.light.textMuted}
                            maxLength={MAX_DUE_DESCRIPTION_LENGTH}
                            style={[
                              styles.input,
                              Boolean(rowErr?.description) && styles.inputError,
                            ]}
                          />
                          <FieldError message={rowErr?.description} />
                        </View>
                      </View>
                    );
                  })}

                  <FieldError message={errors.extraDues} />

                  <Pressable
                    onPress={handleAddExtraDue}
                    disabled={form.extraDues.length >= MAX_EXTRA_DUES_COUNT}
                    accessibilityRole="button"
                    accessibilityState={{
                      disabled: form.extraDues.length >= MAX_EXTRA_DUES_COUNT,
                    }}
                    style={({ pressed }) => [
                      styles.addDueBtn,
                      form.extraDues.length >= MAX_EXTRA_DUES_COUNT && styles.addDueBtnDisabled,
                      pressed &&
                        form.extraDues.length < MAX_EXTRA_DUES_COUNT &&
                        styles.pressed,
                    ]}>
                    <Plus
                      size={17}
                      color={
                        form.extraDues.length >= MAX_EXTRA_DUES_COUNT
                          ? Colors.light.textSecondary
                          : Colors.light.primary
                      }
                      strokeWidth={2.2}
                    />
                    <Text
                      style={[
                        styles.addDueBtnText,
                        form.extraDues.length >= MAX_EXTRA_DUES_COUNT &&
                          styles.addDueBtnTextDisabled,
                      ]}>
                      {form.extraDues.length >= MAX_EXTRA_DUES_COUNT
                        ? `Maximum ${MAX_EXTRA_DUES_COUNT} Extra Dues Added`
                        : 'Add Extra Due'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        </KeyboardAwareScrollView>
      </KeyboardAwareForm>

      {/* Single sticky bottom footer anchored at screen bottom behind the keyboard */}
      <View
        onLayout={(event) => {
          const measured = Math.ceil(event.nativeEvent.layout.height);
          if (measured > 0) {
            setFooterHeight((prev) => (prev === measured ? prev : measured));
          }
        }}
        style={[
          styles.stickyFooter,
          {
            paddingBottom: footerBottomPadding,
            paddingLeft: Math.max(insets.left, Spacing.three),
            paddingRight: Math.max(insets.right, Spacing.three),
          },
        ]}>
        <View style={styles.footerInner}>
          {step > 1 ? (
            <Pressable
              onPress={handleBack}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.secondaryBtnText}>Back</Text>
            </Pressable>
          ) : null}

          {step < 3 ? (
            <Pressable
              onPress={handleNext}
              accessibilityRole="button"
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
              <Text style={styles.primaryBtnText}>Next</Text>
            </Pressable>
          ) : (
            <Pressable
              onPress={handleSubmit}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel={
                isEditingBooking ? 'Save Changes' : isBookingMode ? 'Save Booking' : 'Add Tenant'
              }
              style={({ pressed }) => [
                styles.primaryBtn,
                isSubmitting && styles.primaryBtnDisabled,
                pressed && !isSubmitting && styles.pressed,
              ]}>
              <Text style={styles.primaryBtnText}>
                {isSubmitting
                  ? 'Saving...'
                  : isEditingBooking
                    ? 'Save Changes'
                    : isBookingMode
                      ? 'Save Booking'
                      : 'Add Tenant'}
              </Text>
            </Pressable>
          )}
        </View>
      </View>

      {/* Step 1 Pickers */}
      <TenantOptionSheet
        visible={genderSheetOpen}
        title="Select Gender"
        options={TENANT_GENDER_OPTIONS.map((value) => ({ value, label: value }))}
        selectedValue={form.gender}
        onSelect={(value) => {
          setForm((prev) => ({ ...prev, gender: value as TenantGender }));
          clearFieldError('gender');
        }}
        onClose={() => setGenderSheetOpen(false)}
      />

      <TenantOptionSheet
        visible={professionSheetOpen}
        title="Select Profession"
        options={TENANT_PROFESSION_OPTIONS.map((value) => ({ value, label: value }))}
        selectedValue={form.profession}
        onSelect={(value) => {
          const next = value as TenantProfessionOption;
          setForm((prev) => ({
            ...prev,
            profession: next,
            customProfession: next === 'Other' ? prev.customProfession : '',
          }));
          clearFieldError('profession');
          if (next !== 'Other') clearFieldError('customProfession');
        }}
        onClose={() => setProfessionSheetOpen(false)}
      />

      <TenantStateSheet
        visible={stateSheetOpen}
        selectedStateCode={form.stateCode}
        onSelect={(state) => {
          setForm((prev) => ({
            ...prev,
            stateCode: state.code,
            city: prev.stateCode === state.code ? prev.city : '',
            isCustomCity: prev.stateCode === state.code ? prev.isCustomCity : false,
          }));
          clearFieldError('stateCode');
          clearFieldError('city');
        }}
        onClose={() => setStateSheetOpen(false)}
      />

      <TenantCitySheet
        visible={citySheetOpen}
        stateCode={form.stateCode}
        stateName={selectedState?.name ?? ''}
        selectedCity={form.city}
        isCustomCity={form.isCustomCity}
        onSelectCity={(city) => {
          setForm((prev) => ({ ...prev, city, isCustomCity: false }));
          clearFieldError('city');
        }}
        onSelectOther={() => {
          setForm((prev) => ({ ...prev, city: '', isCustomCity: true }));
          clearFieldError('city');
        }}
        onClose={() => setCitySheetOpen(false)}
      />

      {/* Step 2 Pickers */}
      <TenantPropertySelectionSheet
        visible={propertySheetOpen}
        properties={properties}
        selectedPropertyId={form.propertyId}
        onSelect={handleSelectProperty}
        onAddNewProperty={openAddPropertyModal}
        onClose={() => setPropertySheetOpen(false)}
      />

      <TenantRoomSelectionSheet
        visible={roomSheetOpen}
        propertyName={selectedProperty?.name ?? ''}
        roomOptions={availableRoomOptions}
        selectedRoomId={form.roomId}
        onSelect={handleSelectRoom}
        onClose={() => setRoomSheetOpen(false)}
      />

      <TenantDatePickerModal
        visible={datePickerOpen}
        value={form.joiningDate}
        onSelect={(date) => {
          setForm((prev) => ({ ...prev, joiningDate: date }));
          clearFieldError('joiningDate');
        }}
        onClose={() => setDatePickerOpen(false)}
      />

      <MoveOutDatePickerModal
        visible={moveOutDatePickerOpen}
        value={form.moveOutDate ?? ''}
        minDate={form.joiningDate}
        onSelect={(date) => {
          setForm((prev) => ({ ...prev, moveOutDate: date }));
          clearFieldError('moveOutDate');
        }}
        onClear={() => {
          setForm((prev) => ({ ...prev, moveOutDate: '' }));
          clearFieldError('moveOutDate');
        }}
        onClose={() => setMoveOutDatePickerOpen(false)}
      />

      <TenantDurationSheet
        visible={durationSheetTarget !== null}
        title={activeDurationTitle}
        presets={activeDurationPresets}
        selected={activeDurationValue}
        allowClear={durationSheetTarget !== null}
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
        options={TENANT_RENTAL_TYPE_OPTIONS.map((value) => ({ value, label: value }))}
        selectedValue={form.rentalType}
        onSelect={(value) => {
          setForm((prev) => ({ ...prev, rentalType: value as TenantRentalType }));
          clearFieldError('rentalType');
        }}
        onClose={() => setRentalTypeSheetOpen(false)}
      />

      {/* Step 3 Pickers */}
      <BillingCycleSheet
        visible={billingCycleSheetOpen}
        cycleType={form.rentBillingCycleType}
        cycleDay={form.rentBillingCycleDay}
        joiningDate={form.joiningDate}
        onSelectDay={(day) => {
          setForm((prev) => ({
            ...prev,
            rentBillingCycleType: 'day_of_month',
            rentBillingCycleDay: day,
          }));
          clearFieldError('rentBillingCycle');
        }}
        onSelectMonthEnd={() => {
          setForm((prev) => ({
            ...prev,
            rentBillingCycleType: 'month_end',
            rentBillingCycleDay: null,
          }));
          clearFieldError('rentBillingCycle');
        }}
        onClose={() => setBillingCycleSheetOpen(false)}
      />

      <TenantOptionSheet
        visible={activeDueCategoryId !== null}
        title="Due Category"
        options={EXTRA_DUE_CATEGORY_OPTIONS.map((value) => ({ value, label: value }))}
        selectedValue={activeDueForCategory?.category ?? ''}
        onSelect={(value) => {
          if (!activeDueCategoryId) return;
          const cat = value as TenantExtraDueCategory;
          updateExtraDue(activeDueCategoryId, {
            category: cat,
            customName: cat === 'Other' ? (activeDueForCategory?.customName ?? '') : '',
          });
          clearDueItemError(activeDueCategoryId, 'category');
          if (cat !== 'Other') clearDueItemError(activeDueCategoryId, 'customName');
        }}
        onClose={() => setActiveDueCategoryId(null)}
      />

      <ConfirmDeleteDueModal
        visible={deleteConfirmDue !== null}
        label={deleteConfirmDue ? getExtraDueDisplayLabel(deleteConfirmDue) : ''}
        onCancel={() => setDeleteConfirmDue(null)}
        onConfirm={() => {
          if (deleteConfirmDue) {
            removeExtraDueById(deleteConfirmDue.id);
          }
          setDeleteConfirmDue(null);
        }}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  headerWrap: {
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.three,
    gap: 12,
    alignItems: 'center',
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerDivider: {
    width: '100%',
    maxWidth: MaxContentWidth,
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
    alignSelf: 'center',
  },
  backBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: Colors.light.text,
  },
  stepperInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    alignSelf: 'center',
    position: 'relative',
  },
  stepItemWrap: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
  },
  stepButton: {
    width: '100%',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
  },
  stepCircleRow: {
    width: '100%',
    height: STEP_CIRCLE_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  stepCircle: {
    width: STEP_CIRCLE_SIZE,
    height: STEP_CIRCLE_SIZE,
    borderRadius: STEP_CIRCLE_SIZE / 2,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: HEADER_SUBTLE_BLUE_BG,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  stepCircleCurrent: {
    borderWidth: 1.5,
    borderColor: Colors.light.primary,
    backgroundColor: HEADER_SUBTLE_BLUE_BG,
  },
  stepCircleCompleted: {
    borderWidth: 1.5,
    borderColor: Colors.light.primary,
    backgroundColor: HEADER_SUBTLE_BLUE_BG,
  },
  stepNumber: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  stepNumberActive: {
    color: Colors.light.primary,
  },
  stepLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  stepLabelCurrent: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  stepLabelCompleted: {
    color: Colors.light.text,
    fontWeight: '500',
  },
  stepConnectorsLayer: {
    position: 'absolute',
    top: 0,
    left: '16.6667%',
    right: '16.6667%',
    height: STEP_CIRCLE_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepConnectorSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepConnectorLine: {
    width: '36%',
    height: STEP_CONNECTOR_HEIGHT,
    borderRadius: STEP_CONNECTOR_HEIGHT / 2,
    backgroundColor: Colors.light.border,
  },
  stepConnectorActive: {
    backgroundColor: Colors.light.primary,
  },
  stepInactive: {
    opacity: 0.4,
  },
  scrollView: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    flexGrow: 1,
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
  },
  formInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  stepFields: {
    gap: 16,
  },
  stepIntro: {
    marginBottom: 2,
  },
  stepSubHeading: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '500',
    color: Colors.light.text,
  },
  twoColRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  halfField: {
    flex: 1,
    minWidth: 0,
  },
  field: {
    gap: 6,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  smallLabel: {
    fontSize: 13,
    lineHeight: 17.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  required: {
    color: Colors.light.expenseText,
  },
  counter: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  input: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
  },
  textArea: {
    height: 84,
    paddingTop: 12,
    paddingBottom: 12,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  selectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  selectBoxDisabled: {
    backgroundColor: Colors.light.backgroundElement,
  },
  selectText: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
  },
  selectPlaceholder: {
    color: Colors.light.textMuted,
  },
  selectTextDisabled: {
    color: Colors.light.textSecondary,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
  },
  countryCodePill: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    backgroundColor: '#F3EAE4',
    borderRightWidth: 1,
    borderRightColor: '#E0D1C7',
  },
  countryCodeText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#6D4C41',
    fontVariant: ['tabular-nums'],
  },
  phoneInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  customCityWrap: {
    flexDirection: 'row',
    gap: 8,
  },
  customCityInput: {
    flex: 1,
    minWidth: 0,
  },
  changeCityBtn: {
    minHeight: 50,
    paddingHorizontal: 10,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeCityText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 12,
  },
  twoColStacked: {
    flexDirection: 'column',
  },
  halfField: {
    flex: 1,
    minWidth: 0,
  },
  moneyInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
  },
  moneyInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  cycleOptionBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  cycleOptionBoxSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  cycleOptionText: {
    flex: 1,
    fontSize: 14.5,
    fontWeight: '500',
    color: Colors.light.text,
  },
  cycleOptionTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  cyclePreview: {
    backgroundColor: Colors.light.primaryMuted,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  cyclePreviewText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.primary,
    fontWeight: '500',
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  summaryStripLabel: {
    fontSize: 13,
    color: Colors.light.textSecondary,
    fontWeight: '500',
  },
  summaryStripValue: {
    fontSize: 13.5,
    color: Colors.light.text,
    fontWeight: '600',
  },
  extraDuesSection: {
    gap: 12,
    marginTop: 4,
  },
  extraDuesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionHeading: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  dueCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    padding: 14,
    gap: 12,
  },
  dueCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dueCardTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  deleteDueBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Colors.light.expenseMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addDueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1.2,
    borderColor: Colors.light.primary,
    borderStyle: 'dashed',
    backgroundColor: Colors.light.primaryMuted,
  },
  addDueBtnDisabled: {
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.backgroundElement,
  },
  addDueBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  addDueBtnTextDisabled: {
    color: Colors.light.textSecondary,
  },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingTop: 12,
    alignItems: 'center',
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    gap: 12,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  primaryBtn: {
    flex: 2,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  calendarBackdrop: {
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
  pressed: {
    opacity: 0.72,
  },
});
