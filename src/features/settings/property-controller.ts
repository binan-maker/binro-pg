import {
  getSharedPropertyInvalidationBus,
  type PropertyInvalidationBus,
} from '@/features/access/property-invalidation';

import { classifyAndMapSettingsError } from './errors';
import {
  checkPropertyArchiveEligibility,
  createAdditionalOwnedProperty,
  fetchOwnedArchivedProperties,
  fetchOwnedPropertyDetails,
  transitionOwnedPropertyStatus,
  updateOwnedPropertyDetails,
} from './repository';
import type {
  ArchiveEligibilitySnapshot,
  OwnedPropertyRecord,
  PropertyFormInput,
  PropertyManagementSnapshot,
  PropertyMutationOutcome,
  SettingsAdapterResolverResult,
} from './types';
import {
  validateAdditionalPropertyForm,
  validatePropertyEditForm,
} from './validation';

export interface PropertyManagementContextInput {
  userId: string | null;
  activePropertyId: string | null;
  canManageActiveProperty: boolean;
  canCreateProperty: boolean;
  loadCurrentProperty?: boolean;
  loadArchivedProperties?: boolean;
}

export interface PropertyManagementControllerOptions {
  resolveAdapter: () => SettingsAdapterResolverResult;
  invalidationBus?: PropertyInvalidationBus;
  refreshAccess?: (options?: {
    forceFresh?: boolean;
    preferredPropertyId?: string | null;
  }) => Promise<unknown>;
  refreshOnboarding?: () => Promise<unknown>;
  nowIso?: () => string;
}

export interface PropertyManagementController {
  getSnapshot(): PropertyManagementSnapshot;
  subscribe(
    listener: (snapshot: PropertyManagementSnapshot) => void
  ): () => void;
  setContext(context: PropertyManagementContextInput): void;
  refreshCurrentProperty(): Promise<{
    ok: boolean;
    property: OwnedPropertyRecord | null;
  }>;
  refreshArchivedProperties(): Promise<{
    ok: boolean;
    properties: OwnedPropertyRecord[];
  }>;
  loadArchiveEligibility(propertyId?: string): Promise<{
    ok: boolean;
    eligibility: ArchiveEligibilitySnapshot | null;
    error?: string;
  }>;
  updatePropertyDetails(
    propertyId: string,
    input: PropertyFormInput
  ): Promise<PropertyMutationOutcome>;
  createAdditionalProperty(
    input: PropertyFormInput
  ): Promise<PropertyMutationOutcome>;
  archiveProperty(propertyId: string): Promise<PropertyMutationOutcome>;
  reactivateProperty(propertyId: string): Promise<PropertyMutationOutcome>;
  clearCreatedProperty(): void;
  clearFeedback(): void;
  dispose(): void;
}

function createEmptySnapshot(
  userId: string | null = null,
  activePropertyId: string | null = null,
  canManageActiveProperty = false,
  canCreateProperty = false
): PropertyManagementSnapshot {
  return {
    userId,
    activePropertyId,
    canManageActiveProperty,
    canCreateProperty,
    detailLoadStatus: 'idle',
    currentProperty: null,
    detailError: null,
    archivedLoadStatus: 'idle',
    archivedProperties: [],
    archivedError: null,
    eligibilityStatus: 'idle',
    archiveEligibility: null,
    eligibilityError: null,
    isSavingDetails: false,
    isCreatingProperty: false,
    mutatingStatusPropertyId: null,
    mutatingStatusAction: null,
    createdProperty: null,
    feedback: null,
  };
}

/**
 * Pure controller coordinating owner-only property detail editing, additional
 * property creation, pre-archive safety validation, property archival, and
 * archived-property discovery/reactivation.
 *
 * Security & correctness invariants:
 * - Enforces owner role inside the controller before issuing any mutation.
 * - Never modifies `owner_user_id`, `currency_code`, `timezone`, or `property_members`.
 * - Blocks property archival when active stays, active rent agreements, or open
 *   security deposits exist (and fails closed if eligibility checks error).
 * - Never deletes any property or historical child records.
 * - Rejects stale async responses across account switch, property switch, or sign-out.
 * - Single-flight mutex prevents duplicate concurrent submissions.
 * - Publishes to the existing shared `PropertyInvalidationBus` on confirmed updates.
 */
export function createPropertyManagementController(
  options: PropertyManagementControllerOptions
): PropertyManagementController {
  const nowIso = options.nowIso ?? (() => new Date().toISOString());
  const bus = options.invalidationBus ?? getSharedPropertyInvalidationBus();
  const listeners = new Set<(snapshot: PropertyManagementSnapshot) => void>();

  let state: PropertyManagementSnapshot = createEmptySnapshot();
  let contextEpoch = 0;
  let detailGeneration = 0;
  let archivedGeneration = 0;
  let eligibilityGeneration = 0;
  let saveDetailsInFlight = false;
  let createInFlight = false;
  let statusMutationInFlight = false;
  let disposed = false;

  function emit(next: PropertyManagementSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function isContextCurrent(
    expectedEpoch: number,
    expectedUserId: string
  ): boolean {
    return (
      !disposed &&
      contextEpoch === expectedEpoch &&
      state.userId === expectedUserId
    );
  }

  async function refreshCurrentProperty(): Promise<{
    ok: boolean;
    property: OwnedPropertyRecord | null;
  }> {
    if (
      disposed ||
      !state.userId ||
      !state.activePropertyId ||
      !state.canManageActiveProperty
    ) {
      return { ok: false, property: null };
    }

    const targetUserId = state.userId;
    const targetPropertyId = state.activePropertyId;
    const startEpoch = contextEpoch;
    detailGeneration += 1;
    const startGen = detailGeneration;

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: false }
      );
      if (
        isContextCurrent(startEpoch, targetUserId) &&
        detailGeneration === startGen
      ) {
        emit({
          ...state,
          detailLoadStatus: 'error',
          detailError: mapped.message,
        });
      }
      return { ok: false, property: null };
    }

    emit({
      ...state,
      detailLoadStatus: 'loading',
      detailError: null,
    });

    try {
      const property = await fetchOwnedPropertyDetails(
        resolved.adapter,
        targetUserId,
        targetPropertyId
      );
      if (
        !isContextCurrent(startEpoch, targetUserId) ||
        detailGeneration !== startGen ||
        state.activePropertyId !== targetPropertyId
      ) {
        return { ok: false, property: null };
      }

      if (!property) {
        emit({
          ...state,
          detailLoadStatus: 'error',
          currentProperty: null,
          detailError:
            'Could not find this property under your owner account. Refresh and try again.',
        });
        return { ok: false, property: null };
      }

      emit({
        ...state,
        detailLoadStatus: 'loaded',
        currentProperty: property,
        detailError: null,
      });
      return { ok: true, property };
    } catch (error) {
      if (
        !isContextCurrent(startEpoch, targetUserId) ||
        detailGeneration !== startGen
      ) {
        return { ok: false, property: null };
      }
      const mapped = classifyAndMapSettingsError(error, { isMutation: false });
      emit({
        ...state,
        detailLoadStatus: 'error',
        detailError: mapped.message,
      });
      return { ok: false, property: null };
    }
  }

  async function refreshArchivedProperties(): Promise<{
    ok: boolean;
    properties: OwnedPropertyRecord[];
  }> {
    if (disposed || !state.userId) {
      return { ok: false, properties: [] };
    }

    const targetUserId = state.userId;
    const startEpoch = contextEpoch;
    archivedGeneration += 1;
    const startGen = archivedGeneration;

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: false }
      );
      if (
        isContextCurrent(startEpoch, targetUserId) &&
        archivedGeneration === startGen
      ) {
        emit({
          ...state,
          archivedLoadStatus: 'error',
          archivedError: mapped.message,
        });
      }
      return { ok: false, properties: [] };
    }

    emit({
      ...state,
      archivedLoadStatus: 'loading',
      archivedError: null,
    });

    try {
      const properties = await fetchOwnedArchivedProperties(
        resolved.adapter,
        targetUserId
      );
      if (
        !isContextCurrent(startEpoch, targetUserId) ||
        archivedGeneration !== startGen
      ) {
        return { ok: false, properties: [] };
      }

      emit({
        ...state,
        archivedLoadStatus: 'loaded',
        archivedProperties: properties,
        archivedError: null,
      });
      return { ok: true, properties };
    } catch (error) {
      if (
        !isContextCurrent(startEpoch, targetUserId) ||
        archivedGeneration !== startGen
      ) {
        return { ok: false, properties: [] };
      }
      const mapped = classifyAndMapSettingsError(error, { isMutation: false });
      emit({
        ...state,
        archivedLoadStatus: 'error',
        archivedError: mapped.message,
      });
      return { ok: false, properties: [] };
    }
  }

  async function loadArchiveEligibility(propertyId?: string): Promise<{
    ok: boolean;
    eligibility: ArchiveEligibilitySnapshot | null;
    error?: string;
  }> {
    const targetPropertyId = (propertyId ?? state.activePropertyId ?? '').trim();
    if (
      disposed ||
      !state.userId ||
      !targetPropertyId ||
      !state.canManageActiveProperty ||
      targetPropertyId !== state.activePropertyId
    ) {
      return {
        ok: false,
        eligibility: null,
        error: 'Only the active property owner can check archival eligibility.',
      };
    }

    const targetUserId = state.userId;
    const startEpoch = contextEpoch;
    eligibilityGeneration += 1;
    const startGen = eligibilityGeneration;

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: false }
      );
      if (
        isContextCurrent(startEpoch, targetUserId) &&
        eligibilityGeneration === startGen
      ) {
        emit({
          ...state,
          eligibilityStatus: 'error',
          archiveEligibility: null,
          eligibilityError: mapped.message,
        });
      }
      return { ok: false, eligibility: null, error: mapped.message };
    }

    emit({
      ...state,
      eligibilityStatus: 'loading',
      eligibilityError: null,
    });

    try {
      const eligibility = await checkPropertyArchiveEligibility(
        resolved.adapter,
        targetPropertyId,
        nowIso
      );
      if (
        !isContextCurrent(startEpoch, targetUserId) ||
        eligibilityGeneration !== startGen ||
        state.activePropertyId !== targetPropertyId
      ) {
        return { ok: false, eligibility: null };
      }

      emit({
        ...state,
        eligibilityStatus: 'loaded',
        archiveEligibility: eligibility,
        eligibilityError: null,
      });
      return { ok: true, eligibility };
    } catch (error) {
      if (
        !isContextCurrent(startEpoch, targetUserId) ||
        eligibilityGeneration !== startGen
      ) {
        return { ok: false, eligibility: null };
      }
      const mapped = classifyAndMapSettingsError(error, { isMutation: false });
      emit({
        ...state,
        eligibilityStatus: 'error',
        archiveEligibility: null,
        eligibilityError: mapped.message,
      });
      return { ok: false, eligibility: null, error: mapped.message };
    }
  }

  function setContext(input: PropertyManagementContextInput): void {
    if (disposed) {
      return;
    }

    const nextUserId = input.userId?.trim() || null;
    const nextPropertyId =
      nextUserId && input.activePropertyId?.trim()
        ? input.activePropertyId.trim()
        : null;
    const nextCanManage = Boolean(
      nextUserId && nextPropertyId && input.canManageActiveProperty
    );
    const nextCanCreate = Boolean(nextUserId && input.canCreateProperty);

    const contextChanged =
      state.userId !== nextUserId ||
      state.activePropertyId !== nextPropertyId ||
      state.canManageActiveProperty !== nextCanManage ||
      state.canCreateProperty !== nextCanCreate;

    if (!contextChanged) {
      return;
    }

    contextEpoch += 1;
    detailGeneration += 1;
    archivedGeneration += 1;
    eligibilityGeneration += 1;
    saveDetailsInFlight = false;
    createInFlight = false;
    statusMutationInFlight = false;

    emit(
      createEmptySnapshot(
        nextUserId,
        nextPropertyId,
        nextCanManage,
        nextCanCreate
      )
    );

    if (nextUserId) {
      if (input.loadCurrentProperty && nextPropertyId && nextCanManage) {
        void refreshCurrentProperty();
      }
      if (input.loadArchivedProperties) {
        void refreshArchivedProperties();
      }
    }
  }

  async function updatePropertyDetails(
    propertyId: string,
    input: PropertyFormInput
  ): Promise<PropertyMutationOutcome> {
    if (disposed || !state.userId) {
      return {
        ok: false,
        error: 'You must be signed in as the property owner to edit details.',
        category: 'auth',
        isAmbiguous: false,
      };
    }

    const trimmedProp = propertyId.trim();
    if (
      !state.canManageActiveProperty ||
      !trimmedProp ||
      trimmedProp !== state.activePropertyId
    ) {
      return {
        ok: false,
        error: 'Only the active property owner can edit this property.',
        category: 'permission',
        isAmbiguous: false,
      };
    }

    if (saveDetailsInFlight || state.isSavingDetails || statusMutationInFlight) {
      return {
        ok: false,
        error: 'A property update is already in progress. Please wait.',
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const validation = validatePropertyEditForm(input);
    if (!validation.isValid) {
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: validation.summaryError,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: true }
      );
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: mapped.message,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: false,
      };
    }

    const targetUserId = state.userId;
    const startEpoch = contextEpoch;
    saveDetailsInFlight = true;
    emit({
      ...state,
      isSavingDetails: true,
      feedback: null,
    });

    try {
      const updated = await updateOwnedPropertyDetails(
        resolved.adapter,
        targetUserId,
        trimmedProp,
        validation.payload
      );

      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Active property or account changed during save.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      bus.publish({
        propertyId: updated.id,
        userId: targetUserId,
        source: 'settings',
        domains: ['property', 'home'],
        reason: 'confirmed',
        mutationKey: `property_update:${updated.id}`,
      });

      if (options.refreshAccess) {
        try {
          await options.refreshAccess({
            forceFresh: true,
            preferredPropertyId: updated.id,
          });
        } catch {
          // Confirmed DB update remains authoritative.
        }
      }

      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Active property or account changed after save.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      const message = 'Property details saved successfully.';
      emit({
        ...state,
        detailLoadStatus: 'loaded',
        currentProperty: updated,
        detailError: null,
        isSavingDetails: false,
        feedback: {
          tone: 'success',
          message,
          isAmbiguous: false,
        },
      });

      return { ok: true, property: updated, changed: true, message };
    } catch (error) {
      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Active property or account changed during save.',
          category: 'auth',
          isAmbiguous: false,
        };
      }
      const mapped = classifyAndMapSettingsError(error, { isMutation: true });
      emit({
        ...state,
        isSavingDetails: false,
        feedback: {
          tone: mapped.isAmbiguous ? 'warning' : 'error',
          message: mapped.message,
          isAmbiguous: mapped.isAmbiguous,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: mapped.isAmbiguous,
      };
    } finally {
      if (contextEpoch === startEpoch) {
        saveDetailsInFlight = false;
      }
    }
  }

  async function createAdditionalProperty(
    input: PropertyFormInput
  ): Promise<PropertyMutationOutcome> {
    if (disposed || !state.userId) {
      return {
        ok: false,
        error: 'You must be signed in as an owner to add another property.',
        category: 'auth',
        isAmbiguous: false,
      };
    }

    if (!state.canCreateProperty) {
      return {
        ok: false,
        error: 'Only property owners can add additional properties.',
        category: 'permission',
        isAmbiguous: false,
      };
    }

    if (createInFlight || state.isCreatingProperty) {
      return {
        ok: false,
        error: 'Property creation is already in progress. Please wait.',
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const validation = validateAdditionalPropertyForm(input);
    if (!validation.isValid) {
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: validation.summaryError,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: true }
      );
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: mapped.message,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: false,
      };
    }

    const targetUserId = state.userId;
    const previousActivePropertyId = state.activePropertyId;
    const startEpoch = contextEpoch;
    createInFlight = true;
    emit({
      ...state,
      isCreatingProperty: true,
      createdProperty: null,
      feedback: null,
    });

    try {
      const created = await createAdditionalOwnedProperty(
        resolved.adapter,
        targetUserId,
        validation.payload
      );

      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Account session changed while creating the property.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      bus.publish({
        propertyId: created.id,
        userId: targetUserId,
        source: 'settings',
        domains: ['property', 'home'],
        reason: 'confirmed',
        mutationKey: `property_create:${created.id}`,
      });

      // Keep the owner's current active property selected unless they deliberately switch.
      if (options.refreshAccess) {
        try {
          await options.refreshAccess({
            forceFresh: true,
            preferredPropertyId: previousActivePropertyId ?? created.id,
          });
        } catch {
          // Confirmed DB insert remains authoritative.
        }
      }

      if (options.refreshOnboarding) {
        try {
          await options.refreshOnboarding();
        } catch {
          // Non-fatal metadata refresh.
        }
      }

      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Account session changed after creating the property.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      const message = `${created.name} was created. Choose whether to switch to it now or stay on your current property.`;
      emit({
        ...state,
        isCreatingProperty: false,
        createdProperty: created,
        feedback: {
          tone: 'success',
          message,
          isAmbiguous: false,
        },
      });

      return { ok: true, property: created, changed: true, message };
    } catch (error) {
      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Account session changed while creating the property.',
          category: 'auth',
          isAmbiguous: false,
        };
      }
      const mapped = classifyAndMapSettingsError(error, { isMutation: true });
      emit({
        ...state,
        isCreatingProperty: false,
        feedback: {
          tone: mapped.isAmbiguous ? 'warning' : 'error',
          message: mapped.message,
          isAmbiguous: mapped.isAmbiguous,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: mapped.isAmbiguous,
      };
    } finally {
      if (contextEpoch === startEpoch) {
        createInFlight = false;
      }
    }
  }

  async function archiveProperty(
    propertyId: string
  ): Promise<PropertyMutationOutcome> {
    if (disposed || !state.userId) {
      return {
        ok: false,
        error: 'You must be signed in as the property owner to archive.',
        category: 'auth',
        isAmbiguous: false,
      };
    }

    const trimmedProp = propertyId.trim();
    if (
      !state.canManageActiveProperty ||
      !trimmedProp ||
      trimmedProp !== state.activePropertyId
    ) {
      return {
        ok: false,
        error: 'Only the active property owner can archive this property.',
        category: 'permission',
        isAmbiguous: false,
      };
    }

    if (
      statusMutationInFlight ||
      state.mutatingStatusPropertyId !== null ||
      saveDetailsInFlight
    ) {
      return {
        ok: false,
        error: 'Another property operation is already in progress. Please wait.',
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: true }
      );
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: mapped.message,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: false,
      };
    }

    const targetUserId = state.userId;
    const startEpoch = contextEpoch;
    statusMutationInFlight = true;
    emit({
      ...state,
      mutatingStatusPropertyId: trimmedProp,
      mutatingStatusAction: 'archive',
      feedback: null,
    });

    try {
      // Mandatory fail-closed pre-archive safety check against live DB records.
      const eligibility = await checkPropertyArchiveEligibility(
        resolved.adapter,
        trimmedProp,
        nowIso
      );

      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Active property or account changed during archival check.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      if (!eligibility.canArchive) {
        const message = `Cannot archive this property yet: ${eligibility.blockingReasons.join('; ')}. No records were modified or deleted.`;
        emit({
          ...state,
          eligibilityStatus: 'loaded',
          archiveEligibility: eligibility,
          eligibilityError: null,
          mutatingStatusPropertyId: null,
          mutatingStatusAction: null,
          feedback: {
            tone: 'warning',
            message,
            isAmbiguous: false,
          },
        });
        return {
          ok: false,
          error: message,
          category: 'blocked_by_records',
          isAmbiguous: false,
          eligibility,
        };
      }

      const { property, changed } = await transitionOwnedPropertyStatus(
        resolved.adapter,
        targetUserId,
        trimmedProp,
        'active',
        'archived'
      );

      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Active property or account changed during archival.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      if (changed) {
        bus.publish({
          propertyId: property.id,
          userId: targetUserId,
          source: 'settings',
          domains: ['property', 'home'],
          reason: 'confirmed',
          mutationKey: `property_archive:${property.id}`,
        });
      }

      if (options.refreshAccess) {
        try {
          await options.refreshAccess({
            forceFresh: true,
            preferredPropertyId: null,
          });
        } catch {
          // Confirmed DB archival remains authoritative.
        }
      }

      const message = changed
        ? `${property.name} has been archived. All historical records remain preserved.`
        : `${property.name} was already archived.`;

      if (isContextCurrent(startEpoch, targetUserId)) {
        emit({
          ...state,
          currentProperty: property,
          archiveEligibility: eligibility,
          mutatingStatusPropertyId: null,
          mutatingStatusAction: null,
          feedback: {
            tone: changed ? 'success' : 'info',
            message,
            isAmbiguous: false,
          },
        });
      }

      return { ok: true, property, changed, message };
    } catch (error) {
      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Active property or account changed during archival.',
          category: 'auth',
          isAmbiguous: false,
        };
      }
      const mapped = classifyAndMapSettingsError(error, { isMutation: true });
      emit({
        ...state,
        mutatingStatusPropertyId: null,
        mutatingStatusAction: null,
        feedback: {
          tone: mapped.isAmbiguous ? 'warning' : 'error',
          message: mapped.message,
          isAmbiguous: mapped.isAmbiguous,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: mapped.isAmbiguous,
      };
    } finally {
      if (contextEpoch === startEpoch) {
        statusMutationInFlight = false;
      }
    }
  }

  async function reactivateProperty(
    propertyId: string
  ): Promise<PropertyMutationOutcome> {
    if (disposed || !state.userId) {
      return {
        ok: false,
        error: 'You must be signed in as the property owner to reactivate.',
        category: 'auth',
        isAmbiguous: false,
      };
    }

    const trimmedProp = propertyId.trim();
    if (!trimmedProp) {
      return {
        ok: false,
        error: 'Invalid property selected for reactivation.',
        category: 'validation',
        isAmbiguous: false,
      };
    }

    if (statusMutationInFlight || state.mutatingStatusPropertyId !== null) {
      return {
        ok: false,
        error: 'Another property operation is already in progress. Please wait.',
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: true }
      );
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: mapped.message,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: false,
      };
    }

    const targetUserId = state.userId;
    const previousActivePropertyId = state.activePropertyId;
    const startEpoch = contextEpoch;
    statusMutationInFlight = true;
    emit({
      ...state,
      mutatingStatusPropertyId: trimmedProp,
      mutatingStatusAction: 'reactivate',
      feedback: null,
    });

    try {
      const { property, changed } = await transitionOwnedPropertyStatus(
        resolved.adapter,
        targetUserId,
        trimmedProp,
        'archived',
        'active'
      );

      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Account session changed during property reactivation.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      if (changed) {
        bus.publish({
          propertyId: property.id,
          userId: targetUserId,
          source: 'settings',
          domains: ['property', 'home'],
          reason: 'confirmed',
          mutationKey: `property_reactivate:${property.id}`,
        });
      }

      // If no active property was selected (e.g. from /no-access), activate the restored property.
      if (options.refreshAccess) {
        try {
          await options.refreshAccess({
            forceFresh: true,
            preferredPropertyId: previousActivePropertyId ?? property.id,
          });
        } catch {
          // Confirmed DB update remains authoritative.
        }
      }

      const nextArchived = state.archivedProperties.filter(
        (item) => item.id !== property.id
      );

      const message = changed
        ? `${property.name} has been reactivated with all historical records preserved.`
        : `${property.name} was already active.`;

      if (isContextCurrent(startEpoch, targetUserId)) {
        emit({
          ...state,
          archivedProperties: nextArchived,
          mutatingStatusPropertyId: null,
          mutatingStatusAction: null,
          feedback: {
            tone: changed ? 'success' : 'info',
            message,
            isAmbiguous: false,
          },
        });
      }

      return { ok: true, property, changed, message };
    } catch (error) {
      if (!isContextCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Account session changed during property reactivation.',
          category: 'auth',
          isAmbiguous: false,
        };
      }
      const mapped = classifyAndMapSettingsError(error, { isMutation: true });
      emit({
        ...state,
        mutatingStatusPropertyId: null,
        mutatingStatusAction: null,
        feedback: {
          tone: mapped.isAmbiguous ? 'warning' : 'error',
          message: mapped.message,
          isAmbiguous: mapped.isAmbiguous,
        },
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
        isAmbiguous: mapped.isAmbiguous,
      };
    } finally {
      if (contextEpoch === startEpoch) {
        statusMutationInFlight = false;
      }
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setContext,
    refreshCurrentProperty,
    refreshArchivedProperties,
    loadArchiveEligibility,
    updatePropertyDetails,
    createAdditionalProperty,
    archiveProperty,
    reactivateProperty,
    clearCreatedProperty() {
      if (disposed || state.createdProperty === null) {
        return;
      }
      emit({ ...state, createdProperty: null });
    },
    clearFeedback() {
      if (disposed || state.feedback === null) {
        return;
      }
      emit({ ...state, feedback: null });
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      contextEpoch += 1;
      detailGeneration += 1;
      archivedGeneration += 1;
      eligibilityGeneration += 1;
      saveDetailsInFlight = false;
      createInFlight = false;
      statusMutationInFlight = false;
      listeners.clear();
    },
  };
}
