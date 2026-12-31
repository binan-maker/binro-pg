import {
  AlertTriangle,
  ArrowDown,
  BedSingle,
  Building2,
  Check,
  ChevronDown,
  X,
} from 'lucide-react-native';
import { useEffect, useMemo, useRef, useState } from 'react';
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

import { DateInputField } from '@/components/finance/date-input-field';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Spacing, Typography } from '@/constants/theme';
import {
  AGREEMENT_PERIOD_PRESETS,
  LOCK_IN_PERIOD_PRESETS,
  NOTICE_PERIOD_PRESETS,
  TENANT_RENTAL_TYPE_OPTIONS,
  getAvailableRoomsForProperty,
} from '@/lib/tenant-form';
import {
  DUE_CATEGORY_OPTIONS,
  type DueCategory,
  type MockFinancialRecord,
  type MockProperty,
  type MockRoom,
  type MockTenant,
  type TenantDuration,
  type TenantRentalType,
} from '@/types/home';
import type {
  MovedOutTenantRecord,
  UpdateMockDueInput,
  UpdateTenantProfileInput,
} from '@/types/tenants';
import { isValidDateString } from '@/utils/finance';

/* -------------------------------------------------------------------------- */
/*                          Reusable Confirm Modal                            */
/* -------------------------------------------------------------------------- */

export function TenantConfirmModal({
  visible,
  title,
  message,
  confirmLabel,
  destructive = false,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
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
      <View style={styles.centerBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onCancel} />
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <View
            style={[
              styles.dialogIconWrap,
              destructive ? styles.dialogIconDanger : styles.dialogIconPrimary,
            ]}>
            <AlertTriangle
              size={22}
              color={destructive ? Colors.light.expenseText : Colors.light.primary}
              strokeWidth={2}
            />
          </View>
          <Text style={styles.dialogTitle}>{title}</Text>
          <Text style={styles.dialogMessage}>{message}</Text>
          <View style={styles.dialogBtnRow}>
            <Pressable
              onPress={onCancel}
              accessibilityRole="button"
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable
              onPress={onConfirm}
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.primaryBtn,
                destructive && styles.dangerBtn,
                pressed && styles.pressed,
              ]}>
              <Text style={styles.primaryBtnText}>{confirmLabel}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                         Edit Rental Details Sheet                          */
/* -------------------------------------------------------------------------- */

function DurationChipRow({
  options,
  selected,
  onSelect,
}: {
  options: readonly TenantDuration[];
  selected: TenantDuration | null | undefined;
  onSelect: (duration: TenantDuration) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.chipRow}>
      {options.map((opt) => {
        const isSelected = selected?.value === opt.value && selected?.unit === opt.unit;
        return (
          <Pressable
            key={`${opt.value}-${opt.unit}`}
            onPress={() => onSelect(opt)}
            style={[styles.chip, isSelected && styles.chipSelected]}>
            <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function EditRentalDetailsSheet({
  visible,
  tenant,
  onClose,
  onSave,
}: {
  visible: boolean;
  tenant: MockTenant;
  onClose: () => void;
  onSave: (patch: UpdateTenantProfileInput) => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [rentText, setRentText] = useState('');
  const [depositText, setDepositText] = useState('');
  const [rentalType, setRentalType] = useState<TenantRentalType | undefined>(tenant.rentalType);
  const [lockInPeriod, setLockInPeriod] = useState<TenantDuration | undefined>(tenant.lockInPeriod);
  const [noticePeriod, setNoticePeriod] = useState<TenantDuration | undefined>(tenant.noticePeriod);
  const [agreementPeriod, setAgreementPeriod] = useState<TenantDuration | null | undefined>(
    tenant.agreementPeriod
  );
  const [joiningDate, setJoiningDate] = useState(tenant.joiningDate ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible) return;
    setRentText(tenant.rentAmount !== undefined ? String(tenant.rentAmount) : '');
    setDepositText(tenant.securityDeposit !== undefined ? String(tenant.securityDeposit) : '');
    setRentalType(tenant.rentalType);
    setLockInPeriod(tenant.lockInPeriod);
    setNoticePeriod(tenant.noticePeriod);
    setAgreementPeriod(tenant.agreementPeriod);
    setJoiningDate(tenant.joiningDate ?? '');
    setError(null);
  }, [visible, tenant]);

  const handleSave = () => {
    const parsedRent = rentText.trim() ? Number(rentText.replace(/,/g, '')) : undefined;
    if (parsedRent !== undefined && (!Number.isFinite(parsedRent) || parsedRent < 0)) {
      setError('Enter a valid rent amount.');
      return;
    }
    const parsedDeposit = depositText.trim() ? Number(depositText.replace(/,/g, '')) : undefined;
    if (parsedDeposit !== undefined && (!Number.isFinite(parsedDeposit) || parsedDeposit < 0)) {
      setError('Enter a valid security deposit amount.');
      return;
    }
    if (joiningDate.trim() && !isValidDateString(joiningDate.trim())) {
      setError('Enter a valid move-in date (YYYY-MM-DD).');
      return;
    }
    onSave({
      rentAmount: parsedRent,
      securityDeposit: parsedDeposit,
      rentalType,
      lockInPeriod,
      noticePeriod,
      agreementPeriod,
      joiningDate: joiningDate.trim() || undefined,
    });
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close edit rental details"
      sheetStyle={[
        styles.sheet,
        {
          maxHeight: Math.round(height * 0.88),
          paddingBottom: Math.max(insets.bottom, Spacing.three),
        },
      ]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.handle} />
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Edit Rental Details</Text>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.formScroll}>
          <View style={styles.rowTwo}>
            <View style={[styles.field, styles.flexOne]}>
              <Text style={styles.label}>Rent Amount (₹)</Text>
              <TextInput
                value={rentText}
                onChangeText={setRentText}
                placeholder="0"
                placeholderTextColor={Colors.light.textMuted}
                keyboardType="decimal-pad"
                style={styles.input}
              />
            </View>
            <View style={[styles.field, styles.flexOne]}>
              <Text style={styles.label}>Security Deposit (₹)</Text>
              <TextInput
                value={depositText}
                onChangeText={setDepositText}
                placeholder="0"
                placeholderTextColor={Colors.light.textMuted}
                keyboardType="decimal-pad"
                style={styles.input}
              />
            </View>
          </View>

          <DateInputField
            label="Move-in Date"
            value={joiningDate}
            onChange={(val) => {
              setJoiningDate(val);
              if (error) setError(null);
            }}
          />

          <View style={styles.field}>
            <Text style={styles.label}>Rental Type</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {TENANT_RENTAL_TYPE_OPTIONS.map((type) => {
                const isSelected = rentalType === type;
                return (
                  <Pressable
                    key={type}
                    onPress={() => setRentalType(type)}
                    style={[styles.chip, isSelected && styles.chipSelected]}>
                    <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                      {type}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Lock-in Period</Text>
            <DurationChipRow
              options={LOCK_IN_PERIOD_PRESETS}
              selected={lockInPeriod}
              onSelect={setLockInPeriod}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Notice Period</Text>
            <DurationChipRow
              options={NOTICE_PERIOD_PRESETS}
              selected={noticePeriod}
              onSelect={setNoticePeriod}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Agreement Period</Text>
            <DurationChipRow
              options={AGREEMENT_PERIOD_PRESETS}
              selected={agreementPeriod}
              onSelect={setAgreementPeriod}
            />
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <Pressable
            onPress={handleSave}
            accessibilityRole="button"
            style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed]}>
            <Text style={styles.primaryBtnText}>Save Rental Details</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Shift Room Sheet                              */
/* -------------------------------------------------------------------------- */

const SHIFT_DISABLED_BTN = '#B8BAC0';

export function ShiftTenantRoomSheet({
  visible,
  tenant,
  properties,
  rooms,
  tenants,
  movedOutTenants,
  excludedTenantIds,
  propertyNames,
  onClose,
  onShiftRoom,
}: {
  visible: boolean;
  tenant: MockTenant;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants?: readonly MovedOutTenantRecord[];
  excludedTenantIds?: ReadonlySet<string>;
  propertyNames: ReadonlyMap<string, string>;
  onClose: () => void;
  onShiftRoom: (targetRoomId: string, targetPropertyId?: string) => { ok: boolean; message?: string };
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [selectedPropertyId, setSelectedPropertyId] = useState('');
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false);
  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!visible) {
      setPropertyPickerOpen(false);
      setRoomPickerOpen(false);
      submittingRef.current = false;
      return;
    }
    const defaultPropId = properties.some((prop) => prop.id === tenant.propertyId)
      ? tenant.propertyId
      : (properties[0]?.id ?? '');
    setSelectedPropertyId(defaultPropId);
    setSelectedRoomId('');
    setPropertyPickerOpen(false);
    setRoomPickerOpen(false);
    setError(null);
    submittingRef.current = false;
  }, [visible, properties, tenant.propertyId]);

  const currentPropertyName = propertyNames.get(tenant.propertyId) ?? 'Property';

  const selectedProperty = useMemo(
    () => properties.find((prop) => prop.id === selectedPropertyId) ?? null,
    [properties, selectedPropertyId]
  );

  const availableRooms = useMemo(() => {
    if (!selectedPropertyId) return [];
    return getAvailableRoomsForProperty({
      propertyId: selectedPropertyId,
      rooms,
      tenants,
      movedOutTenants,
      excludedTenantIds,
    }).filter(
      (item) => !(item.room.propertyId === tenant.propertyId && item.room.id === tenant.roomId)
    );
  }, [
    selectedPropertyId,
    rooms,
    tenants,
    movedOutTenants,
    excludedTenantIds,
    tenant.propertyId,
    tenant.roomId,
  ]);

  const selectedRoomOption = useMemo(
    () => availableRooms.find((item) => item.room.id === selectedRoomId) ?? null,
    [availableRooms, selectedRoomId]
  );

  const canShift = Boolean(selectedProperty && selectedRoomOption);

  const handleSelectProperty = (propertyId: string) => {
    if (propertyId !== selectedPropertyId) {
      setSelectedPropertyId(propertyId);
      setSelectedRoomId('');
    }
    setError(null);
    setPropertyPickerOpen(false);
  };

  const handleSelectRoom = (roomId: string) => {
    setSelectedRoomId(roomId);
    setError(null);
    setRoomPickerOpen(false);
  };

  const handleSubmit = () => {
    if (!canShift || !selectedRoomOption || submittingRef.current) return;
    submittingRef.current = true;
    setError(null);
    const result = onShiftRoom(selectedRoomOption.room.id, selectedPropertyId);
    if (!result.ok) {
      submittingRef.current = false;
      setError(result.message ?? 'Could not shift tenant to the selected room.');
      return;
    }
    submittingRef.current = false;
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close shift room"
      sheetStyle={[
        styles.shiftSheet,
        {
          maxHeight: Math.round(height * 0.88),
          paddingBottom: Math.max(insets.bottom, Spacing.three) + 8,
        },
      ]}>
      <View style={styles.shiftHandle} />

      <View style={styles.shiftHeader}>
        <View style={styles.headerText}>
          <Text style={styles.shiftTitle}>Shift Room</Text>
          <Text style={styles.shiftSubtitle}>
            Move this tenant to a room with a free bed.
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Close Shift Room"
          style={({ pressed }) => [styles.shiftCloseBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.shiftContent}>
        {/* Tenant Info Card */}
        <View style={styles.shiftTenantCard}>
          <TenantAvatar
            name={tenant.name}
            avatarUri={tenant.avatarUri}
            size={48}
            accessibilityLabel={`${tenant.name} photo`}
          />
          <View style={styles.shiftTenantInfo}>
            <Text style={styles.shiftTenantName} numberOfLines={1}>
              {tenant.name}
            </Text>
            <Text style={styles.shiftTenantMeta} numberOfLines={1}>
              Now in Room {tenant.roomNumber} · {currentPropertyName}
            </Text>
          </View>
        </View>

        {/* Direction Indicator */}
        <View style={styles.shiftArrowWrap}>
          <View style={styles.shiftArrowCircle}>
            <ArrowDown size={19} color={Colors.light.primary} strokeWidth={2.2} />
          </View>
        </View>

        {/* New Property Dropdown */}
        <View style={styles.shiftField}>
          <Text style={styles.shiftLabel}>New Property</Text>
          <Pressable
            onPress={() => {
              if (properties.length === 0) return;
              setPropertyPickerOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Select new property"
            accessibilityState={{ disabled: properties.length === 0 }}
            style={({ pressed }) => [
              styles.shiftDropdown,
              properties.length === 0 && styles.shiftDropdownDisabled,
              pressed && properties.length > 0 && styles.pressed,
            ]}>
            <Text
              style={[
                styles.shiftDropdownText,
                !selectedProperty && styles.shiftDropdownPlaceholder,
              ]}
              numberOfLines={1}>
              {selectedProperty ? selectedProperty.name : 'No properties available'}
            </Text>
            <ChevronDown size={19} color={Colors.light.textSecondary} strokeWidth={2} />
          </Pressable>
        </View>

        {/* New Room Dropdown */}
        <View style={styles.shiftField}>
          <Text style={styles.shiftLabel}>New Room</Text>
          <Pressable
            onPress={() => {
              if (!selectedPropertyId) return;
              setRoomPickerOpen(true);
            }}
            accessibilityRole="button"
            accessibilityLabel="Select new room"
            accessibilityState={{ disabled: !selectedPropertyId }}
            style={({ pressed }) => [
              styles.shiftDropdown,
              !selectedPropertyId && styles.shiftDropdownDisabled,
              pressed && selectedPropertyId && styles.pressed,
            ]}>
            <Text
              style={[
                styles.shiftDropdownText,
                !selectedRoomOption && styles.shiftDropdownPlaceholder,
              ]}
              numberOfLines={1}>
              {selectedRoomOption
                ? `Room ${selectedRoomOption.room.roomNumber} · ${selectedRoomOption.freeBeds} ${selectedRoomOption.freeBeds === 1 ? 'bed' : 'beds'} free`
                : 'Select room'}
            </Text>
            <ChevronDown size={19} color={Colors.light.textSecondary} strokeWidth={2} />
          </Pressable>

          {selectedPropertyId && availableRooms.length === 0 ? (
            <Text style={styles.shiftHelperMuted}>
              No rooms with a free bed are available in {selectedProperty?.name ?? 'this property'}.
            </Text>
          ) : null}
        </View>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}

        <Pressable
          onPress={handleSubmit}
          disabled={!canShift}
          accessibilityRole="button"
          accessibilityLabel="Shift Tenant"
          accessibilityState={{ disabled: !canShift }}
          style={({ pressed }) => [
            styles.shiftSubmitBtn,
            !canShift && styles.shiftSubmitBtnDisabled,
            pressed && canShift && styles.pressed,
          ]}>
          <Text
            style={[
              styles.shiftSubmitText,
              !canShift && styles.shiftSubmitTextDisabled,
            ]}>
            Shift Tenant
          </Text>
        </Pressable>
      </ScrollView>

      {/* Nested Property Picker (owner properties only — no Add Property) */}
      <SheetOverlayModal
        visible={propertyPickerOpen}
        onRequestClose={() => setPropertyPickerOpen(false)}
        backdropAccessibilityLabel="Close property selector"
        sheetStyle={[
          styles.sheet,
          {
            maxHeight: Math.round(height * 0.62),
            paddingBottom: Math.max(insets.bottom, Spacing.three),
          },
        ]}>
        <View style={styles.handle} />
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Select New Property</Text>
          <Pressable
            onPress={() => setPropertyPickerOpen(false)}
            hitSlop={10}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContent}>
          {properties.length > 0 ? (
            properties.map((property) => {
              const isSelected = property.id === selectedPropertyId;
              return (
                <Pressable
                  key={property.id}
                  onPress={() => handleSelectProperty(property.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  style={({ pressed }) => [
                    styles.pickerRow,
                    isSelected && styles.pickerRowSelected,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.roomIconWrap}>
                    <Building2 size={18} color={Colors.light.primary} strokeWidth={2} />
                  </View>
                  <Text style={styles.pickerRowTitle} numberOfLines={1}>
                    {property.name}
                  </Text>
                  {isSelected ? (
                    <Check size={18} color={Colors.light.primary} strokeWidth={2.4} />
                  ) : null}
                </Pressable>
              );
            })
          ) : (
            <View style={styles.emptyBlock}>
              <Building2 size={26} color={Colors.light.textMuted} strokeWidth={1.7} />
              <Text style={styles.emptyTitle}>No properties found</Text>
            </View>
          )}
        </ScrollView>
      </SheetOverlayModal>

      {/* Nested Room Picker (only genuinely free beds, excluding current room) */}
      <SheetOverlayModal
        visible={roomPickerOpen}
        onRequestClose={() => setRoomPickerOpen(false)}
        backdropAccessibilityLabel="Close room selector"
        sheetStyle={[
          styles.sheet,
          {
            maxHeight: Math.round(height * 0.65),
            paddingBottom: Math.max(insets.bottom, Spacing.three),
          },
        ]}>
        <View style={styles.handle} />
        <View style={styles.sheetHeader}>
          <View style={styles.headerText}>
            <Text style={styles.sheetTitle}>Select New Room</Text>
            {selectedProperty ? (
              <Text style={styles.sheetSubtitle}>{selectedProperty.name}</Text>
            ) : null}
          </View>
          <Pressable
            onPress={() => setRoomPickerOpen(false)}
            hitSlop={10}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>
        {availableRooms.length > 0 ? (
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContent}>
            {availableRooms.map((item) => {
              const isSelected = item.room.id === selectedRoomId;
              return (
                <Pressable
                  key={item.room.id}
                  onPress={() => handleSelectRoom(item.room.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  style={({ pressed }) => [
                    styles.pickerRow,
                    isSelected && styles.pickerRowSelected,
                    pressed && styles.pressed,
                  ]}>
                  <View style={styles.roomIconWrap}>
                    <BedSingle size={19} color={Colors.light.primary} strokeWidth={2} />
                  </View>
                  <View style={styles.flexOne}>
                    <Text style={styles.roomRowTitle}>Room {item.room.roomNumber}</Text>
                    <Text style={styles.roomRowMeta}>
                      {item.room.floor} · {item.freeBeds} {item.freeBeds === 1 ? 'bed' : 'beds'} free of {item.totalBeds}
                    </Text>
                  </View>
                  {isSelected ? (
                    <Check size={18} color={Colors.light.primary} strokeWidth={2.4} />
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>
        ) : (
          <View style={styles.emptyBlock}>
            <BedSingle size={26} color={Colors.light.textMuted} strokeWidth={1.7} />
            <Text style={styles.emptyTitle}>No available rooms</Text>
            <Text style={styles.emptyMessage}>
              All rooms in {selectedProperty?.name ?? 'this property'} are currently full or occupied by {tenant.name}.
            </Text>
          </View>
        )}
      </SheetOverlayModal>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                              Edit Due Sheet                                */
/* -------------------------------------------------------------------------- */

export function EditTenantDueSheet({
  visible,
  record,
  onClose,
  onSave,
}: {
  visible: boolean;
  record: MockFinancialRecord | null;
  onClose: () => void;
  onSave: (dueId: string, patch: UpdateMockDueInput) => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [category, setCategory] = useState<DueCategory>('Rent');
  const [amountText, setAmountText] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || !record) return;
    setCategory(record.category ?? 'Rent');
    setAmountText(String(record.amount));
    setDueFrom(record.dueFrom ?? '');
    setDueTo(record.dueTo ?? '');
    setDescription(record.description ?? '');
    setError(null);
  }, [visible, record]);

  const handleSave = () => {
    if (!record) return;
    const parsed = Number(amountText.replace(/,/g, '').trim());
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setError('Enter a valid amount greater than 0.');
      return;
    }
    if (!isValidDateString(dueFrom) || !isValidDateString(dueTo)) {
      setError('Enter valid Due From and Due To dates (YYYY-MM-DD).');
      return;
    }
    if (dueTo < dueFrom) {
      setError('Due To date cannot be earlier than Due From.');
      return;
    }
    onSave(record.id, {
      category,
      amount: parsed,
      dueFrom: dueFrom.trim(),
      dueTo: dueTo.trim(),
      description: description.trim(),
    });
    onClose();
  };

  return (
    <SheetOverlayModal
      visible={visible && record !== null}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close edit due"
      sheetStyle={[
        styles.sheet,
        {
          maxHeight: Math.round(height * 0.85),
          paddingBottom: Math.max(insets.bottom, Spacing.three),
        },
      ]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.handle} />
        <View style={styles.sheetHeader}>
          <Text style={styles.sheetTitle}>Edit Due</Text>
          <Pressable
            onPress={onClose}
            hitSlop={10}
            style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
            <X size={16} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.formScroll}>
          <View style={styles.field}>
            <Text style={styles.label}>Category</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipRow}>
              {DUE_CATEGORY_OPTIONS.map((opt) => {
                const isSelected = category === opt;
                return (
                  <Pressable
                    key={opt}
                    onPress={() => setCategory(opt)}
                    style={[styles.chip, isSelected && styles.chipSelected]}>
                    <Text style={[styles.chipText, isSelected && styles.chipTextSelected]}>
                      {opt}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Amount (₹) *</Text>
            <TextInput
              value={amountText}
              onChangeText={(text) => {
                setAmountText(text);
                if (error) setError(null);
              }}
              keyboardType="decimal-pad"
              placeholder="Enter amount"
              placeholderTextColor={Colors.light.textMuted}
              style={styles.input}
            />
          </View>

          <View style={styles.rowTwo}>
            <View style={styles.flexOne}>
              <DateInputField
                label="Due From"
                required
                compact
                value={dueFrom}
                onChange={(val) => {
                  setDueFrom(val);
                  if (error) setError(null);
                }}
              />
            </View>
            <View style={styles.flexOne}>
              <DateInputField
                label="Due To"
                required
                compact
                value={dueTo}
                onChange={(val) => {
                  setDueTo(val);
                  if (error) setError(null);
                }}
              />
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Description</Text>
            <TextInput
              value={description}
              onChangeText={setDescription}
              placeholder="Optional description"
              placeholderTextColor={Colors.light.textMuted}
              multiline
              textAlignVertical="top"
              style={[styles.input, styles.textArea]}
            />
          </View>

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          <Pressable
            onPress={handleSave}
            style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed]}>
            <Text style={styles.primaryBtnText}>Save Due</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SheetOverlayModal>
  );
}

const styles = StyleSheet.create({
  centerBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  dialogCard: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    alignItems: 'center',
    gap: 12,
  },
  dialogIconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dialogIconPrimary: {
    backgroundColor: Colors.light.primaryMuted,
  },
  dialogIconDanger: {
    backgroundColor: Colors.light.expenseMuted,
  },
  dialogTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  dialogMessage: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  dialogInfoBox: {
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    textAlign: 'center',
  },
  dialogBtnRow: {
    flexDirection: 'row',
    width: '100%',
    gap: 10,
    marginTop: 6,
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  primaryBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtn: {
    backgroundColor: Colors.light.expenseText,
  },
  primaryBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  singleBtn: {
    width: '100%',
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  sheet: {
    width: '100%',
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  handle: {
    alignSelf: 'center',
    width: 48,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.primaryLight,
    marginBottom: 12,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  sheetTitle: {
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  sheetSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  formScroll: {
    paddingTop: 14,
    paddingBottom: 12,
    gap: 14,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  input: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.background,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14.5,
    color: Colors.light.text,
  },
  textArea: {
    minHeight: 88,
  },
  rowTwo: {
    flexDirection: 'row',
    gap: 10,
  },
  flexOne: {
    flex: 1,
    minWidth: 0,
  },
  chipRow: {
    gap: 8,
    paddingVertical: 2,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
  },
  chipSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  chipTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12.5,
    color: Colors.light.expenseText,
  },
  submitBtn: {
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  listContent: {
    paddingVertical: 12,
    gap: 10,
  },
  roomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  roomIconWrap: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  roomRowTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  roomRowMeta: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
  },
  shiftLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  emptyBlock: {
    alignItems: 'center',
    paddingVertical: Spacing.four,
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  shiftSheet: {
    width: '100%',
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  shiftHandle: {
    alignSelf: 'center',
    width: 52,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#3B82F6',
    marginBottom: 14,
  },
  shiftHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    paddingBottom: 16,
  },
  shiftTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  shiftSubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  shiftCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: Colors.light.text,
    backgroundColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shiftContent: {
    paddingBottom: 8,
    gap: 14,
  },
  shiftTenantCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  shiftAvatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.backgroundElement,
    flexShrink: 0,
  },
  shiftAvatarFallback: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shiftAvatarInitials: {
    fontSize: 17,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  shiftTenantInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  shiftTenantName: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: Colors.light.text,
  },
  shiftTenantMeta: {
    fontSize: 13.5,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  shiftArrowWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: -2,
  },
  shiftArrowCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shiftField: {
    gap: 8,
  },
  shiftLabel: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  shiftDropdown: {
    minHeight: 54,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  shiftDropdownDisabled: {
    backgroundColor: '#F1F5F9',
  },
  shiftDropdownText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
  },
  shiftDropdownPlaceholder: {
    color: Colors.light.textMuted,
  },
  shiftHelperMuted: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  shiftSubmitBtn: {
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
  },
  shiftSubmitBtnDisabled: {
    backgroundColor: SHIFT_DISABLED_BTN,
  },
  shiftSubmitText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  shiftSubmitTextDisabled: {
    color: '#F1F5F9',
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  pickerRowSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  pickerRowTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  pressed: {
    opacity: 0.74,
  },
});
