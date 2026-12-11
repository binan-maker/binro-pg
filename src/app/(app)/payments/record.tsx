import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { ScreenContainer, ScreenHeader } from '@/components/layout';
import {
  AppButton,
  AppIcon,
  AppInput,
  AppText,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingState,
  SectionHeader,
  StatusBadge,
  SurfaceCard,
} from '@/components/ui';
import { LayoutConstants, Radii, Spacing } from '@/constants/theme';
import { useAccess, usePermissions } from '@/features/access';
import {
  addPaiseSafe,
  formatPaiseForInput,
  formatPaiseInr,
} from '@/features/financial';
import {
  PAYMENT_NOTES_MAX_LENGTH,
  PAYMENT_REFERENCE_MAX_LENGTH,
  PaymentAllocationEditor,
  PaymentDateField,
  type PaymentDetailBundle,
  type PaymentMethodRecord,
  type PersistedPaymentAllocation,
  type PersistedPaymentBillingPeriod,
  type RecordRentPaymentInput,
  applyFifoSuggestionInputs,
  buildBedLocationLabelMap,
  buildEligiblePeriodRows,
  computeDraftPaymentAllocationTotals,
  computeFillPeriodInput,
  formatBillingPeriodRangeLabel,
  formatStayDescriptor,
  getStayBadgeConfigForPayment,
  isValidUuid,
  resolveSelectedPaymentMethod,
  usePayments,
  validateRecordRentPaymentInput,
} from '@/features/payments';
import { getTodayIndianIsoDate, useStays } from '@/features/stays';
import { useStructure } from '@/features/structure';
import {
  type TenantRecord,
  fetchTenantDirectoryPage,
  formatTenantPhoneDisplay,
  resolveSingletonTenantClient,
} from '@/features/tenants';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildAllocateStayRoute,
  buildPaymentDetailRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

function parseOptionalUuidParam(raw: string | string[] | undefined): {
  provided: boolean;
  valid: boolean;
  value: string;
} {
  const str = Array.isArray(raw) ? raw[0] ?? '' : raw ?? '';
  const trimmed = str.trim();
  if (!trimmed) {
    return { provided: false, valid: false, value: '' };
  }
  return {
    provided: true,
    valid: isValidUuid(trimmed),
    value: trimmed,
  };
}

export default function RecordPaymentScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const params = useLocalSearchParams<{
    tenantId?: string | string[];
    stayId?: string | string[];
  }>();

  const tenantParam = parseOptionalUuidParam(params.tenantId);
  const stayParam = parseOptionalUuidParam(params.stayId);
  const hasInvalidRouteParam =
    (tenantParam.provided && !tenantParam.valid) ||
    (stayParam.provided && !stayParam.valid);

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const { buildings, floors, rooms, beds } = useStructure();
  const { loadTenantSummary } = useStays();
  const {
    mutation,
    methods,
    stayPayments,
    loadPaymentMethods,
    loadStayPayments,
    refreshStayPayments,
    recordRentPayment,
    verifyPendingRentPayment,
    retryPendingPaymentStorage,
    dismissIdempotencyConflict,
    clearActionError,
  } = usePayments();

  const submitGuardRef = useRef(false);
  const activePropertyId = activeProperty?.id ?? null;
  const activePropertyIdRef = useRef(activePropertyId);

  const [tenantSearch, setTenantSearch] = useState('');
  const [directoryLoading, setDirectoryLoading] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [tenantOptions, setTenantOptions] = useState<TenantRecord[]>([]);

  const [selectedTenant, setSelectedTenant] = useState<{
    id: string;
    fullName: string;
    phoneE164: string | null;
    status: 'active' | 'archived';
  } | null>(null);
  const [preselectedError, setPreselectedError] = useState<string | null>(null);
  const [selectedStayId, setSelectedStayId] = useState<string>(
    stayParam.valid ? stayParam.value : ''
  );

  const [amountInput, setAmountInput] = useState('');
  const [paymentDate, setPaymentDate] = useState(() => getTodayIndianIsoDate());
  const [selectedMethodCode, setSelectedMethodCode] = useState('');
  const [referenceInput, setReferenceInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [draftAllocationsByPeriodId, setDraftAllocationsByPeriodId] = useState<
    Record<string, string>
  >({});

  const [fieldErrors, setFieldErrors] = useState<
    Partial<
      Record<
        | 'stayId'
        | 'paymentDate'
        | 'amountRupeesInput'
        | 'paymentMethodCode'
        | 'reference'
        | 'notes'
        | 'allocations',
        string
      >
    >
  >({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isAmbiguousError, setIsAmbiguousError] = useState(false);
  const [confirmVisible, setConfirmVisible] = useState(false);
  const [pendingConfirmSubmission, setPendingConfirmSubmission] = useState<{
    tenantId: string | null;
    tenantName: string;
    paymentDate: string;
    amountPaise: number;
    methodLabel: string;
    allocatedPaise: number;
    selectedPeriodCount: number;
    remainingUnallocatedPaise: number;
    input: RecordRentPaymentInput;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRetryingStorage, setIsRetryingStorage] = useState(false);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [recordedResult, setRecordedResult] = useState<{
    propertyId: string;
    paymentId: string;
    detail: PaymentDetailBundle | null;
    reconciled: boolean;
    fallbackSummary: {
      tenantId: string | null;
      tenantName: string | null;
      paymentDate: string;
      amountPaise: number;
      methodLabel: string;
      allocatedPaise: number;
    } | null;
  } | null>(null);

  const hasAccess = Boolean(activeProperty && permissions.hasPropertyAccess);
  const canManage = permissions.canManagePayments;
  const unresolvedPending =
    mutation.unresolvedAmbiguousPayment &&
    activePropertyId &&
    mutation.unresolvedAmbiguousPayment.propertyId === activePropertyId
      ? mutation.unresolvedAmbiguousPayment
      : null;
  const hasUnresolvedAmbiguous = Boolean(unresolvedPending) || isAmbiguousError;
  const isPendingHydrating = mutation.isHydratingPendingPayment;
  const isPersistenceBlocked = Boolean(mutation.persistenceError);
  const activeIdempotencyConflict =
    mutation.idempotencyConflict &&
    activePropertyId &&
    mutation.idempotencyConflict.propertyId === activePropertyId
      ? mutation.idempotencyConflict
      : null;

  useEffect(() => {
    activePropertyIdRef.current = activePropertyId;
    return () => {
      setRecordedResult(null);
      setSubmitError(null);
      setIsAmbiguousError(false);
      setConfirmVisible(false);
      setPendingConfirmSubmission(null);
      setDraftAllocationsByPeriodId({});
      clearActionError();
    };
  }, [activePropertyId, clearActionError]);

  useEffect(() => {
    if (!hasAccess || !activePropertyId || !canManage || hasInvalidRouteParam) {
      return;
    }
    void loadPaymentMethods();
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    hasInvalidRouteParam,
    loadPaymentMethods,
  ]);

  const loadPreselectedTenant = useCallback(async () => {
    if (
      !hasAccess ||
      !activePropertyId ||
      !canManage ||
      !tenantParam.provided ||
      !tenantParam.valid
    ) {
      return;
    }
    const summaryRes = await loadTenantSummary(tenantParam.value);
    if (activePropertyIdRef.current !== activePropertyId) {
      return;
    }
    if (!summaryRes.ok) {
      setSelectedTenant(null);
      setPreselectedError(summaryRes.error);
      return;
    }
    if (!summaryRes.data.tenant) {
      setSelectedTenant(null);
      setPreselectedError('Resident could not be found in the active property.');
      return;
    }
    setPreselectedError(null);
    setSelectedTenant({
      id: summaryRes.data.tenant.id,
      fullName: summaryRes.data.tenant.full_name,
      phoneE164: summaryRes.data.tenant.phone_e164,
      status: summaryRes.data.tenant.status,
    });
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    tenantParam.provided,
    tenantParam.valid,
    tenantParam.value,
    loadTenantSummary,
  ]);

  const loadSelectableTenants = useCallback(
    async (query: string) => {
      if (
        !hasAccess ||
        !activePropertyId ||
        !canManage ||
        tenantParam.provided ||
        hasInvalidRouteParam
      ) {
        return;
      }
      const clientRes = resolveSingletonTenantClient();
      if (!clientRes.ok) {
        setDirectoryError(clientRes.message);
        return;
      }
      setDirectoryLoading(true);
      setDirectoryError(null);
      try {
        const page = await fetchTenantDirectoryPage(clientRes.client, {
          propertyId: activePropertyId,
          searchQuery: query,
          filter: 'all',
          offset: 0,
          limit: 40,
        });
        if (activePropertyIdRef.current !== activePropertyId) {
          return;
        }
        setTenantOptions(page.items.map((item) => item.tenant));
      } catch (err) {
        if (activePropertyIdRef.current !== activePropertyId) {
          return;
        }
        setDirectoryError(
          err instanceof Error
            ? err.message
            : 'Unable to load residents for this property.'
        );
      } finally {
        if (activePropertyIdRef.current === activePropertyId) {
          setDirectoryLoading(false);
        }
      }
    },
    [
      hasAccess,
      activePropertyId,
      canManage,
      tenantParam.provided,
      hasInvalidRouteParam,
    ]
  );

  useEffect(() => {
    if (!tenantParam.provided || !tenantParam.valid) {
      return;
    }
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void loadPreselectedTenant();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [tenantParam.provided, tenantParam.valid, loadPreselectedTenant]);

  useEffect(() => {
    if (tenantParam.provided || hasInvalidRouteParam || !canManage || !hasAccess) {
      return;
    }
    const timer = setTimeout(() => {
      void loadSelectableTenants(tenantSearch);
    }, tenantSearch.trim() ? 220 : 0);
    return () => clearTimeout(timer);
  }, [
    tenantParam.provided,
    hasInvalidRouteParam,
    canManage,
    hasAccess,
    tenantSearch,
    loadSelectableTenants,
  ]);

  // Auto-restore resident & stay context if returning to /payments/record with an unresolved pending payment
  useEffect(() => {
    if (
      !hasAccess ||
      !activePropertyId ||
      !canManage ||
      !unresolvedPending ||
      selectedTenant ||
      !isValidUuid(unresolvedPending.tenantId)
    ) {
      return;
    }

    let cancelled = false;
    const pendingTenantId = unresolvedPending.tenantId;
    const pendingStayId = unresolvedPending.stayId;

    void loadTenantSummary(pendingTenantId).then((summaryRes) => {
      if (cancelled || activePropertyIdRef.current !== activePropertyId) {
        return;
      }
      if (summaryRes.ok && summaryRes.data.tenant) {
        setPreselectedError(null);
        setSelectedTenant({
          id: summaryRes.data.tenant.id,
          fullName: summaryRes.data.tenant.full_name,
          phoneE164: summaryRes.data.tenant.phone_e164,
          status: summaryRes.data.tenant.status,
        });
        setSelectedStayId(pendingStayId);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    unresolvedPending,
    selectedTenant,
    loadTenantSummary,
  ]);

  // Load stays, periods & allocations for the chosen tenant/stay
  useEffect(() => {
    if (!hasAccess || !activePropertyId || !canManage || !selectedTenant) {
      return;
    }
    const requestedStay = selectedStayId || (stayParam.valid ? stayParam.value : null);
    void loadStayPayments(selectedTenant.id, requestedStay);
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    selectedTenant,
    selectedStayId,
    stayParam.valid,
    stayParam.value,
    loadStayPayments,
  ]);

  const effectiveStayId = useMemo(() => {
    if (
      selectedStayId &&
      stayPayments.stays.some((s) => s.id === selectedStayId)
    ) {
      return selectedStayId;
    }
    if (
      selectedTenant &&
      stayPayments.tenantId === selectedTenant.id &&
      stayPayments.loadStatus === 'ready'
    ) {
      return stayPayments.stayId ?? '';
    }
    return stayParam.valid ? stayParam.value : '';
  }, [
    selectedStayId,
    stayPayments.stays,
    stayPayments.tenantId,
    stayPayments.loadStatus,
    stayPayments.stayId,
    selectedTenant,
    stayParam.valid,
    stayParam.value,
  ]);

  const effectiveMethodCode = useMemo(() => {
    if (methods.activeMethods.length === 0) {
      return '';
    }
    return methods.activeMethods.some((m) => m.code === selectedMethodCode)
      ? selectedMethodCode
      : methods.activeMethods[0].code;
  }, [methods.activeMethods, selectedMethodCode]);

  const bedLocationMap = useMemo(
    () =>
      buildBedLocationLabelMap({
        propertyId: activePropertyId,
        buildings,
        floors,
        rooms,
        beds,
      }),
    [activePropertyId, buildings, floors, rooms, beds]
  );

  const selectedStay = useMemo(
    () =>
      stayPayments.stays.find((s) => s.id === effectiveStayId) ?? null,
    [stayPayments.stays, effectiveStayId]
  );

  const selectedMethod = useMemo(
    () => resolveSelectedPaymentMethod(methods.activeMethods, effectiveMethodCode),
    [methods.activeMethods, effectiveMethodCode]
  );

  const methodsByCode = useMemo(() => {
    const map = new Map<string, PaymentMethodRecord>();
    for (const m of methods.allMethods) {
      map.set(m.code, m);
    }
    return map;
  }, [methods.allMethods]);

  const isStayReady =
    Boolean(selectedTenant) &&
    stayPayments.tenantId === selectedTenant?.id &&
    stayPayments.loadStatus === 'ready' &&
    Boolean(selectedStay);

  const eligibility = useMemo(() => {
    if (!isStayReady || !selectedStay) {
      return {
        eligiblePeriods: [],
        settledCalculatedPeriodCount: 0,
        supersededPeriodCount: 0,
        blockedByExistingPaymentPairCount: 0,
        totalRemainingDuePaise: 0,
      };
    }
    return buildEligiblePeriodRows({
      periods: stayPayments.billingPeriods,
      existingAllocations: stayPayments.allocations,
      draftInputsByPeriodId: draftAllocationsByPeriodId,
      stayId: selectedStay.id,
      propertyId: activePropertyId,
    });
  }, [
    isStayReady,
    selectedStay,
    stayPayments.billingPeriods,
    stayPayments.allocations,
    draftAllocationsByPeriodId,
    activePropertyId,
  ]);

  const draftTotals = useMemo(
    () =>
      computeDraftPaymentAllocationTotals({
        paymentAmountInput: amountInput,
        periodRows: eligibility.eligiblePeriods,
      }),
    [amountInput, eligibility.eligiblePeriods]
  );

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else if (tenantParam.valid) {
      router.replace(buildTenantDetailRoute(tenantParam.value));
    } else {
      router.replace(APP_ROUTES.PAYMENTS);
    }
  };

  const handleRefreshAll = async () => {
    if (isRefreshingAll) return;
    setIsRefreshingAll(true);
    try {
      const jobs: Promise<unknown>[] = [loadPaymentMethods()];
      if (selectedTenant && effectiveStayId) {
        jobs.push(refreshStayPayments());
      } else if (!tenantParam.provided) {
        jobs.push(loadSelectableTenants(tenantSearch));
      }
      await Promise.all(jobs);
    } finally {
      setIsRefreshingAll(false);
    }
  };

  const handleSelectTenant = (tenant: TenantRecord) => {
    if (
      hasUnresolvedAmbiguous ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked ||
      selectedTenant?.id === tenant.id
    ) {
      return;
    }
    setSelectedTenant({
      id: tenant.id,
      fullName: tenant.fullName,
      phoneE164: tenant.phoneE164,
      status: tenant.status,
    });
    setSelectedStayId('');
    setDraftAllocationsByPeriodId({});
    setFieldErrors({});
    setSubmitError(null);
    setIsAmbiguousError(false);
  };

  const handleSelectStay = (nextStayId: string) => {
    if (
      hasUnresolvedAmbiguous ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked ||
      nextStayId === effectiveStayId
    ) {
      return;
    }
    setSelectedStayId(nextStayId);
    setDraftAllocationsByPeriodId({});
    setFieldErrors({});
    setSubmitError(null);
    setIsAmbiguousError(false);
  };

  const handleChangePeriodInput = (periodId: string, nextValue: string) => {
    if (
      hasUnresolvedAmbiguous ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked
    ) {
      return;
    }
    setDraftAllocationsByPeriodId((prev) => ({
      ...prev,
      [periodId]: nextValue,
    }));
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleFillPeriod = (periodId: string) => {
    if (
      hasUnresolvedAmbiguous ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked
    ) {
      return;
    }
    const nextValue = computeFillPeriodInput({
      paymentAmountPaise: draftTotals.paymentAmountPaise,
      targetPeriodId: periodId,
      periodRows: eligibility.eligiblePeriods,
    });
    handleChangePeriodInput(periodId, nextValue);
  };

  const handleAutoFillFifo = () => {
    if (
      hasUnresolvedAmbiguous ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked ||
      !activePropertyId ||
      !selectedStay ||
      draftTotals.paymentAmountPaise === null ||
      draftTotals.paymentAmountPaise <= 0
    ) {
      return;
    }
    const { inputsByPeriodId } = applyFifoSuggestionInputs({
      paymentAmountPaise: draftTotals.paymentAmountPaise,
      stayId: selectedStay.id,
      propertyId: activePropertyId,
      periods: stayPayments.billingPeriods,
      existingAllocations: stayPayments.allocations,
    });
    setDraftAllocationsByPeriodId(inputsByPeriodId);
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleClearAllocations = () => {
    if (
      hasUnresolvedAmbiguous ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked
    ) {
      return;
    }
    setDraftAllocationsByPeriodId({});
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleStageRetryOriginal = () => {
    if (
      !unresolvedPending ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked
    ) {
      return;
    }
    setFieldErrors({});
    setSubmitError(null);
    clearActionError();

    const allocatedPaise =
      unresolvedPending.allocations && unresolvedPending.allocations.length > 0
        ? addPaiseSafe(
            unresolvedPending.allocations.map((item) => item.amount_paise)
          )
        : 0;
    const methodLabel =
      methodsByCode.get(unresolvedPending.paymentMethodCode)?.label ??
      unresolvedPending.paymentMethodCode;

    setPendingConfirmSubmission({
      tenantId:
        unresolvedPending.tenantId ||
        (selectedTenant ? selectedTenant.id : null),
      tenantName:
        selectedTenant && selectedTenant.id === unresolvedPending.tenantId
          ? selectedTenant.fullName
          : 'Pending Resident',
      paymentDate: unresolvedPending.paymentDate,
      amountPaise: unresolvedPending.amountPaise,
      methodLabel,
      allocatedPaise,
      selectedPeriodCount: unresolvedPending.allocations?.length ?? 0,
      remainingUnallocatedPaise: Math.max(
        0,
        unresolvedPending.amountPaise - allocatedPaise
      ),
      input: {
        stayId: unresolvedPending.stayId,
        paymentDate: unresolvedPending.paymentDate,
        amountRupeesInput: formatPaiseForInput(unresolvedPending.amountPaise),
        paymentMethodCode: unresolvedPending.paymentMethodCode,
        reference: unresolvedPending.reference,
        notes: unresolvedPending.notes,
        allocations: unresolvedPending.allocations?.map((item) => ({
          billingPeriodId: item.billing_period_id,
          amountPaise: item.amount_paise,
        })),
      },
    });
    setConfirmVisible(true);
  };

  const handleReviewBeforeSubmit = () => {
    if (isPendingHydrating) {
      setSubmitError(
        'Checking secure recovery storage before allowing payment submission.'
      );
      return;
    }

    if (isPersistenceBlocked) {
      setSubmitError(
        mutation.persistenceError ??
          'Payment recovery storage could not be verified. Retry the storage check before submitting.'
      );
      return;
    }

    if (activeIdempotencyConflict) {
      setSubmitError(activeIdempotencyConflict.message);
      return;
    }

    if (unresolvedPending) {
      handleStageRetryOriginal();
      return;
    }

    setFieldErrors({});
    setSubmitError(null);
    setIsAmbiguousError(false);
    clearActionError();

    if (!activePropertyId) {
      setSubmitError('Active property could not be verified.');
      return;
    }

    if (!selectedTenant || !selectedStay) {
      setFieldErrors({ stayId: 'Select a resident and stay for this payment.' });
      setSubmitError('Select a resident and stay for this payment.');
      return;
    }

    if (methods.loadStatus !== 'ready' || methods.activeMethods.length === 0) {
      setFieldErrors({
        paymentMethodCode: 'Active payment methods must be loaded first.',
      });
      setSubmitError('No active payment methods are available right now.');
      return;
    }

    if (draftTotals.hasPeriodInputErrors) {
      setFieldErrors({
        allocations: 'Fix invalid billing period allocation amounts below.',
      });
      setSubmitError('Fix invalid billing period allocation amounts before continuing.');
      return;
    }

    if (draftTotals.exceedsPaymentAmount && draftTotals.exceedsMessage) {
      setFieldErrors({ allocations: draftTotals.exceedsMessage });
      setSubmitError(draftTotals.exceedsMessage);
      return;
    }

    const periodsById = new Map<string, PersistedPaymentBillingPeriod>();
    for (const bp of stayPayments.billingPeriods) {
      periodsById.set(bp.id, bp);
    }

    const validation = validateRecordRentPaymentInput(
      {
        stayId: selectedStay.id,
        paymentDate,
        amountRupeesInput: amountInput,
        paymentMethodCode: effectiveMethodCode,
        reference: referenceInput,
        notes: notesInput,
        allocations: draftTotals.allocationRequests,
      },
      {
        propertyId: activePropertyId,
        stay: selectedStay,
        methodsByCode,
        periodsById,
        existingPeriodAllocations:
          stayPayments.allocations as readonly PersistedPaymentAllocation[],
        todayIst: getTodayIndianIsoDate(),
      }
    );

    if (!validation.isValid) {
      setFieldErrors(validation.fieldErrors);
      setSubmitError(validation.summaryError);
      return;
    }

    setPendingConfirmSubmission({
      tenantId: selectedTenant.id,
      tenantName: selectedTenant.fullName,
      paymentDate: validation.value.paymentDate,
      amountPaise: validation.value.amountPaise,
      methodLabel: selectedMethod?.label ?? effectiveMethodCode,
      allocatedPaise: draftTotals.totalAllocatedPaise,
      selectedPeriodCount: draftTotals.selectedPeriodCount,
      remainingUnallocatedPaise: draftTotals.remainingUnallocatedPaise ?? 0,
      input: {
        stayId: selectedStay.id,
        paymentDate: validation.value.paymentDate,
        amountRupeesInput: amountInput,
        paymentMethodCode: effectiveMethodCode,
        reference: referenceInput,
        notes: notesInput,
        allocations: draftTotals.allocationRequests,
      },
    });
    setConfirmVisible(true);
  };

  const handleConfirmSubmit = async () => {
    if (
      isSubmitting ||
      mutation.isMutating ||
      mutation.isReconciling ||
      submitGuardRef.current ||
      !pendingConfirmSubmission ||
      !activePropertyId
    ) {
      return;
    }

    const staged = pendingConfirmSubmission;
    setConfirmVisible(false);
    submitGuardRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    if (!unresolvedPending) {
      setIsAmbiguousError(false);
    }

    try {
      const result = await recordRentPayment(staged.input, {
        blockEditedPayloadWhenAmbiguous: true,
      });

      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguousError(result.outcome === 'ambiguous');
        if (result.outcome === 'ambiguous') {
          void refreshStayPayments();
        }
        return;
      }

      setIsAmbiguousError(false);
      setPendingConfirmSubmission(null);
      if (activePropertyIdRef.current === activePropertyId) {
        setRecordedResult({
          propertyId: activePropertyId,
          paymentId: result.data.paymentId,
          detail: result.data.detail,
          reconciled: Boolean(result.reconciled),
          fallbackSummary: {
            tenantId: staged.tenantId,
            tenantName: staged.tenantName,
            paymentDate: staged.paymentDate,
            amountPaise: staged.amountPaise,
            methodLabel: staged.methodLabel,
            allocatedPaise: staged.allocatedPaise,
          },
        });
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleVerifyPendingPayment = async () => {
    if (
      isSubmitting ||
      mutation.isMutating ||
      mutation.isReconciling ||
      submitGuardRef.current ||
      !activePropertyId
    ) {
      return;
    }

    const pendingSnapshot = unresolvedPending;
    submitGuardRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);

    try {
      const result = await verifyPendingRentPayment();
      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguousError(result.outcome === 'ambiguous');
        return;
      }

      setIsAmbiguousError(false);
      setPendingConfirmSubmission(null);
      if (activePropertyIdRef.current === activePropertyId) {
        const allocatedPaise =
          pendingSnapshot?.allocations && pendingSnapshot.allocations.length > 0
            ? addPaiseSafe(
                pendingSnapshot.allocations.map((item) => item.amount_paise)
              )
            : 0;
        setRecordedResult({
          propertyId: activePropertyId,
          paymentId: result.data.paymentId,
          detail: result.data.detail,
          reconciled: Boolean(result.reconciled),
          fallbackSummary: pendingSnapshot
            ? {
                tenantId:
                  pendingSnapshot.tenantId ||
                  (selectedTenant ? selectedTenant.id : null),
                tenantName:
                  selectedTenant &&
                  selectedTenant.id === pendingSnapshot.tenantId
                    ? selectedTenant.fullName
                    : null,
                paymentDate: pendingSnapshot.paymentDate,
                amountPaise: pendingSnapshot.amountPaise,
                methodLabel:
                  methodsByCode.get(pendingSnapshot.paymentMethodCode)?.label ??
                  pendingSnapshot.paymentMethodCode,
                allocatedPaise,
              }
            : null,
        });
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleRetryPendingStorage = async () => {
    if (
      isRetryingStorage ||
      isSubmitting ||
      mutation.isMutating ||
      mutation.isReconciling
    ) {
      return;
    }
    setIsRetryingStorage(true);
    setSubmitError(null);
    try {
      const res = await retryPendingPaymentStorage();
      if (!res.ok) {
        setSubmitError(res.error);
      }
    } finally {
      setIsRetryingStorage(false);
    }
  };

  const handleAcknowledgeConflict = () => {
    if (isSubmitting || mutation.isMutating || mutation.isReconciling) {
      return;
    }
    dismissIdempotencyConflict();
    setIsAmbiguousError(false);
    setSubmitError(null);
    setPendingConfirmSubmission(null);
    if (selectedTenant && effectiveStayId) {
      void loadStayPayments(selectedTenant.id, effectiveStayId);
    }
  };

  const handleResetForAnother = () => {
    if (
      hasUnresolvedAmbiguous ||
      activeIdempotencyConflict ||
      isPendingHydrating ||
      isPersistenceBlocked
    ) {
      return;
    }
    setRecordedResult(null);
    setPendingConfirmSubmission(null);
    setAmountInput('');
    setReferenceInput('');
    setNotesInput('');
    setDraftAllocationsByPeriodId({});
    setFieldErrors({});
    setSubmitError(null);
    setIsAmbiguousError(false);
    if (selectedTenant && effectiveStayId) {
      void loadStayPayments(selectedTenant.id, effectiveStayId);
    }
  };

  if (hasInvalidRouteParam) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Record Payment"
            subtitle="Invalid link"
            showBack
            onBackPress={handleBack}
          />
        }>
        <ErrorState
          title="Invalid Payment Link"
          message="The resident or stay identifier in this link is invalid."
          retryLabel="Back to Payments"
          onRetry={() => router.replace(APP_ROUTES.PAYMENTS)}
        />
      </ScreenContainer>
    );
  }

  if (!activeProperty || !permissions.hasPropertyAccess) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Record Payment"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming active property permissions before recording payments."
        />
      </ScreenContainer>
    );
  }

  if (!canManage) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Record Payment"
            subtitle={`${activeProperty.name} · Read-only`}
            showBack
            onBackPress={handleBack}
          />
        }>
        <EmptyState
          icon="lock"
          title="Owner Access Required"
          description="Only the active property owner can record rent payments or allocate advances. Wardens and archived properties have read-only access."
          actionLabel="Back to Payments"
          onActionPress={() => router.replace(APP_ROUTES.PAYMENTS)}
        />
      </ScreenContainer>
    );
  }

  const activeRecordedResult =
    recordedResult && recordedResult.propertyId === activeProperty.id
      ? recordedResult
      : null;

  if (activeRecordedResult) {
    const detail = activeRecordedResult.detail;
    const summary = detail?.allocationSummary ?? null;
    const fallback = activeRecordedResult.fallbackSummary;
    const resolvedTenantId =
      selectedTenant?.id ?? detail?.payment.tenantId ?? fallback?.tenantId ?? null;

    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Payment Recorded"
            subtitle={activeProperty.name}
            showBack
            onBackPress={handleBack}
            rightAction={<StatusBadge label="Saved" tone="success" />}
          />
        }>
        <SurfaceCard style={{ ...styles.successCard, borderColor: colors.successBorder }}>
          <View style={styles.successHeader}>
            <View
              style={[
                styles.successIconWell,
                { backgroundColor: colors.successSurface },
              ]}>
              <AppIcon name="check" size="lg" color={colors.success} />
            </View>
            <View style={styles.flex}>
              <AppText variant="heading" color="textPrimary">
                {activeRecordedResult.reconciled
                  ? 'Payment Confirmed After Recovery'
                  : 'Rent Payment Recorded'}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {detail
                  ? `${detail.tenantName} · ${formatIsoDateToIndian(detail.payment.paymentDate)}`
                  : fallback?.paymentDate
                    ? `${fallback.tenantName ? `${fallback.tenantName} · ` : ''}${formatIsoDateToIndian(fallback.paymentDate)} · Confirmed on server`
                    : 'Confirmed on server rent ledger.'}
              </AppText>
            </View>
          </View>

          {detail && summary ? (
            <View
              style={[
                styles.successSummaryBox,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}>
              <View style={styles.summarySplitRow}>
                <View style={styles.flex}>
                  <AppText variant="caption" color="textSecondary">
                    Amount Paid
                  </AppText>
                  <AppText variant="title" color="primary">
                    {formatPaiseInr(detail.payment.amountPaise)}
                  </AppText>
                </View>
                <StatusBadge
                  label={detail.method?.label ?? detail.payment.paymentMethodCode}
                  tone="info"
                />
              </View>

              <View
                style={[styles.divider, { borderTopColor: colors.divider }]}
              />

              <View style={styles.summarySplitRow}>
                <View style={styles.flex}>
                  <AppText variant="caption" color="textSecondary">
                    Allocated to Rent
                  </AppText>
                  <AppText variant="subheading" color="success" tabularNums>
                    {formatPaiseInr(summary.activeAllocatedPaise)}
                  </AppText>
                </View>
                <View
                  style={
                    layout.isSmallPhone ? styles.flex : styles.rightAlign
                  }>
                  <AppText variant="caption" color="textSecondary">
                    Unallocated Advance
                  </AppText>
                  <AppText
                    variant="subheading"
                    color={summary.unallocatedPaise > 0 ? 'info' : 'textPrimary'}
                    tabularNums>
                    {formatPaiseInr(summary.unallocatedPaise)}
                  </AppText>
                </View>
              </View>

              {detail.allocations.length > 0 ? (
                <View style={styles.createdAllocList}>
                  <AppText variant="label" color="textSecondary">
                    Allocations Created ({detail.allocations.length})
                  </AppText>
                  {detail.allocations.map((alloc) => (
                    <View key={alloc.id} style={styles.createdAllocRow}>
                      <AppText variant="caption" color="textPrimary">
                        {alloc.periodStart && alloc.periodEndExclusive
                          ? formatBillingPeriodRangeLabel(
                              alloc.periodStart,
                              alloc.periodEndExclusive
                            )
                          : 'Billing Period'}
                      </AppText>
                      <AppText variant="caption" color="primary" tabularNums>
                        {formatPaiseInr(alloc.amountPaise)}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : (
            <View
              style={[
                styles.successSummaryBox,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.border,
                },
              ]}>
              {fallback ? (
                <View style={styles.summarySplitRow}>
                  <View style={styles.flex}>
                    <AppText variant="caption" color="textSecondary">
                      Confirmed Amount
                    </AppText>
                    <AppText variant="title" color="primary" tabularNums>
                      {formatPaiseInr(fallback.amountPaise)}
                    </AppText>
                  </View>
                  <StatusBadge label={fallback.methodLabel} tone="info" />
                </View>
              ) : null}
              <AppText variant="caption" color="textSecondary">
                Confirmed Payment ID: {activeRecordedResult.paymentId}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                The payment is saved on the server. Full ledger breakdown could
                not be fetched immediately and can be viewed on the Payment
                Details screen.
              </AppText>
            </View>
          )}

          <View style={styles.successActions}>
            <AppButton
              label="Inspect Payment Details"
              variant="primary"
              fullWidth
              onPress={() =>
                router.replace(
                  buildPaymentDetailRoute(activeRecordedResult.paymentId)
                )
              }
            />
            <AppButton
              label="Record Another Payment"
              variant="outline"
              fullWidth
              onPress={handleResetForAnother}
            />
            {resolvedTenantId ? (
              <AppButton
                label="View Resident Profile"
                variant="ghost"
                fullWidth
                onPress={() =>
                  router.replace(buildTenantDetailRoute(resolvedTenantId))
                }
              />
            ) : null}
          </View>
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  const busy = isSubmitting || mutation.isMutating || mutation.isReconciling;
  const unresolvedAllocatedPaise =
    unresolvedPending?.allocations && unresolvedPending.allocations.length > 0
      ? addPaiseSafe(unresolvedPending.allocations.map((item) => item.amount_paise))
      : 0;

  return (
    <ScreenContainer
      refreshControl={
        <RefreshControl
          refreshing={isRefreshingAll}
          onRefresh={() => void handleRefreshAll()}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      }
      header={
        <ScreenHeader
          title="Record Rent Payment"
          subtitle={`${activeProperty.name} · Owner action`}
          showBack
          onBackPress={handleBack}
          rightAction={<StatusBadge label="INR Only" tone="info" />}
        />
      }>
      {isPendingHydrating ? (
        <SurfaceCard
          style={{
            ...styles.errorBanner,
            backgroundColor: colors.infoSurface,
            borderColor: colors.infoBorder,
          }}>
          <AppIcon name="info" size="sm" color={colors.info} />
          <View style={[styles.flex, styles.errorBannerBody]}>
            <AppText variant="bodyMedium" color="info">
              Checking Saved Payment Recovery Lock
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Verifying secure device storage for any interrupted payment before
              enabling new payment submissions.
            </AppText>
          </View>
        </SurfaceCard>
      ) : null}

      {isPersistenceBlocked ? (
        <SurfaceCard
          style={{
            ...styles.errorBanner,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <View style={[styles.flex, styles.errorBannerBody]}>
            <AppText variant="bodyMedium" color="error">
              Recovery Storage Check Failed
            </AppText>
            <AppText variant="caption" color="error">
              {mutation.persistenceError}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              New payment submissions remain locked until secure recovery storage
              can be verified cleanly.
            </AppText>
            <View style={styles.ambiguousActions}>
              <AppButton
                label="Retry Storage Check"
                variant="outline"
                size="sm"
                loading={isRetryingStorage || isPendingHydrating}
                disabled={busy || isRetryingStorage || isPendingHydrating}
                onPress={() => void handleRetryPendingStorage()}
              />
            </View>
          </View>
        </SurfaceCard>
      ) : null}

      {activeIdempotencyConflict ? (
        <SurfaceCard
          style={{
            ...styles.errorBanner,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <View style={[styles.flex, styles.errorBannerBody]}>
            <AppText variant="bodyMedium" color="error">
              Submission Key Conflict Detected
            </AppText>
            <AppText variant="caption" color="error">
              {activeIdempotencyConflict.message}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {activeIdempotencyConflict.identifiedBy}
            </AppText>
            {activeIdempotencyConflict.existingPayment ? (
              <View
                style={[
                  styles.recoveryContextBox,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}>
                <AppText variant="label" color="textPrimary">
                  Existing Saved Payment ({activeIdempotencyConflict.existingPaymentId})
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Amount:{' '}
                  {formatPaiseInr(
                    activeIdempotencyConflict.existingPayment.amountPaise
                  )}{' '}
                  · Date:{' '}
                  {formatIsoDateToIndian(
                    activeIdempotencyConflict.existingPayment.paymentDate
                  )}{' '}
                  · Method:{' '}
                  {methodsByCode.get(
                    activeIdempotencyConflict.existingPayment.paymentMethodCode
                  )?.label ??
                    activeIdempotencyConflict.existingPayment.paymentMethodCode}{' '}
                  · Status: {activeIdempotencyConflict.existingPayment.status}
                </AppText>
                {activeIdempotencyConflict.existingPayment.reference ? (
                  <AppText variant="caption" color="textSecondary">
                    Reference: {activeIdempotencyConflict.existingPayment.reference}
                  </AppText>
                ) : null}
              </View>
            ) : null}
            <View style={styles.ambiguousActions}>
              <AppButton
                label="Inspect Existing Payment"
                variant="primary"
                size="sm"
                disabled={busy}
                onPress={() =>
                  router.push(
                    buildPaymentDetailRoute(
                      activeIdempotencyConflict.existingPaymentId
                    )
                  )
                }
              />
              <AppButton
                label="Acknowledge & Start Fresh"
                variant="outline"
                size="sm"
                disabled={busy}
                onPress={handleAcknowledgeConflict}
              />
            </View>
          </View>
        </SurfaceCard>
      ) : hasUnresolvedAmbiguous ? (
        <SurfaceCard
          style={{
            ...styles.errorBanner,
            backgroundColor: colors.warningSurface,
            borderColor: colors.warningBorder,
          }}>
          <AppIcon name="warning" size="sm" color={colors.warning} />
          <View style={[styles.flex, styles.errorBannerBody]}>
            <AppText variant="bodyMedium" color="warning">
              Unconfirmed Payment Pending Verification
            </AppText>
            <AppText variant="caption" color="warning">
              {submitError ??
                mutation.actionError ??
                'An unconfirmed payment submission is pending verification against the server ledger.'}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Editing and new submissions are locked until verification confirms
              whether this pending submission committed or failed. Navigating away
              preserves this recovery lock safely.
            </AppText>
            {unresolvedPending ? (
              <View
                style={[
                  styles.recoveryContextBox,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}>
                <AppText variant="label" color="textPrimary">
                  Pending Payment Details
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Amount: {formatPaiseInr(unresolvedPending.amountPaise)} · Date:{' '}
                  {formatIsoDateToIndian(unresolvedPending.paymentDate)} (IST) ·
                  Method:{' '}
                  {methodsByCode.get(unresolvedPending.paymentMethodCode)
                    ?.label ?? unresolvedPending.paymentMethodCode}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Allocations:{' '}
                  {unresolvedPending.allocations &&
                  unresolvedPending.allocations.length > 0
                    ? `${unresolvedPending.allocations.length} period(s) totalling ${formatPaiseInr(unresolvedAllocatedPaise)}`
                    : 'Unallocated (advance)'}
                </AppText>
                {unresolvedPending.reference ? (
                  <AppText variant="caption" color="textSecondary">
                    Reference: {unresolvedPending.reference}
                  </AppText>
                ) : null}
                {unresolvedPending.notes ? (
                  <AppText variant="caption" color="textSecondary">
                    Notes: {unresolvedPending.notes}
                  </AppText>
                ) : null}
                <AppText variant="caption" color="textSecondary">
                  Submission Key: {unresolvedPending.idempotencyKey}
                </AppText>
              </View>
            ) : null}
            <View style={styles.ambiguousActions}>
              <AppButton
                label="Verify Payment Status"
                variant="primary"
                size="sm"
                loading={mutation.isReconciling}
                disabled={busy}
                onPress={() => void handleVerifyPendingPayment()}
              />
              {unresolvedPending ? (
                <AppButton
                  label="Retry Original Details"
                  variant="outline"
                  size="sm"
                  disabled={busy || isPendingHydrating || isPersistenceBlocked}
                  onPress={handleStageRetryOriginal}
                />
              ) : null}
            </View>
          </View>
        </SurfaceCard>
      ) : null}

      {preselectedError ? (
        <ErrorState
          title="Could Not Load Resident"
          message={preselectedError}
          onRetry={() => void loadPreselectedTenant()}
        />
      ) : (
        <>
          <SectionHeader
            title="1. Resident & Stay"
            subtitle="Choose the resident and specific stay receiving this payment"
          />

          {tenantParam.provided && tenantParam.valid ? (
            !selectedTenant ? (
              <LoadingState
                title="Loading resident..."
                description="Verifying resident profile and stay history."
              />
            ) : (
              <SurfaceCard style={styles.card}>
                <View style={styles.rowBetween}>
                  <View style={styles.flex}>
                    <AppText variant="subheading" color="textPrimary">
                      {selectedTenant.fullName}
                    </AppText>
                    <AppText variant="caption" color="textSecondary">
                      {formatTenantPhoneDisplay(selectedTenant.phoneE164)}
                    </AppText>
                  </View>
                  <StatusBadge
                    label={
                      selectedTenant.status === 'archived' ? 'Archived' : 'Active'
                    }
                    tone={
                      selectedTenant.status === 'archived' ? 'neutral' : 'success'
                    }
                  />
                </View>
              </SurfaceCard>
            )
          ) : (
            <SurfaceCard style={styles.card}>
              <AppInput
                label="Search Resident"
                value={tenantSearch}
                onChangeText={setTenantSearch}
                editable={
                  !busy &&
                  !hasUnresolvedAmbiguous &&
                  !activeIdempotencyConflict &&
                  !isPendingHydrating &&
                  !isPersistenceBlocked
                }
                placeholder="Search by resident name or mobile..."
              />

              {directoryLoading ? (
                <LoadingState
                  title="Searching residents..."
                  description="Loading residents in the active property."
                />
              ) : directoryError ? (
                <ErrorState
                  title="Could Not Load Residents"
                  message={directoryError}
                  onRetry={() => void loadSelectableTenants(tenantSearch)}
                />
              ) : tenantOptions.length === 0 ? (
                <EmptyState
                  icon="person"
                  title="No Residents Found"
                  description="Try a different search or add a resident in the Tenants tab."
                />
              ) : (
                <View style={styles.optionList}>
                  {tenantOptions.map((item) => {
                    const isSelected = selectedTenant?.id === item.id;
                    return (
                      <Pressable
                        key={item.id}
                        disabled={
                          busy ||
                          hasUnresolvedAmbiguous ||
                          Boolean(activeIdempotencyConflict) ||
                          isPendingHydrating ||
                          isPersistenceBlocked
                        }
                        accessibilityRole="button"
                        onPress={() => handleSelectTenant(item)}
                        style={[
                          styles.optionItem,
                          {
                            borderColor: isSelected
                              ? colors.primary
                              : colors.border,
                            backgroundColor: isSelected
                              ? colors.primarySurface
                              : colors.surfaceSubtle,
                          },
                        ]}>
                        <View style={styles.flex}>
                          <AppText variant="bodyMedium" color="textPrimary">
                            {item.fullName}
                          </AppText>
                          <AppText variant="caption" color="textSecondary">
                            {formatTenantPhoneDisplay(item.phoneE164)}
                          </AppText>
                        </View>
                        <StatusBadge
                          label={isSelected ? 'Selected' : item.status === 'archived' ? 'Archived' : 'Select'}
                          tone={isSelected ? 'success' : 'neutral'}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </SurfaceCard>
          )}

          {selectedTenant ? (
            stayPayments.loadStatus === 'loading' ||
            stayPayments.tenantId !== selectedTenant.id ? (
              <LoadingState
                title="Loading stays & billing periods..."
                description="Fetching stays, calculated rent periods, and existing allocations."
              />
            ) : stayPayments.loadStatus === 'error' ? (
              <ErrorState
                title="Could Not Load Stay Financial Data"
                message={
                  stayPayments.loadError ??
                  'Unable to verify stays and billing periods.'
                }
                onRetry={() =>
                  void loadStayPayments(
                    selectedTenant.id,
                    effectiveStayId || null
                  )
                }
              />
            ) : stayPayments.stays.length === 0 ? (
              <EmptyState
                icon="bed"
                title="No Stays Recorded for Resident"
                description={`${selectedTenant.fullName} has no stays in this property yet. Allocate a bed before recording rent payments.`}
                actionLabel="Allocate Bed"
                onActionPress={() =>
                  router.push(
                    buildAllocateStayRoute({ tenantId: selectedTenant.id })
                  )
                }
              />
            ) : (
              <SurfaceCard style={styles.card}>
                <AppText variant="label" color="textSecondary">
                  Select Stay ({stayPayments.stays.length} available)
                </AppText>
                <View style={styles.optionList}>
                  {stayPayments.stays.map((stay) => {
                    const isSelected = stay.id === effectiveStayId;
                    const badge = getStayBadgeConfigForPayment(stay.status);
                    return (
                      <Pressable
                        key={stay.id}
                        disabled={
                          busy ||
                          hasUnresolvedAmbiguous ||
                          Boolean(activeIdempotencyConflict) ||
                          isPendingHydrating ||
                          isPersistenceBlocked
                        }
                        accessibilityRole="button"
                        onPress={() => handleSelectStay(stay.id)}
                        style={[
                          styles.optionItem,
                          {
                            borderColor: isSelected
                              ? colors.primary
                              : colors.border,
                            backgroundColor: isSelected
                              ? colors.primarySurface
                              : colors.surfaceSubtle,
                          },
                        ]}>
                        <View style={styles.flex}>
                          <AppText variant="bodyMedium" color="textPrimary">
                            {formatStayDescriptor(stay, bedLocationMap)}
                          </AppText>
                        </View>
                        <StatusBadge
                          label={isSelected ? 'Selected' : badge.label}
                          tone={isSelected ? 'success' : badge.tone}
                        />
                      </Pressable>
                    );
                  })}
                </View>

                {selectedStay && selectedStay.status !== 'active' ? (
                  <View
                    style={[
                      styles.infoBanner,
                      {
                        backgroundColor: colors.infoSurface,
                        borderColor: colors.infoBorder,
                      },
                    ]}>
                    <AppIcon name="info" size="sm" color={colors.info} />
                    <AppText
                      variant="caption"
                      color="textSecondary"
                      style={styles.flex}>
                      This is a {selectedStay.status} stay. Payments and any
                      unallocated advance recorded here remain attached strictly
                      to this stay.
                    </AppText>
                  </View>
                ) : null}

                {stayPayments.financialSummary ? (
                  <View
                    style={[
                      styles.stayStatsBox,
                      {
                        backgroundColor: colors.surfaceSubtle,
                        borderColor: colors.border,
                      },
                    ]}>
                    <View
                      style={[
                        styles.stayStatCell,
                        layout.isSmallPhone && styles.smallPhoneHalfCell,
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Stay Rent Due
                      </AppText>
                      <AppText
                        variant="bodyMedium"
                        color="textPrimary"
                        tabularNums>
                        {formatPaiseInr(
                          stayPayments.financialSummary.calculatedRentTotalPaise
                        )}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.stayStatCell,
                        layout.isSmallPhone && styles.smallPhoneHalfCell,
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Outstanding
                      </AppText>
                      <AppText variant="bodyMedium" color="warning" tabularNums>
                        {formatPaiseInr(
                          stayPayments.financialSummary
                            .calculatedRentOutstandingPaise
                        )}
                      </AppText>
                    </View>
                    <View
                      style={[
                        styles.stayStatCell,
                        layout.isSmallPhone && styles.smallPhoneHalfCell,
                      ]}>
                      <AppText variant="caption" color="textSecondary">
                        Existing Advance
                      </AppText>
                      <AppText variant="bodyMedium" color="info" tabularNums>
                        {formatPaiseInr(
                          stayPayments.financialSummary.unallocatedAdvancePaise
                        )}
                      </AppText>
                    </View>
                  </View>
                ) : null}

                {fieldErrors.stayId ? (
                  <AppText variant="caption" color="error">
                    {fieldErrors.stayId}
                  </AppText>
                ) : null}
              </SurfaceCard>
            )
          ) : null}

          {selectedStay && isStayReady ? (
            <>
              <SectionHeader
                title="2. Payment Details"
                subtitle="Enter amount in INR, IST date, and active payment method"
              />
              <SurfaceCard style={styles.card}>
                <AppInput
                  label="Payment Amount (INR)"
                  required
                  prefixText="₹"
                  value={amountInput}
                  onChangeText={(next) => {
                    setAmountInput(next);
                    setFieldErrors((prev) => ({
                      ...prev,
                      amountRupeesInput: undefined,
                      allocations: undefined,
                    }));
                    setSubmitError(null);
                  }}
                  editable={
                    !busy &&
                    !hasUnresolvedAmbiguous &&
                    !activeIdempotencyConflict &&
                    !isPendingHydrating &&
                    !isPersistenceBlocked
                  }
                  keyboardType="decimal-pad"
                  placeholder="8500"
                  errorText={
                    fieldErrors.amountRupeesInput ??
                    draftTotals.paymentAmountError ??
                    undefined
                  }
                  helperText={
                    !fieldErrors.amountRupeesInput &&
                    !draftTotals.paymentAmountError &&
                    draftTotals.paymentAmountPaise !== null
                      ? `Entered: ${formatPaiseInr(draftTotals.paymentAmountPaise)}`
                      : 'Enter positive INR amount (up to 2 decimal places)'
                  }
                />

                <PaymentDateField
                  value={paymentDate}
                  onChangeText={(next) => {
                    setPaymentDate(next);
                    setFieldErrors((prev) => ({
                      ...prev,
                      paymentDate: undefined,
                    }));
                    setSubmitError(null);
                  }}
                  editable={
                    !busy &&
                    !hasUnresolvedAmbiguous &&
                    !activeIdempotencyConflict &&
                    !isPendingHydrating &&
                    !isPersistenceBlocked
                  }
                  errorText={fieldErrors.paymentDate}
                />

                <View style={styles.fieldGroup}>
                  <AppText variant="label" color="textPrimary">
                    Payment Method *
                  </AppText>

                  {methods.loadStatus === 'loading' ? (
                    <LoadingState
                      title="Loading payment methods..."
                      description="Fetching active methods."
                    />
                  ) : methods.loadStatus === 'error' ? (
                    <ErrorState
                      title="Could Not Load Payment Methods"
                      message={
                        methods.loadError ??
                        'Unable to fetch payment methods right now.'
                      }
                      onRetry={() => void loadPaymentMethods()}
                    />
                  ) : methods.activeMethods.length === 0 ? (
                    <EmptyState
                      icon="payments"
                      title="No Active Payment Methods"
                      description="No active payment methods are currently enabled in the system."
                    />
                  ) : (
                    <View style={styles.methodGrid}>
                      {methods.activeMethods.map((method) => {
                        const isSelected = method.code === effectiveMethodCode;
                        return (
                          <Pressable
                            key={method.code}
                            disabled={
                              busy ||
                              hasUnresolvedAmbiguous ||
                              Boolean(activeIdempotencyConflict) ||
                              isPendingHydrating ||
                              isPersistenceBlocked
                            }
                            accessibilityRole="button"
                            onPress={() => {
                              setSelectedMethodCode(method.code);
                              setFieldErrors((prev) => ({
                                ...prev,
                                paymentMethodCode: undefined,
                                reference: undefined,
                              }));
                              setSubmitError(null);
                            }}
                            style={[
                              styles.methodChip,
                              layout.isSmallPhone && styles.smallPhoneHalfCell,
                              {
                                borderColor: isSelected
                                  ? colors.primary
                                  : colors.border,
                                backgroundColor: isSelected
                                  ? colors.primarySurface
                                  : colors.surfaceSubtle,
                              },
                            ]}>
                            <AppText
                              variant="bodyMedium"
                              color={isSelected ? 'primary' : 'textPrimary'}>
                              {method.label}
                            </AppText>
                            <AppText variant="caption" color="textSecondary">
                              {method.requiresReference
                                ? 'Ref Required'
                                : 'Ref Optional'}
                            </AppText>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}

                  {fieldErrors.paymentMethodCode ? (
                    <AppText variant="caption" color="error">
                      {fieldErrors.paymentMethodCode}
                    </AppText>
                  ) : null}
                </View>

                <AppInput
                  label={
                    selectedMethod?.requiresReference
                      ? 'Reference / Transaction ID'
                      : 'Reference / Transaction ID (Optional)'
                  }
                  required={Boolean(selectedMethod?.requiresReference)}
                  value={referenceInput}
                  onChangeText={(next) => {
                    setReferenceInput(next);
                    setFieldErrors((prev) => ({
                      ...prev,
                      reference: undefined,
                    }));
                    setSubmitError(null);
                  }}
                  editable={
                    !busy &&
                    !hasUnresolvedAmbiguous &&
                    !activeIdempotencyConflict &&
                    !isPendingHydrating &&
                    !isPersistenceBlocked
                  }
                  maxLength={PAYMENT_REFERENCE_MAX_LENGTH}
                  placeholder={
                    selectedMethod?.requiresReference
                      ? 'Enter UTR, cheque, or transaction ID'
                      : 'Optional receipt or transaction reference'
                  }
                  errorText={fieldErrors.reference}
                />

                <AppInput
                  label="Notes (Optional)"
                  value={notesInput}
                  onChangeText={(next) => {
                    setNotesInput(next);
                    setFieldErrors((prev) => ({ ...prev, notes: undefined }));
                    setSubmitError(null);
                  }}
                  editable={
                    !busy &&
                    !hasUnresolvedAmbiguous &&
                    !activeIdempotencyConflict &&
                    !isPendingHydrating &&
                    !isPersistenceBlocked
                  }
                  multiline
                  maxLength={PAYMENT_NOTES_MAX_LENGTH}
                  placeholder="Optional payment note or receipt remarks"
                  errorText={fieldErrors.notes}
                  helperText={
                    fieldErrors.notes
                      ? undefined
                      : `${notesInput.trim().length}/${PAYMENT_NOTES_MAX_LENGTH} characters`
                  }
                />
              </SurfaceCard>

              <SectionHeader
                title="3. Allocate to Billing Periods"
                subtitle="Distribute across eligible calculated periods or leave unallocated as advance"
              />

              <PaymentAllocationEditor
                eligiblePeriods={eligibility.eligiblePeriods}
                settledCalculatedPeriodCount={
                  eligibility.settledCalculatedPeriodCount
                }
                supersededPeriodCount={eligibility.supersededPeriodCount}
                summary={draftTotals}
                inlineError={fieldErrors.allocations}
                disabled={
                  busy ||
                  hasUnresolvedAmbiguous ||
                  Boolean(activeIdempotencyConflict) ||
                  isPendingHydrating ||
                  isPersistenceBlocked
                }
                onChangePeriodInput={handleChangePeriodInput}
                onFillPeriod={handleFillPeriod}
                onAutoFillFifo={handleAutoFillFifo}
                onClearAll={handleClearAllocations}
              />

              {submitError && !hasUnresolvedAmbiguous && !activeIdempotencyConflict ? (
                <SurfaceCard
                  style={{
                    ...styles.errorBanner,
                    backgroundColor: colors.errorSurface,
                    borderColor: colors.errorBorder,
                  }}>
                  <AppIcon name="error" size="sm" color={colors.error} />
                  <View style={[styles.flex, styles.errorBannerBody]}>
                    <AppText variant="caption" color="error">
                      {submitError}
                    </AppText>
                  </View>
                </SurfaceCard>
              ) : null}

              <View
                style={[
                  styles.submitRow,
                  layout.isSmallPhone && styles.submitRowStacked,
                ]}>
                <AppButton
                  label="Cancel"
                  variant="outline"
                  disabled={busy}
                  onPress={handleBack}
                  style={
                    layout.isSmallPhone ? styles.fullWidthBtn : styles.cancelBtn
                  }
                />
                <AppButton
                  label={
                    mutation.isReconciling
                      ? 'Confirming Status...'
                      : busy
                        ? 'Recording Payment...'
                        : hasUnresolvedAmbiguous
                          ? 'Retry Original Details'
                          : 'Review & Record Payment'
                  }
                  variant="primary"
                  loading={busy}
                  disabled={
                    busy ||
                    Boolean(activeIdempotencyConflict) ||
                    isPendingHydrating ||
                    isPersistenceBlocked ||
                    methods.activeMethods.length === 0 ||
                    (hasUnresolvedAmbiguous && !unresolvedPending)
                  }
                  onPress={handleReviewBeforeSubmit}
                  style={
                    layout.isSmallPhone ? styles.fullWidthBtn : styles.submitBtn
                  }
                />
              </View>
            </>
          ) : null}
        </>
      )}

      <ConfirmDialog
        visible={confirmVisible && pendingConfirmSubmission !== null}
        icon="rupee"
        title="Confirm Rent Payment?"
        message={
          pendingConfirmSubmission
            ? `Resident: ${pendingConfirmSubmission.tenantName}\nPayment Amount: ${formatPaiseInr(pendingConfirmSubmission.amountPaise)}\nDate: ${formatIsoDateToIndian(pendingConfirmSubmission.paymentDate)} (IST)\nMethod: ${pendingConfirmSubmission.methodLabel}${pendingConfirmSubmission.input.reference?.trim() ? ` (Ref: ${pendingConfirmSubmission.input.reference.trim()})` : ''}\nAllocated to ${pendingConfirmSubmission.selectedPeriodCount} period(s): ${formatPaiseInr(pendingConfirmSubmission.allocatedPaise)}\nRemaining Unallocated (Advance): ${formatPaiseInr(pendingConfirmSubmission.remainingUnallocatedPaise)}`
            : ''
        }
        confirmLabel="Confirm & Record"
        onCancel={() => {
          setConfirmVisible(false);
          setPendingConfirmSubmission(null);
        }}
        onConfirm={() => {
          void handleConfirmSubmit();
        }}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: Spacing.md,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  flex: {
    flex: 1,
  },
  optionList: {
    gap: Spacing.sm,
  },
  optionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  stayStatsBox: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.md,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
  },
  stayStatCell: {
    flexGrow: 1,
    minWidth: 96,
    gap: Spacing.xxs,
  },
  smallPhoneHalfCell: {
    minWidth: '45%',
  },
  fieldGroup: {
    gap: Spacing.xs,
  },
  methodGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  methodChip: {
    minWidth: 110,
    flexGrow: 1,
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xxs,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
  },
  errorBannerBody: {
    gap: Spacing.xs,
  },
  recoveryContextBox: {
    padding: Spacing.sm,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.xxs,
  },
  ambiguousActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginTop: Spacing.xs,
  },
  submitRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    marginBottom: Spacing.xl,
  },
  submitRowStacked: {
    flexDirection: 'column-reverse',
  },
  fullWidthBtn: {
    width: '100%',
  },
  cancelBtn: {
    flex: 1,
  },
  submitBtn: {
    flex: 2,
  },
  successCard: {
    gap: Spacing.lg,
  },
  successHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  successIconWell: {
    width: 48,
    height: 48,
    borderRadius: Radii.full,
    justifyContent: 'center',
    alignItems: 'center',
  },
  successSummaryBox: {
    padding: Spacing.md,
    borderRadius: Radii.md,
    borderWidth: LayoutConstants.borderWidth,
    gap: Spacing.md,
  },
  summarySplitRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  divider: {
    borderTopWidth: LayoutConstants.borderWidth,
  },
  rightAlign: {
    alignItems: 'flex-end',
  },
  createdAllocList: {
    gap: Spacing.xs,
  },
  createdAllocRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  successActions: {
    gap: Spacing.sm,
  },
});
