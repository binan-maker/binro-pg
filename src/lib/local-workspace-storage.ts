import { Platform } from 'react-native';

import type {
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockStaffMember,
  MockTenant,
  StaffInvitation,
  StaffMembership,
  StaffRoleConfig,
} from '@/types/home';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
} from '@/types/tenants';

/**
 * Device-local workspace persistence layer for BinRo PG.
 *
 * NOTE: This persists data on the user's device only (app document directory JSON
 * file on Android/iOS, `localStorage` on web). It does NOT sync with Supabase.
 * Replace this adapter once cloud tables for properties, rooms, tenants, and
 * financial ledger records are provisioned.
 */

const STORAGE_VERSION = 1;

export type PersistedWorkspaceSnapshot = {
  version: number;
  updatedAt: string;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  staff?: readonly MockStaffMember[];
  staffInvitations?: readonly StaffInvitation[];
  staffMemberships?: readonly StaffMembership[];
  customStaffRoles?: readonly StaffRoleConfig[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  financialRecords: readonly MockFinancialRecord[];
  customFloorByProperty: Readonly<Record<string, string>>;
  customAmenitiesByProperty: Readonly<Record<string, readonly string[]>>;
  selectedPropertyId: string;
};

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

function getStorageFileName(scopeKey: string): string {
  const safe = scopeKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'default';
  return `binro-workspace-${safe}-v${STORAGE_VERSION}.json`;
}

function isValidSnapshot(value: unknown): value is PersistedWorkspaceSnapshot {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    candidate.version === STORAGE_VERSION &&
    Array.isArray(candidate.properties) &&
    Array.isArray(candidate.rooms) &&
    Array.isArray(candidate.tenants) &&
    Array.isArray(candidate.financialRecords)
  );
}

export function loadWorkspaceSnapshot(scopeKey: string): PersistedWorkspaceSnapshot | null {
  const fileName = getStorageFileName(scopeKey);

  if (Platform.OS === 'web') {
    try {
      if (typeof globalThis.localStorage === 'undefined') return null;
      const raw = globalThis.localStorage.getItem(fileName);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      return isValidSnapshot(parsed) ? parsed : null;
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
    return isValidSnapshot(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveWorkspaceSnapshot(
  scopeKey: string,
  snapshot: Omit<PersistedWorkspaceSnapshot, 'version' | 'updatedAt'>
): boolean {
  const fileName = getStorageFileName(scopeKey);
  const payload: PersistedWorkspaceSnapshot = {
    version: STORAGE_VERSION,
    updatedAt: new Date().toISOString(),
    ...snapshot,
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
