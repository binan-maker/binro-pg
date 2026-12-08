import { classifyAndMapSettingsError } from './errors';
import { fetchOwnProfile, updateOwnProfileFullName } from './repository';
import type {
  OwnerProfileSnapshot,
  ProfileSaveOutcome,
  SettingsAdapterResolverResult,
  UserProfileRecord,
} from './types';
import { validateOwnerProfileFullName } from './validation';

export interface OwnerProfileControllerOptions {
  resolveAdapter: () => SettingsAdapterResolverResult;
  onProfileUpdated?: (profile: UserProfileRecord) => Promise<void> | void;
  nowIso?: () => string;
}

export interface OwnerProfileController {
  getSnapshot(): OwnerProfileSnapshot;
  subscribe(listener: (snapshot: OwnerProfileSnapshot) => void): () => void;
  setUser(userId: string | null): void;
  refreshProfile(): Promise<{ ok: boolean; profile: UserProfileRecord | null }>;
  saveFullName(rawFullName: string): Promise<ProfileSaveOutcome>;
  clearFeedback(): void;
  dispose(): void;
}

function createEmptyProfileSnapshot(
  userId: string | null = null
): OwnerProfileSnapshot {
  return {
    userId,
    loadStatus: 'idle',
    profile: null,
    loadError: null,
    loadErrorCategory: null,
    isSaving: false,
    feedback: null,
    lastLoadedAt: null,
  };
}

/**
 * Pure controller for loading and updating the authenticated user's own
 * `public.profiles.full_name`. Protects against duplicate submissions,
 * optimistic false success, and stale async responses after sign-out or
 * account switching.
 */
export function createOwnerProfileController(
  options: OwnerProfileControllerOptions
): OwnerProfileController {
  const nowIso = options.nowIso ?? (() => new Date().toISOString());
  const listeners = new Set<(snapshot: OwnerProfileSnapshot) => void>();

  let state: OwnerProfileSnapshot = createEmptyProfileSnapshot();
  let userEpoch = 0;
  let loadGeneration = 0;
  let saveInFlight = false;
  let disposed = false;

  function emit(next: OwnerProfileSnapshot): void {
    if (disposed) {
      return;
    }
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
  }

  function isUserCurrent(expectedEpoch: number, expectedUserId: string): boolean {
    return (
      !disposed &&
      userEpoch === expectedEpoch &&
      state.userId === expectedUserId
    );
  }

  async function refreshProfile(): Promise<{
    ok: boolean;
    profile: UserProfileRecord | null;
  }> {
    if (disposed || !state.userId) {
      return { ok: false, profile: null };
    }

    const targetUserId = state.userId;
    const startEpoch = userEpoch;
    loadGeneration += 1;
    const startGeneration = loadGeneration;

    const resolved = options.resolveAdapter();
    if (!resolved.ok) {
      const mapped = classifyAndMapSettingsError(
        resolved.error ?? new Error(resolved.message),
        { isMutation: false }
      );
      if (
        isUserCurrent(startEpoch, targetUserId) &&
        loadGeneration === startGeneration
      ) {
        emit({
          ...state,
          loadStatus: 'error',
          loadError: mapped.message,
          loadErrorCategory: mapped.category,
        });
      }
      return { ok: false, profile: null };
    }

    emit({
      ...state,
      loadStatus: 'loading',
      loadError: null,
      loadErrorCategory: null,
    });

    try {
      const profile = await fetchOwnProfile(resolved.adapter, targetUserId);
      if (
        !isUserCurrent(startEpoch, targetUserId) ||
        loadGeneration !== startGeneration
      ) {
        return { ok: false, profile: null };
      }

      emit({
        ...state,
        loadStatus: 'loaded',
        profile,
        loadError: null,
        loadErrorCategory: null,
        lastLoadedAt: nowIso(),
      });
      return { ok: true, profile };
    } catch (error) {
      if (
        !isUserCurrent(startEpoch, targetUserId) ||
        loadGeneration !== startGeneration
      ) {
        return { ok: false, profile: null };
      }

      const mapped = classifyAndMapSettingsError(error, { isMutation: false });
      emit({
        ...state,
        loadStatus: 'error',
        loadError: mapped.message,
        loadErrorCategory: mapped.category,
      });
      return { ok: false, profile: null };
    }
  }

  function setUser(userId: string | null): void {
    if (disposed) {
      return;
    }
    const normalized = userId?.trim() || null;
    if (state.userId === normalized) {
      return;
    }

    userEpoch += 1;
    loadGeneration += 1;
    saveInFlight = false;
    emit(createEmptyProfileSnapshot(normalized));

    if (normalized) {
      void refreshProfile();
    }
  }

  async function saveFullName(rawFullName: string): Promise<ProfileSaveOutcome> {
    if (disposed || !state.userId) {
      return {
        ok: false,
        error: 'You must be signed in to update your profile.',
        category: 'auth',
        isAmbiguous: false,
      };
    }

    if (saveInFlight || state.isSaving) {
      return {
        ok: false,
        error: 'Profile save is already in progress. Please wait.',
        category: 'validation',
        isAmbiguous: false,
      };
    }

    const validation = validateOwnerProfileFullName(rawFullName);
    if (!validation.isValid) {
      emit({
        ...state,
        feedback: {
          tone: 'error',
          message: validation.error,
          isAmbiguous: false,
        },
      });
      return {
        ok: false,
        error: validation.error,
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
    const startEpoch = userEpoch;
    saveInFlight = true;
    emit({
      ...state,
      isSaving: true,
      feedback: null,
    });

    try {
      const updated = await updateOwnProfileFullName(
        resolved.adapter,
        targetUserId,
        validation.fullName
      );

      if (!isUserCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Account session changed while saving your profile.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      const message = 'Profile name updated successfully.';
      emit({
        ...state,
        loadStatus: 'loaded',
        profile: updated,
        loadError: null,
        loadErrorCategory: null,
        isSaving: false,
        feedback: {
          tone: 'success',
          message,
          isAmbiguous: false,
        },
        lastLoadedAt: nowIso(),
      });

      if (options.onProfileUpdated) {
        try {
          await options.onProfileUpdated(updated);
        } catch {
          // Confirmed profile save remains authoritative; downstream sync error is non-fatal.
        }
      }

      return { ok: true, profile: updated, message };
    } catch (error) {
      if (!isUserCurrent(startEpoch, targetUserId)) {
        return {
          ok: false,
          error: 'Account session changed while saving your profile.',
          category: 'auth',
          isAmbiguous: false,
        };
      }

      const mapped = classifyAndMapSettingsError(error, { isMutation: true });
      emit({
        ...state,
        isSaving: false,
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
      if (userEpoch === startEpoch) {
        saveInFlight = false;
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
    setUser,
    refreshProfile,
    saveFullName,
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
      userEpoch += 1;
      loadGeneration += 1;
      saveInFlight = false;
      listeners.clear();
    },
  };
}
