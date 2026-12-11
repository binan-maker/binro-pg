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
  type RecordReplacementPaymentInput,
  applyFifoSuggestionInputs,
  buildBedLocationLabelMap,
  buildEligiblePeriodRows,
  computeDraftPaymentAllocationTotals,
  computeFillPeriodInput,
  formatBillingPeriodRangeLabel,
  formatStayDescriptor,
  getPaymentStatusBadge,
  isValidUuid,
  resolveSelectedPaymentMethod,
  usePayments,
  validateReplacementPaymentInput,
} from '@/features/payments';
import { getTodayIndianIsoDate } from '@/features/stays';
import { useStructure } from '@/features/structure';
import { useResponsiveLayout } from '@/hooks/use-responsive-layout';
import { useTheme } from '@/hooks/use-theme';
import {
  APP_ROUTES,
  buildPaymentDetailRoute,
  buildReplacePaymentRoute,
  buildTenantDetailRoute,
} from '@/types/navigation';
import { formatIsoDateToIndian } from '@/utils/format';

export default function ReplacePaymentScreen() {
  const { colors } = useTheme();
  const layout = useResponsiveLayout();
  const params = useLocalSearchParams<{ paymentId?: string | string[] }>();
  const rawPaymentId = Array.isArray(params.paymentId)
    ? params.paymentId[0] ?? ''
    : params.paymentId ?? '';
  const paymentId = rawPaymentId.trim();
  const isPaymentIdValid = isValidUuid(paymentId);

  const { activeProperty } = useAccess();
  const permissions = usePermissions();
  const { buildings, floors, rooms, beds } = useStructure();
  const {
    mutation,
    methods,
    stayPayments,
    detail,
    loadPaymentMethods,
    loadPaymentDetail,
    refreshPaymentDetail,
    loadStayPayments,
    refreshStayPayments,
    recordReplacementPayment,
    verifyPendingReplacementPayment,
    retryPendingReplacementStorage,
    dismissReplacementConflict,
    clearActionError,
  } = usePayments();

  const submitGuardRef = useRef(false);
  const activePropertyId = activeProperty?.id ?? null;
  const activePropertyIdRef = useRef(activePropertyId);
  const currentDraftScopeKey = activePropertyId
    ? `${activePropertyId}:${paymentId}`
    : paymentId;

  const [draftOverrides, setDraftOverrides] = useState<{
    scopeKey: string;
    amountInput?: string;
    paymentDate?: string;
    selectedMethodCode?: string;
    referenceInput?: string;
    notesInput?: string;
    allocations?: Record<string, string>;
  }>({ scopeKey: currentDraftScopeKey });

  const [fieldErrors, setFieldErrors] = useState<
    Partial<
      Record<
        | 'supersedesPaymentId'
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
    originalAmountPaise: number;
    originalPaymentDate: string;
    paymentDate: string;
    amountPaise: number;
    methodLabel: string;
    allocatedPaise: number;
    selectedPeriodCount: number;
    remainingUnallocatedPaise: number;
    input: RecordReplacementPaymentInput;
  } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isRetryingStorage, setIsRetryingStorage] = useState(false);
  const [isRefreshingAll, setIsRefreshingAll] = useState(false);

  const [recordedResult, setRecordedResult] = useState<{
    propertyId: string;
    paymentId: string;
    supersededPaymentId: string;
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
    mutation.unresolvedAmbiguousReplacement &&
    activePropertyId &&
    mutation.unresolvedAmbiguousReplacement.propertyId === activePropertyId
      ? mutation.unresolvedAmbiguousReplacement
      : null;
  const unresolvedMatchesCurrentParent = Boolean(
    unresolvedPending && unresolvedPending.supersedesPaymentId === paymentId
  );
  const hasUnresolvedAmbiguous =
    Boolean(unresolvedPending) || isAmbiguousError;
  const isPendingHydrating = mutation.isHydratingPendingReplacement;
  const isPersistenceBlocked = Boolean(mutation.replacementPersistenceError);
  const activeReplacementConflict =
    mutation.replacementConflict &&
    activePropertyId &&
    mutation.replacementConflict.propertyId === activePropertyId
      ? mutation.replacementConflict
      : null;

  useEffect(() => {
    activePropertyIdRef.current = activePropertyId;
    return () => {
      submitGuardRef.current = false;
      setRecordedResult(null);
      setSubmitError(null);
      setIsAmbiguousError(false);
      setConfirmVisible(false);
      setPendingConfirmSubmission(null);
      setDraftOverrides({ scopeKey: currentDraftScopeKey });
      setFieldErrors({});
      clearActionError();
    };
  }, [activePropertyId, paymentId, currentDraftScopeKey, clearActionError]);

  useEffect(() => {
    if (
      !hasAccess ||
      !activePropertyId ||
      !canManage ||
      !isPaymentIdValid
    ) {
      return;
    }
    void loadPaymentMethods();
    void loadPaymentDetail(paymentId);
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    isPaymentIdValid,
    paymentId,
    loadPaymentMethods,
    loadPaymentDetail,
  ]);

  const parentBundle =
    detail.paymentId === paymentId ? detail.bundle : null;

  useEffect(() => {
    if (
      !hasAccess ||
      !activePropertyId ||
      !canManage ||
      !isPaymentIdValid ||
      !parentBundle
    ) {
      return;
    }
    void loadStayPayments(
      parentBundle.payment.tenantId,
      parentBundle.payment.stayId
    );
  }, [
    hasAccess,
    activePropertyId,
    canManage,
    isPaymentIdValid,
    parentBundle,
    loadStayPayments,
  ]);

  const defaultDraft = useMemo(() => {
    if (
      parentBundle &&
      unresolvedPending &&
      unresolvedPending.supersedesPaymentId === parentBundle.payment.id
    ) {
      const restoredAllocs: Record<string, string> = {};
      for (const item of unresolvedPending.allocations ?? []) {
        restoredAllocs[item.billing_period_id] = formatPaiseForInput(
          item.amount_paise
        );
      }
      return {
        amountInput: formatPaiseForInput(unresolvedPending.amountPaise),
        paymentDate: unresolvedPending.paymentDate,
        selectedMethodCode: unresolvedPending.paymentMethodCode,
        referenceInput: unresolvedPending.reference ?? '',
        notesInput: unresolvedPending.notes ?? '',
        allocations: restoredAllocs,
      };
    }

    if (parentBundle) {
      return {
        amountInput: formatPaiseForInput(parentBundle.payment.amountPaise),
        paymentDate: parentBundle.payment.paymentDate,
        selectedMethodCode: parentBundle.payment.paymentMethodCode,
        referenceInput: parentBundle.payment.reference ?? '',
        notesInput: parentBundle.payment.notes ?? '',
        allocations: {} as Record<string, string>,
      };
    }

    return {
      amountInput: '',
      paymentDate: getTodayIndianIsoDate(),
      selectedMethodCode: '',
      referenceInput: '',
      notesInput: '',
      allocations: {} as Record<string, string>,
    };
  }, [parentBundle, unresolvedPending]);

  const scopedOverrides =
    draftOverrides.scopeKey === currentDraftScopeKey ? draftOverrides : null;

  const amountInput = scopedOverrides?.amountInput ?? defaultDraft.amountInput;
  const paymentDate = scopedOverrides?.paymentDate ?? defaultDraft.paymentDate;
  const selectedMethodCode =
    scopedOverrides?.selectedMethodCode ?? defaultDraft.selectedMethodCode;
  const referenceInput =
    scopedOverrides?.referenceInput ?? defaultDraft.referenceInput;
  const notesInput = scopedOverrides?.notesInput ?? defaultDraft.notesInput;
  const draftAllocationsByPeriodId = useMemo(
    () => scopedOverrides?.allocations ?? defaultDraft.allocations,
    [scopedOverrides, defaultDraft.allocations]
  );

  const updateDraftField = useCallback(
    (updater: (prev: {
      scopeKey: string;
      amountInput?: string;
      paymentDate?: string;
      selectedMethodCode?: string;
      referenceInput?: string;
      notesInput?: string;
      allocations?: Record<string, string>;
    }) => {
      scopeKey: string;
      amountInput?: string;
      paymentDate?: string;
      selectedMethodCode?: string;
      referenceInput?: string;
      notesInput?: string;
      allocations?: Record<string, string>;
    }) => {
      setDraftOverrides((prev) => {
        const base =
          prev.scopeKey === currentDraftScopeKey
            ? prev
            : { scopeKey: currentDraftScopeKey };
        return updater(base);
      });
    },
    [currentDraftScopeKey]
  );

  const effectiveMethodCode = useMemo(() => {
    if (methods.activeMethods.length === 0) {
      return '';
    }
    return methods.activeMethods.some((m) => m.code === selectedMethodCode)
      ? selectedMethodCode
      : methods.activeMethods[0].code;
  }, [methods.activeMethods, selectedMethodCode]);

  const selectedMethod = useMemo(
    () =>
      resolveSelectedPaymentMethod(methods.activeMethods, effectiveMethodCode),
    [methods.activeMethods, effectiveMethodCode]
  );

  const methodsByCode = useMemo(() => {
    const map = new Map<string, PaymentMethodRecord>();
    for (const m of methods.allMethods) {
      map.set(m.code, m);
    }
    return map;
  }, [methods.allMethods]);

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

  const activeParentAllocations = useMemo(
    () =>
      parentBundle
        ? parentBundle.allocations.filter((a) => a.status === 'active')
        : [],
    [parentBundle]
  );

  const isParentEligible = Boolean(
    parentBundle &&
      parentBundle.payment.status === 'reversed' &&
      !parentBundle.supersedingPayment &&
      activeParentAllocations.length === 0
  );

  const isStayReady = Boolean(
    parentBundle &&
      stayPayments.tenantId === parentBundle.payment.tenantId &&
      stayPayments.stayId === parentBundle.payment.stayId &&
      stayPayments.loadStatus === 'ready'
  );

  const eligibility = useMemo(() => {
    if (!isStayReady || !parentBundle) {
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
      stayId: parentBundle.payment.stayId,
      propertyId: activePropertyId,
    });
  }, [
    isStayReady,
    parentBundle,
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
    } else if (isPaymentIdValid) {
      router.replace(buildPaymentDetailRoute(paymentId));
    } else {
      router.replace(APP_ROUTES.PAYMENTS);
    }
  };

  const handleRefreshAll = useCallback(async () => {
    if (isRefreshingAll) return;
    setIsRefreshingAll(true);
    try {
      const jobs: Promise<unknown>[] = [
        loadPaymentMethods(),
        refreshPaymentDetail(),
      ];
      if (parentBundle) {
        jobs.push(
          refreshStayPayments({
            tenantId: parentBundle.payment.tenantId,
            stayId: parentBundle.payment.stayId,
          })
        );
      }
      await Promise.all(jobs);
    } finally {
      setIsRefreshingAll(false);
    }
  }, [
    isRefreshingAll,
    loadPaymentMethods,
    refreshPaymentDetail,
    parentBundle,
    refreshStayPayments,
  ]);

  const isFormLocked =
    isSubmitting ||
    mutation.isMutating ||
    mutation.isReconciling ||
    hasUnresolvedAmbiguous ||
    Boolean(activeReplacementConflict) ||
    isPendingHydrating ||
    isPersistenceBlocked;

  const handleChangePeriodInput = (periodId: string, nextValue: string) => {
    if (isFormLocked) {
      return;
    }
    updateDraftField((prev) => ({
      ...prev,
      allocations: {
        ...(prev.allocations ?? draftAllocationsByPeriodId),
        [periodId]: nextValue,
      },
    }));
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleFillPeriod = (periodId: string) => {
    if (isFormLocked) {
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
      isFormLocked ||
      !activePropertyId ||
      !parentBundle ||
      draftTotals.paymentAmountPaise === null ||
      draftTotals.paymentAmountPaise <= 0
    ) {
      return;
    }
    const { inputsByPeriodId } = applyFifoSuggestionInputs({
      paymentAmountPaise: draftTotals.paymentAmountPaise,
      stayId: parentBundle.payment.stayId,
      propertyId: activePropertyId,
      periods: stayPayments.billingPeriods,
      existingAllocations: stayPayments.allocations,
    });
    updateDraftField((prev) => ({
      ...prev,
      allocations: inputsByPeriodId,
    }));
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleClearAllocations = () => {
    if (isFormLocked) {
      return;
    }
    updateDraftField((prev) => ({
      ...prev,
      allocations: {},
    }));
    setFieldErrors((prev) => ({ ...prev, allocations: undefined }));
    setSubmitError(null);
  };

  const handleStageRetryOriginal = () => {
    if (
      !unresolvedPending ||
      !unresolvedMatchesCurrentParent ||
      activeReplacementConflict ||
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
      tenantId: parentBundle?.payment.tenantId ?? unresolvedPending.tenantId,
      tenantName: parentBundle?.tenantName ?? 'Resident',
      originalAmountPaise:
        parentBundle?.payment.amountPaise ?? unresolvedPending.amountPaise,
      originalPaymentDate:
        parentBundle?.payment.paymentDate ?? unresolvedPending.paymentDate,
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
        supersedesPaymentId: unresolvedPending.supersedesPaymentId,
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
        'Checking secure recovery storage before allowing replacement submission.'
      );
      return;
    }

    if (isPersistenceBlocked) {
      setSubmitError(
        mutation.replacementPersistenceError ??
          'Replacement recovery storage could not be verified. Retry the storage check before submitting.'
      );
      return;
    }

    if (activeReplacementConflict) {
      setSubmitError(activeReplacementConflict.message);
      return;
    }

    if (unresolvedPending) {
      if (unresolvedMatchesCurrentParent) {
        handleStageRetryOriginal();
      } else {
        setSubmitError(
          'Another replacement payment submission is awaiting verification before a new replacement can start.'
        );
      }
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

    if (!parentBundle) {
      setSubmitError('Original reversed payment could not be verified.');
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
      setSubmitError(
        'Fix invalid billing period allocation amounts before continuing.'
      );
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

    const validation = validateReplacementPaymentInput(
      {
        supersedesPaymentId: parentBundle.payment.id,
        paymentDate,
        amountRupeesInput: amountInput,
        paymentMethodCode: effectiveMethodCode,
        reference: referenceInput,
        notes: notesInput,
        allocations: draftTotals.allocationRequests,
      },
      {
        propertyId: activePropertyId,
        supersededPayment: parentBundle.payment,
        supersededAllocations: parentBundle.allocations,
        supersedingPaymentExists: Boolean(parentBundle.supersedingPayment),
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
      tenantId: parentBundle.payment.tenantId,
      tenantName: parentBundle.tenantName,
      originalAmountPaise: parentBundle.payment.amountPaise,
      originalPaymentDate: parentBundle.payment.paymentDate,
      paymentDate: validation.value.paymentDate,
      amountPaise: validation.value.amountPaise,
      methodLabel: selectedMethod?.label ?? effectiveMethodCode,
      allocatedPaise: draftTotals.totalAllocatedPaise,
      selectedPeriodCount: draftTotals.selectedPeriodCount,
      remainingUnallocatedPaise: draftTotals.remainingUnallocatedPaise ?? 0,
      input: {
        supersedesPaymentId: parentBundle.payment.id,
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
      const result = await recordReplacementPayment(staged.input, {
        blockEditedPayloadWhenAmbiguous: true,
      });

      if (!result.ok) {
        setSubmitError(result.error);
        setIsAmbiguousError(result.outcome === 'ambiguous');
        if (result.outcome === 'ambiguous' && parentBundle) {
          void refreshPaymentDetail();
          void refreshStayPayments({
            tenantId: parentBundle.payment.tenantId,
            stayId: parentBundle.payment.stayId,
          });
        }
        return;
      }

      setIsAmbiguousError(false);
      setPendingConfirmSubmission(null);
      if (activePropertyIdRef.current === activePropertyId) {
        setRecordedResult({
          propertyId: activePropertyId,
          paymentId: result.data.paymentId,
          supersededPaymentId: result.data.supersededPaymentId,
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

  const handleVerifyPendingReplacement = async () => {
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
      const result = await verifyPendingReplacementPayment();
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
          supersededPaymentId: result.data.supersededPaymentId,
          detail: result.data.detail,
          reconciled: Boolean(result.reconciled),
          fallbackSummary: pendingSnapshot
            ? {
                tenantId:
                  parentBundle?.payment.tenantId ?? pendingSnapshot.tenantId,
                tenantName: parentBundle?.tenantName ?? null,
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
      const res = await retryPendingReplacementStorage();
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
    dismissReplacementConflict();
    setIsAmbiguousError(false);
    setSubmitError(null);
    setPendingConfirmSubmission(null);
    void refreshPaymentDetail();
    if (parentBundle) {
      void loadStayPayments(
        parentBundle.payment.tenantId,
        parentBundle.payment.stayId
      );
    }
  };

  if (!isPaymentIdValid) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Replace Payment"
            subtitle="Invalid link"
            showBack
            onBackPress={handleBack}
          />
        }>
        <ErrorState
          title="Invalid Payment Link"
          message="The parent payment identifier in this link is invalid."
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
            title="Replace Payment"
            subtitle="Verifying access"
            showBack
            onBackPress={handleBack}
          />
        }>
        <LoadingState
          title="Verifying access..."
          description="Confirming active property permissions before replacing payments."
        />
      </ScreenContainer>
    );
  }

  if (!canManage) {
    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Replace Payment"
            subtitle={`${activeProperty.name} · Read-only`}
            showBack
            onBackPress={handleBack}
          />
        }>
        <EmptyState
          icon="lock"
          title="Owner Access Required"
          description="Only the active property owner can record replacement payments for reversed rent payments. Wardens and archived properties have read-only access."
          actionLabel="Back to Payment Details"
          onActionPress={() => router.replace(buildPaymentDetailRoute(paymentId))}
        />
      </ScreenContainer>
    );
  }

  const activeRecordedResult =
    recordedResult && recordedResult.propertyId === activeProperty.id
      ? recordedResult
      : null;

  if (activeRecordedResult) {
    const savedDetail = activeRecordedResult.detail;
    const summary = savedDetail?.allocationSummary ?? null;
    const fallback = activeRecordedResult.fallbackSummary;
    const resolvedTenantId =
      parentBundle?.payment.tenantId ??
      savedDetail?.payment.tenantId ??
      fallback?.tenantId ??
      null;

    return (
      <ScreenContainer
        header={
          <ScreenHeader
            title="Replacement Recorded"
            subtitle={activeProperty.name}
            showBack
            onBackPress={() =>
              router.replace(
                buildPaymentDetailRoute(activeRecordedResult.paymentId)
              )
            }
            rightAction={<StatusBadge label="Replaced" tone="success" />}
          />
        }>
        <SurfaceCard
          style={{ ...styles.successCard, borderColor: colors.successBorder }}>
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
                  ? 'Replacement Confirmed After Recovery'
                  : 'Replacement Payment Recorded'}
              </AppText>
              <AppText variant="caption" color="textSecondary">
                {savedDetail
                  ? `${savedDetail.tenantName} · ${formatIsoDateToIndian(savedDetail.payment.paymentDate)} (IST)`
                  : fallback?.paymentDate
                    ? `${fallback.tenantName ? `${fallback.tenantName} · ` : ''}${formatIsoDateToIndian(fallback.paymentDate)} (IST) · Confirmed on server`
                    : 'Confirmed on server rent ledger.'}
              </AppText>
            </View>
          </View>

          {savedDetail && summary ? (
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
                    Replacement Amount
                  </AppText>
                  <AppText variant="title" color="primary">
                    {formatPaiseInr(savedDetail.payment.amountPaise)}
                  </AppText>
                </View>
                <StatusBadge
                  label={
                    savedDetail.method?.label ??
                    savedDetail.payment.paymentMethodCode
                  }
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

              {savedDetail.supersededPayment ? (
                <AppText variant="caption" color="textSecondary">
                  Supersedes reversed payment of{' '}
                  {formatPaiseInr(savedDetail.supersededPayment.amountPaise)}{' '}
                  from{' '}
                  {formatIsoDateToIndian(
                    savedDetail.supersededPayment.paymentDate
                  )}
                  .
                </AppText>
              ) : null}

              {savedDetail.allocations.length > 0 ? (
                <View style={styles.createdAllocList}>
                  <AppText variant="label" color="textSecondary">
                    Allocations Created ({savedDetail.allocations.length})
                  </AppText>
                  {savedDetail.allocations.map((alloc) => (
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
                      Confirmed Replacement Amount
                    </AppText>
                    <AppText variant="title" color="primary" tabularNums>
                      {formatPaiseInr(fallback.amountPaise)}
                    </AppText>
                  </View>
                  <StatusBadge label={fallback.methodLabel} tone="info" />
                </View>
              ) : null}
              <AppText variant="caption" color="textSecondary">
                The replacement payment is saved and linked on the server. Full
                ledger details can be inspected on the Payment Details screen.
              </AppText>
            </View>
          )}

          <View style={styles.successActions}>
            <AppButton
              label="Inspect Replacement Payment"
              variant="primary"
              fullWidth
              onPress={() =>
                router.replace(
                  buildPaymentDetailRoute(activeRecordedResult.paymentId)
                )
              }
            />
            <AppButton
              label="View Original Reversed Payment"
              variant="outline"
              fullWidth
              onPress={() =>
                router.replace(
                  buildPaymentDetailRoute(
                    activeRecordedResult.supersededPaymentId
                  )
                )
              }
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
  const isInitialLoading =
    detail.loadStatus === 'idle' ||
    detail.loadStatus === 'loading' ||
    detail.paymentId !== paymentId;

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
          title="Replace Reversed Payment"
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
              Checking Saved Replacement Recovery Lock
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Verifying secure device storage for any interrupted replacement
              submission before enabling edits.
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
              Replacement Recovery Storage Check Failed
            </AppText>
            <AppText variant="caption" color="error">
              {mutation.replacementPersistenceError}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              Replacement submissions remain locked until secure recovery storage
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

      {activeReplacementConflict ? (
        <SurfaceCard
          style={{
            ...styles.errorBanner,
            backgroundColor: colors.errorSurface,
            borderColor: colors.errorBorder,
          }}>
          <AppIcon name="error" size="sm" color={colors.error} />
          <View style={[styles.flex, styles.errorBannerBody]}>
            <AppText variant="bodyMedium" color="error">
              Replacement Already Recorded
            </AppText>
            <AppText variant="caption" color="error">
              {activeReplacementConflict.message}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {activeReplacementConflict.identifiedBy}
            </AppText>
            {activeReplacementConflict.existingPayment ? (
              <View
                style={[
                  styles.recoveryContextBox,
                  {
                    backgroundColor: colors.surfaceSubtle,
                    borderColor: colors.border,
                  },
                ]}>
                <AppText variant="label" color="textPrimary">
                  Existing Replacement Payment
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  Amount:{' '}
                  {formatPaiseInr(
                    activeReplacementConflict.existingPayment.amountPaise
                  )}{' '}
                  · Date:{' '}
                  {formatIsoDateToIndian(
                    activeReplacementConflict.existingPayment.paymentDate
                  )}{' '}
                  (IST) · Method:{' '}
                  {methodsByCode.get(
                    activeReplacementConflict.existingPayment.paymentMethodCode
                  )?.label ??
                    activeReplacementConflict.existingPayment.paymentMethodCode}{' '}
                  · Status: {activeReplacementConflict.existingPayment.status}
                </AppText>
                {activeReplacementConflict.existingPayment.reference ? (
                  <AppText variant="caption" color="textSecondary">
                    Reference:{' '}
                    {activeReplacementConflict.existingPayment.reference}
                  </AppText>
                ) : null}
              </View>
            ) : null}
            <View style={styles.ambiguousActions}>
              <AppButton
                label="Inspect Existing Replacement"
                variant="primary"
                size="sm"
                disabled={busy}
                onPress={() =>
                  router.replace(
                    buildPaymentDetailRoute(
                      activeReplacementConflict.existingPaymentId
                    )
                  )
                }
              />
              <AppButton
                label="Acknowledge"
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
              Unconfirmed Replacement Pending Verification
            </AppText>
            <AppText variant="caption" color="warning">
              {submitError ??
                mutation.actionError ??
                'An unconfirmed replacement submission is awaiting verification against the server ledger.'}
            </AppText>
            <AppText variant="caption" color="textSecondary">
              {unresolvedPending && !unresolvedMatchesCurrentParent
                ? 'This recovery lock belongs to a different reversed payment in this property. Verify it or return to that parent payment before starting another replacement.'
                : 'Editing and new replacement submissions are locked until verification confirms whether this replacement committed or failed.'}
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
                  Pending Replacement Details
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
              </View>
            ) : null}
            <View style={styles.ambiguousActions}>
              <AppButton
                label="Verify Replacement Status"
                variant="primary"
                size="sm"
                loading={mutation.isReconciling}
                disabled={busy || isPendingHydrating || isPersistenceBlocked}
                onPress={() => void handleVerifyPendingReplacement()}
              />
              {unresolvedPending && unresolvedMatchesCurrentParent ? (
                <AppButton
                  label="Retry Original Details"
                  variant="outline"
                  size="sm"
                  disabled={busy || isPendingHydrating || isPersistenceBlocked}
                  onPress={handleStageRetryOriginal}
                />
              ) : unresolvedPending ? (
                <AppButton
                  label="Open Pending Parent"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onPress={() =>
                    router.replace(
                      buildReplacePaymentRoute(
                        unresolvedPending.supersedesPaymentId
                      )
                    )
                  }
                />
              ) : null}
            </View>
          </View>
        </SurfaceCard>
      ) : null}

      {isInitialLoading ? (
        <LoadingState
          title="Loading reversed payment..."
          description="Verifying parent payment status, allocations, and replacement eligibility."
        />
      ) : detail.loadStatus === 'error' || !parentBundle ? (
        <ErrorState
          title="Could Not Load Payment"
          message={
            detail.loadError ??
            'Unable to verify the original payment for replacement.'
          }
          onRetry={() => void refreshPaymentDetail()}
        />
      ) : (
        <>
          <SectionHeader
            title="Original Payment Summary"
            subtitle="Reversed ledger record that the replacement will supersede"
          />
          <SurfaceCard style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <AppText variant="subheading" color="textPrimary">
                  {parentBundle.tenantName}
                </AppText>
                <AppText variant="caption" color="textSecondary">
                  {parentBundle.stay
                    ? formatStayDescriptor(parentBundle.stay, bedLocationMap)
                    : 'Resident stay'}
                </AppText>
              </View>
              <StatusBadge
                label={getPaymentStatusBadge(parentBundle.payment.status).label}
                tone={getPaymentStatusBadge(parentBundle.payment.status).tone}
              />
            </View>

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
                  Original Amount
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary" tabularNums>
                  {formatPaiseInr(parentBundle.payment.amountPaise)}
                </AppText>
              </View>
              <View
                style={[
                  styles.stayStatCell,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Payment Date (IST)
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {formatIsoDateToIndian(parentBundle.payment.paymentDate)}
                </AppText>
              </View>
              <View
                style={[
                  styles.stayStatCell,
                  layout.isSmallPhone && styles.smallPhoneHalfCell,
                ]}>
                <AppText variant="caption" color="textSecondary">
                  Method
                </AppText>
                <AppText variant="bodyMedium" color="textPrimary">
                  {parentBundle.method?.label ??
                    parentBundle.payment.paymentMethodCode}
                </AppText>
              </View>
            </View>

            {parentBundle.payment.reversalReason ? (
              <AppText variant="caption" color="warning">
                Reversal reason: {parentBundle.payment.reversalReason}
              </AppText>
            ) : null}
          </SurfaceCard>

          {parentBundle.payment.status !== 'reversed' ? (
            <EmptyState
              icon="warning"
              title="Original Payment Not Reversed"
              description="Only a reversed payment can be superseded by a replacement payment. Reverse the original payment first if you need to correct and replace it."
              actionLabel="Back to Payment Details"
              onActionPress={() =>
                router.replace(buildPaymentDetailRoute(parentBundle.payment.id))
              }
            />
          ) : parentBundle.supersedingPayment ? (
            <EmptyState
              icon="info"
              title="Replacement Payment Already Recorded"
              description={`This reversed payment was already replaced by a ${formatPaiseInr(parentBundle.supersedingPayment.amountPaise)} payment from ${formatIsoDateToIndian(parentBundle.supersedingPayment.paymentDate)}.`}
              actionLabel="View Replacement Payment"
              onActionPress={() =>
                router.replace(
                  buildPaymentDetailRoute(parentBundle.supersedingPayment!.id)
                )
              }
            />
          ) : activeParentAllocations.length > 0 ? (
            <EmptyState
              icon="warning"
              title="Reverse Active Allocations First"
              description={`This payment still has ${activeParentAllocations.length} active billing period allocation${activeParentAllocations.length === 1 ? '' : 's'}. Reverse all active allocations before recording a replacement payment.`}
              actionLabel="Back to Payment Details"
              onActionPress={() =>
                router.replace(buildPaymentDetailRoute(parentBundle.payment.id))
              }
            />
          ) : (
            <>
              <SurfaceCard
                style={{
                  ...styles.infoBanner,
                  backgroundColor: colors.infoSurface,
                  borderColor: colors.infoBorder,
                }}>
                <AppIcon name="info" size="sm" color={colors.info} />
                <AppText
                  variant="caption"
                  color="textSecondary"
                  style={styles.flex}>
                  Recording a replacement creates a new linked rent payment and
                  preserves the reversed original record for audit history.
                </AppText>
              </SurfaceCard>

              {stayPayments.loadStatus === 'loading' ||
              stayPayments.tenantId !== parentBundle.payment.tenantId ||
              stayPayments.stayId !== parentBundle.payment.stayId ? (
                <LoadingState
                  title="Loading stay billing periods..."
                  description="Fetching calculated rent periods and current allocations for this stay."
                />
              ) : stayPayments.loadStatus === 'error' ? (
                <ErrorState
                  title="Could Not Load Stay Financial Data"
                  message={
                    stayPayments.loadError ??
                    'Unable to load stay billing periods right now.'
                  }
                  onRetry={() =>
                    void loadStayPayments(
                      parentBundle.payment.tenantId,
                      parentBundle.payment.stayId
                    )
                  }
                />
              ) : (
                <>
                  {stayPayments.financialSummary ? (
                    <SurfaceCard style={styles.card}>
                      <View style={styles.stayStatsBox}>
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
                              stayPayments.financialSummary
                                .calculatedRentTotalPaise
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
                          <AppText
                            variant="bodyMedium"
                            color="warning"
                            tabularNums>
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
                              stayPayments.financialSummary
                                .unallocatedAdvancePaise
                            )}
                          </AppText>
                        </View>
                      </View>
                    </SurfaceCard>
                  ) : null}

                  <SectionHeader
                    title="1. Replacement Payment Details"
                    subtitle="Enter corrected INR amount, IST date, method, and receipt details"
                  />
                  <SurfaceCard style={styles.card}>
                    <AppInput
                      label="Replacement Amount (INR)"
                      required
                      prefixText="₹"
                      value={amountInput}
                      onChangeText={(next) => {
                        updateDraftField((prev) => ({
                          ...prev,
                          amountInput: next,
                        }));
                        setFieldErrors((prev) => ({
                          ...prev,
                          amountRupeesInput: undefined,
                          allocations: undefined,
                        }));
                        setSubmitError(null);
                      }}
                      editable={!isFormLocked}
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
                        updateDraftField((prev) => ({
                          ...prev,
                          paymentDate: next,
                        }));
                        setFieldErrors((prev) => ({
                          ...prev,
                          paymentDate: undefined,
                        }));
                        setSubmitError(null);
                      }}
                      editable={!isFormLocked}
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
                            const isSelected =
                              method.code === effectiveMethodCode;
                            return (
                              <Pressable
                                key={method.code}
                                disabled={isFormLocked}
                                accessibilityRole="button"
                                onPress={() => {
                                  updateDraftField((prev) => ({
                                    ...prev,
                                    selectedMethodCode: method.code,
                                  }));
                                  setFieldErrors((prev) => ({
                                    ...prev,
                                    paymentMethodCode: undefined,
                                    reference: undefined,
                                  }));
                                  setSubmitError(null);
                                }}
                                style={[
                                  styles.methodChip,
                                  layout.isSmallPhone &&
                                    styles.smallPhoneHalfCell,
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
                        updateDraftField((prev) => ({
                          ...prev,
                          referenceInput: next,
                        }));
                        setFieldErrors((prev) => ({
                          ...prev,
                          reference: undefined,
                        }));
                        setSubmitError(null);
                      }}
                      editable={!isFormLocked}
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
                        updateDraftField((prev) => ({
                          ...prev,
                          notesInput: next,
                        }));
                        setFieldErrors((prev) => ({
                          ...prev,
                          notes: undefined,
                        }));
                        setSubmitError(null);
                      }}
                      editable={!isFormLocked}
                      multiline
                      maxLength={PAYMENT_NOTES_MAX_LENGTH}
                      placeholder="Optional replacement note or receipt remarks"
                      errorText={fieldErrors.notes}
                      helperText={
                        fieldErrors.notes
                          ? undefined
                          : `${notesInput.trim().length}/${PAYMENT_NOTES_MAX_LENGTH} characters`
                      }
                    />
                  </SurfaceCard>

                  <SectionHeader
                    title="2. Allocate Replacement to Billing Periods"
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
                    disabled={isFormLocked}
                    onChangePeriodInput={handleChangePeriodInput}
                    onFillPeriod={handleFillPeriod}
                    onAutoFillFifo={handleAutoFillFifo}
                    onClearAll={handleClearAllocations}
                  />

                  {submitError &&
                  !hasUnresolvedAmbiguous &&
                  !activeReplacementConflict ? (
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
                        layout.isSmallPhone
                          ? styles.fullWidthBtn
                          : styles.cancelBtn
                      }
                    />
                    <AppButton
                      label={
                        mutation.isReconciling
                          ? 'Confirming Status...'
                          : busy
                            ? 'Recording Replacement...'
                            : unresolvedMatchesCurrentParent
                              ? 'Retry Original Details'
                              : 'Review & Replace Payment'
                      }
                      variant="primary"
                      loading={busy}
                      disabled={
                        busy ||
                        !isParentEligible ||
                        Boolean(activeReplacementConflict) ||
                        isPendingHydrating ||
                        isPersistenceBlocked ||
                        methods.activeMethods.length === 0 ||
                        (hasUnresolvedAmbiguous &&
                          !unresolvedMatchesCurrentParent)
                      }
                      onPress={handleReviewBeforeSubmit}
                      style={
                        layout.isSmallPhone
                          ? styles.fullWidthBtn
                          : styles.submitBtn
                      }
                    />
                  </View>
                </>
              )}
            </>
          )}
        </>
      )}

      <ConfirmDialog
        visible={confirmVisible && pendingConfirmSubmission !== null}
        icon="rupee"
        title="Confirm Replacement Payment?"
        message={
          pendingConfirmSubmission
            ? `Resident: ${pendingConfirmSubmission.tenantName}\nSupersedes Reversed Payment: ${formatPaiseInr(pendingConfirmSubmission.originalAmountPaise)} on ${formatIsoDateToIndian(pendingConfirmSubmission.originalPaymentDate)} (IST)\nNew Replacement Amount: ${formatPaiseInr(pendingConfirmSubmission.amountPaise)}\nNew Date: ${formatIsoDateToIndian(pendingConfirmSubmission.paymentDate)} (IST)\nMethod: ${pendingConfirmSubmission.methodLabel}${pendingConfirmSubmission.input.reference?.trim() ? ` (Ref: ${pendingConfirmSubmission.input.reference.trim()})` : ''}\nAllocated to ${pendingConfirmSubmission.selectedPeriodCount} period(s): ${formatPaiseInr(pendingConfirmSubmission.allocatedPaise)}\nRemaining Unallocated (Advance): ${formatPaiseInr(pendingConfirmSubmission.remainingUnallocatedPaise)}`
            : ''
        }
        confirmLabel="Confirm & Replace"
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
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    padding: Spacing.md,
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
