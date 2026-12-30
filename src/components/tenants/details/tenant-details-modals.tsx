import { AlertTriangle, BedSingle, FileText, IndianRupee, X } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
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
import { SheetOverlayModal } from '@/components/ui/sheet-overlay-modal';
import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import {
  AGREEMENT_PERIOD_PRESETS,
  LOCK_IN_PERIOD_PRESETS,
  NOTICE_PERIOD_PRESETS,
  TENANT_RENTAL_TYPE_OPTIONS,
} from '@/lib/tenant-form';
import {
  DUE_CATEGORY_OPTIONS,
  type DueCategory,
  type MockFinancialRecord,
  type MockRoom,
  type MockTenant,
  type TenantDuration,
  type TenantRentalType,
} from '@/types/home';
import type { UpdateMockDueInput, UpdateTenantProfileInput } from '@/types/tenants';
import { formatShortDate, isValidDateString } from '@/utils/finance';
import {
  computeEstimatedMoveOutDate,
  getTenantBillingCycleSummary,
  getTenantDisplayPhone,
} from '@/utils/tenant-details';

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

export function ShiftTenantRoomSheet({
  visible,
  tenant,
  rooms,
  propertyNames,
  onClose,
  onSelectRoom,
}: {
  visible: boolean;
  tenant: MockTenant;
  rooms: readonly MockRoom[];
  propertyNames: ReadonlyMap<string, string>;
  onClose: () => void;
  onSelectRoom: (targetRoomId: string) => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const availableRooms = useMemo(
    () =>
      rooms.filter(
        (room) =>
          room.id !== tenant.roomId &&
          room.occupiedBeds < room.totalBeds
      ),
    [rooms, tenant.roomId]
  );

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close shift rooms"
      sheetStyle={[
        styles.sheet,
        {
          maxHeight: Math.round(height * 0.72),
          paddingBottom: Math.max(insets.bottom, Spacing.three),
        },
      ]}>
      <View style={styles.handle} />
      <View style={styles.sheetHeader}>
        <View style={styles.headerText}>
          <Text style={styles.sheetTitle}>Shift Rooms</Text>
          <Text style={styles.sheetSubtitle}>
            Currently in Room {tenant.roomNumber} · {tenant.bedLabel}
          </Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      {availableRooms.length > 0 ? (
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.listContent}>
          {availableRooms.map((room) => {
            const freeBeds = Math.max(0, room.totalBeds - room.occupiedBeds);
            const propName = propertyNames.get(room.propertyId) ?? 'Property';
            return (
              <Pressable
                key={room.id}
                onPress={() => {
                  onSelectRoom(room.id);
                  onClose();
                }}
                accessibilityRole="button"
                style={({ pressed }) => [styles.roomRow, pressed && styles.pressed]}>
                <View style={styles.roomIconWrap}>
                  <BedSingle size={19} color={Colors.light.primary} strokeWidth={2} />
                </View>
                <View style={styles.flexOne}>
                  <Text style={styles.roomRowTitle}>Room {room.roomNumber}</Text>
                  <Text style={styles.roomRowMeta}>
                    {propName} · {room.floor} · {freeBeds} {freeBeds === 1 ? 'bed' : 'beds'} free
                  </Text>
                </View>
                <Text style={styles.shiftLinkText}>Shift</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <View style={styles.emptyBlock}>
          <BedSingle size={26} color={Colors.light.textMuted} strokeWidth={1.7} />
          <Text style={styles.emptyTitle}>No vacant rooms available</Text>
          <Text style={styles.emptyMessage}>
            Add a room or free up a bed before shifting {tenant.name}.
          </Text>
        </View>
      )}
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                          Preview Agreement Sheet                           */
/* -------------------------------------------------------------------------- */

export function PreviewAgreementSheet({
  visible,
  tenant,
  propertyName,
  onClose,
}: {
  visible: boolean;
  tenant: MockTenant;
  propertyName: string;
  onClose: () => void;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const moveOutIso = computeEstimatedMoveOutDate(tenant.joiningDate, tenant.agreementPeriod);
  const phone = getTenantDisplayPhone(tenant);

  const rows = [
    { label: 'Tenant Name', value: tenant.name },
    { label: 'Phone', value: phone ?? 'Not provided' },
    { label: 'Property', value: propertyName },
    { label: 'Room & Bed', value: `Room ${tenant.roomNumber} · ${tenant.bedLabel}` },
    { label: 'Move-in Date', value: tenant.joiningDate ? formatShortDate(tenant.joiningDate) : 'Not set' },
    { label: 'Agreement Period', value: tenant.agreementPeriod?.label ?? 'Not set' },
    { label: 'Estimated Move-out', value: moveOutIso ? formatShortDate(moveOutIso) : 'Not set' },
    { label: 'Lock-in Period', value: tenant.lockInPeriod?.label ?? 'Not set' },
    { label: 'Notice Period', value: tenant.noticePeriod?.label ?? 'Not set' },
    {
      label: 'Monthly Rent',
      value: tenant.rentAmount !== undefined ? formatInrAmount(tenant.rentAmount) : 'Not set',
    },
    {
      label: 'Security Deposit',
      value:
        tenant.securityDeposit !== undefined ? formatInrAmount(tenant.securityDeposit) : 'Not set',
    },
    { label: 'Billing Cycle', value: getTenantBillingCycleSummary(tenant) },
  ];

  return (
    <SheetOverlayModal
      visible={visible}
      onRequestClose={onClose}
      backdropAccessibilityLabel="Close agreement preview"
      sheetStyle={[
        styles.sheet,
        {
          maxHeight: Math.round(height * 0.84),
          paddingBottom: Math.max(insets.bottom, Spacing.three),
        },
      ]}>
      <View style={styles.handle} />
      <View style={styles.sheetHeader}>
        <View style={styles.headerText}>
          <Text style={styles.sheetTitle}>Agreement Summary</Text>
          <Text style={styles.sheetSubtitle}>Generated from recorded tenant details</Text>
        </View>
        <Pressable
          onPress={onClose}
          hitSlop={10}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}>
          <X size={16} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.formScroll}>
        <View style={styles.summaryBox}>
          <View style={styles.summaryBanner}>
            <FileText size={18} color={Colors.light.primary} strokeWidth={2} />
            <Text style={styles.summaryBannerText}>Rental Agreement Preview</Text>
          </View>
          {rows.map((row) => (
            <View key={row.label} style={styles.summaryRow}>
              <Text style={styles.summaryRowLabel}>{row.label}</Text>
              <Text style={styles.summaryRowValue}>{row.value}</Text>
            </View>
          ))}
        </View>
        <Text style={styles.infraHint}>
          Exporting signed PDF agreements requires backend PDF generation and Supabase Storage configuration.
        </Text>
        <Pressable
          onPress={onClose}
          style={({ pressed }) => [styles.submitBtn, pressed && styles.pressed]}>
          <Text style={styles.primaryBtnText}>Close Preview</Text>
        </Pressable>
      </ScrollView>
    </SheetOverlayModal>
  );
}

/* -------------------------------------------------------------------------- */
/*                           Refund Deposit Modal                             */
/* -------------------------------------------------------------------------- */

export function RefundDepositModal({
  visible,
  tenantName,
  securityDepositTotal,
  securityDepositPaid,
  onClose,
}: {
  visible: boolean;
  tenantName: string;
  securityDepositTotal: number;
  securityDepositPaid: number;
  onClose: () => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.centerBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.dialogCard} accessibilityViewIsModal>
          <View style={[styles.dialogIconWrap, styles.dialogIconPrimary]}>
            <IndianRupee size={22} color={Colors.light.primary} strokeWidth={2} />
          </View>
          <Text style={styles.dialogTitle}>Refund Deposit</Text>
          <Text style={styles.dialogMessage}>
            {tenantName} — Recorded security deposit: {formatInrAmount(securityDepositPaid)} collected of{' '}
            {formatInrAmount(securityDepositTotal)}.
          </Text>
          <Text style={styles.dialogInfoBox}>
            Persistent refund payouts require adding a refund ledger record type and backend database table before recording refunds.
          </Text>
          <Pressable
            onPress={onClose}
            style={({ pressed }) => [styles.singleBtn, pressed && styles.pressed]}>
            <Text style={styles.primaryBtnText}>Got it</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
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
    borderColor: Colors.light.border,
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
    backgroundColor: Colors.light.surface,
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
    fontSize: 18,
    lineHeight: 23,
    fontWeight: '600',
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
    borderColor: Colors.light.border,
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
    borderColor: Colors.light.border,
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
    borderColor: Colors.light.border,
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
    borderColor: Colors.light.border,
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
  summaryBox: {
    backgroundColor: Colors.light.background,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    gap: 10,
  },
  summaryBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  summaryBannerText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryRowLabel: {
    fontSize: 13,
    color: Colors.light.textSecondary,
  },
  summaryRowValue: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.text,
    textAlign: 'right',
  },
  infraHint: {
    fontSize: 12,
    lineHeight: 17,
    color: Colors.light.textMuted,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.74,
  },
});
