import { Platform } from 'react-native';

import {
  DEMO_SCOPE_KEY,
  LEGACY_LIVE_SCOPE_KEY,
  OWNER_SCOPE_PREFIX,
  STORAGE_VERSION,
  canWriteSnapshotToScope,
  createWorkspaceWriteGuard,
  evaluateLegacyWorkspaceMigration,
  extractOwnerIdFromScopeKey,
  getWorkspaceStorageFileName,
  isOwnerScopeKey,
  isValidWorkspaceSnapshot,
  loadOrMigrateOwnerWorkspace,
  normalizeOwnerScopeId,
  resolveOwnerScopeKey,
  resolveWorkspaceScopeKey,
  sanitizeLoadedWorkspaceSnapshot,
  type LegacyCollectionUnownedCounts,
  type LegacyMigrationStatus,
  type LegacyWorkspaceMigrationEvaluation,
  type LegacyWorkspaceMigrationMetadata,
  type LoadOrMigrateOwnerWorkspaceResult,
  type PersistedWorkspaceSnapshot,
  type WorkspaceScopeToken,
  type WorkspaceSnapshotPayload,
  type WorkspaceWriteGuard,
} from '@/lib/workspace-isolation';

export {
  DEMO_SCOPE_KEY,
  LEGACY_LIVE_SCOPE_KEY,
  OWNER_SCOPE_PREFIX,
  STORAGE_VERSION,
  canWriteSnapshotToScope,
  createWorkspaceWriteGuard,
  evaluateLegacyWorkspaceMigration,
  extractOwnerIdFromScopeKey,
  getWorkspaceStorageFileName,
  isOwnerScopeKey,
  isValidWorkspaceSnapshot,
  loadOrMigrateOwnerWorkspace,
  normalizeOwnerScopeId,
  resolveOwnerScopeKey,
  resolveWorkspaceScopeKey,
  sanitizeLoadedWorkspaceSnapshot,
  type LegacyCollectionUnownedCounts,
  type LegacyMigrationStatus,
  type LegacyWorkspaceMigrationEvaluation,
  type LegacyWorkspaceMigrationMetadata,
  type LoadOrMigrateOwnerWorkspaceResult,
  type PersistedWorkspaceSnapshot,
  type WorkspaceScopeToken,
  type WorkspaceSnapshotPayload,
  type WorkspaceWriteGuard,
};

/**
 * Device-local workspace persistence layer for BinRo PG.
 *
 * NOTE: This persists data on the user's device only (app document directory JSON
 * file on Android/iOS, `localStorage` on web). Each authenticated owner uses an
 * isolated file (`binro-workspace-owner-{authenticatedUserId}-v1.json`).
 * It does NOT sync with Supabase.
 */

type ExpoFsModule = typeof import('expo-file-system');

let cachedFs: ExpoFsModule | null | undefined;
function getFileSystem(): ExpoFsModule | null {
  if (Platform.OS === 'web') return null;
  if (cachedFs !== undefined) return cachedFs;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedFs = require('expo-file-system') as ExpoFsModule;
    return cachedFs;
  } catch {
    cachedFs = null;
    return null;
  }
}

export function loadWorkspaceSnapshot(scopeKey: string): PersistedWorkspaceSnapshot | null {
  if (!scopeKey) return null;
  const fileName = getWorkspaceStorageFileName(scopeKey);

  if (Platform.OS === 'web') {
    try {
      if (typeof globalThis.localStorage === 'undefined') return null;
      const raw = globalThis.localStorage.getItem(fileName);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return sanitizeLoadedWorkspaceSnapshot(parsed, scopeKey);
    } catch {
      return null;
    }
  }

  const fs = getFileSystem();
  if (!fs) return null;

  try {
    const file = new fs.File(fs.Paths.document, fileName);
    if (!file.exists) return null;
    const raw = file.textSync();
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return sanitizeLoadedWorkspaceSnapshot(parsed, scopeKey);
  } catch {
    return null;
  }
}

export function saveWorkspaceSnapshot(
  scopeKey: string,
  snapshot: WorkspaceSnapshotPayload
): boolean {
  if (!canWriteSnapshotToScope(scopeKey, snapshot)) {
    return false;
  }

  const expectedOwnerId = extractOwnerIdFromScopeKey(scopeKey);
  const fileName = getWorkspaceStorageFileName(scopeKey);
  const payload: PersistedWorkspaceSnapshot = {
    version: STORAGE_VERSION,
    updatedAt: new Date().toISOString(),
    ...snapshot,
    ...(expectedOwnerId ? { ownerId: expectedOwnerId } : {}),
  };
  const serialized = JSON.stringify(payload);

  if (Platform.OS === 'web') {
    try {
      if (typeof globalThis.localStorage === 'undefined') return false;
      globalThis.localStorage.setItem(fileName, serialized);
      return true;
    } catch {
      return false;
    }
  }

  const fs = getFileSystem();
  if (!fs) return false;

  try {
    const file = new fs.File(fs.Paths.document, fileName);
    if (!file.exists) {
      file.create({ intermediates: true, overwrite: true });
    }
    file.writeSync(serialized);
    return true;
  } catch {
    return false;
  }
}

/**
 * Convenience wrapper loading (or safely migrating from legacy `'live'`) the authenticated
 * owner's isolated workspace using the device-local storage adapter.
 */
export function loadOwnerWorkspace(
  authenticatedOwnerId: string
): LoadOrMigrateOwnerWorkspaceResult {
  return loadOrMigrateOwnerWorkspace({
    authenticatedOwnerId,
    loadSnapshot: loadWorkspaceSnapshot,
    saveSnapshot: saveWorkspaceSnapshot,
  });
}
