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
import { formatPaiseInr } from '@/features/financial';
import {
  PAYMENT_NOTES_MAX_LENGTH,
  PAYMENT_REFERENCE_MAX_LENGTH,
  PaymentAllocationEditor,
  PaymentDateField,
  type PaymentDetailBundle,
  type PaymentMethodRecord,
  type PersistedPaymentAllocation,
  type PersistedPaymentBillingPeriod,
  applyFifoSuggestionInputs,
  buildBedLocationLabelMap,
  buildEligiblePeriodRows,
  computeDraftPaymentAllocationTotals,
  computeFillPeriodInput,
  createCanonicalPaymentPayloadSignature,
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
    clearPendingAmbiguousPayment,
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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [recordedResult, setRecordedResult] = useState<{
    propertyId: string;
    paymentId: string;
    detail: PaymentDetailBundle | null;
    reconciled: boolean;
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

  useEffect(() => {
    activePropertyIdRef.current = activePropertyId;
    return () => {
      setRecordedResult(null);
      setSubmitError(null);
      setIsAmbiguousError(false);
      setConfirmVisible(false);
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
    if (hasUnresolvedAmbiguous || selectedTenant?.id === tenant.id) return;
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
    if (hasUnresolvedAmbiguous || nextStayId === effectiveStayId) return;
    setSelectedStayId(nextStayId);
    setDraftAllocationsByPeriodId({});
    setFieldErrors({});
    setSubmitError(null);
    setIsAmbiguousError(false);
  };

  const handleChangePeriodInput = (periodId: string, nextValue: string) => {
    if (hasUnresolvedAmbiguous) return;
    setDraftAllocationsByPeriodId((prev) => ({
      ...prev,
      [periodId]: nextValue,
    }));
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleFillPeriod = (periodId: string) => {
    if (hasUnresolvedAmbiguous) return;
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
    if (hasUnresolvedAmbiguous) return;
    setDraftAllocationsByPeriodId({});
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleReviewBeforeSubmit = () => {
    setFieldErrors({});
    setSubmitError(null);
    if (!unresolvedPending) {
      setIsAmbiguousError(false);
    }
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

    if (unresolvedPending) {
      const draftSignature = createCanonicalPaymentPayloadSignature({
        stayId: validation.value.stayId,
        paymentDate: validation.value.paymentDate,
        amountPaise: validation.value.amountPaise,
        paymentMethodCode: validation.value.paymentMethodCode,
        reference: validation.value.reference,
        notes: validation.value.notes,
        allocations: validation.value.allocations,
      });
      if (draftSignature !== unresolvedPending.signature) {
        setIsAmbiguousError(true);
        setSubmitError(
          'An unconfirmed payment submission is still pending verification. Verify its status, retry the original details, or discard the pending lock before submitting modified details.'
        );
        return;
      }
    }

    setConfirmVisible(true);
  };

  const handleConfirmSubmit = async () => {
    if (
      isSubmitting ||
      mutation.isMutating ||
      mutation.isReconciling ||
      submitGuardRef.current ||
      !selectedStay ||
      !activePropertyId
    ) {
      return;
    }

    setConfirmVisible(false);
    submitGuardRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    if (!unresolvedPending) {
      setIsAmbiguousError(false);
    }

    try {
      const result = await recordRentPayment(
        {
          stayId: selectedStay.id,
          paymentDate: paymentDate.trim(),
          amountRupeesInput: amountInput,
          paymentMethodCode: effectiveMethodCode,
          reference: referenceInput,
          notes: notesInput,
          allocations: draftTotals.allocationRequests,
        },
        { blockEditedPayloadWhenAmbiguous: true }
      );

      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguousError(result.outcome === 'ambiguous');
        if (result.outcome === 'ambiguous') {
          void refreshStayPayments();
        }
        return;
      }

      setIsAmbiguousError(false);
      if (activePropertyIdRef.current === activePropertyId) {
        setRecordedResult({
          propertyId: activePropertyId,
          paymentId: result.data.paymentId,
          detail: result.data.detail,
          reconciled: Boolean(result.reconciled),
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
      if (activePropertyIdRef.current === activePropertyId) {
        setRecordedResult({
          propertyId: activePropertyId,
          paymentId: result.data.paymentId,
          detail: result.data.detail,
          reconciled: Boolean(result.reconciled),
        });
      }
    } finally {
      submitGuardRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDiscardAmbiguousLock = () => {
    if (isSubmitting || mutation.isMutating || mutation.isReconciling) {
      return;
    }
    clearPendingAmbiguousPayment();
    setIsAmbiguousError(false);
    setSubmitError(null);
  };

  const handleResetForAnother = () => {
    clearPendingAmbiguousPayment();
    setRecordedResult(null);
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
                  : 'Saved to property rent ledger.'}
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
                  <AppText variant="subheading" color="success">
                    {formatPaiseInr(summary.activeAllocatedPaise)}
                  </AppText>
                </View>
                <View style={styles.rightAlign}>
                  <AppText variant="caption" color="textSecondary">
                    Unallocated Advance
                  </AppText>
                  <AppText
                    variant="subheading"
                    color={summary.unallocatedPaise > 0 ? 'info' : 'textPrimary'}>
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
                      <AppText variant="caption" color="primary">
                        {formatPaiseInr(alloc.amountPaise)}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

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
            {selectedTenant ? (
              <AppButton
                label="View Resident Profile"
                variant="ghost"
                fullWidth
                onPress={() =>
                  router.replace(buildTenantDetailRoute(selectedTenant.id))
                }
              />
            ) : null}
          </View>
        </SurfaceCard>
      </ScreenContainer>
    );
  }

  const busy = isSubmitting || mutation.isMutating || mutation.isReconciling;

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
                editable={!busy && !hasUnresolvedAmbiguous}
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
                        disabled={busy || hasUnresolvedAmbiguous}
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
                        disabled={busy || hasUnresolvedAmbiguous}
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
                    <View style={styles.stayStatCell}>
                      <AppText variant="caption" color="textSecondary">
                        Stay Rent Due
                      </AppText>
                      <AppText variant="bodyMedium" color="textPrimary">
                        {formatPaiseInr(
                          stayPayments.financialSummary.calculatedRentTotalPaise
                        )}
                      </AppText>
                    </View>
                    <View style={styles.stayStatCell}>
                      <AppText variant="caption" color="textSecondary">
                        Outstanding
                      </AppText>
                      <AppText variant="bodyMedium" color="warning">
                        {formatPaiseInr(
                          stayPayments.financialSummary
                            .calculatedRentOutstandingPaise
                        )}
                      </AppText>
                    </View>
                    <View style={styles.stayStatCell}>
                      <AppText variant="caption" color="textSecondary">
                        Existing Advance
                      </AppText>
                      <AppText variant="bodyMedium" color="info">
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
                  editable={!busy && !hasUnresolvedAmbiguous}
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
                  editable={!busy && !hasUnresolvedAmbiguous}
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
                            disabled={busy || hasUnresolvedAmbiguous}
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
                  editable={!busy && !hasUnresolvedAmbiguous}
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
                  editable={!busy && !hasUnresolvedAmbiguous}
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
                disabled={busy || hasUnresolvedAmbiguous}
                onChangePeriodInput={handleChangePeriodInput}
                onFillPeriod={handleFillPeriod}
                onAutoFillFifo={handleAutoFillFifo}
                onClearAll={handleClearAllocations}
              />

              {submitError || mutation.actionError || hasUnresolvedAmbiguous ? (
                <SurfaceCard
                  style={{
                    ...styles.errorBanner,
                    backgroundColor: hasUnresolvedAmbiguous
                      ? colors.warningSurface
                      : colors.errorSurface,
                    borderColor: hasUnresolvedAmbiguous
                      ? colors.warningBorder
                      : colors.errorBorder,
                  }}>
                  <AppIcon
                    name={hasUnresolvedAmbiguous ? 'warning' : 'error'}
                    size="sm"
                    color={hasUnresolvedAmbiguous ? colors.warning : colors.error}
                  />
                  <View style={[styles.flex, styles.errorBannerBody]}>
                    <AppText
                      variant="caption"
                      color={hasUnresolvedAmbiguous ? 'warning' : 'error'}>
                      {submitError ??
                        mutation.actionError ??
                        'An unconfirmed payment submission is pending verification.'}
                    </AppText>
                    {hasUnresolvedAmbiguous ? (
                      <>
                        <AppText variant="caption" color="textSecondary">
                          Editing is locked so modified details cannot create a
                          duplicate payment while status is unconfirmed. Verify
                          status against the server ledger or discard the lock
                          after confirming no debit occurred.
                        </AppText>
                        <View style={styles.ambiguousActions}>
                          <AppButton
                            label="Verify Payment Status"
                            variant="primary"
                            size="sm"
                            loading={mutation.isReconciling}
                            disabled={busy}
                            onPress={() => void handleVerifyPendingPayment()}
                          />
                          <AppButton
                            label="Discard Lock & Edit"
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onPress={handleDiscardAmbiguousLock}
                          />
                        </View>
                      </>
                    ) : null}
                  </View>
                </SurfaceCard>
              ) : null}

              <View style={styles.submitRow}>
                <AppButton
                  label="Cancel"
                  variant="outline"
                  disabled={busy}
                  onPress={handleBack}
                  style={styles.cancelBtn}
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
                    methods.activeMethods.length === 0 ||
                    Boolean(
                      unresolvedPending &&
                        unresolvedPending.stayId !== selectedStay.id
                    )
                  }
                  onPress={handleReviewBeforeSubmit}
                  style={styles.submitBtn}
                />
              </View>
            </>
          ) : null}
        </>
      )}

      <ConfirmDialog
        visible={confirmVisible && selectedStay !== null && selectedTenant !== null}
        icon="rupee"
        title="Confirm Rent Payment?"
        message={
          selectedTenant &&
          selectedStay &&
          draftTotals.paymentAmountPaise !== null
            ? `Resident: ${selectedTenant.fullName}\nPayment Amount: ${formatPaiseInr(draftTotals.paymentAmountPaise)}\nDate: ${formatIsoDateToIndian(paymentDate.trim())} (IST)\nMethod: ${selectedMethod?.label ?? effectiveMethodCode}${referenceInput.trim() ? ` (Ref: ${referenceInput.trim()})` : ''}\nAllocated to ${draftTotals.selectedPeriodCount} period(s): ${formatPaiseInr(draftTotals.totalAllocatedPaise)}\nRemaining Unallocated (Advance): ${formatPaiseInr(draftTotals.remainingUnallocatedPaise ?? 0)}`
            : ''
        }
        confirmLabel="Confirm & Record"
        onCancel={() => setConfirmVisible(false)}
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
    justifyContent: 'space-between',
    gap: Spacing.sm,
  },
  successActions: {
    gap: Spacing.sm,
  },
});
