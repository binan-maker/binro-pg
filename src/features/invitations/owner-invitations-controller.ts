import { classifyAndMapInvitationError } from './errors';
import {
  createWardenInvitationRpc,
  listPropertyWardenInvitationsRpc,
  revokeWardenInvitationRpc,
} from './repository';
import { buildWardenInvitationShareable } from './share';
import type {
  CreateInvitationActionResult,
  InvitationClientResolverResult,
  OwnerInvitationsSnapshot,
  RevokeInvitationActionResult,
  ShareableInvitationSummary,
} from './types';
import { validateCreateInvitationInput } from './validation';

export interface OwnerInvitationsControllerOptions {
  resolveClient: () => InvitationClientResolverResult;
  scheme?: string;
}

export interface OwnerInvitationsController {
  getSnapshot(): OwnerInvitationsSnapshot;
  subscribe(listener: (snapshot: OwnerInvitationsSnapshot) => void): () => void;
  setProperty(propertyId: string | null, propertyName?: string | null): void;
  refreshInvitations(): Promise<void>;
  createInvitation(input: {
    invitedPhone: string;
    expiresInHours: number | string;
    ownerPhoneE164?: string | null;
  }): Promise<CreateInvitationActionResult>;
  revokeInvitation(invitationId: string): Promise<RevokeInvitationActionResult>;
  getSessionShareable(invitationId: string): ShareableInvitationSummary | null;
  dismissRecentShareable(): void;
  clearActionError(): void;
  dispose(): void;
}

const INITIAL_SNAPSHOT: OwnerInvitationsSnapshot = {
  propertyId: null,
  loadStatus: 'idle',
  invitations: [],
  loadError: null,
  actionError: null,
  isCreating: false,
  revokingInvitationId: null,
  recentShareable: null,
};

export function createOwnerInvitationsController(
  options: OwnerInvitationsControllerOptions
): OwnerInvitationsController {
  const listeners = new Set<(snapshot: OwnerInvitationsSnapshot) => void>();
  const sessionShareables = new Map<string, ShareableInvitationSummary>();

  let state: OwnerInvitationsSnapshot = { ...INITIAL_SNAPSHOT };
  let activePropertyId: string | null = null;
  let activePropertyName = 'Your PG Property';
  let requestEpoch = 0;
  let createInFlight = false;
  let revokeInFlight = false;
  let disposed = false;

  function emit(next: OwnerInvitationsSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  async function loadInvitationsForProperty(
    propertyId: string,
    epoch: number
  ): Promise<void> {
    const resolved = options.resolveClient();
    if (!resolved.ok) {
      if (disposed || epoch !== requestEpoch || activePropertyId !== propertyId) {
        return;
      }
      const mapped = classifyAndMapInvitationError(
        resolved.error ?? new Error(resolved.message),
        'list'
      );
      emit({
        ...state,
        propertyId,
        loadStatus: 'error',
        loadError: mapped.message,
      });
      return;
    }

    try {
      const invitations = await listPropertyWardenInvitationsRpc(
        resolved.client,
        propertyId
      );
      if (disposed || epoch !== requestEpoch || activePropertyId !== propertyId) {
        return;
      }
      emit({
        ...state,
        propertyId,
        loadStatus: 'ready',
        invitations,
        loadError: null,
      });
    } catch (error) {
      if (disposed || epoch !== requestEpoch || activePropertyId !== propertyId) {
        return;
      }
      const mapped = classifyAndMapInvitationError(error, 'list');
      emit({
        ...state,
        propertyId,
        loadStatus: 'error',
        loadError: mapped.message,
      });
    }
  }

  function setProperty(
    propertyId: string | null,
    propertyName?: string | null
  ): void {
    if (disposed) {
      return;
    }

    const normalizedName = propertyName?.trim() || 'Your PG Property';
    if (activePropertyId === propertyId && activePropertyName === normalizedName) {
      return;
    }

    activePropertyId = propertyId;
    activePropertyName = normalizedName;
    requestEpoch += 1;
    sessionShareables.clear();

    if (!propertyId) {
      emit({ ...INITIAL_SNAPSHOT });
      return;
    }

    const epoch = requestEpoch;
    emit({
      ...INITIAL_SNAPSHOT,
      propertyId,
      loadStatus: 'loading',
    });

    void loadInvitationsForProperty(propertyId, epoch);
  }

  async function refreshInvitations(): Promise<void> {
    if (disposed || !activePropertyId) {
      return;
    }

    requestEpoch += 1;
    const epoch = requestEpoch;
    emit({
      ...state,
      loadStatus: 'loading',
      loadError: null,
    });

    await loadInvitationsForProperty(activePropertyId, epoch);
  }

  async function createInvitation(input: {
    invitedPhone: string;
    expiresInHours: number | string;
    ownerPhoneE164?: string | null;
  }): Promise<CreateInvitationActionResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Invitation manager is no longer active.',
        category: 'unknown',
      };
    }

    if (!activePropertyId) {
      return {
        ok: false,
        error: 'Only an active property owner can create warden invitations.',
        category: 'permission',
      };
    }

    if (createInFlight) {
      return {
        ok: false,
        error: 'Creating invitation. Please wait.',
        category: 'validation',
      };
    }

    const validation = validateCreateInvitationInput(
      input.invitedPhone,
      input.expiresInHours,
      input.ownerPhoneE164
    );
    if (!validation.isValid) {
      emit({
        ...state,
        actionError: validation.summaryError,
      });
      return {
        ok: false,
        error: validation.summaryError,
        category: 'validation',
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapInvitationError(
        resolved.error ?? new Error(resolved.message),
        'create'
      );
      emit({
        ...state,
        actionError: mapped.message,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    }

    const targetPropertyId = activePropertyId;
    const targetPropertyName = activePropertyName;
    const epoch = requestEpoch;

    createInFlight = true;
    emit({
      ...state,
      isCreating: true,
      actionError: null,
    });

    try {
      const created = await createWardenInvitationRpc(resolved.client, {
        propertyId: targetPropertyId,
        invitedPhone: validation.invitedPhoneE164,
        expiresInHours: validation.expiresInHours,
      });

      const shareable = buildWardenInvitationShareable({
        created,
        propertyName: targetPropertyName,
        scheme: options.scheme,
      });

      if (disposed || activePropertyId !== targetPropertyId || epoch !== requestEpoch) {
        return {
          ok: false,
          error: 'Property context changed while creating the invitation.',
          category: 'unknown',
        };
      }

      sessionShareables.set(created.invitationId, shareable);
      emit({
        ...state,
        isCreating: false,
        actionError: null,
        recentShareable: shareable,
      });

      await loadInvitationsForProperty(targetPropertyId, epoch);

      return {
        ok: true,
        invitation: created,
        shareable,
      };
    } catch (error) {
      if (disposed || activePropertyId !== targetPropertyId || epoch !== requestEpoch) {
        return {
          ok: false,
          error: 'Property context changed while creating the invitation.',
          category: 'unknown',
        };
      }

      const mapped = classifyAndMapInvitationError(error, 'create');
      emit({
        ...state,
        isCreating: false,
        actionError: mapped.message,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      createInFlight = false;
    }
  }

  async function revokeInvitation(
    invitationId: string
  ): Promise<RevokeInvitationActionResult> {
    if (disposed) {
      return {
        ok: false,
        error: 'Invitation manager is no longer active.',
        category: 'unknown',
      };
    }

    if (!activePropertyId) {
      return {
        ok: false,
        error: 'Only the property owner can revoke warden invitations.',
        category: 'permission',
      };
    }

    if (revokeInFlight) {
      return {
        ok: false,
        error: 'Revoking invitation. Please wait.',
        category: 'validation',
      };
    }

    const resolved = options.resolveClient();
    if (!resolved.ok) {
      const mapped = classifyAndMapInvitationError(
        resolved.error ?? new Error(resolved.message),
        'revoke'
      );
      emit({
        ...state,
        actionError: mapped.message,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    }

    const targetPropertyId = activePropertyId;
    const epoch = requestEpoch;

    revokeInFlight = true;
    emit({
      ...state,
      revokingInvitationId: invitationId,
      actionError: null,
    });

    try {
      const revoked = await revokeWardenInvitationRpc(
        resolved.client,
        invitationId
      );

      if (disposed || activePropertyId !== targetPropertyId || epoch !== requestEpoch) {
        return {
          ok: false,
          error: 'Property context changed while revoking the invitation.',
          category: 'unknown',
        };
      }

      sessionShareables.delete(invitationId);
      const nextRecentShareable =
        state.recentShareable?.invitationId === invitationId
          ? null
          : state.recentShareable;

      emit({
        ...state,
        revokingInvitationId: null,
        actionError: null,
        recentShareable: nextRecentShareable,
      });

      await loadInvitationsForProperty(targetPropertyId, epoch);

      return {
        ok: true,
        revoked,
      };
    } catch (error) {
      if (disposed || activePropertyId !== targetPropertyId || epoch !== requestEpoch) {
        return {
          ok: false,
          error: 'Property context changed while revoking the invitation.',
          category: 'unknown',
        };
      }

      const mapped = classifyAndMapInvitationError(error, 'revoke');
      emit({
        ...state,
        revokingInvitationId: null,
        actionError: mapped.message,
      });
      return {
        ok: false,
        error: mapped.message,
        category: mapped.category,
      };
    } finally {
      revokeInFlight = false;
    }
  }

  function getSessionShareable(
    invitationId: string
  ): ShareableInvitationSummary | null {
    return sessionShareables.get(invitationId) ?? null;
  }

  function dismissRecentShareable(): void {
    if (disposed || state.recentShareable === null) {
      return;
    }
    emit({
      ...state,
      recentShareable: null,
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
    requestEpoch += 1;
    activePropertyId = null;
    createInFlight = false;
    revokeInFlight = false;
    sessionShareables.clear();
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
    setProperty,
    refreshInvitations,
    createInvitation,
    revokeInvitation,
    getSessionShareable,
    dismissRecentShareable,
    clearActionError,
    dispose,
  };
}
