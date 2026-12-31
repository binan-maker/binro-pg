import { Image } from 'expo-image';
import {
  Banknote,
  Building2,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  Droplets,
  FileText,
  Home,
  Info,
  Receipt,
  ShieldCheck,
  Smartphone,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react-native';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { FinanceSearchBar } from '@/components/finance/finance-search-bar';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { useKeyboardAwareForm } from '@/components/ui/keyboard-aware-form';
import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type {
  DepositPaymentMode,
  DueCategory,
  MockFinancialRecord,
  MockTenant,
} from '@/types/home';
import { formatShortDate, getTodayDateString, isValidDateString } from '@/utils/finance';
import { getRecordAmountPaise, paiseToRupees } from '@/utils/tenant-details';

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

export const PAYMENT_MODE_DISPLAY_OPTIONS: readonly {
  value: DepositPaymentMode;
  label: string;
}[] = [
  { value: 'Cash', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'Bank', label: 'Bank Transfer' },
  { value: 'Card', label: 'Card' },
  { value: 'Cheque', label: 'Cheque' },
] as const;

export const UPI_APP_OPTIONS = ['PhonePe', 'GPay', 'Paytm', 'BHIM', 'Other'] as const;
export type UpiAppOption = (typeof UPI_APP_OPTIONS)[number];

export function getPaymentModeDisplayLabel(mode: DepositPaymentMode | null): string {
  if (!mode) return '';
  return PAYMENT_MODE_DISPLAY_OPTIONS.find((item) => item.value === mode)?.label ?? mode;
}

export function getDueDisplayTitle(category?: DueCategory): string {
  if (!category) return 'Due';
  if (category === 'Water Charges for the Period') return 'Water';
  return category;
}

function renderDueCategoryIcon(category?: DueCategory) {
  const iconColor = '#3B78E7';
  switch (category) {
    case 'Rent':
      return <Home size={20} color={iconColor} strokeWidth={1.9} />;
    case 'Security Deposit':
      return <ShieldCheck size={20} color={iconColor} strokeWidth={1.9} />;
    case 'Electricity':
      return <Zap size={20} color={iconColor} strokeWidth={1.9} />;
    case 'Water':
    case 'Water Charges for the Period':
      return <Droplets size={20} color={iconColor} strokeWidth={1.9} />;
    default:
      return <Receipt size={20} color={iconColor} strokeWidth={1.9} />;
  }
}

function renderPaymentModeIcon(mode: DepositPaymentMode, selected: boolean) {
  const color = selected ? Colors.light.primary : '#475569';
  switch (mode) {
    case 'Cash':
      return <Banknote size={20} color={color} strokeWidth={1.9} />;
    case 'UPI':
      return <Smartphone size={20} color={color} strokeWidth={1.9} />;
    case 'Bank':
      return <Building2 size={20} color={color} strokeWidth={1.9} />;
    case 'Card':
      return <CreditCard size={20} color={color} strokeWidth={1.9} />;
    case 'Cheque':
      return <FileText size={20} color={color} strokeWidth={1.9} />;
  }
}

export function formatRupeeWholeOrDecimal(paise: number): string {
  const rupees = paiseToRupees(paise);
  if (!Number.isFinite(rupees) || rupees <= 0) return '0';
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

export function sanitizeAmountInput(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
}

/* -------------------------------------------------------------------------- */
/*                       Step 1: Tenant Picker Fallback                       */
/* -------------------------------------------------------------------------- */

export function TenantSelectionCard({
  tenants,
  pendingDueSummaries,
  searchQuery,
  onChangeSearch,
  onSelectTenant,
}: {
  tenants: readonly MockTenant[];
  pendingDueSummaries: Map<string, { count: number; totalPaise: number }>;
  searchQuery: string;
  onChangeSearch: (value: string) => void;
  onSelectTenant: (tenant: MockTenant) => void;
}) {
  return (
    <View style={styles.stack}>
      <FinanceSearchBar
        value={searchQuery}
        onChangeText={onChangeSearch}
        placeholder="Search tenant or room"
        accessibilityLabel="Search tenant or room"
      />

      {tenants.length > 0 ? (
        <View style={styles.tenantCardList}>
          {tenants.map((tenant) => {
            const summary = pendingDueSummaries.get(tenant.id) ?? {
              count: 0,
              totalPaise: 0,
            };
            const pendingCount = summary.count;
            const totalPaise = summary.totalPaise;
            const formattedBalance = formatInrAmount(paiseToRupees(totalPaise));
            const pendingLabel = pendingCount === 1 ? 'Due Pending' : 'Dues Pending';

            return (
              <Pressable
                key={tenant.id}
                onPress={() => onSelectTenant(tenant)}
                accessibilityRole="button"
                accessibilityLabel={`${tenant.name}, Room ${tenant.roomNumber}, ${formattedBalance}, ${pendingCount} ${pendingLabel}`}
                style={({ pressed }) => [styles.tenantSelectCard, pressed && styles.pressed]}>
                <TenantAvatar name={tenant.name} avatarUri={tenant.avatarUri} size={44} />

                <View style={styles.tenantPickInfo}>
                  <Text style={styles.tenantName} numberOfLines={1}>
                    {tenant.name}
                  </Text>
                  <Text style={styles.tenantMeta} numberOfLines={1}>
                    Room {tenant.roomNumber}
                  </Text>
                </View>

                <View style={styles.tenantPendingWrap}>
                  <Text
                    style={[
                      styles.tenantPendingAmount,
                      totalPaise === 0 && styles.tenantPendingAmountZero,
                    ]}
                    numberOfLines={1}>
                    {formattedBalance}
                  </Text>
                  <Text style={styles.pendingDueCountText} numberOfLines={1}>
                    {pendingCount} {pendingLabel}
                  </Text>
                </View>

                <ChevronRight size={18} color={Colors.light.textMuted} strokeWidth={2} />
              </Pressable>
            );
          })}
        </View>
      ) : (
        <View style={styles.card}>
          <View style={styles.emptyBox}>
            <Users size={22} color={Colors.light.primary} strokeWidth={1.9} />
            <Text style={styles.emptyTitle}>No tenants found</Text>
            <Text style={styles.emptySub}>
              {searchQuery.trim()
                ? 'No tenants match your search.'
                : 'Add a tenant first to record a payment.'}
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*                             Step 1: Collection                             */
/* -------------------------------------------------------------------------- */

export function PaymentCollectionStep({
  tenant,
  pendingTotalPaise,
  unpaidDues,
  selectedDueIds,
  selectedTotalPaise,
  collectionAmount,
  enteredAmountPaise,
  collectionDate,
  duesError,
  amountError,
  dateError,
  onToggleDue,
  onToggleSelectAll,
  onChangeAmount,
  onOpenDatePicker,
  onChangeTenant,
  allowChangeTenant,
}: {
  tenant: MockTenant;
  pendingTotalPaise: number;
  unpaidDues: readonly MockFinancialRecord[];
  selectedDueIds: readonly string[];
  selectedTotalPaise: number;
  collectionAmount: string;
  enteredAmountPaise: number;
  collectionDate: string;
  duesError?: string;
  amountError?: string;
  dateError?: string;
  onToggleDue: (dueId: string) => void;
  onToggleSelectAll: () => void;
  onChangeAmount: (value: string) => void;
  onOpenDatePicker: () => void;
  onChangeTenant?: () => void;
  allowChangeTenant?: boolean;
}) {
  const amountInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const { scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();
  const allSelected = unpaidDues.length > 0 && selectedDueIds.length === unpaidDues.length;
  const selectedSet = useMemo(() => new Set(selectedDueIds), [selectedDueIds]);
  const isFullyPaid =
    selectedTotalPaise > 0 && enteredAmountPaise > 0 && enteredAmountPaise === selectedTotalPaise;
  const isPartial =
    selectedTotalPaise > 0 && enteredAmountPaise > 0 && enteredAmountPaise < selectedTotalPaise;
  const isOverpaid = selectedTotalPaise > 0 && enteredAmountPaise > selectedTotalPaise;
  const remainingPaise = Math.max(0, selectedTotalPaise - enteredAmountPaise);

  return (
    <View style={styles.stack}>
      {/* Tenant Summary Card */}
      <View style={styles.card}>
        <View style={styles.tenantCardRow}>
          <TenantAvatar name={tenant.name} avatarUri={tenant.avatarUri} size={50} />
          <View style={styles.tenantInfo}>
            <Text style={styles.tenantName} numberOfLines={1}>
              {tenant.name}
            </Text>
            <Text style={styles.tenantMeta} numberOfLines={1}>
              Room {tenant.roomNumber}
            </Text>
            {tenant.phoneNumber || tenant.phone ? (
              <Text style={styles.tenantPhone} numberOfLines={1}>
                {tenant.phoneNumber || tenant.phone}
              </Text>
            ) : null}
          </View>
          <View style={styles.tenantPendingCol}>
            <Text style={styles.pendingAmount}>
              {formatInrAmount(paiseToRupees(pendingTotalPaise))}
            </Text>
            <Text style={styles.pendingLabel}>Pending Total</Text>
            {allowChangeTenant && onChangeTenant ? (
              <Pressable
                onPress={onChangeTenant}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Change tenant"
                style={({ pressed }) => [pressed && styles.pressed]}>
                <Text style={styles.changeTenantLink}>Change</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      </View>

      {/* Unpaid Dues Card */}
      <View style={styles.card}>
        <View style={styles.duesHeader}>
          <Text style={styles.cardLabel}>
            Unpaid Dues <Text style={styles.required}>*</Text>
          </Text>
          {unpaidDues.length > 0 ? (
            <Pressable
              onPress={onToggleSelectAll}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={allSelected ? 'Clear all dues' : 'Select all dues'}
              style={({ pressed }) => [pressed && styles.pressed]}>
              <Text style={styles.selectAllLink}>
                {allSelected ? 'Clear All' : 'Select All'}
              </Text>
            </Pressable>
          ) : null}
        </View>

        {unpaidDues.length > 0 ? (
          <>
            <View style={styles.selectedSummaryPill}>
              <Text style={styles.selectedSummaryCount}>
                {selectedDueIds.length} {selectedDueIds.length === 1 ? 'due' : 'dues'} selected
              </Text>
              <Text style={styles.selectedSummaryAmount}>
                {formatInrAmount(paiseToRupees(selectedTotalPaise))}
              </Text>
            </View>

            <View style={styles.dueList}>
              {unpaidDues.map((record) => {
                const isSelected = selectedSet.has(record.id);
                const balancePaise = getRecordAmountPaise(record);
                const dueDateRaw = record.dueFrom || record.dueTo;
                const dueDateLabel = dueDateRaw
                  ? `Due on ${formatShortDate(dueDateRaw)}`
                  : 'Due date not set';

                return (
                  <Pressable
                    key={record.id}
                    onPress={() => onToggleDue(record.id)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isSelected }}
                    accessibilityLabel={`${getDueDisplayTitle(record.category)}, ${formatInrAmount(paiseToRupees(balancePaise))}`}
                    style={({ pressed }) => [
                      styles.dueRow,
                      isSelected && styles.dueRowSelected,
                      pressed && styles.pressed,
                    ]}>
                    <View
                      style={[
                        styles.checkbox,
                        isSelected && styles.checkboxSelected,
                      ]}>
                      {isSelected ? (
                        <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                      ) : null}
                    </View>

                    <View style={styles.dueIconCircle}>
                      {renderDueCategoryIcon(record.category)}
                    </View>

                    <View style={styles.dueInfo}>
                      <Text style={styles.dueTitle} numberOfLines={1}>
                        {getDueDisplayTitle(record.category)}
                      </Text>
                      <Text style={styles.dueSubtitle} numberOfLines={1}>
                        {dueDateLabel}
                      </Text>
                    </View>

                    <View style={styles.dueAmountCol}>
                      <Text style={styles.dueAmount}>
                        {formatInrAmount(paiseToRupees(balancePaise))}
                      </Text>
                      <Text style={styles.dueBalanceLabel}>Balance</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : (
          <View style={styles.emptyBox}>
            <Info size={24} color={Colors.light.textMuted} strokeWidth={2} />
            <Text style={styles.emptyTitle}>No dues recorded yet</Text>
            <Text style={styles.emptySub}>
              {tenant.name} has no unpaid rent, deposit, or extra dues to collect.
            </Text>
          </View>
        )}

        {duesError ? <Text style={styles.errorText}>{duesError}</Text> : null}
      </View>

      {/* Collection Amount Card */}
      <View style={styles.card}>
        <Text style={styles.cardLabel}>
          Collection Amount <Text style={styles.required}>*</Text>
        </Text>
        <View
          style={[
            styles.amountBox,
            (Boolean(amountError) || isOverpaid) && styles.boxError,
          ]}>
          <Text style={styles.currencySymbol}>₹</Text>
          <TextInput
            ref={amountInputRef}
            value={collectionAmount}
            onChangeText={onChangeAmount}
            onFocus={() => scrollInputIntoView(amountInputRef)}
            onBlur={() => clearFocusedInput(amountInputRef)}
            placeholder="0"
            placeholderTextColor={Colors.light.textMuted}
            keyboardType="decimal-pad"
            accessibilityLabel="Collection amount in rupees"
            style={styles.amountInput}
          />
        </View>
        {amountError ? (
          <Text style={styles.errorText}>{amountError}</Text>
        ) : isOverpaid ? (
          <Text style={styles.errorText}>
            Cannot exceed selected dues ({formatInrAmount(paiseToRupees(selectedTotalPaise))}).
          </Text>
        ) : isFullyPaid ? (
          <View style={styles.statusRow}>
            <Info size={15} color={Colors.light.primary} strokeWidth={2.2} />
            <Text style={styles.fullPaymentPreviewText}>
              Full payment · Clears selected dues on save
            </Text>
          </View>
        ) : isPartial ? (
          <Text style={styles.partialText}>
            Partial payment · Remaining {formatInrAmount(paiseToRupees(remainingPaise))}
          </Text>
        ) : null}
      </View>

      {/* Collection Date Card */}
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Collection Date</Text>
        <Pressable
          onPress={onOpenDatePicker}
          accessibilityRole="button"
          accessibilityLabel={`Collection date ${collectionDate ? formatShortDate(collectionDate) : 'Select date'}`}
          style={({ pressed }) => [
            styles.dateSelectBox,
            Boolean(dateError) && styles.boxError,
            pressed && styles.pressed,
          ]}>
          <View style={styles.dateSelectLeft}>
            <Calendar size={19} color={Colors.light.textSecondary} strokeWidth={1.9} />
            <Text style={styles.dateSelectText}>
              {collectionDate ? formatShortDate(collectionDate) : 'Select date'}
            </Text>
          </View>
          <ChevronDown size={19} color={Colors.light.textSecondary} strokeWidth={1.9} />
        </Pressable>
        {dateError ? <Text style={styles.errorText}>{dateError}</Text> : null}
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*                            Step 2: Payment Mode                            */
/* -------------------------------------------------------------------------- */

export function PaymentModeStep({
  depositHeldPaise,
  useDepositForDues,
  onToggleUseDeposit,
  depositApplicablePaise,
  remainingCashPaise,
  hasOnlyDepositDueSelected,
  paymentMode,
  modeError,
  upiApp,
  upiTransactionId,
  upiTransactionIdError,
  bankReferenceNumber,
  bankReferenceNumberError,
  chequeNumber,
  chequeNumberError,
  onSelectMode,
  onSelectUpiApp,
  onChangeUpiTransactionId,
  onChangeBankReferenceNumber,
  onChangeChequeNumber,
}: {
  depositHeldPaise: number;
  useDepositForDues: boolean;
  onToggleUseDeposit: () => void;
  depositApplicablePaise: number;
  remainingCashPaise: number;
  hasOnlyDepositDueSelected: boolean;
  paymentMode: DepositPaymentMode | null;
  modeError?: string;
  upiApp: UpiAppOption | null;
  upiTransactionId: string;
  upiTransactionIdError?: string;
  bankReferenceNumber: string;
  bankReferenceNumberError?: string;
  chequeNumber: string;
  chequeNumberError?: string;
  onSelectMode: (mode: DepositPaymentMode) => void;
  onSelectUpiApp: (app: UpiAppOption) => void;
  onChangeUpiTransactionId: (value: string) => void;
  onChangeBankReferenceNumber: (value: string) => void;
  onChangeChequeNumber: (value: string) => void;
}) {
  const { scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();
  const upiInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const bankInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const chequeInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const hasAvailableDeposit = depositHeldPaise > 0;
  const formattedDepositBalance = formatInrAmount(paiseToRupees(depositHeldPaise));

  return (
    <View style={styles.stack}>
      {/* Security Deposit Card */}
      <View style={styles.card}>
        <View style={styles.depositCardTop}>
          <View style={styles.depositCardLeft}>
            <View style={styles.depositIconCircle}>
              <Wallet size={20} color={Colors.light.primary} strokeWidth={1.9} />
            </View>
            <View style={styles.depositTitleCol}>
              <Text style={styles.depositTitle}>Deposit</Text>
              <Text style={styles.depositSubtitle}>Balance</Text>
            </View>
          </View>

          <View style={styles.depositBalanceCol}>
            <Text style={styles.depositBalanceAmount}>{formattedDepositBalance}</Text>
            <Text style={styles.depositSubtitle}>Balance</Text>
          </View>
        </View>

        {!hasAvailableDeposit ? (
          <View style={styles.depositNoticeAmber}>
            <Info size={16} color="#C26A09" strokeWidth={2} />
            <Text style={styles.depositNoticeAmberText}>No deposit received yet</Text>
          </View>
        ) : null}

        <Pressable
          disabled={!hasAvailableDeposit}
          onPress={onToggleUseDeposit}
          accessibilityRole="checkbox"
          accessibilityLabel="Use for dues"
          accessibilityState={{
            checked: hasAvailableDeposit && useDepositForDues,
            disabled: !hasAvailableDeposit,
          }}
          style={({ pressed }) => [
            styles.useDepositRow,
            !hasAvailableDeposit && styles.useDepositRowDisabled,
            pressed && hasAvailableDeposit && styles.pressed,
          ]}>
          <View
            style={[
              styles.checkbox,
              hasAvailableDeposit && useDepositForDues && styles.checkboxSelected,
              !hasAvailableDeposit && styles.checkboxDisabled,
            ]}>
            {hasAvailableDeposit && useDepositForDues ? (
              <Check size={14} color={Colors.light.surface} strokeWidth={3} />
            ) : null}
          </View>
          <Text
            style={[
              styles.useDepositLabel,
              !hasAvailableDeposit && styles.useDepositLabelDisabled,
            ]}>
            Use for dues
          </Text>
        </Pressable>

        {hasAvailableDeposit && useDepositForDues ? (
          hasOnlyDepositDueSelected ? (
            <Text style={styles.depositHelperText}>
              Deposit balance cannot be applied to a Security Deposit due.
            </Text>
          ) : depositApplicablePaise > 0 ? (
            <Text style={styles.depositAppliedText}>
              {remainingCashPaise > 0
                ? `Will adjust ${formatInrAmount(paiseToRupees(depositApplicablePaise))} from deposit · ${formatInrAmount(paiseToRupees(remainingCashPaise))} via selected mode`
                : `Covers full ${formatInrAmount(paiseToRupees(depositApplicablePaise))} from deposit balance`}
            </Text>
          ) : null
        ) : null}
      </View>

      {/* Payment Mode Selection Card */}
      <View style={styles.card}>
        <Text style={styles.cardLabel}>
          Payment Mode <Text style={styles.required}>*</Text>
        </Text>

        <View style={styles.modeList}>
          {PAYMENT_MODE_DISPLAY_OPTIONS.map((option) => {
            const selected = paymentMode === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => onSelectMode(option.value)}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
                accessibilityLabel={option.label}
                style={({ pressed }) => [
                  styles.modeRow,
                  selected && styles.modeRowSelected,
                  pressed && styles.pressed,
                ]}>
                <View
                  style={[
                    styles.modeIconCircle,
                    selected && styles.modeIconCircleSelected,
                  ]}>
                  {renderPaymentModeIcon(option.value, selected)}
                </View>
                <Text
                  style={[
                    styles.modeLabel,
                    selected && styles.modeLabelSelected,
                  ]}>
                  {option.label}
                </Text>
                <View
                  style={[
                    styles.radioOuter,
                    selected && styles.radioOuterSelected,
                  ]}>
                  {selected ? <View style={styles.radioInner} /> : null}
                </View>
              </Pressable>
            );
          })}
        </View>

        {modeError ? <Text style={styles.errorText}>{modeError}</Text> : null}
      </View>

      {/* Dynamic UPI Details Card */}
      {paymentMode === 'UPI' ? (
        <View style={styles.card}>
          <View style={styles.modeDetailGroup}>
            <Text style={styles.cardLabel}>UPI App</Text>
            <View style={styles.chipWrap}>
              {UPI_APP_OPTIONS.map((app) => {
                const selected = upiApp === app;
                return (
                  <Pressable
                    key={app}
                    onPress={() => onSelectUpiApp(app)}
                    accessibilityRole="button"
                    accessibilityLabel={app}
                    accessibilityState={{ selected }}
                    style={({ pressed }) => [
                      styles.upiChip,
                      selected && styles.upiChipSelected,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.upiChipText,
                        selected && styles.upiChipTextSelected,
                      ]}>
                      {app}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.modeDetailGroup}>
            <Text style={styles.cardLabel}>
              UPI Transaction ID <Text style={styles.required}>*</Text>
            </Text>
            <TextInput
              ref={upiInputRef}
              value={upiTransactionId}
              onChangeText={onChangeUpiTransactionId}
              onFocus={() => scrollInputIntoView(upiInputRef)}
              onBlur={() => clearFocusedInput(upiInputRef)}
              placeholder="e.g. 56845156873"
              placeholderTextColor={Colors.light.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="UPI Transaction ID"
              style={[
                styles.modeDetailInput,
                Boolean(upiTransactionIdError) && styles.boxError,
              ]}
            />
            {upiTransactionIdError ? (
              <Text style={styles.errorText}>{upiTransactionIdError}</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Dynamic Bank Transfer Details Card */}
      {paymentMode === 'Bank' ? (
        <View style={styles.card}>
          <View style={styles.modeDetailGroup}>
            <Text style={styles.cardLabel}>
              Reference / UTR Number <Text style={styles.required}>*</Text>
            </Text>
            <TextInput
              ref={bankInputRef}
              value={bankReferenceNumber}
              onChangeText={onChangeBankReferenceNumber}
              onFocus={() => scrollInputIntoView(bankInputRef)}
              onBlur={() => clearFocusedInput(bankInputRef)}
              placeholder="e.g. UTIB12345678"
              placeholderTextColor={Colors.light.textMuted}
              autoCapitalize="characters"
              autoCorrect={false}
              accessibilityLabel="Reference or UTR Number"
              style={[
                styles.modeDetailInput,
                Boolean(bankReferenceNumberError) && styles.boxError,
              ]}
            />
            {bankReferenceNumberError ? (
              <Text style={styles.errorText}>{bankReferenceNumberError}</Text>
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Dynamic Cheque Details Card */}
      {paymentMode === 'Cheque' ? (
        <View style={styles.card}>
          <View style={styles.modeDetailGroup}>
            <Text style={styles.cardLabel}>
              Cheque Number <Text style={styles.required}>*</Text>
            </Text>
            <TextInput
              ref={chequeInputRef}
              value={chequeNumber}
              onChangeText={onChangeChequeNumber}
              onFocus={() => scrollInputIntoView(chequeInputRef)}
              onBlur={() => clearFocusedInput(chequeInputRef)}
              placeholder="e.g. 000321"
              placeholderTextColor={Colors.light.textMuted}
              keyboardType="number-pad"
              autoCorrect={false}
              accessibilityLabel="Cheque Number"
              style={[
                styles.modeDetailInput,
                Boolean(chequeNumberError) && styles.boxError,
              ]}
            />
            {chequeNumberError ? (
              <Text style={styles.errorText}>{chequeNumberError}</Text>
            ) : null}
          </View>
        </View>
      ) : null}
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Step 3: Review                               */
/* -------------------------------------------------------------------------- */

export type AllocatedDueSummary = {
  dueId: string;
  label: string;
  amountPaise: number;
  category?: DueCategory;
};

export function PaymentReviewStep({
  tenant,
  allocatedDues,
  enteredAmountPaise,
  collectionDate,
  paymentMode,
  upiApp,
  upiTransactionId,
  bankReferenceNumber,
  chequeNumber,
  proofUri,
  notes,
  onPickProof,
  onRemoveProof,
  onChangeNotes,
}: {
  tenant: MockTenant;
  allocatedDues: readonly AllocatedDueSummary[];
  enteredAmountPaise: number;
  collectionDate: string;
  paymentMode: DepositPaymentMode | null;
  upiApp: UpiAppOption | null;
  upiTransactionId: string;
  bankReferenceNumber: string;
  chequeNumber: string;
  proofUri: string | null;
  notes: string;
  onPickProof: () => void;
  onRemoveProof: () => void;
  onChangeNotes: (value: string) => void;
}) {
  const { scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();
  const notesInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  return (
    <View style={styles.stack}>
      {/* Payment Summary Card */}
      <View style={styles.card}>
        <Text style={styles.summaryHeading}>Payment Summary</Text>

        <View style={styles.summaryRows}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Tenant</Text>
            <Text style={styles.summaryValue} numberOfLines={1}>
              {tenant.name} · Room {tenant.roomNumber}
            </Text>
          </View>

          <View style={styles.summaryRowTop}>
            <Text style={styles.summaryKey}>Dues</Text>
            <View style={styles.duesPillWrap}>
              {allocatedDues.map((item) => (
                <View key={item.dueId} style={styles.dueSummaryPill}>
                  <Text style={styles.dueSummaryPillText}>
                    {item.label} · {formatInrAmount(paiseToRupees(item.amountPaise))}
                  </Text>
                </View>
              ))}
            </View>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Amount</Text>
            <Text style={styles.summaryAmountValue}>
              {formatInrAmount(paiseToRupees(enteredAmountPaise))}
            </Text>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Date</Text>
            <Text style={styles.summaryValue}>
              {collectionDate ? formatShortDate(collectionDate) : '—'}
            </Text>
          </View>

          <View style={styles.summaryRow}>
            <Text style={styles.summaryKey}>Mode</Text>
            <Text style={styles.summaryValue}>
              {getPaymentModeDisplayLabel(paymentMode) || '—'}
            </Text>
          </View>

          {paymentMode === 'Cheque' ? (
            <View style={styles.summaryRowTop}>
              <Text style={styles.summaryRefKey}>Cheque No.</Text>
              <Text style={styles.summaryRefValue}>
                {chequeNumber.trim() || '—'}
              </Text>
            </View>
          ) : null}

          {paymentMode === 'Bank' ? (
            <View style={styles.summaryRowTop}>
              <Text style={styles.summaryRefKey}>Reference / UTR Number</Text>
              <Text style={styles.summaryRefValue}>
                {bankReferenceNumber.trim() || '—'}
              </Text>
            </View>
          ) : null}

          {paymentMode === 'UPI' ? (
            <>
              <View style={styles.summaryRowTop}>
                <Text style={styles.summaryRefKey}>UPI App</Text>
                <Text style={styles.summaryValue}>{upiApp || '—'}</Text>
              </View>
              <View style={styles.summaryRowTop}>
                <Text style={styles.summaryRefKey}>UPI Transaction ID</Text>
                <Text style={styles.summaryRefValue}>
                  {upiTransactionId.trim() || '—'}
                </Text>
              </View>
            </>
          ) : null}
        </View>
      </View>

      {/* Upload Proof (Optional) Card */}
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Upload Proof (Optional)</Text>

        {proofUri ? (
          <View style={styles.proofPreviewWrap}>
            <Image
              source={{ uri: proofUri }}
              contentFit="cover"
              style={styles.proofPreviewImage}
            />
            <Pressable
              onPress={onRemoveProof}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Remove proof image"
              style={({ pressed }) => [styles.proofRemoveBtn, pressed && styles.pressed]}>
              <X size={14} color={Colors.light.surface} strokeWidth={2.5} />
            </Pressable>
          </View>
        ) : (
          <Pressable
            onPress={onPickProof}
            accessibilityRole="button"
            accessibilityLabel="Add payment proof image"
            style={({ pressed }) => [styles.uploadTile, pressed && styles.pressed]}>
            <Camera size={22} color={Colors.light.textMuted} strokeWidth={1.9} />
            <Text style={styles.uploadTileText}>Add</Text>
          </Pressable>
        )}
      </View>

      {/* Notes (Optional) Card */}
      <View style={styles.card}>
        <Text style={styles.cardLabel}>Notes (Optional)</Text>
        <TextInput
          ref={notesInputRef}
          value={notes}
          onChangeText={onChangeNotes}
          onFocus={() => scrollInputIntoView(notesInputRef)}
          onBlur={() => clearFocusedInput(notesInputRef)}
          placeholder="Any additional remarks..."
          placeholderTextColor={Colors.light.textMuted}
          multiline
          textAlignVertical="top"
          maxLength={240}
          accessibilityLabel="Payment notes"
          style={styles.notesInput}
        />
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/*                       Collection Date Picker Modal                         */
/* -------------------------------------------------------------------------- */

export function CollectionDatePickerModal({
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
    <CollectionDatePickerModalBody value={value} onSelect={onSelect} onClose={onClose} />
  );
}

function CollectionDatePickerModalBody({
  value,
  onSelect,
  onClose,
}: {
  value: string;
  onSelect: (dateString: string) => void;
  onClose: () => void;
}) {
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

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}>
      <View style={styles.calBackdrop}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityLabel="Close calendar"
        />
        <View style={styles.calCard} accessibilityViewIsModal>
          <View style={styles.calHeader}>
            <View style={styles.calTitleRow}>
              <Calendar size={18} color={Colors.light.primary} strokeWidth={2} />
              <Text style={styles.calTitle}>Collection Date</Text>
            </View>
            <Pressable
              onPress={onClose}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Close calendar"
              style={({ pressed }) => [styles.calCloseBtn, pressed && styles.pressed]}>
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
              const selected = value === cellDate;
              return (
                <Pressable
                  key={cellDate}
                  onPress={() => {
                    onSelect(cellDate);
                    onClose();
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={cellDate}
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.dayCell,
                    selected && styles.dayCellSelected,
                    pressed && styles.pressed,
                  ]}>
                  <Text style={[styles.dayText, selected && styles.dayTextSelected]}>
                    {day}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            onPress={() => {
              onSelect(getTodayDateString());
              onClose();
            }}
            accessibilityRole="button"
            style={({ pressed }) => [styles.todayBtn, pressed && styles.pressed]}>
            <Text style={styles.todayBtnText}>Use Today</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  stack: {
    width: '100%',
    gap: 14,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 12,
  },
  cardLabel: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  required: {
    color: Colors.light.expenseText,
  },
  // Tenant Summary Card
  tenantCardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tenantInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tenantName: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
  },
  tenantMeta: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  tenantPhone: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
    fontVariant: ['tabular-nums'],
  },
  tenantPendingCol: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  pendingAmount: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: '#DC2626',
    fontVariant: ['tabular-nums'],
  },
  pendingLabel: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textMuted,
  },
  changeTenantLink: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.primary,
    marginTop: 2,
  },
  // Tenant Selection Cards
  tenantCardList: {
    gap: 10,
  },
  tenantSelectCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: Colors.light.surface,
  },
  tenantPickInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  tenantPendingWrap: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 2,
    flexShrink: 0,
  },
  tenantPendingAmount: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    color: '#DC2626',
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  tenantPendingAmountZero: {
    color: Colors.light.textSecondary,
    fontWeight: '600',
  },
  pendingDueCountText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  // Unpaid Dues
  duesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  selectAllLink: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  selectedSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#EEF3FF',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  selectedSummaryCount: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.text,
  },
  selectedSummaryAmount: {
    fontSize: 14.5,
    fontWeight: '700',
    color: '#DC2626',
    fontVariant: ['tabular-nums'],
  },
  dueList: {
    gap: 10,
  },
  dueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 12,
    paddingVertical: 13,
  },
  dueRowSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 1.4,
    backgroundColor: Colors.light.surface,
  },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.6,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primary,
  },
  dueIconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#EEF4FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  dueInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  dueTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  dueSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
  },
  dueAmountCol: {
    alignItems: 'flex-end',
    gap: 2,
    flexShrink: 0,
  },
  dueAmount: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: '#DC2626',
    fontVariant: ['tabular-nums'],
  },
  dueBalanceLabel: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textMuted,
  },
  // Amount Input
  amountBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 54,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
  },
  boxError: {
    borderColor: Colors.light.expense,
  },
  currencySymbol: {
    fontSize: 18,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 20,
    fontWeight: '700',
    color: Colors.light.text,
    paddingVertical: 10,
    fontVariant: ['tabular-nums'],
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fullPaymentPreviewText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  partialText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  // Date Selector
  dateSelectBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
  },
  dateSelectLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  dateSelectText: {
    fontSize: 15,
    fontWeight: '500',
    color: Colors.light.text,
  },
  // Empty State
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 20,
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  // Step 2: Payment Mode
  depositCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  depositCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  depositIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#EEF4FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  depositTitleCol: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  depositTitle: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  depositSubtitle: {
    fontSize: 12.5,
    lineHeight: 16,
    color: Colors.light.textMuted,
  },
  depositBalanceCol: {
    alignItems: 'flex-end',
    flexShrink: 0,
    gap: 1,
  },
  depositBalanceAmount: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  useDepositRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 2,
  },
  useDepositRowDisabled: {
    opacity: 0.55,
  },
  checkboxDisabled: {
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
  },
  useDepositLabel: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.text,
  },
  useDepositLabelDisabled: {
    color: Colors.light.textMuted,
  },
  depositAppliedText: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  depositHelperText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  depositNoticeAmber: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF7ED',
    borderWidth: 1,
    borderColor: '#FDE6C4',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  depositNoticeAmberText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: '#B45309',
    flex: 1,
  },
  modeDetailGroup: {
    gap: 8,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  upiChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  upiChipSelected: {
    borderColor: Colors.light.primary,
    backgroundColor: '#EEF4FF',
  },
  upiChipText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  upiChipTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  modeDetailInput: {
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  modeList: {
    gap: 10,
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 62,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  modeRowSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 1.4,
    backgroundColor: '#F4F8FF',
  },
  modeIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  modeIconCircleSelected: {
    backgroundColor: '#E0ECFF',
  },
  modeLabel: {
    flex: 1,
    fontSize: 15.5,
    fontWeight: '500',
    color: Colors.light.text,
  },
  modeLabelSelected: {
    fontWeight: '600',
    color: Colors.light.primary,
  },
  radioOuter: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.6,
    borderColor: '#94A3B8',
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderColor: Colors.light.primary,
    borderWidth: 2,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.light.primary,
  },
  // Step 3: Review
  summaryHeading: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: Colors.light.text,
  },
  summaryRows: {
    gap: 14,
    marginTop: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
  },
  summaryKey: {
    fontSize: 14,
    color: Colors.light.textMuted,
  },
  summaryRefKey: {
    fontSize: 14,
    color: Colors.light.textMuted,
    flexShrink: 0,
  },
  summaryValue: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'right',
    flexShrink: 1,
  },
  summaryRefValue: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'right',
    flexShrink: 1,
    fontVariant: ['tabular-nums'],
  },
  summaryAmountValue: {
    fontSize: 17,
    fontWeight: '700',
    color: '#16A34A',
    fontVariant: ['tabular-nums'],
  },
  duesPillWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 6,
    flex: 1,
  },
  dueSummaryPill: {
    backgroundColor: '#F1F5F9',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  dueSummaryPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  uploadTile: {
    width: 84,
    height: 84,
    borderRadius: 14,
    borderWidth: 1.4,
    borderStyle: 'dashed',
    borderColor: Colors.light.borderStrong,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  uploadTileText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  proofPreviewWrap: {
    width: 96,
    height: 96,
    borderRadius: 14,
    overflow: 'hidden',
    position: 'relative',
  },
  proofPreviewImage: {
    width: '100%',
    height: '100%',
  },
  proofRemoveBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(17, 24, 39, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notesInput: {
    minHeight: 96,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    lineHeight: 20,
    color: Colors.light.text,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  // Calendar Modal
  calBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.four,
  },
  calCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    padding: Spacing.four,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    gap: Spacing.three,
  },
  calHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  calTitle: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  calCloseBtn: {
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
  dayTextSelected: {
    color: Colors.light.surface,
    fontWeight: '600',
  },
  todayBtn: {
    minHeight: 42,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  todayBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
