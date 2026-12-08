import type { PropertyInvalidationBus } from '@/features/access/property-invalidation';
import {
  type BillingCycle,
  previewAgreementRentSchedule,
} from '@/features/rent';
import { getTodayIndianIsoDate } from '@/features/stays/dates';

import { classifyAndMapAgreementError } from './errors';
import {
  fetchAgreementBundleById,
  fetchPropertyBillingHubData,
  fetchTenantAgreementBundles,
  findAmbiguouslyCreatedAgreement,
  mapRentAgreementRecord,
  mapSchedulePreviewRow,
  verifyGeneratedPeriodsMatchPreview,
} from './repository';
import type {
  ActiveStayWithoutAgreementSummary,
  AddAgreementTermInput,
  AgreementActionResult,
  AgreementBundle,
  AgreementClientResolverResult,
  AgreementDbClientLike,
  AgreementMutationOutcome,
  AgreementMutationSnapshot,
  AgreementStayValidationContext,
  CreateAgreementInput,
  DatabaseSchedulePreviewRow,
  EndAgreementInput,
  GenerateBillingPeriodsInput,
  PropertyAgreementSummary,
  PropertyBillingHubState,
  TenantAgreementsState,
  UpdateDraftAgreementInput,
  UpdateDraftTermInput,
} from './types';
import {
  isValidUuid,
  validateActivateDraftPreconditions,
  validateAddAgreementTermInput,
  validateCancelDraftPreconditions,
  validateCreateAgreementInput,
  validateEndAgreementInput,
  validateGenerateBillingPeriodsInput,
  validateUpdateDraftAgreementInput,
  validateUpdateDraftTermInput,
} from './validation';

export interface AgreementAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activeRole: 'owner' | 'warden' | null;
  propertyStatus: 'active' | 'archived' | null;
  isAccessResolving: boolean;
}

export interface AgreementControllerSnapshot {
  mutation: AgreementMutationSnapshot;
  tenantAgreements: TenantAgreementsState;
  hub: PropertyBillingHubState;
}

export interface AgreementControllerOptions {
  resolveClient: () => AgreementClientResolverResult;
  onAgreementsChanged?: () => Promise<void>;
  invalidationBus?: PropertyInvalidationBus;
  getTodayIst?: () => string;
}

export interface CreateAgreementMutationResult {
  bundle: AgreementBundle;
  generatedPeriodCount: number | null;
  periodGenerationWarning: string | null;
}

export interface EndAgreementMutationResult {
  bundle: AgreementBundle;
  generatedPeriodCount: number | null;
  periodGenerationWarning: string | null;
}

export interface GeneratePeriodsMutationResult {
  bundle: AgreementBundle;
  generatedCount: number;
}

export interface AgreementController {
  getSnapshot(): AgreementControllerSnapshot;
  subscribe(
    listener: (snapshot: AgreementControllerSnapshot) => void
  ): () => void;
  syncAccess(access: AgreementAccessSyncInput): void;
  loadTenantAgreements(
    tenantId: string
  ): Promise<AgreementActionResult<AgreementBundle[]>>;
  refreshTenantAgreements(): Promise<AgreementActionResult<AgreementBundle[]>>;
  clearTenantAgreements(): void;
  loadPropertyHub(): Promise<AgreementActionResult<PropertyBillingHubState>>;
  refreshPropertyHub(): Promise<AgreementActionResult<PropertyBillingHubState>>;
  refreshLoadedAgreementViews(): Promise<void>;
  previewDatabaseSchedule(
    agreementId: string,
    throughDateExclusive: string
  ): Promise<AgreementActionResult<DatabaseSchedulePreviewRow[]>>;
  previewLocalSchedule(
    bundle: AgreementBundle,
    throughDateExclusive: string,
    stayCheckOutDate?: string | null
  ): AgreementActionResult<DatabaseSchedulePreviewRow[]>;
  createAgreement(
    input: CreateAgreementInput
  ): Promise<AgreementActionResult<CreateAgreementMutationResult>>;
  updateDraftAgreement(
    input: UpdateDraftAgreementInput
  ): Promise<AgreementActionResult<AgreementBundle>>;
  activateDraftAgreement(
    agreementId: string
  ): Promise<AgreementActionResult<AgreementBundle>>;
  cancelDraftAgreement(
    agreementId: string
  ): Promise<AgreementActionResult<AgreementBundle>>;
  endAgreement(
    input: EndAgreementInput
  ): Promise<AgreementActionResult<EndAgreementMutationResult>>;
  addAgreementTerm(
    input: AddAgreementTermInput
  ): Promise<AgreementActionResult<AgreementBundle>>;
  updateDraftTerm(
    input: UpdateDraftTermInput
  ): Promise<AgreementActionResult<AgreementBundle>>;
  generateBillingPeriods(
    input: GenerateBillingPeriodsInput
  ): Promise<AgreementActionResult<GeneratePeriodsMutationResult>>;
  clearActionError(): void;
  dispose(): void;
}

const INITIAL_MUTATION_SNAPSHOT: AgreementMutationSnapshot = {
  propertyId: null,
  isMutating: false,
  isReconciling: false,
  activeMutationKey: null,
  actionError: null,
  lastOutcome: null,
};

const INITIAL_TENANT_STATE: TenantAgreementsState = {
  tenantId: null,
  loadStatus: 'idle',
  isRefreshing: false,
  loadError: null,
  bundles: [],
};

const INITIAL_HUB_STATE: PropertyBillingHubState = {
  propertyId: null,
  loadStatus: 'idle',
  isRefreshing: false,
  loadError: null,
  agreements: [],
  activeStaysWithoutAgreement: [],
  totalCalculatedPaise: 0,
  activeAgreementCount: 0,
  draftAgreementCount: 0,
  endedAgreementCount: 0,
  hasMoreAgreements: false,
};

function computeHubMetrics(
  propertyId: string,
  agreements: PropertyAgreementSummary[],
  activeStaysWithoutAgreement: ActiveStayWithoutAgreementSummary[],
  hasMoreAgreements: boolean
): PropertyBillingHubState {
  let totalCalculatedPaise = 0;
  let activeAgreementCount = 0;
  let draftAgreementCount = 0;
  let endedAgreementCount = 0;

  for (const item of agreements) {
    totalCalculatedPaise += item.billingSummary.totalCalculatedPaise;
    if (item.agreement.status === 'active') activeAgreementCount += 1;
    else if (item.agreement.status === 'draft') draftAgreementCount += 1;
    else if (item.agreement.status === 'ended') endedAgreementCount += 1;
  }

  return {
    propertyId,
    loadStatus: 'ready',
    isRefreshing: false,
    loadError: null,
    agreements,
    activeStaysWithoutAgreement,
    totalCalculatedPaise,
    activeAgreementCount,
    draftAgreementCount,
    endedAgreementCount,
    hasMoreAgreements,
  };
}

function toValidationContext(stay: {
  id: string;
  property_id: string;
  tenant_id: string;
  status: 'active' | 'vacated' | 'transferred';
  check_in_date: string;
  check_out_date: string | null;
}): AgreementStayValidationContext {
  return {
    id: stay.id,
    propertyId: stay.property_id,
    tenantId: stay.tenant_id,
    status: stay.status,
    checkInDate: stay.check_in_date,
    checkOutDate: stay.check_out_date,
  };
}

export function createAgreementController(
  options: AgreementControllerOptions
): AgreementController {
  const listeners = new Set<
    (snapshot: AgreementControllerSnapshot) => void
  >();

  let state: AgreementControllerSnapshot = {
    mutation: { ...INITIAL_MUTATION_SNAPSHOT },
    tenantAgreements: { ...INITIAL_TENANT_STATE },
    hub: { ...INITIAL_HUB_STATE },
  };

  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activeRole: 'owner' | 'warden' | null = null;
  let activePropertyStatus: 'active' | 'archived' | null = null;
  let accessEpoch = 0;
  let nextTenantLoadToken = 0;
  let nextHubLoadToken = 0;
  let nextMutationToken = 0;
  let activeMutationToken: number | null = null;
  let disposed = false;

  function emit(next: AgreementControllerSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function isContextCurrent(
    epoch: number,
    propertyId: string,
    userId: string
  ): boolean {
    return (
      !disposed &&
      epoch === accessEpoch &&
      activePropertyId === propertyId &&
      activeUserId === userId
    );
  }

  async function notifyAgreementsChangedSafe(
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<void> {
    if (!options.onAgreementsChanged) {
      return;
    }
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    try {
      await options.onAgreementsChanged();
    } catch {
      // Cross-context refresh errors are owned by their respective contexts.
    }
  }

  function syncAccess(access: AgreementAccessSyncInput): void {
    if (disposed) {
      return;
    }

    const canView =
      !access.isAccessResolving &&
      Boolean(access.userId) &&
      Boolean(access.activePropertyId) &&
      (access.activeRole === 'owner' || access.activeRole === 'warden');

    const nextUserId = canView ? access.userId : null;
    const nextPropertyId = canView ? access.activePropertyId : null;
    const nextRole = canView ? access.activeRole : null;
    const nextStatus = canView ? access.propertyStatus : null;

    if (
      activeUserId === nextUserId &&
      activePropertyId === nextPropertyId &&
      activeRole === nextRole &&
      activePropertyStatus === nextStatus
    ) {
      return;
    }

    activeUserId = nextUserId;
    activePropertyId = nextPropertyId;
    activeRole = nextRole;
    activePropertyStatus = nextStatus;
    accessEpoch += 1;
    nextTenantLoadToken += 1;
    nextHubLoadToken += 1;
    activeMutationToken = null;

    emit({
      mutation: {
        ...INITIAL_MUTATION_SNAPSHOT,
        propertyId: nextPropertyId,
      },
      tenantAgreements: { ...INITIAL_TENANT_STATE },
      hub: {
        ...INITIAL_HUB_STATE,
        propertyId: nextPropertyId,
      },
    });
  }

  function checkReadPreconditions():
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
        client: AgreementDbClientLike;
      }
    | { ok: false; result: AgreementActionResult<never> } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Rent agreement controller is no longer active.',
          category: 'unknown',
          outcome: 'failed',
        },
      };
    }

    if (
      !activeUserId ||
      !activePropertyId ||
      (activeRole !== 'owner' && activeRole !== 'warden')
    ) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'You do not have permission to view rent agreements for this property.',
          category: 'permission',
          outcome: 'failed',
        },
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapAgreementError(
        resolved.error ?? new Error(resolved.message),
        'load'
      );
      return {
        ok: false,
        result: {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        },
      };
    }

    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      epoch: accessEpoch,
      client: resolved.client,
    };
  }

  function checkOwnerMutationPreconditions():
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
      }
    | { ok: false; result: AgreementActionResult<never> } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Rent agreement controller is no longer active.',
          category: 'unknown',
          outcome: 'failed',
        },
      };
    }

    if (
      !activeUserId ||
      !activePropertyId ||
      activeRole !== 'owner' ||
      activePropertyStatus !== 'active'
    ) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Only the owner of an active property can create or modify rent agreements, rent terms, or billing periods.',
          category: 'permission',
          outcome: 'failed',
        },
      };
    }

    if (activeMutationToken !== null) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Another rent agreement operation is already in progress. Please wait.',
          category: 'validation',
          outcome: 'rejected_in_flight',
        },
      };
    }

    return {
      ok: true,
      propertyId: activePropertyId,
      userId: activeUserId,
      epoch: accessEpoch,
    };
  }

  async function fetchAndApplyTenantAgreements(
    tenantId: string,
    isRefresh: boolean
  ): Promise<AgreementActionResult<AgreementBundle[]>> {
    if (!isValidUuid(tenantId)) {
      return {
        ok: false,
        error: 'Tenant identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const trimmedTenantId = tenantId.trim();
    nextTenantLoadToken += 1;
    const loadToken = nextTenantLoadToken;

    emit({
      ...state,
      tenantAgreements: {
        ...state.tenantAgreements,
        tenantId: trimmedTenantId,
        loadStatus:
          isRefresh &&
          state.tenantAgreements.tenantId === trimmedTenantId &&
          state.tenantAgreements.loadStatus === 'ready'
            ? 'ready'
            : 'loading',
        isRefreshing: isRefresh,
        loadError: null,
        bundles:
          state.tenantAgreements.tenantId === trimmedTenantId
            ? state.tenantAgreements.bundles
            : [],
      },
    });

    try {
      const bundles = await fetchTenantAgreementBundles(
        pre.client,
        pre.propertyId,
        trimmedTenantId
      );

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextTenantLoadToken
      ) {
        return {
          ok: false,
          error: 'Active tenant or property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      emit({
        ...state,
        tenantAgreements: {
          tenantId: trimmedTenantId,
          loadStatus: 'ready',
          isRefreshing: false,
          loadError: null,
          bundles,
        },
      });

      return { ok: true, data: bundles };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextTenantLoadToken
      ) {
        return {
          ok: false,
          error: 'Active tenant or property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapAgreementError(error, 'load');
      emit({
        ...state,
        tenantAgreements: {
          ...state.tenantAgreements,
          tenantId: trimmedTenantId,
          loadStatus:
            isRefresh && state.tenantAgreements.bundles.length > 0
              ? 'ready'
              : 'error',
          isRefreshing: false,
          loadError: mapped.message,
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function fetchAndApplyPropertyHub(
    isRefresh: boolean
  ): Promise<AgreementActionResult<PropertyBillingHubState>> {
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    nextHubLoadToken += 1;
    const loadToken = nextHubLoadToken;

    emit({
      ...state,
      hub: {
        ...state.hub,
        propertyId: pre.propertyId,
        loadStatus:
          isRefresh &&
          state.hub.propertyId === pre.propertyId &&
          state.hub.loadStatus === 'ready'
            ? 'ready'
            : 'loading',
        isRefreshing: isRefresh,
        loadError: null,
      },
    });

    try {
      const hubData = await fetchPropertyBillingHubData(
        pre.client,
        pre.propertyId
      );

      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextHubLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const nextHub = computeHubMetrics(
        pre.propertyId,
        hubData.agreements,
        hubData.activeStaysWithoutAgreement,
        hubData.hasMoreAgreements
      );

      emit({
        ...state,
        hub: nextHub,
      });

      return { ok: true, data: nextHub };
    } catch (error) {
      if (
        !isContextCurrent(pre.epoch, pre.propertyId, pre.userId) ||
        loadToken !== nextHubLoadToken
      ) {
        return {
          ok: false,
          error: 'Active property context changed.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapAgreementError(error, 'load');
      emit({
        ...state,
        hub: {
          ...state.hub,
          propertyId: pre.propertyId,
          loadStatus:
            isRefresh && state.hub.loadStatus === 'ready' ? 'ready' : 'error',
          isRefreshing: false,
          loadError: mapped.message,
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function refreshLoadedAgreementSlicesOnly(
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<void> {
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    const jobs: Promise<unknown>[] = [];
    if (state.tenantAgreements.tenantId) {
      jobs.push(
        fetchAndApplyTenantAgreements(state.tenantAgreements.tenantId, true)
      );
    }
    if (
      state.hub.propertyId === propertyId &&
      state.hub.loadStatus !== 'idle'
    ) {
      jobs.push(fetchAndApplyPropertyHub(true));
    }
    if (jobs.length > 0) {
      await Promise.all(jobs);
    }
  }

  async function refreshLoadedViewsSafe(
    epoch: number,
    propertyId: string,
    userId: string
  ): Promise<void> {
    await refreshLoadedAgreementSlicesOnly(epoch, propertyId, userId);
    await notifyAgreementsChangedSafe(epoch, propertyId, userId);
  }

  async function refreshLoadedAgreementViews(): Promise<void> {
    if (disposed || !activeUserId || !activePropertyId) {
      return;
    }
    await refreshLoadedAgreementSlicesOnly(
      accessEpoch,
      activePropertyId,
      activeUserId
    );
  }

  async function loadTenantAgreements(tenantId: string) {
    return fetchAndApplyTenantAgreements(tenantId, false);
  }

  async function refreshTenantAgreements() {
    const tenantId = state.tenantAgreements.tenantId;
    if (!tenantId) {
      return {
        ok: false as const,
        error: 'No resident is currently selected.',
        category: 'validation' as const,
        outcome: 'failed' as const,
      };
    }
    return fetchAndApplyTenantAgreements(tenantId, true);
  }

  function clearTenantAgreements(): void {
    if (disposed) {
      return;
    }
    nextTenantLoadToken += 1;
    emit({
      ...state,
      tenantAgreements: { ...INITIAL_TENANT_STATE },
    });
  }

  async function loadPropertyHub() {
    return fetchAndApplyPropertyHub(false);
  }

  async function refreshPropertyHub() {
    return fetchAndApplyPropertyHub(true);
  }

  async function previewDatabaseSchedule(
    agreementId: string,
    throughDateExclusive: string
  ): Promise<AgreementActionResult<DatabaseSchedulePreviewRow[]>> {
    if (!isValidUuid(agreementId)) {
      return {
        ok: false,
        error: 'Agreement identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    try {
      const { data, error } = await pre.client.previewAgreementRentSchedule(
        agreementId.trim(),
        throughDateExclusive.trim()
      );
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while previewing rent schedule.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
      if (error) {
        const mapped = classifyAndMapAgreementError(error, 'preview');
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      return {
        ok: true,
        data: (data ?? []).map(mapSchedulePreviewRow),
      };
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'preview');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  function previewLocalSchedule(
    bundle: AgreementBundle,
    throughDateExclusive: string,
    stayCheckOutDate: string | null = null
  ): AgreementActionResult<DatabaseSchedulePreviewRow[]> {
    try {
      const preview = previewAgreementRentSchedule({
        agreement: {
          id: bundle.agreement.id,
          propertyId: bundle.agreement.propertyId,
          tenantId: bundle.agreement.tenantId,
          stayId: bundle.agreement.stayId,
          agreementNumber:
            bundle.agreement.agreementNumber ??
            `AGR-${bundle.agreement.id.slice(0, 8).toUpperCase()}`,
          billingCycle: bundle.agreement.billingCycle as BillingCycle,
          startDate: bundle.agreement.startDate,
          endDate: bundle.agreement.endDate,
          dueDay: bundle.agreement.dueDay,
          status: bundle.agreement.status,
          notes: bundle.agreement.notes,
          terms: bundle.terms.map((t) => ({
            id: t.id,
            propertyId: t.propertyId,
            agreementId: t.agreementId,
            effectiveFrom: t.effectiveFrom,
            rentAmountPaise: t.rentAmountPaise,
            notes: t.notes,
          })),
        },
        throughDateExclusive: throughDateExclusive.trim(),
        stayCheckOutDate,
      });

      return {
        ok: true,
        data: preview.periods.map((p) => ({
          periodStart: p.periodStart,
          periodEndExclusive: p.periodEndExclusive,
          dueDate: p.dueDate,
          occupiedDays: p.occupiedDays,
          denominatorDays: p.denominatorDays,
          calculatedAmountPaise: p.calculatedAmountPaise,
          termSlices: p.termSlices.map((s) => ({
            termId: s.termId,
            effectiveFrom: s.effectiveFrom,
            sliceStart: s.sliceStart,
            sliceEndExclusive: s.sliceEndExclusive,
            days: s.days,
            rentAmountPaise: s.rentAmountPaise,
            exactNumeratorPaise: Number(s.exactNumeratorPaise),
          })),
        })),
      };
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Unable to calculate schedule preview.',
        category: 'validation',
        outcome: 'failed',
      };
    }
  }

  async function runAgreementMutation<T>(params: {
    mutationKey: string;
    operation:
      | 'create_agreement'
      | 'update_draft_agreement'
      | 'activate_agreement'
      | 'cancel_agreement'
      | 'end_agreement'
      | 'add_term'
      | 'update_draft_term'
      | 'generate_periods';
    execute: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
      client: AgreementDbClientLike;
    }) => Promise<AgreementActionResult<T>>;
    reconcileOnAmbiguousNetwork?: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
      client: AgreementDbClientLike;
    }) => Promise<AgreementActionResult<T>>;
  }): Promise<AgreementActionResult<T>> {
    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapAgreementError(
        resolved.error ?? new Error(resolved.message),
        params.operation
      );
      emit({
        ...state,
        mutation: {
          ...state.mutation,
          actionError: mapped.message,
          lastOutcome: 'failed',
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    nextMutationToken += 1;
    const ownedMutationToken = nextMutationToken;
    activeMutationToken = ownedMutationToken;

    emit({
      ...state,
      mutation: {
        ...state.mutation,
        isMutating: true,
        isReconciling: false,
        activeMutationKey: params.mutationKey,
        actionError: null,
        lastOutcome: null,
      },
    });

    const ctx = {
      propertyId: pre.propertyId,
      userId: pre.userId,
      epoch: pre.epoch,
      client: resolved.client,
    };

    try {
      const outcome = await params.execute(ctx);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving rent agreement changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (!outcome.ok) {
        emit({
          ...state,
          mutation: {
            ...state.mutation,
            isMutating: false,
            isReconciling: false,
            activeMutationKey: null,
            actionError: outcome.error,
            lastOutcome: outcome.outcome,
          },
        });
        return outcome;
      }

      await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while refreshing agreements.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      options.invalidationBus?.publish({
        propertyId: pre.propertyId,
        userId: pre.userId,
        source: 'agreements',
        domains: ['agreements', 'payments', 'home'],
        reason: outcome.reconciled ? 'reconciled' : 'confirmed',
        mutationKey: params.mutationKey,
      });

      emit({
        ...state,
        mutation: {
          ...state.mutation,
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: null,
          lastOutcome: outcome.reconciled ? 'reconciled' : 'confirmed',
        },
      });
      return outcome;
    } catch (error) {
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving rent agreement changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapAgreementError(error, params.operation);

      if (mapped.isAmbiguousNetwork && params.reconcileOnAmbiguousNetwork) {
        emit({
          ...state,
          mutation: {
            ...state.mutation,
            isMutating: true,
            isReconciling: true,
            activeMutationKey: params.mutationKey,
          },
        });

        const reconciled = await params.reconcileOnAmbiguousNetwork(ctx);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while verifying agreement status.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while verifying agreement status.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        if (reconciled.ok) {
          options.invalidationBus?.publish({
            propertyId: pre.propertyId,
            userId: pre.userId,
            source: 'agreements',
            domains: ['agreements', 'payments', 'home'],
            reason: 'reconciled',
            mutationKey: params.mutationKey,
          });
        }

        const outcomeStatus: AgreementMutationOutcome = reconciled.ok
          ? 'reconciled'
          : reconciled.outcome;

        emit({
          ...state,
          mutation: {
            ...state.mutation,
            isMutating: false,
            isReconciling: false,
            activeMutationKey: null,
            actionError: reconciled.ok ? null : reconciled.error,
            lastOutcome: outcomeStatus,
          },
        });
        return reconciled;
      }

      if (
        mapped.category === 'stale_record' ||
        mapped.category === 'immutable' ||
        mapped.category === 'duplicate_active_agreement' ||
        mapped.category === 'duplicate_term_date' ||
        mapped.category === 'concurrency' ||
        mapped.category === 'conflict' ||
        mapped.category === 'stay_conflict'
      ) {
        await refreshLoadedViewsSafe(pre.epoch, pre.propertyId, pre.userId);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while refreshing agreements.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
      }

      emit({
        ...state,
        mutation: {
          ...state.mutation,
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: mapped.message,
          lastOutcome: mapped.isAmbiguousNetwork ? 'ambiguous' : 'failed',
        },
      });

      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: mapped.isAmbiguousNetwork ? 'ambiguous' : 'failed',
      };
    } finally {
      if (activeMutationToken === ownedMutationToken) {
        activeMutationToken = null;
      }
    }
  }

  async function createAgreement(
    input: CreateAgreementInput
  ): Promise<AgreementActionResult<CreateAgreementMutationResult>> {
    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    if (!isValidUuid(input.stayId)) {
      return {
        ok: false,
        error: 'A valid stay record is required.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'create_agreement'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let stayCtx: AgreementStayValidationContext | null = null;
    let existingStayAgreements: ReturnType<typeof mapRentAgreementRecord>[] =
      [];

    try {
      const [stayRes, stayAgreementsRes] = await Promise.all([
        resolvedPre.client.getStayById(pre.propertyId, input.stayId.trim()),
        resolvedPre.client.listAgreementsForStay(
          pre.propertyId,
          input.stayId.trim()
        ),
      ]);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while checking stay eligibility.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (stayRes.error) {
        throw stayRes.error;
      }
      if (stayAgreementsRes.error) {
        throw stayAgreementsRes.error;
      }

      if (stayRes.data && stayRes.data.property_id === pre.propertyId) {
        stayCtx = toValidationContext(stayRes.data);
      }
      existingStayAgreements = (stayAgreementsRes.data ?? [])
        .filter((r) => r.property_id === pre.propertyId)
        .map(mapRentAgreementRecord);
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'create_agreement');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateCreateAgreementInput(input, {
      stay: stayCtx,
      existingStayAgreements,
    });

    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runAgreementMutation<CreateAgreementMutationResult>({
      mutationKey: `create-agreement:${validated.stayId}`,
      operation: 'create_agreement',
      execute: async ({ propertyId, client }) => {
        const { data: agreementId, error } = await client.createRentAgreement({
          propertyId,
          stayId: validated.stayId,
          billingCycle: validated.billingCycle,
          startDate: validated.startDate,
          rentAmountPaise: validated.rentAmountPaise,
          dueDay: validated.dueDay,
          endDate: validated.endDate,
          agreementNumber: validated.agreementNumber,
          activate: validated.activate,
          notes: validated.notes,
          termNotes: validated.termNotes,
        });

        if (error) {
          throw error;
        }

        if (!agreementId || !isValidUuid(agreementId)) {
          return {
            ok: false,
            error:
              'Rent agreement creation did not return a valid agreement identifier.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        let generatedPeriodCount: number | null = null;
        let periodGenerationWarning: string | null = null;

        if (validated.activate && validated.generatePeriodsThroughDate) {
          try {
            const genRes = await client.generateRentBillingPeriods(
              agreementId,
              validated.generatePeriodsThroughDate
            );
            if (genRes.error) {
              const mappedGen = classifyAndMapAgreementError(
                genRes.error,
                'generate_periods'
              );
              periodGenerationWarning = mappedGen.message;
            } else if (typeof genRes.data === 'number') {
              generatedPeriodCount = genRes.data;
            }
          } catch (genError) {
            const mappedGen = classifyAndMapAgreementError(
              genError,
              'generate_periods'
            );
            periodGenerationWarning = mappedGen.message;
          }
        }

        const bundle = await fetchAgreementBundleById(
          client,
          propertyId,
          agreementId
        );
        if (!bundle) {
          return {
            ok: false,
            error:
              'Agreement was created, but its saved details could not be confirmed immediately. Refresh to view.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return {
          ok: true,
          data: {
            bundle,
            generatedPeriodCount,
            periodGenerationWarning,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          if (!stayCtx) {
            return {
              ok: false,
              error:
                'Connection was lost before confirmation. Refresh agreements before retrying.',
              category: 'network',
              outcome: 'ambiguous',
            };
          }

          const tenantBundles = await fetchTenantAgreementBundles(
            client,
            propertyId,
            stayCtx.tenantId
          );

          const matched = findAmbiguouslyCreatedAgreement({
            bundles: tenantBundles,
            propertyId,
            stayId: validated.stayId,
            billingCycle: validated.billingCycle,
            startDate: validated.startDate,
            endDate: validated.endDate,
            dueDay: validated.dueDay,
            agreementNumber: validated.agreementNumber,
            expectedStatus: validated.activate ? 'active' : 'draft',
            initialRentAmountPaise: validated.rentAmountPaise,
          });

          if (matched) {
            return {
              ok: true,
              data: {
                bundle: matched,
                generatedPeriodCount: null,
                periodGenerationWarning:
                  validated.activate && validated.generatePeriodsThroughDate
                    ? 'Agreement creation was confirmed after connection recovery; please review and generate billing periods if needed.'
                    : null,
              },
              reconciled: true,
            };
          }

          return {
            ok: false,
            error:
              'Connection was lost while creating the rent agreement. Agreement records have been refreshed — please inspect before submitting again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost and agreement creation could not be verified. Please refresh before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function updateDraftAgreement(
    input: UpdateDraftAgreementInput
  ): Promise<AgreementActionResult<AgreementBundle>> {
    if (!isValidUuid(input.agreementId)) {
      return {
        ok: false,
        error: 'Agreement identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'update_draft_agreement'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let currentBundle: AgreementBundle | null = null;
    let stayCtx: AgreementStayValidationContext | null = null;

    try {
      currentBundle = await fetchAgreementBundleById(
        resolvedPre.client,
        pre.propertyId,
        input.agreementId.trim()
      );
      if (currentBundle) {
        const stayRes = await resolvedPre.client.getStayById(
          pre.propertyId,
          currentBundle.agreement.stayId
        );
        if (stayRes.error) {
          throw stayRes.error;
        }
        if (stayRes.data && stayRes.data.property_id === pre.propertyId) {
          stayCtx = toValidationContext(stayRes.data);
        }
      }
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying draft agreement.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
    } catch (error) {
      const mapped = classifyAndMapAgreementError(
        error,
        'update_draft_agreement'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateUpdateDraftAgreementInput(
      input,
      currentBundle?.agreement ?? null,
      currentBundle?.terms ?? [],
      stayCtx
    );

    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runAgreementMutation<AgreementBundle>({
      mutationKey: `update-draft:${validated.agreementId}`,
      operation: 'update_draft_agreement',
      execute: async ({ propertyId, client }) => {
        const { data, error } = await client.updateDraftAgreement(
          propertyId,
          validated.agreementId,
          {
            agreement_number: validated.agreementNumber,
            billing_cycle: validated.billingCycle,
            start_date: validated.startDate,
            end_date: validated.endDate,
            due_day: validated.dueDay,
            notes: validated.notes,
          }
        );

        if (error) {
          throw error;
        }

        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Updated draft agreement did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        const refreshed = await fetchAgreementBundleById(
          client,
          propertyId,
          validated.agreementId
        );
        if (!refreshed) {
          return {
            ok: false,
            error: 'Draft agreement could not be loaded after saving.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return { ok: true, data: refreshed };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const checked = await fetchAgreementBundleById(
            client,
            propertyId,
            validated.agreementId
          );
          if (
            checked &&
            checked.agreement.status === 'draft' &&
            checked.agreement.billingCycle === validated.billingCycle &&
            checked.agreement.startDate === validated.startDate &&
            checked.agreement.endDate === validated.endDate &&
            checked.agreement.dueDay === validated.dueDay &&
            checked.agreement.notes === validated.notes &&
            (validated.agreementNumber === null ||
              checked.agreement.agreementNumber === validated.agreementNumber)
          ) {
            return { ok: true, data: checked, reconciled: true };
          }
          return {
            ok: false,
            error:
              'Connection dropped while saving draft changes. Agreement details have been refreshed — please check before saving again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection dropped while saving draft changes. Please refresh and verify.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function activateDraftAgreement(
    agreementId: string
  ): Promise<AgreementActionResult<AgreementBundle>> {
    if (!isValidUuid(agreementId)) {
      return {
        ok: false,
        error: 'Agreement identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'activate_agreement'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let currentBundle: AgreementBundle | null = null;
    let stayCtx: AgreementStayValidationContext | null = null;

    try {
      currentBundle = await fetchAgreementBundleById(
        resolvedPre.client,
        pre.propertyId,
        agreementId.trim()
      );
      if (currentBundle) {
        const stayRes = await resolvedPre.client.getStayById(
          pre.propertyId,
          currentBundle.agreement.stayId
        );
        if (stayRes.error) {
          throw stayRes.error;
        }
        if (stayRes.data && stayRes.data.property_id === pre.propertyId) {
          stayCtx = toValidationContext(stayRes.data);
        }
      }
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying draft agreement.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'activate_agreement');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateActivateDraftPreconditions(
      currentBundle,
      stayCtx
    );
    if (!validation.ok) {
      return {
        ok: false,
        error: validation.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const trimmedId = agreementId.trim();

    return runAgreementMutation<AgreementBundle>({
      mutationKey: `activate:${trimmedId}`,
      operation: 'activate_agreement',
      execute: async ({ propertyId, client }) => {
        const { data, error } = await client.transitionAgreementStatus(
          propertyId,
          trimmedId,
          'draft',
          { status: 'active' }
        );

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Activated agreement did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        const refreshed = await fetchAgreementBundleById(
          client,
          propertyId,
          trimmedId
        );
        if (!refreshed) {
          return {
            ok: false,
            error: 'Agreement could not be loaded after activation.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return { ok: true, data: refreshed };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const checked = await fetchAgreementBundleById(
            client,
            propertyId,
            trimmedId
          );
          if (checked && checked.agreement.status === 'active') {
            return { ok: true, data: checked, reconciled: true };
          }
          return {
            ok: false,
            error:
              'Connection was lost during activation. Agreement records have been refreshed — please check before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost during activation and status could not be verified.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function cancelDraftAgreement(
    agreementId: string
  ): Promise<AgreementActionResult<AgreementBundle>> {
    if (!isValidUuid(agreementId)) {
      return {
        ok: false,
        error: 'Agreement identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'cancel_agreement'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let currentBundle: AgreementBundle | null = null;
    try {
      currentBundle = await fetchAgreementBundleById(
        resolvedPre.client,
        pre.propertyId,
        agreementId.trim()
      );
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying draft agreement.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'cancel_agreement');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateCancelDraftPreconditions(
      currentBundle?.agreement ?? null
    );
    if (!validation.ok) {
      return {
        ok: false,
        error: validation.error,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const trimmedId = agreementId.trim();

    return runAgreementMutation<AgreementBundle>({
      mutationKey: `cancel:${trimmedId}`,
      operation: 'cancel_agreement',
      execute: async ({ propertyId, client }) => {
        const { data, error } = await client.transitionAgreementStatus(
          propertyId,
          trimmedId,
          'draft',
          { status: 'cancelled' }
        );

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Cancelled agreement did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        const refreshed = await fetchAgreementBundleById(
          client,
          propertyId,
          trimmedId
        );
        if (!refreshed) {
          return {
            ok: false,
            error: 'Agreement could not be loaded after cancellation.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return { ok: true, data: refreshed };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const checked = await fetchAgreementBundleById(
            client,
            propertyId,
            trimmedId
          );
          if (checked && checked.agreement.status === 'cancelled') {
            return { ok: true, data: checked, reconciled: true };
          }
          return {
            ok: false,
            error:
              'Connection was lost while cancelling the draft agreement. Records have been refreshed — please check before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost while cancelling the draft agreement. Please refresh and verify.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function endAgreement(
    input: EndAgreementInput
  ): Promise<AgreementActionResult<EndAgreementMutationResult>> {
    if (!isValidUuid(input.agreementId)) {
      return {
        ok: false,
        error: 'Agreement identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'end_agreement'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let currentBundle: AgreementBundle | null = null;
    let stayCtx: AgreementStayValidationContext | null = null;

    try {
      currentBundle = await fetchAgreementBundleById(
        resolvedPre.client,
        pre.propertyId,
        input.agreementId.trim()
      );
      if (currentBundle) {
        const stayRes = await resolvedPre.client.getStayById(
          pre.propertyId,
          currentBundle.agreement.stayId
        );
        if (stayRes.error) {
          throw stayRes.error;
        }
        if (stayRes.data && stayRes.data.property_id === pre.propertyId) {
          stayCtx = toValidationContext(stayRes.data);
        }
      }
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying active agreement.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'end_agreement');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateEndAgreementInput(
      input,
      currentBundle?.agreement ?? null,
      stayCtx
    );
    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runAgreementMutation<EndAgreementMutationResult>({
      mutationKey: `end:${validated.agreementId}`,
      operation: 'end_agreement',
      execute: async ({ propertyId, client }) => {
        const { data, error } = await client.transitionAgreementStatus(
          propertyId,
          validated.agreementId,
          'active',
          {
            status: 'ended',
            end_date: validated.endDate,
          }
        );

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Ended agreement did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        let generatedPeriodCount: number | null = null;
        let periodGenerationWarning: string | null = null;

        if (validated.generatePeriodsThroughDate) {
          try {
            const genRes = await client.generateRentBillingPeriods(
              validated.agreementId,
              validated.generatePeriodsThroughDate
            );
            if (genRes.error) {
              const mappedGen = classifyAndMapAgreementError(
                genRes.error,
                'generate_periods'
              );
              periodGenerationWarning = mappedGen.message;
            } else if (typeof genRes.data === 'number') {
              generatedPeriodCount = genRes.data;
            }
          } catch (genError) {
            const mappedGen = classifyAndMapAgreementError(
              genError,
              'generate_periods'
            );
            periodGenerationWarning = mappedGen.message;
          }
        }

        const refreshed = await fetchAgreementBundleById(
          client,
          propertyId,
          validated.agreementId
        );
        if (!refreshed) {
          return {
            ok: false,
            error: 'Agreement could not be loaded after ending.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return {
          ok: true,
          data: {
            bundle: refreshed,
            generatedPeriodCount,
            periodGenerationWarning,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const checked = await fetchAgreementBundleById(
            client,
            propertyId,
            validated.agreementId
          );
          if (
            checked &&
            checked.agreement.status === 'ended' &&
            checked.agreement.endDate === validated.endDate
          ) {
            return {
              ok: true,
              data: {
                bundle: checked,
                generatedPeriodCount: null,
                periodGenerationWarning: validated.generatePeriodsThroughDate
                  ? 'Agreement ending was confirmed after connection recovery; please review and regenerate billing periods if needed.'
                  : null,
              },
              reconciled: true,
            };
          }
          return {
            ok: false,
            error:
              'Connection was lost while ending the agreement. Records have been refreshed — please inspect before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost while ending the agreement. Please refresh and verify.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function addAgreementTerm(
    input: AddAgreementTermInput
  ): Promise<AgreementActionResult<AgreementBundle>> {
    if (!isValidUuid(input.agreementId)) {
      return {
        ok: false,
        error: 'Agreement identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'add_term'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let currentBundle: AgreementBundle | null = null;
    try {
      currentBundle = await fetchAgreementBundleById(
        resolvedPre.client,
        pre.propertyId,
        input.agreementId.trim()
      );
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while loading agreement terms.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'add_term');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateAddAgreementTermInput(
      input,
      currentBundle?.agreement ?? null,
      currentBundle?.terms ?? []
    );
    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runAgreementMutation<AgreementBundle>({
      mutationKey: `add-term:${validated.agreementId}`,
      operation: 'add_term',
      execute: async ({ propertyId, userId, client }) => {
        const { data, error } = await client.insertAgreementTerm({
          propertyId,
          agreementId: validated.agreementId,
          effectiveFrom: validated.effectiveFrom,
          rentAmountPaise: validated.rentAmountPaise,
          notes: validated.notes,
          createdBy: userId,
        });

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Added rent term did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        const refreshed = await fetchAgreementBundleById(
          client,
          propertyId,
          validated.agreementId
        );
        if (!refreshed) {
          return {
            ok: false,
            error: 'Agreement could not be loaded after adding the rent term.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return { ok: true, data: refreshed };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const checked = await fetchAgreementBundleById(
            client,
            propertyId,
            validated.agreementId
          );
          if (
            checked &&
            checked.terms.some(
              (t) =>
                t.effectiveFrom === validated.effectiveFrom &&
                t.rentAmountPaise === validated.rentAmountPaise
            )
          ) {
            return { ok: true, data: checked, reconciled: true };
          }
          return {
            ok: false,
            error:
              'Connection was lost while adding the rent term. Records have been refreshed — please verify before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost while adding the rent term. Please refresh and check.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function updateDraftTerm(
    input: UpdateDraftTermInput
  ): Promise<AgreementActionResult<AgreementBundle>> {
    if (!isValidUuid(input.agreementId) || !isValidUuid(input.termId)) {
      return {
        ok: false,
        error: 'Agreement or rent term identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'update_draft_term'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let currentBundle: AgreementBundle | null = null;
    try {
      currentBundle = await fetchAgreementBundleById(
        resolvedPre.client,
        pre.propertyId,
        input.agreementId.trim()
      );
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while loading draft rent terms.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'update_draft_term');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateUpdateDraftTermInput(
      input,
      currentBundle?.agreement ?? null,
      currentBundle?.terms ?? []
    );
    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runAgreementMutation<AgreementBundle>({
      mutationKey: `update-draft-term:${validated.termId}`,
      operation: 'update_draft_term',
      execute: async ({ propertyId, client }) => {
        const { data, error } = await client.updateDraftAgreementTerm(
          propertyId,
          validated.agreementId,
          validated.termId,
          {
            effective_from: validated.effectiveFrom,
            rent_amount_paise: validated.rentAmountPaise,
            notes: validated.notes,
          }
        );

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Updated rent term did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        const refreshed = await fetchAgreementBundleById(
          client,
          propertyId,
          validated.agreementId
        );
        if (!refreshed) {
          return {
            ok: false,
            error: 'Agreement could not be loaded after updating the draft term.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return { ok: true, data: refreshed };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const checked = await fetchAgreementBundleById(
            client,
            propertyId,
            validated.agreementId
          );
          if (
            checked &&
            checked.agreement.status === 'draft' &&
            checked.terms.some(
              (t) =>
                t.id === validated.termId &&
                t.effectiveFrom === validated.effectiveFrom &&
                t.rentAmountPaise === validated.rentAmountPaise &&
                t.notes === validated.notes
            )
          ) {
            return { ok: true, data: checked, reconciled: true };
          }
          return {
            ok: false,
            error:
              'Connection was lost while saving the draft term. Records have been refreshed — please verify before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost while saving the draft term. Please refresh and check.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function generateBillingPeriods(
    input: GenerateBillingPeriodsInput
  ): Promise<AgreementActionResult<GeneratePeriodsMutationResult>> {
    if (!isValidUuid(input.agreementId)) {
      return {
        ok: false,
        error: 'Agreement identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkOwnerMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolvedPre = options.resolveClient();
    if (!resolvedPre.ok) {
      const mapped = classifyAndMapAgreementError(
        resolvedPre.error ?? new Error(resolvedPre.message),
        'generate_periods'
      );
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    let currentBundle: AgreementBundle | null = null;
    try {
      currentBundle = await fetchAgreementBundleById(
        resolvedPre.client,
        pre.propertyId,
        input.agreementId.trim()
      );
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while verifying agreement status.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
    } catch (error) {
      const mapped = classifyAndMapAgreementError(error, 'generate_periods');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }

    const validation = validateGenerateBillingPeriodsInput(
      input,
      currentBundle?.agreement ?? null
    );
    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runAgreementMutation<GeneratePeriodsMutationResult>({
      mutationKey: `generate-periods:${validated.agreementId}`,
      operation: 'generate_periods',
      execute: async ({ propertyId, client }) => {
        const { data: generatedCount, error } =
          await client.generateRentBillingPeriods(
            validated.agreementId,
            validated.throughDateExclusive
          );

        if (error) {
          throw error;
        }

        if (typeof generatedCount !== 'number' || generatedCount < 0) {
          return {
            ok: false,
            error:
              'Billing period generation did not return an authoritative period count.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        const refreshed = await fetchAgreementBundleById(
          client,
          propertyId,
          validated.agreementId
        );
        if (!refreshed) {
          return {
            ok: false,
            error:
              'Billing periods were generated, but the agreement could not be refreshed immediately.',
            category: 'not_found',
            outcome: 'failed',
          };
        }

        return {
          ok: true,
          data: {
            bundle: refreshed,
            generatedCount,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const [previewRes, refreshed] = await Promise.all([
            client.previewAgreementRentSchedule(
              validated.agreementId,
              validated.throughDateExclusive
            ),
            fetchAgreementBundleById(
              client,
              propertyId,
              validated.agreementId
            ),
          ]);

          if (previewRes.error || !refreshed) {
            return {
              ok: false,
              error:
                'Connection was lost during billing period generation and saved periods could not be verified. Please refresh before running generation again.',
              category: 'network',
              outcome: 'ambiguous',
            };
          }

          const previewRows = (previewRes.data ?? []).map(mapSchedulePreviewRow);
          if (
            verifyGeneratedPeriodsMatchPreview(
              previewRows,
              refreshed.billingPeriods
            )
          ) {
            return {
              ok: true,
              data: {
                bundle: refreshed,
                generatedCount: refreshed.billingSummary.calculatedPeriodCount,
              },
              reconciled: true,
            };
          }

          return {
            ok: false,
            error:
              'Connection dropped while generating billing periods. Saved billing periods have been refreshed — please inspect the schedule before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost during billing period generation. Please refresh and inspect saved periods before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  function clearActionError(): void {
    if (disposed || state.mutation.actionError === null) {
      return;
    }
    emit({
      ...state,
      mutation: {
        ...state.mutation,
        actionError: null,
      },
    });
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    accessEpoch += 1;
    nextTenantLoadToken += 1;
    nextHubLoadToken += 1;
    activeUserId = null;
    activePropertyId = null;
    activeRole = null;
    activePropertyStatus = null;
    activeMutationToken = null;
    listeners.clear();
  }

  // Expose helper usage cleanly for consumers needing default IST bounds.
  void (options.getTodayIst ?? getTodayIndianIsoDate);

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncAccess,
    loadTenantAgreements,
    refreshTenantAgreements,
    clearTenantAgreements,
    loadPropertyHub,
    refreshPropertyHub,
    refreshLoadedAgreementViews,
    previewDatabaseSchedule,
    previewLocalSchedule,
    createAgreement,
    updateDraftAgreement,
    activateDraftAgreement,
    cancelDraftAgreement,
    endAgreement,
    addAgreementTerm,
    updateDraftTerm,
    generateBillingPeriods,
    clearActionError,
    dispose,
  };
}
