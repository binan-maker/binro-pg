import type {
  PropertyInvalidationBus,
  PropertyInvalidationDomain,
} from '@/features/access/property-invalidation';

import { classifyAndMapStayError } from './errors';
import {
  fetchAllocatableTenants,
  fetchStayFinancialPrecheck,
  mapStayRecord,
} from './repository';
import type {
  AllocatableTenantOption,
  AllocateTenantInput,
  AvailableBedOption,
  StayActionResult,
  StayActiveTenantDbRow,
  StayClientResolverResult,
  StayDbClientLike,
  StayFinancialPrecheck,
  StayMutationOutcome,
  StayRecord,
  StaySnapshot,
  TransferTenantInput,
  UpdateActiveStayNotesInput,
  VacateStayInput,
} from './types';
import {
  isValidUuid,
  validateActiveStayNotesInput,
  validateAllocationInput,
  validateCheckoutInput,
  validateTransferInput,
} from './validation';

export interface StayAccessSyncInput {
  userId: string | null;
  activePropertyId: string | null;
  activeRole: 'owner' | 'warden' | null;
  propertyStatus: 'active' | 'archived' | null;
  isAccessResolving: boolean;
}

export interface StayChangedMeta {
  reason: 'confirmed' | 'reconciled' | 'conflict_recovery';
  operation: 'allocate' | 'transfer' | 'vacate' | 'update_notes';
  mutationKey: string;
}

export interface StayControllerOptions {
  resolveClient: () => StayClientResolverResult;
  onStaysChanged?: (meta?: StayChangedMeta) => Promise<void>;
  invalidationBus?: PropertyInvalidationBus;
  getTodayIst?: () => string;
}

export interface StayController {
  getSnapshot(): StaySnapshot;
  subscribe(listener: (snapshot: StaySnapshot) => void): () => void;
  syncAccess(access: StayAccessSyncInput): void;
  loadAllocatableTenants(): Promise<StayActionResult<AllocatableTenantOption[]>>;
  loadAuthoritativeStay(stayId: string): Promise<
    StayActionResult<{
      stay: StayRecord;
      tenant: StayActiveTenantDbRow | null;
    }>
  >;
  loadTenantSummary(
    tenantId: string
  ): Promise<
    StayActionResult<{
      tenant: StayActiveTenantDbRow | null;
      stays: StayRecord[];
    }>
  >;
  loadStayFinancialPrecheck(stayId: string): Promise<StayFinancialPrecheck>;
  allocateTenant(
    input: AllocateTenantInput,
    context?: {
      tenantStatus?: 'active' | 'archived' | null;
      tenantHasActiveStay?: boolean;
      selectedBedOption?: AvailableBedOption | null;
      bedChecked?: boolean;
    }
  ): Promise<StayActionResult<StayRecord>>;
  transferTenant(
    input: TransferTenantInput,
    currentStay: StayRecord | null,
    context?: {
      selectedBedOption?: AvailableBedOption | null;
      bedChecked?: boolean;
    }
  ): Promise<StayActionResult<StayRecord>>;
  vacateStay(
    input: VacateStayInput,
    currentStay: StayRecord | null
  ): Promise<StayActionResult<StayRecord>>;
  updateActiveStayNotes(
    input: UpdateActiveStayNotesInput,
    currentStay: Pick<StayRecord, 'id' | 'status'> | null
  ): Promise<StayActionResult<StayRecord>>;
  clearActionError(): void;
  dispose(): void;
}

const INITIAL_SNAPSHOT: StaySnapshot = {
  propertyId: null,
  isMutating: false,
  isReconciling: false,
  activeMutationKey: null,
  actionError: null,
  lastOutcome: null,
};

export function createStayController(
  options: StayControllerOptions
): StayController {
  const listeners = new Set<(snapshot: StaySnapshot) => void>();

  let state: StaySnapshot = { ...INITIAL_SNAPSHOT };
  let activeUserId: string | null = null;
  let activePropertyId: string | null = null;
  let activeRole: 'owner' | 'warden' | null = null;
  let activePropertyStatus: 'active' | 'archived' | null = null;
  let accessEpoch = 0;
  let nextMutationToken = 0;
  let activeMutationToken: number | null = null;
  let disposed = false;

  function emit(next: StaySnapshot): void {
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

  async function notifyStaysChangedSafe(
    epoch: number,
    propertyId: string,
    userId: string,
    meta: StayChangedMeta
  ): Promise<void> {
    if (!isContextCurrent(epoch, propertyId, userId)) {
      return;
    }
    if (options.onStaysChanged) {
      try {
        await options.onStaysChanged(meta);
      } catch {
        // Cross-context refresh errors are surfaced by their respective contexts.
      }
    }
    if (
      options.invalidationBus &&
      isContextCurrent(epoch, propertyId, userId) &&
      (meta.reason === 'confirmed' || meta.reason === 'reconciled')
    ) {
      const domains: readonly PropertyInvalidationDomain[] =
        meta.operation === 'update_notes'
          ? ['tenants', 'stays']
          : [
              'structure',
              'tenants',
              'stays',
              'agreements',
              'payments',
              'deposits',
              'home',
            ];
      options.invalidationBus.publish({
        propertyId,
        userId,
        source: 'stays',
        domains,
        reason: meta.reason,
        mutationKey: meta.mutationKey,
      });
    }
  }

  function syncAccess(access: StayAccessSyncInput): void {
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
    activeMutationToken = null;

    emit({
      ...INITIAL_SNAPSHOT,
      propertyId: nextPropertyId,
    });
  }

  function checkReadPreconditions():
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
        client: StayDbClientLike;
      }
    | { ok: false; result: StayActionResult<never> } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Stay controller is no longer active.',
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
          error: 'You do not have permission to view stays for this property.',
          category: 'permission',
          outcome: 'failed',
        },
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapStayError(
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

  function checkMutationPreconditions():
    | {
        ok: true;
        propertyId: string;
        userId: string;
        epoch: number;
      }
    | {
        ok: false;
        result: StayActionResult<never>;
      } {
    if (disposed) {
      return {
        ok: false,
        result: {
          ok: false,
          error: 'Stay controller is no longer active.',
          category: 'unknown',
          outcome: 'failed',
        },
      };
    }

    if (
      !activeUserId ||
      !activePropertyId ||
      activePropertyStatus !== 'active' ||
      (activeRole !== 'owner' && activeRole !== 'warden')
    ) {
      return {
        ok: false,
        result: {
          ok: false,
          error:
            'Only active owners and wardens of an active property can manage tenant stays.',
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
          error: 'Another stay operation is already in progress. Please wait.',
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

  async function loadAllocatableTenants(): Promise<
    StayActionResult<AllocatableTenantOption[]>
  > {
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    try {
      const tenants = await fetchAllocatableTenants(pre.client, pre.propertyId);
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while loading residents.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
      return { ok: true, data: tenants };
    } catch (error) {
      const mapped = classifyAndMapStayError(error, 'load');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function loadAuthoritativeStay(stayId: string): Promise<
    StayActionResult<{
      stay: StayRecord;
      tenant: StayActiveTenantDbRow | null;
    }>
  > {
    if (!isValidUuid(stayId)) {
      return {
        ok: false,
        error: 'Stay identifier is invalid.',
        category: 'validation',
        outcome: 'failed',
      };
    }

    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    try {
      const stayRes = await pre.client.getStayById(pre.propertyId, stayId.trim());
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while loading stay details.',
          category: 'unknown',
          outcome: 'failed',
        };
      }
      if (stayRes.error) {
        const mapped = classifyAndMapStayError(stayRes.error, 'load');
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }
      if (!stayRes.data || stayRes.data.property_id !== pre.propertyId) {
        return {
          ok: false,
          error: 'This stay record could not be found in the active property.',
          category: 'not_found',
          outcome: 'failed',
        };
      }

      const tenantRes = await pre.client.getTenantSummary(
        pre.propertyId,
        stayRes.data.tenant_id
      );
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while loading stay details.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      return {
        ok: true,
        data: {
          stay: mapStayRecord(stayRes.data),
          tenant:
            tenantRes.data && tenantRes.data.property_id === pre.propertyId
              ? tenantRes.data
              : null,
        },
      };
    } catch (error) {
      const mapped = classifyAndMapStayError(error, 'load');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function loadTenantSummary(tenantId: string): Promise<
    StayActionResult<{
      tenant: StayActiveTenantDbRow | null;
      stays: StayRecord[];
    }>
  > {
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

    try {
      const trimmedId = tenantId.trim();
      const [tenantRes, staysRes] = await Promise.all([
        pre.client.getTenantSummary(pre.propertyId, trimmedId),
        pre.client.listStaysForTenant(pre.propertyId, trimmedId),
      ]);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while loading resident details.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (tenantRes.error) {
        const mapped = classifyAndMapStayError(tenantRes.error, 'load');
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }
      if (staysRes.error) {
        const mapped = classifyAndMapStayError(staysRes.error, 'load');
        return {
          ok: false,
          error: mapped.message,
          category: mapped.category,
          outcome: 'failed',
        };
      }

      return {
        ok: true,
        data: {
          tenant:
            tenantRes.data && tenantRes.data.property_id === pre.propertyId
              ? tenantRes.data
              : null,
          stays: (staysRes.data ?? [])
            .filter((s) => s.property_id === pre.propertyId)
            .map(mapStayRecord),
        },
      };
    } catch (error) {
      const mapped = classifyAndMapStayError(error, 'load');
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    }
  }

  async function loadStayFinancialPrecheck(
    stayId: string
  ): Promise<StayFinancialPrecheck> {
    if (!isValidUuid(stayId)) {
      return { status: 'unavailable', agreements: [], deposit: null };
    }
    const pre = checkReadPreconditions();
    if (!pre.ok) {
      return { status: 'unavailable', agreements: [], deposit: null };
    }
    return fetchStayFinancialPrecheck(
      pre.client,
      pre.propertyId,
      stayId.trim()
    );
  }

  async function runStayMutation<T>(params: {
    mutationKey: string;
    operation: 'allocate' | 'transfer' | 'vacate' | 'update_notes';
    execute: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
      client: StayDbClientLike;
    }) => Promise<StayActionResult<T>>;
    reconcileOnAmbiguousNetwork: (ctx: {
      propertyId: string;
      userId: string;
      epoch: number;
      client: StayDbClientLike;
    }) => Promise<StayActionResult<T>>;
  }): Promise<StayActionResult<T>> {
    const pre = checkMutationPreconditions();
    if (!pre.ok) {
      return pre.result;
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapStayError(
        resolved.error ?? new Error(resolved.message),
        params.operation
      );
      emit({
        ...state,
        actionError: mapped.message,
        lastOutcome: 'failed',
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
      isMutating: true,
      isReconciling: false,
      activeMutationKey: params.mutationKey,
      actionError: null,
      lastOutcome: null,
    });

    const ctx = {
      propertyId: pre.propertyId,
      userId: pre.userId,
      epoch: pre.epoch,
      client: resolved.client,
    };

    const handleFailureOrNetwork = async (
      error: unknown
    ): Promise<StayActionResult<T>> => {
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving stay changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      const mapped = classifyAndMapStayError(error, params.operation);

      if (mapped.isAmbiguousNetwork) {
        emit({
          ...state,
          isMutating: true,
          isReconciling: true,
          activeMutationKey: params.mutationKey,
        });

        const reconciled = await params.reconcileOnAmbiguousNetwork(ctx);
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while verifying stay status.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        const reconcileReason = reconciled.ok
          ? 'reconciled'
          : 'conflict_recovery';
        await notifyStaysChangedSafe(pre.epoch, pre.propertyId, pre.userId, {
          reason: reconcileReason,
          operation: params.operation,
          mutationKey: params.mutationKey,
        });
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while verifying stay status.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        const outcomeStatus: StayMutationOutcome = reconciled.ok
          ? 'reconciled'
          : reconciled.outcome;

        emit({
          ...state,
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: reconciled.ok ? null : reconciled.error,
          lastOutcome: outcomeStatus,
        });
        return reconciled;
      }

      // Refresh authoritative occupancy/tenant state on conflicts or concurrency errors.
      if (
        mapped.category === 'bed_occupied' ||
        mapped.category === 'tenant_already_active' ||
        mapped.category === 'conflict' ||
        mapped.category === 'concurrency' ||
        mapped.category === 'stale_stay' ||
        mapped.category === 'inactive_target'
      ) {
        await notifyStaysChangedSafe(pre.epoch, pre.propertyId, pre.userId, {
          reason: 'conflict_recovery',
          operation: params.operation,
          mutationKey: params.mutationKey,
        });
        if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
          return {
            ok: false,
            error: 'Active property changed while refreshing stay status.',
            category: 'unknown',
            outcome: 'failed',
          };
        }
      }

      emit({
        ...state,
        isMutating: false,
        isReconciling: false,
        activeMutationKey: null,
        actionError: mapped.message,
        lastOutcome: 'failed',
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        outcome: 'failed',
      };
    };

    try {
      const outcome = await params.execute(ctx);

      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while saving stay changes.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      if (!outcome.ok) {
        // Note: execute returns mapped error objects directly when Supabase returned `{ error }`.
        // If that error came back as a network/ambiguous failure, handleFailureOrNetwork already ran inside execute or triggers below.
        emit({
          ...state,
          isMutating: false,
          isReconciling: false,
          activeMutationKey: null,
          actionError: outcome.error,
          lastOutcome: outcome.outcome,
        });
        return outcome;
      }

      const confirmedReason = outcome.reconciled ? 'reconciled' : 'confirmed';
      await notifyStaysChangedSafe(pre.epoch, pre.propertyId, pre.userId, {
        reason: confirmedReason,
        operation: params.operation,
        mutationKey: params.mutationKey,
      });
      if (!isContextCurrent(pre.epoch, pre.propertyId, pre.userId)) {
        return {
          ok: false,
          error: 'Active property changed while refreshing stay state.',
          category: 'unknown',
          outcome: 'failed',
        };
      }

      emit({
        ...state,
        isMutating: false,
        isReconciling: false,
        activeMutationKey: null,
        actionError: null,
        lastOutcome: outcome.reconciled ? 'reconciled' : 'confirmed',
      });

      return outcome;
    } catch (error) {
      return handleFailureOrNetwork(error);
    } finally {
      if (activeMutationToken === ownedMutationToken) {
        activeMutationToken = null;
      }
    }
  }

  async function allocateTenant(
    input: AllocateTenantInput,
    context?: {
      tenantStatus?: 'active' | 'archived' | null;
      tenantHasActiveStay?: boolean;
      selectedBedOption?: AvailableBedOption | null;
      bedChecked?: boolean;
    }
  ): Promise<StayActionResult<StayRecord>> {
    const validation = validateAllocationInput(input, {
      todayIst: options.getTodayIst?.(),
      tenantStatus: context?.tenantStatus,
      tenantHasActiveStay: context?.tenantHasActiveStay,
      selectedBedOption: context?.selectedBedOption,
      bedChecked: context?.bedChecked,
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

    return runStayMutation({
      mutationKey: `allocate:${validated.tenantId}:${validated.bedId}`,
      operation: 'allocate',
      execute: async ({ propertyId, userId, client }) => {
        const { data, error } = await client.insertStay({
          propertyId,
          tenantId: validated.tenantId,
          bedId: validated.bedId,
          checkInDate: validated.checkInDate,
          notes: validated.notes,
          createdBy: userId,
        });

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Created stay did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        return { ok: true, data: mapStayRecord(data) };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const [tenantStaysRes, activeStaysRes] = await Promise.all([
            client.listStaysForTenant(propertyId, validated.tenantId),
            client.listActiveStaysForProperty(propertyId),
          ]);

          if (tenantStaysRes.error || activeStaysRes.error) {
            return {
              ok: false,
              error:
                'Connection was lost and current occupancy could not be verified. Please refresh and check before trying again.',
              category: 'network',
              outcome: 'ambiguous',
            };
          }

          const matched = (tenantStaysRes.data ?? []).find(
            (s) =>
              s.property_id === propertyId &&
              s.tenant_id === validated.tenantId &&
              s.bed_id === validated.bedId &&
              s.status === 'active'
          );

          if (matched) {
            return {
              ok: true,
              data: mapStayRecord(matched),
              reconciled: true,
            };
          }

          const otherTenantStay = (tenantStaysRes.data ?? []).find(
            (s) => s.property_id === propertyId && s.status === 'active'
          );
          if (otherTenantStay) {
            return {
              ok: false,
              error:
                'This resident already has another active stay. Refresh to view current details.',
              category: 'tenant_already_active',
              outcome: 'failed',
            };
          }

          const bedTaken = (activeStaysRes.data ?? []).some(
            (s) =>
              s.property_id === propertyId &&
              s.bed_id === validated.bedId &&
              s.status === 'active'
          );
          if (bedTaken) {
            return {
              ok: false,
              error:
                'That bed is now occupied by another resident. Please select another vacant bed.',
              category: 'bed_occupied',
              outcome: 'failed',
            };
          }

          return {
            ok: false,
            error:
              'Allocation could not be confirmed after the connection dropped. Occupancy has been refreshed — please check before submitting again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost and current occupancy could not be verified. Please refresh and check before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function transferTenant(
    input: TransferTenantInput,
    currentStay: StayRecord | null,
    context?: {
      selectedBedOption?: AvailableBedOption | null;
      bedChecked?: boolean;
    }
  ): Promise<StayActionResult<StayRecord>> {
    const validation = validateTransferInput(input, currentStay, {
      todayIst: options.getTodayIst?.(),
      selectedBedOption: context?.selectedBedOption,
      bedChecked: context?.bedChecked,
    });

    if (!validation.isValid || !currentStay) {
      return {
        ok: false,
        error: validation.isValid
          ? 'Active stay could not be found.'
          : validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runStayMutation({
      mutationKey: `transfer:${validated.stayId}:${validated.targetBedId}`,
      operation: 'transfer',
      execute: async ({ propertyId, client }) => {
        const { data: newStayId, error } = await client.transferTenantBed({
          stayId: validated.stayId,
          targetBedId: validated.targetBedId,
          transferDate: validated.transferDate,
          notes: validated.notes,
        });

        if (error) {
          throw error;
        }

        if (!newStayId) {
          return {
            ok: false,
            error: 'Transfer RPC did not return a replacement stay identifier.',
            category: 'unknown',
            outcome: 'failed',
          };
        }

        const fetchedNew = await client.getStayById(propertyId, newStayId);
        if (fetchedNew.data && fetchedNew.data.property_id === propertyId) {
          return { ok: true, data: mapStayRecord(fetchedNew.data) };
        }

        // The RPC already returned the committed new stay ID; confirm via tenant stays if direct fetch missed.
        const tenantStays = await client.listStaysForTenant(
          propertyId,
          currentStay.tenantId
        );
        const found = (tenantStays.data ?? []).find((s) => s.id === newStayId);
        if (found) {
          return { ok: true, data: mapStayRecord(found) };
        }

        return {
          ok: true,
          data: {
            id: newStayId,
            propertyId,
            tenantId: currentStay.tenantId,
            bedId: validated.targetBedId,
            previousStayId: validated.stayId,
            checkInDate: validated.transferDate,
            checkOutDate: null,
            status: 'active',
            notes: validated.notes,
            createdBy: currentStay.createdBy,
            closedBy: null,
            createdAt: currentStay.updatedAt,
            updatedAt: currentStay.updatedAt,
          },
        };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const tenantStaysRes = await client.listStaysForTenant(
            propertyId,
            currentStay.tenantId
          );
          if (tenantStaysRes.error) {
            return {
              ok: false,
              error:
                'Connection was lost during bed transfer and the outcome could not be verified. Please refresh before trying again.',
              category: 'network',
              outcome: 'ambiguous',
            };
          }

          const stays = tenantStaysRes.data ?? [];
          const oldStay = stays.find((s) => s.id === validated.stayId);
          const linkedNewStay = stays.find(
            (s) =>
              s.property_id === propertyId &&
              s.previous_stay_id === validated.stayId &&
              s.bed_id === validated.targetBedId &&
              s.status === 'active'
          );

          if (linkedNewStay && (!oldStay || oldStay.status === 'transferred')) {
            return {
              ok: true,
              data: mapStayRecord(linkedNewStay),
              reconciled: true,
            };
          }

          return {
            ok: false,
            error:
              'Bed transfer could not be confirmed after the connection dropped. Stay records have been refreshed — please check before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost during bed transfer and the outcome could not be verified. Please refresh before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function vacateStay(
    input: VacateStayInput,
    currentStay: StayRecord | null
  ): Promise<StayActionResult<StayRecord>> {
    const validation = validateCheckoutInput(input, currentStay, {
      todayIst: options.getTodayIst?.(),
    });

    if (!validation.isValid || !currentStay) {
      return {
        ok: false,
        error: validation.isValid
          ? 'Active stay could not be found.'
          : validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runStayMutation({
      mutationKey: `vacate:${validated.stayId}`,
      operation: 'vacate',
      execute: async ({ propertyId, userId, client }) => {
        const { data, error } = await client.vacateStay({
          propertyId,
          stayId: validated.stayId,
          checkOutDate: validated.checkOutDate,
          closedBy: userId,
          ...(validated.notes !== undefined ? { notes: validated.notes } : {}),
        });

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Closed stay did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        return { ok: true, data: mapStayRecord(data) };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const stayRes = await client.getStayById(propertyId, validated.stayId);
          if (stayRes.error || !stayRes.data) {
            return {
              ok: false,
              error:
                'Connection was lost during checkout and stay status could not be verified. Please refresh before retrying.',
              category: 'network',
              outcome: 'ambiguous',
            };
          }

          if (stayRes.data.status === 'vacated') {
            return {
              ok: true,
              data: mapStayRecord(stayRes.data),
              reconciled: true,
            };
          }

          return {
            ok: false,
            error:
              'Checkout could not be confirmed after the connection dropped. Stay records have been refreshed — please check before trying again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost during checkout and stay status could not be verified. Please refresh before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  async function updateActiveStayNotes(
    input: UpdateActiveStayNotesInput,
    currentStay: Pick<StayRecord, 'id' | 'status'> | null
  ): Promise<StayActionResult<StayRecord>> {
    const validation = validateActiveStayNotesInput(input, currentStay);
    if (!validation.isValid) {
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        outcome: 'failed',
      };
    }

    const validated = validation.value;

    return runStayMutation({
      mutationKey: `notes:${validated.stayId}`,
      operation: 'update_notes',
      execute: async ({ propertyId, client }) => {
        const { data, error } = await client.updateActiveStayNotes({
          propertyId,
          stayId: validated.stayId,
          notes: validated.notes,
        });

        if (error) {
          throw error;
        }
        if (!data || data.property_id !== propertyId) {
          return {
            ok: false,
            error: 'Updated stay did not match the active property.',
            category: 'relationship',
            outcome: 'failed',
          };
        }

        return { ok: true, data: mapStayRecord(data) };
      },
      reconcileOnAmbiguousNetwork: async ({ propertyId, client }) => {
        try {
          const stayRes = await client.getStayById(propertyId, validated.stayId);
          if (stayRes.error || !stayRes.data) {
            return {
              ok: false,
              error:
                'Connection was lost while saving notes. Please refresh and verify before retrying.',
              category: 'network',
              outcome: 'ambiguous',
            };
          }

          if (
            stayRes.data.status === 'active' &&
            stayRes.data.notes === validated.notes
          ) {
            return {
              ok: true,
              data: mapStayRecord(stayRes.data),
              reconciled: true,
            };
          }

          return {
            ok: false,
            error:
              'Note update could not be confirmed after the connection dropped. Please refresh and check before saving again.',
            category: 'network',
            outcome: 'ambiguous',
          };
        } catch {
          return {
            ok: false,
            error:
              'Connection was lost while saving notes. Please refresh and verify before retrying.',
            category: 'network',
            outcome: 'ambiguous',
          };
        }
      },
    });
  }

  function clearActionError(): void {
    if (disposed || state.actionError === null) {
      return;
    }
    emit({
      ...state,
      actionError: null,
    });
  }

  function dispose(): void {
    if (disposed) {
      return;
    }
    disposed = true;
    accessEpoch += 1;
    activeUserId = null;
    activePropertyId = null;
    activeRole = null;
    activePropertyStatus = null;
    activeMutationToken = null;
    listeners.clear();
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    syncAccess,
    loadAllocatableTenants,
    loadAuthoritativeStay,
    loadTenantSummary,
    loadStayFinancialPrecheck,
    allocateTenant,
    transferTenant,
    vacateStay,
    updateActiveStayNotes,
    clearActionError,
    dispose,
  };
}
