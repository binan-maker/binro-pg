import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, ArrowRight, Check } from 'lucide-react-native';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CollectionDatePickerModal,
  formatRupeeWholeOrDecimal,
  getDueDisplayTitle,
  getPaymentModeDisplayLabel,
  PaymentCollectionStep,
  PaymentModeStep,
  PaymentReviewStep,
  sanitizeAmountInput,
  TenantSelectionCard,
  type AllocatedDueSummary,
  type UpiAppOption,
} from '@/components/finance/record-payment-steps';
import { SuccessModal } from '@/components/finance/success-modal';
import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { HEADER_SUBTLE_BLUE_BG } from '@/components/home/home-header';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
} from '@/components/ui/keyboard-aware-form';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { getSecurityDepositDueId } from '@/lib/financial-ledger';
import { formatInrAmount } from '@/lib/room-form';
import type { DepositPaymentMode, MockFinancialRecord, MockTenant } from '@/types/home';
import {
  determineDuePeriod,
  filterByProperty,
  getTodayDateString,
  isValidDateString,
} from '@/utils/finance';
import {
  computeTenantDepositBook,
  computeTenantRentbookData,
  getRecordAmountPaise,
  paiseToRupees,
} from '@/utils/tenant-details';

type RecordPaymentStep = 1 | 2 | 3;

const RECORD_PAYMENT_STEPS: readonly { id: RecordPaymentStep; label: string }[] = [
  { id: 1, label: 'Collection' },
  { id: 2, label: 'Payment Mode' },
  { id: 3, label: 'Review' },
] as const;

const STEP_CIRCLE_SIZE = 28;
const STEP_CONNECTOR_HEIGHT = 1.5;

type StepErrors = {
  dues?: string;
  amount?: string;
  date?: string;
  mode?: string;
  upiTransactionId?: string;
  bankReferenceNumber?: string;
  chequeNumber?: string;
};

function getTenantUnpaidDues(
  tenant: MockTenant,
  financialRecords: readonly MockFinancialRecord[]
): MockFinancialRecord[] {
  const rentbook = computeTenantRentbookData(tenant, financialRecords);
  const depositBook = computeTenantDepositBook(tenant, financialRecords);
  const seenIds = new Set<string>();
  const baseDues: MockFinancialRecord[] = [];
  for (const record of rentbook.dueRecords) {
    if (getRecordAmountPaise(record) <= 0 || seenIds.has(record.id)) continue;
    seenIds.add(record.id);
    baseDues.push(record);
  }
  const merged: MockFinancialRecord[] = [...baseDues];

  if (depositBook.stillDuePaise > 0) {
    const hasDepositDue = baseDues.some(
      (record) => record.category === 'Security Deposit'
    );
    if (!hasDepositDue) {
      const dueDate =
        tenant.joiningDate && isValidDateString(tenant.joiningDate)
          ? tenant.joiningDate
          : getTodayDateString();
      merged.push({
        id: getSecurityDepositDueId(tenant.id),
        propertyId: tenant.propertyId,
        tenantId: tenant.id,
        type: 'due',
        period: determineDuePeriod(dueDate),
        amount: paiseToRupees(depositBook.stillDuePaise),
        amountPaise: depositBook.stillDuePaise,
        originalAmount: paiseToRupees(depositBook.configuredTotalPaise),
        originalAmountPaise: depositBook.configuredTotalPaise,
        category: 'Security Deposit',
        dueFrom: dueDate,
        dueTo: dueDate,
        paymentStatus: depositBook.receivedPaise > 0 ? 'partial' : 'due',
        description: 'Security Deposit',
      });
    }
  }

  const categoryRank = (category?: MockFinancialRecord['category']) => {
    if (category === 'Rent') return 0;
    if (category === 'Security Deposit') return 1;
    return 2;
  };

  return merged.sort((a, b) => {
    const rankDiff = categoryRank(a.category) - categoryRank(b.category);
    if (rankDiff !== 0) return rankDiff;
    const dateA = a.dueFrom || a.dueTo || '';
    const dateB = b.dueFrom || b.dueTo || '';
    return dateA.localeCompare(dateB);
  });
}

export default function RecordPaymentScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user, profile } = useAuth();
  const params = useLocalSearchParams<{
    propertyId?: string;
    tenantId?: string;
    dueId?: string;
  }>();

  const {
    properties,
    tenants,
    financialRecords,
    selectedPropertyId,
    selectedPropertyLabel,
    recordPaymentForDue,
    adjustDepositForDues,
    ensureSecurityDepositDue,
  } = usePropertySelection();

  const initialPropertyId =
    typeof params.propertyId === 'string' ? params.propertyId.trim() : '';
  const initialTenantId =
    typeof params.tenantId === 'string' ? params.tenantId.trim() : '';
  const initialDueId =
    typeof params.dueId === 'string' ? params.dueId.trim() : '';

  const [step, setStep] = useState<RecordPaymentStep>(1);
  const [selectedTenantId, setSelectedTenantId] = useState<string>(initialTenantId);
  const [tenantSearchQuery, setTenantSearchQuery] = useState('');
  const [selectedDueIds, setSelectedDueIds] = useState<string[]>([]);
  const [collectionAmount, setCollectionAmount] = useState('');
  const [collectionDate, setCollectionDate] = useState(getTodayDateString());
  const [paymentMode, setPaymentMode] = useState<DepositPaymentMode | null>(null);
  const [useDepositForDues, setUseDepositForDues] = useState(false);
  const [upiApp, setUpiApp] = useState<UpiAppOption | null>(null);
  const [upiTransactionId, setUpiTransactionId] = useState('');
  const [bankReferenceNumber, setBankReferenceNumber] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [proofUri, setProofUri] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [errors, setErrors] = useState<StepErrors>({});
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [successInfo, setSuccessInfo] = useState<{
    title: string;
    message: string;
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const submittingRef = useRef(false);
  const didInitializeDueRef = useRef(false);

  const ownerName = useMemo(() => {
    if (profile?.full_name?.trim()) return profile.full_name.trim();
    const metaName =
      typeof user?.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name.trim()
        : '';
    return metaName || undefined;
  }, [profile?.full_name, user?.user_metadata]);

  const propertyMap = useMemo(
    () => new Map(properties.map((p) => [p.id, p.name])),
    [properties]
  );

  const effectivePropertyId =
    initialPropertyId ||
    (selectedPropertyId && selectedPropertyId !== 'all' ? selectedPropertyId : '');

  const headerPropertyName = useMemo(() => {
    if (initialPropertyId) {
      return propertyMap.get(initialPropertyId) ?? selectedPropertyLabel;
    }
    return selectedPropertyLabel;
  }, [initialPropertyId, propertyMap, selectedPropertyLabel]);

  const scopedTenants = useMemo(
    () =>
      effectivePropertyId
        ? filterByProperty(tenants, effectivePropertyId)
        : tenants,
    [effectivePropertyId, tenants]
  );

  const filteredTenants = useMemo(() => {
    const q = tenantSearchQuery.trim().toLowerCase();
    if (!q) return scopedTenants;
    return scopedTenants.filter((tenant) => {
      const name = tenant.name.toLowerCase();
      const room = String(tenant.roomNumber ?? '').toLowerCase();
      return name.includes(q) || room.includes(q) || `room ${room}`.includes(q);
    });
  }, [scopedTenants, tenantSearchQuery]);

  const pendingDueSummaries = useMemo(() => {
    const summaries = new Map<string, { count: number; totalPaise: number }>();
    for (const tenant of scopedTenants) {
      const dues = getTenantUnpaidDues(tenant, financialRecords);
      const totalPaise = dues.reduce(
        (sum, record) => sum + getRecordAmountPaise(record),
        0
      );
      summaries.set(tenant.id, { count: dues.length, totalPaise });
    }
    return summaries;
  }, [financialRecords, scopedTenants]);

  const selectedTenant = useMemo(
    () =>
      selectedTenantId
        ? tenants.find((item) => item.id === selectedTenantId) ?? null
        : null,
    [selectedTenantId, tenants]
  );

  const depositBook = useMemo(
    () =>
      selectedTenant
        ? computeTenantDepositBook(selectedTenant, financialRecords)
        : null,
    [financialRecords, selectedTenant]
  );

  const unpaidDues = useMemo<MockFinancialRecord[]>(
    () =>
      selectedTenant ? getTenantUnpaidDues(selectedTenant, financialRecords) : [],
    [financialRecords, selectedTenant]
  );

  const pendingTotalPaise = useMemo(
    () => unpaidDues.reduce((sum, item) => sum + getRecordAmountPaise(item), 0),
    [unpaidDues]
  );

  // Pre-select the route-supplied due (or first unpaid due) once when the tenant loads.
  useEffect(() => {
    if (didInitializeDueRef.current || !selectedTenant || unpaidDues.length === 0) {
      return;
    }
    const preselected =
      initialDueId && unpaidDues.some((item) => item.id === initialDueId)
        ? unpaidDues.filter((item) => item.id === initialDueId)
        : [unpaidDues[0]];
    const totalPaise = preselected.reduce(
      (sum, item) => sum + getRecordAmountPaise(item),
      0
    );
    setSelectedDueIds(preselected.map((item) => item.id));
    setCollectionAmount(formatRupeeWholeOrDecimal(totalPaise));
    didInitializeDueRef.current = true;
  }, [initialDueId, selectedTenant, unpaidDues]);

  const selectedDues = useMemo(() => {
    const set = new Set(selectedDueIds);
    return unpaidDues.filter((record) => set.has(record.id));
  }, [selectedDueIds, unpaidDues]);

  const selectedTotalPaise = useMemo(
    () => selectedDues.reduce((sum, item) => sum + getRecordAmountPaise(item), 0),
    [selectedDues]
  );

  const enteredAmountPaise = useMemo(() => {
    const trimmed = collectionAmount.trim();
    if (!trimmed) return 0;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 100);
  }, [collectionAmount]);

  // Allocate entered amount sequentially across selected dues without overpaying any due.
  const allocatedDues = useMemo<AllocatedDueSummary[]>(() => {
    if (enteredAmountPaise <= 0 || selectedDues.length === 0) return [];
    let remaining = enteredAmountPaise;
    const result: AllocatedDueSummary[] = [];
    for (const due of selectedDues) {
      if (remaining <= 0) break;
      const balance = getRecordAmountPaise(due);
      if (balance <= 0) continue;
      const take = Math.min(remaining, balance);
      result.push({
        dueId: due.id,
        label: getDueDisplayTitle(due.category),
        amountPaise: take,
        category: due.category,
      });
      remaining -= take;
    }
    return result;
  }, [enteredAmountPaise, selectedDues]);

  const depositHeldPaise = depositBook?.remainingHeldPaise ?? 0;

  const eligibleDepositDues = useMemo(
    () => allocatedDues.filter((item) => item.category !== 'Security Deposit'),
    [allocatedDues]
  );

  const hasOnlyDepositDueSelected =
    allocatedDues.length > 0 && eligibleDepositDues.length === 0;

  const eligibleDepositTotalPaise = useMemo(
    () => eligibleDepositDues.reduce((sum, item) => sum + item.amountPaise, 0),
    [eligibleDepositDues]
  );

  const depositApplicablePaise = useMemo(() => {
    if (!useDepositForDues || depositHeldPaise <= 0 || eligibleDepositTotalPaise <= 0) {
      return 0;
    }
    return Math.min(depositHeldPaise, eligibleDepositTotalPaise);
  }, [depositHeldPaise, eligibleDepositTotalPaise, useDepositForDues]);

  const remainingCashPaise = Math.max(0, enteredAmountPaise - depositApplicablePaise);
  const depositCoversAll =
    useDepositForDues && depositApplicablePaise > 0 && remainingCashPaise === 0;

  const activeReferenceNumber = useMemo(() => {
    if (paymentMode === 'UPI') {
      const txId = upiTransactionId.trim();
      if (!txId) return '';
      return upiApp ? `${upiApp} · ${txId}` : txId;
    }
    if (paymentMode === 'Bank') {
      return bankReferenceNumber.trim();
    }
    if (paymentMode === 'Cheque') {
      return chequeNumber.trim();
    }
    return '';
  }, [bankReferenceNumber, chequeNumber, paymentMode, upiApp, upiTransactionId]);

  const handleSelectTenant = useCallback(
    (tenantId: string) => {
      const targetTenant = tenants.find((item) => item.id === tenantId);
      setSelectedTenantId(tenantId);
      setUseDepositForDues(false);
      setPaymentMode(null);
      setUpiApp(null);
      setUpiTransactionId('');
      setBankReferenceNumber('');
      setChequeNumber('');
      setErrors({});
      didInitializeDueRef.current = true;

      if (!targetTenant) {
        setSelectedDueIds([]);
        setCollectionAmount('');
        return;
      }

      const nextUnpaid = getTenantUnpaidDues(targetTenant, financialRecords);
      if (nextUnpaid.length > 0) {
        const first = nextUnpaid[0];
        setSelectedDueIds([first.id]);
        setCollectionAmount(formatRupeeWholeOrDecimal(getRecordAmountPaise(first)));
      } else {
        setSelectedDueIds([]);
        setCollectionAmount('');
      }
    },
    [financialRecords, tenants]
  );

  const handleToggleDue = useCallback(
    (dueId: string) => {
      setSelectedDueIds((prev) => {
        const exists = prev.includes(dueId);
        const nextIds = exists
          ? prev.filter((id) => id !== dueId)
          : [...prev, dueId];
        const nextSet = new Set(nextIds);
        const nextTotal = unpaidDues
          .filter((record) => nextSet.has(record.id))
          .reduce((sum, record) => sum + getRecordAmountPaise(record), 0);
        setCollectionAmount(nextTotal > 0 ? formatRupeeWholeOrDecimal(nextTotal) : '');
        return nextIds;
      });
      setErrors((prev) => ({ ...prev, dues: undefined, amount: undefined }));
    },
    [unpaidDues]
  );

  const handleToggleSelectAll = useCallback(() => {
    const allSelected =
      unpaidDues.length > 0 && selectedDueIds.length === unpaidDues.length;
    if (allSelected) {
      setSelectedDueIds([]);
      setCollectionAmount('');
    } else {
      const allIds = unpaidDues.map((record) => record.id);
      setSelectedDueIds(allIds);
      setCollectionAmount(
        pendingTotalPaise > 0 ? formatRupeeWholeOrDecimal(pendingTotalPaise) : ''
      );
    }
    setErrors((prev) => ({ ...prev, dues: undefined, amount: undefined }));
  }, [pendingTotalPaise, selectedDueIds.length, unpaidDues]);

  const handlePickProof = useCallback(async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setNotice({
          title: 'Photo Access Required',
          message: 'Please allow media library access to attach payment proof.',
        });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setProofUri(result.assets[0].uri);
      }
    } catch {
      setNotice({
        title: 'Unable to Select Image',
        message: 'Image selection is not available on this device or browser.',
      });
    }
  }, []);

  const validateStep1 = useCallback((): boolean => {
    const nextErrors: StepErrors = {};
    if (!selectedTenant) {
      setNotice({
        title: 'Select Tenant',
        message: 'Please select a tenant before continuing.',
      });
      return false;
    }
    if (selectedDues.length === 0) {
      nextErrors.dues = 'Select at least one unpaid due to collect.';
    }
    if (!collectionAmount.trim() || enteredAmountPaise <= 0) {
      nextErrors.amount = 'Enter a collection amount greater than ₹0.';
    } else if (selectedTotalPaise > 0 && enteredAmountPaise > selectedTotalPaise) {
      nextErrors.amount = `Cannot exceed selected dues (${formatInrAmount(paiseToRupees(selectedTotalPaise))}).`;
    }
    if (!isValidDateString(collectionDate)) {
      nextErrors.date = 'Select a valid collection date.';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return false;
    }
    setErrors({});
    return true;
  }, [
    collectionAmount,
    collectionDate,
    enteredAmountPaise,
    selectedDues.length,
    selectedTenant,
    selectedTotalPaise,
  ]);

  const handleBack = useCallback(() => {
    Keyboard.dismiss();
    if (step === 1) {
      router.back();
      return;
    }
    setErrors({});
    setStep((prev) => (prev === 3 ? 2 : 1));
  }, [router, step]);

  const handleNext = useCallback(() => {
    Keyboard.dismiss();
    if (step === 1) {
      if (!validateStep1()) return;
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!depositCoversAll) {
        const nextErrors: StepErrors = {};
        if (!paymentMode) {
          nextErrors.mode = 'Select a payment mode to continue.';
        } else if (paymentMode === 'UPI' && !upiTransactionId.trim()) {
          nextErrors.upiTransactionId = 'Enter the UPI transaction ID.';
        } else if (paymentMode === 'Bank' && !bankReferenceNumber.trim()) {
          nextErrors.bankReferenceNumber = 'Enter the reference or UTR number.';
        } else if (paymentMode === 'Cheque' && !chequeNumber.trim()) {
          nextErrors.chequeNumber = 'Enter the cheque number.';
        }
        if (Object.keys(nextErrors).length > 0) {
          setErrors(nextErrors);
          return;
        }
      }
      setErrors({});
      setStep(3);
    }
  }, [
    bankReferenceNumber,
    chequeNumber,
    depositCoversAll,
    paymentMode,
    step,
    upiTransactionId,
    validateStep1,
  ]);

  const handleRecordPayment = useCallback(() => {
    Keyboard.dismiss();
    if (submittingRef.current || isSaving) return;
    if (!selectedTenant || (!depositCoversAll && !paymentMode) || allocatedDues.length === 0) {
      setNotice({
        title: 'Incomplete Details',
        message: 'Please complete the collection details and select a payment mode.',
      });
      return;
    }

    submittingRef.current = true;
    setIsSaving(true);

    const trimmedNote = notes.trim();
    const depositAllocations: { dueId: string; amount: number; amountPaise: number }[] = [];
    const cashAllocations: { dueId: string; amountPaise: number }[] = [];
    let remainingDepositToApply = depositApplicablePaise;

    for (const allocation of allocatedDues) {
      let depositTake = 0;
      if (remainingDepositToApply > 0 && allocation.category !== 'Security Deposit') {
        depositTake = Math.min(remainingDepositToApply, allocation.amountPaise);
        if (depositTake > 0) {
          depositAllocations.push({
            dueId: allocation.dueId,
            amount: depositTake / 100,
            amountPaise: depositTake,
          });
          remainingDepositToApply -= depositTake;
        }
      }
      const cashTake = allocation.amountPaise - depositTake;
      if (cashTake > 0) {
        cashAllocations.push({
          dueId: allocation.dueId,
          amountPaise: cashTake,
        });
      }
    }

    let totalAdjustedPaise = 0;
    if (depositAllocations.length > 0) {
      const adjustResult = adjustDepositForDues({
        tenantId: selectedTenant.id,
        allocations: depositAllocations.map((item) => ({
          dueId: item.dueId,
          amount: item.amount,
        })),
        date: collectionDate,
        reason: trimmedNote || undefined,
        recordedBy: ownerName,
      });

      if (!adjustResult.ok) {
        submittingRef.current = false;
        setIsSaving(false);
        setNotice({
          title: 'Payment Failed',
          message: adjustResult.message,
        });
        return;
      }
      totalAdjustedPaise = depositAllocations.reduce(
        (sum, item) => sum + item.amountPaise,
        0
      );
    }

    let totalCashSavedPaise = 0;
    for (const allocation of cashAllocations) {
      if (!paymentMode) {
        submittingRef.current = false;
        setIsSaving(false);
        setNotice({
          title: 'Payment Mode Required',
          message: 'Please select a payment mode for the remaining balance.',
        });
        return;
      }
      let targetDueId = allocation.dueId;
      const isVirtualDepositDue =
        targetDueId === getSecurityDepositDueId(selectedTenant.id) &&
        !financialRecords.some(
          (record) => record.id === targetDueId && record.type === 'due'
        );
      if (isVirtualDepositDue) {
        const ensured = ensureSecurityDepositDue(selectedTenant.id);
        if (!ensured) {
          submittingRef.current = false;
          setIsSaving(false);
          setNotice({
            title: 'Payment Failed',
            message: 'Security deposit due could not be prepared for payment.',
          });
          return;
        }
        targetDueId = ensured.id;
      }

      const result = recordPaymentForDue({
        dueId: targetDueId,
        amount: allocation.amountPaise / 100,
        paymentDate: collectionDate,
        paymentMode,
        referenceNumber: activeReferenceNumber || undefined,
        note: trimmedNote || undefined,
        recordedBy: ownerName,
      });

      if (!result.ok) {
        submittingRef.current = false;
        setIsSaving(false);
        setNotice({
          title: 'Payment Failed',
          message: result.message,
        });
        return;
      }
      totalCashSavedPaise += allocation.amountPaise;
    }

    const totalSavedPaise = totalAdjustedPaise + totalCashSavedPaise;
    submittingRef.current = false;
    setIsSaving(false);
    setSuccessInfo({
      title: 'Payment Recorded',
      message:
        totalAdjustedPaise > 0 && totalCashSavedPaise > 0 && paymentMode
          ? `${formatInrAmount(paiseToRupees(totalSavedPaise))} recorded for ${selectedTenant.name} (${formatInrAmount(paiseToRupees(totalAdjustedPaise))} from deposit, ${formatInrAmount(paiseToRupees(totalCashSavedPaise))} via ${getPaymentModeDisplayLabel(paymentMode)}).`
          : totalAdjustedPaise > 0 && totalCashSavedPaise === 0
            ? `${formatInrAmount(paiseToRupees(totalAdjustedPaise))} adjusted from deposit balance for ${selectedTenant.name}.`
            : `${formatInrAmount(paiseToRupees(totalCashSavedPaise))} received from ${selectedTenant.name} via ${getPaymentModeDisplayLabel(paymentMode)}.`,
    });
  }, [
    activeReferenceNumber,
    adjustDepositForDues,
    allocatedDues,
    collectionDate,
    depositApplicablePaise,
    depositCoversAll,
    ensureSecurityDepositDue,
    financialRecords,
    isSaving,
    notes,
    ownerName,
    paymentMode,
    recordPaymentForDue,
    selectedTenant,
  ]);

  const isTenantSelectionPage = step === 1 && !selectedTenant;
  const scrollBottomPadding = isTenantSelectionPage
    ? Math.max(insets.bottom, Spacing.four)
    : Spacing.four;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="recordPaymentBgGrad" />
      <View style={styles.container}>
        {/* Header */}
        <View
          style={[
            styles.headerWrap,
            isTenantSelectionPage && styles.headerWrapSelection,
          ]}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={handleBack}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={21} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            {isTenantSelectionPage ? (
              <View style={styles.headerTitleBlock}>
                <Text
                  style={styles.headerTitleStacked}
                  numberOfLines={1}
                  ellipsizeMode="tail">
                  Record Payment
                </Text>
                <Text
                  style={styles.headerPropertyName}
                  numberOfLines={2}
                  ellipsizeMode="tail">
                  {headerPropertyName}
                </Text>
              </View>
            ) : (
              <Text style={styles.headerTitle} numberOfLines={1}>
                Record Payment
              </Text>
            )}
          </View>

          {!isTenantSelectionPage ? (
            <>
              <View style={styles.headerDivider} />

              {/* 3-Step Horizontal Progress Indicator */}
              <View style={styles.stepperInner}>
                {RECORD_PAYMENT_STEPS.map((item, idx) => {
                  const isCurrent = step === item.id;
                  const isCompleted = step > item.id;
                  const canJumpBack = item.id < step;
                  const showConnectorAfter = idx < RECORD_PAYMENT_STEPS.length - 1;
                  const isConnectorActive = step > item.id;

                  return (
                    <Fragment key={item.id}>
                      <Pressable
                        disabled={!canJumpBack}
                        onPress={() => {
                          if (canJumpBack) {
                            setErrors({});
                            setStep(item.id);
                          }
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={item.label}
                        accessibilityState={{ selected: isCurrent, disabled: !canJumpBack }}
                        style={[
                          styles.stepItem,
                          !isCurrent && !isCompleted && styles.stepInactive,
                        ]}>
                        <View
                          style={[
                            styles.stepCircle,
                            isCurrent && styles.stepCircleCurrent,
                            isCompleted && styles.stepCircleCompleted,
                          ]}>
                          {isCompleted ? (
                            <Check size={14} color={Colors.light.surface} strokeWidth={2.8} />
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
                        <Text
                          numberOfLines={1}
                          style={[
                            styles.stepLabel,
                            isCurrent && styles.stepLabelCurrent,
                            isCompleted && styles.stepLabelCompleted,
                          ]}>
                          {item.label}
                        </Text>
                      </Pressable>

                      {showConnectorAfter ? (
                        <View pointerEvents="none" style={styles.stepConnectorSlot}>
                          <View
                            style={[
                              styles.stepConnectorLine,
                              isConnectorActive && styles.stepConnectorActive,
                            ]}
                          />
                        </View>
                      ) : null}
                    </Fragment>
                  );
                })}
              </View>
            </>
          ) : null}
        </View>

        {/* Step Body & Footer inside KeyboardAwareForm */}
        <KeyboardAwareForm bottomSafeAreaInset={0}>
          <KeyboardAwareScrollView
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              { paddingBottom: scrollBottomPadding },
            ]}>
            <View style={styles.contentInner}>
            {step === 1 ? (
              selectedTenant ? (
                <PaymentCollectionStep
                  tenant={selectedTenant}
                  pendingTotalPaise={pendingTotalPaise}
                  unpaidDues={unpaidDues}
                  selectedDueIds={selectedDueIds}
                  selectedTotalPaise={selectedTotalPaise}
                  collectionAmount={collectionAmount}
                  enteredAmountPaise={enteredAmountPaise}
                  collectionDate={collectionDate}
                  duesError={errors.dues}
                  amountError={errors.amount}
                  dateError={errors.date}
                  onToggleDue={handleToggleDue}
                  onToggleSelectAll={handleToggleSelectAll}
                  onChangeAmount={(raw) => {
                    setCollectionAmount(sanitizeAmountInput(raw));
                    setErrors((prev) => ({ ...prev, amount: undefined }));
                  }}
                  onOpenDatePicker={() => setDatePickerOpen(true)}
                  allowChangeTenant={!initialTenantId}
                  onChangeTenant={() => {
                    setSelectedTenantId('');
                    setSelectedDueIds([]);
                    setCollectionAmount('');
                    setUseDepositForDues(false);
                    setPaymentMode(null);
                    setUpiApp(null);
                    setUpiTransactionId('');
                    setBankReferenceNumber('');
                    setChequeNumber('');
                    setErrors({});
                  }}
                />
              ) : (
                <TenantSelectionCard
                  tenants={filteredTenants}
                  pendingDueSummaries={pendingDueSummaries}
                  searchQuery={tenantSearchQuery}
                  onChangeSearch={setTenantSearchQuery}
                  onSelectTenant={(tenant) => handleSelectTenant(tenant.id)}
                />
              )
            ) : null}

            {step === 2 ? (
              <PaymentModeStep
                depositHeldPaise={depositHeldPaise}
                useDepositForDues={useDepositForDues}
                onToggleUseDeposit={() => setUseDepositForDues((prev) => !prev)}
                depositApplicablePaise={depositApplicablePaise}
                remainingCashPaise={remainingCashPaise}
                hasOnlyDepositDueSelected={hasOnlyDepositDueSelected}
                paymentMode={paymentMode}
                modeError={errors.mode}
                upiApp={upiApp}
                upiTransactionId={upiTransactionId}
                upiTransactionIdError={errors.upiTransactionId}
                bankReferenceNumber={bankReferenceNumber}
                bankReferenceNumberError={errors.bankReferenceNumber}
                chequeNumber={chequeNumber}
                chequeNumberError={errors.chequeNumber}
                onSelectMode={(mode) => {
                  setPaymentMode(mode);
                  setErrors((prev) => ({
                    ...prev,
                    mode: undefined,
                    upiTransactionId: undefined,
                    bankReferenceNumber: undefined,
                    chequeNumber: undefined,
                  }));
                }}
                onSelectUpiApp={(app) =>
                  setUpiApp((prev) => (prev === app ? null : app))
                }
                onChangeUpiTransactionId={(value) => {
                  setUpiTransactionId(value);
                  setErrors((prev) => ({ ...prev, upiTransactionId: undefined }));
                }}
                onChangeBankReferenceNumber={(value) => {
                  setBankReferenceNumber(value);
                  setErrors((prev) => ({ ...prev, bankReferenceNumber: undefined }));
                }}
                onChangeChequeNumber={(value) => {
                  setChequeNumber(value);
                  setErrors((prev) => ({ ...prev, chequeNumber: undefined }));
                }}
              />
            ) : null}

            {step === 3 && selectedTenant ? (
              <PaymentReviewStep
                tenant={selectedTenant}
                allocatedDues={allocatedDues}
                enteredAmountPaise={enteredAmountPaise}
                collectionDate={collectionDate}
                paymentMode={paymentMode}
                upiApp={upiApp}
                upiTransactionId={upiTransactionId}
                bankReferenceNumber={bankReferenceNumber}
                chequeNumber={chequeNumber}
                proofUri={proofUri}
                notes={notes}
                onPickProof={() => {
                  void handlePickProof();
                }}
                onRemoveProof={() => setProofUri(null)}
                onChangeNotes={setNotes}
              />
            ) : null}
            </View>
          </KeyboardAwareScrollView>

          {!isTenantSelectionPage ? (
            <RecordPaymentFooter
              step={step}
              isSaving={isSaving}
              insetBottom={insets.bottom}
              insetLeft={insets.left}
              insetRight={insets.right}
              onBack={handleBack}
              onNext={handleNext}
              onSubmit={handleRecordPayment}
            />
          ) : null}
        </KeyboardAwareForm>
      </View>

      <CollectionDatePickerModal
        visible={datePickerOpen}
        value={collectionDate}
        onSelect={(date) => {
          setCollectionDate(date);
          setErrors((prev) => ({ ...prev, date: undefined }));
        }}
        onClose={() => setDatePickerOpen(false)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />

      <SuccessModal
        visible={successInfo !== null}
        title={successInfo?.title ?? 'Payment Recorded'}
        message={successInfo?.message ?? ''}
        buttonLabel="Done"
        onConfirm={() => {
          setSuccessInfo(null);
          router.back();
        }}
      />
    </SafeAreaView>
  );
}

function RecordPaymentFooter({
  step,
  isSaving,
  insetBottom,
  insetLeft,
  insetRight,
  onBack,
  onNext,
  onSubmit,
}: {
  step: RecordPaymentStep;
  isSaving: boolean;
  insetBottom: number;
  insetLeft: number;
  insetRight: number;
  onBack: () => void;
  onNext: () => void;
  onSubmit: () => void;
}) {
  const footerBottomPadding = Math.max(insetBottom, Spacing.three);

  return (
    <View
      style={[
        styles.stickyFooter,
        {
          paddingBottom: footerBottomPadding,
          paddingLeft: Math.max(insetLeft, Spacing.three),
          paddingRight: Math.max(insetRight, Spacing.three),
        },
      ]}>
      <View style={styles.footerInner}>
        {step > 1 ? (
          <Pressable
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel="Back"
            style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
            <ArrowLeft size={17} color={Colors.light.text} strokeWidth={2.2} />
            <Text style={styles.secondaryBtnText}>Back</Text>
          </Pressable>
        ) : null}

        {step < 3 ? (
          <Pressable
            onPress={onNext}
            accessibilityRole="button"
            accessibilityLabel="Next"
            style={({ pressed }) => [
              styles.primaryBtn,
              step === 1 && styles.primaryBtnFull,
              pressed && styles.pressed,
            ]}>
            <Text style={styles.primaryBtnText}>Next</Text>
            <ArrowRight size={18} color={Colors.light.surface} strokeWidth={2.2} />
          </Pressable>
        ) : (
          <Pressable
            onPress={onSubmit}
            disabled={isSaving}
            accessibilityRole="button"
            accessibilityLabel="Record Payment"
            style={({ pressed }) => [
              styles.primaryBtn,
              isSaving && styles.primaryBtnDisabled,
              pressed && !isSaving && styles.pressed,
            ]}>
            <Text style={styles.primaryBtnText}>
              {isSaving ? 'Recording...' : 'Record Payment'}
            </Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  container: {
    flex: 1,
    backgroundColor: 'transparent',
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
  headerWrapSelection: {
    paddingBottom: 12,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerTitleBlock: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 3,
  },
  headerTitleStacked: {
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: Colors.light.text,
    flexShrink: 1,
  },
  headerPropertyName: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    flexShrink: 1,
  },
  headerDivider: {
    width: '100%',
    maxWidth: MaxContentWidth,
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
    alignSelf: 'center',
  },
  backBtn: {
    flexShrink: 0,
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
    alignItems: 'center',
    justifyContent: 'space-between',
    alignSelf: 'center',
  },
  stepItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 0,
  },
  stepCircle: {
    width: STEP_CIRCLE_SIZE,
    height: STEP_CIRCLE_SIZE,
    borderRadius: STEP_CIRCLE_SIZE / 2,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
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
    borderWidth: 0,
    backgroundColor: Colors.light.primary,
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
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  stepLabelCurrent: {
    color: Colors.light.text,
    fontWeight: '600',
  },
  stepLabelCompleted: {
    color: Colors.light.text,
    fontWeight: '500',
  },
  stepConnectorSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  stepConnectorLine: {
    width: '55%',
    maxWidth: 30,
    height: STEP_CONNECTOR_HEIGHT,
    borderRadius: STEP_CONNECTOR_HEIGHT / 2,
    backgroundColor: Colors.light.border,
  },
  stepConnectorActive: {
    backgroundColor: Colors.light.primary,
  },
  stepInactive: {
    opacity: 0.55,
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
  contentInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  stickyFooter: {
    width: '100%',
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
    flexDirection: 'row',
    gap: 6,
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
    flexDirection: 'row',
    gap: 8,
    minHeight: 50,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnFull: {
    flex: 1,
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
