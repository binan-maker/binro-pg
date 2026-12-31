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
import type { BookingRecord } from '@/types/bookings';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
  TenancyHistoryEntry,
} from '@/types/tenants';

export const STORAGE_VERSION = 1;
export const DEMO_SCOPE_KEY = 'demo';
export const LEGACY_LIVE_SCOPE_KEY = 'live';
export const OWNER_SCOPE_PREFIX = 'owner-';

/**
 * Valid owner scope IDs are stable Supabase/auth IDs (UUIDs or alphanumeric/dash/underscore).
 * Explicitly rejects emails (`@`), phone numbers (`+`), whitespace, and path traversal characters.
 */
const VALID_OWNER_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export type LegacyWorkspaceMigrationMetadata = {
  migratedFromScope: typeof LEGACY_LIVE_SCOPE_KEY;
  migratedAt: string;
};

export type PersistedWorkspaceSnapshot = {
  version: number;
  updatedAt: string;
  ownerId?: string;
  legacyMigration?: LegacyWorkspaceMigrationMetadata;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  staff?: readonly MockStaffMember[];
  staffInvitations?: readonly StaffInvitation[];
  staffMemberships?: readonly StaffMembership[];
  customStaffRoles?: readonly StaffRoleConfig[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  tenancyHistory?: readonly TenancyHistoryEntry[];
  bookings?: readonly BookingRecord[];
  financialRecords: readonly MockFinancialRecord[];
  customFloorByProperty: Readonly<Record<string, string>>;
  customAmenitiesByProperty: Readonly<Record<string, readonly string[]>>;
  selectedPropertyId: string;
};

export type WorkspaceSnapshotPayload = Omit<
  PersistedWorkspaceSnapshot,
  'version' | 'updatedAt'
>;

export type LegacyMigrationStatus =
  | 'not_applicable'
  | 'already_has_owner_workspace'
  | 'no_legacy_workspace'
  | 'empty_legacy_workspace'
  | 'migrated'
  | 'requires_manual_resolution'
  | 'belongs_to_other_owner'
  | 'ambiguous_mixed_owners';

export type LegacyCollectionUnownedCounts = {
  properties: number;
  rooms: number;
  tenants: number;
  movedOutTenants: number;
  tenancyHistory: number;
  bookings: number;
  financialRecords: number;
  staff: number;
  staffInvitations: number;
  staffMemberships: number;
};

export type LegacyWorkspaceMigrationEvaluation = {
  eligible: boolean;
  status: LegacyMigrationStatus;
  totalRecordCount: number;
  unownedCounts: LegacyCollectionUnownedCounts;
  conflictingOwnerIds: string[];
  issues: string[];
};

export type LoadOrMigrateOwnerWorkspaceResult = {
  snapshot: PersistedWorkspaceSnapshot | null;
  migrationStatus: LegacyMigrationStatus;
  migrationIssues: string[];
  didMigrate: boolean;
};

export function normalizeOwnerScopeId(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || !VALID_OWNER_ID_REGEX.test(trimmed)) {
    return null;
  }
  return trimmed;
}

/**
 * Builds the owner-scoped storage key (`owner-{authenticatedUserId}`).
 * Never accepts emails, phone numbers, or display names.
 */
export function resolveOwnerScopeKey(authenticatedUserId?: string | null): string | null {
  const safeId = normalizeOwnerScopeId(authenticatedUserId);
  if (!safeId) return null;
  return `${OWNER_SCOPE_PREFIX}${safeId}`;
}

export function isOwnerScopeKey(scopeKey: string | null | undefined): boolean {
  return (
    typeof scopeKey === 'string' &&
    scopeKey.startsWith(OWNER_SCOPE_PREFIX) &&
    normalizeOwnerScopeId(scopeKey.slice(OWNER_SCOPE_PREFIX.length)) !== null
  );
}

export function extractOwnerIdFromScopeKey(scopeKey: string | null | undefined): string | null {
  if (!isOwnerScopeKey(scopeKey)) return null;
  return (scopeKey as string).slice(OWNER_SCOPE_PREFIX.length);
}

/**
 * Resolves the active workspace storage scope for the current app state:
 * - Demo mode -> `'demo'` (isolated from all authenticated owner workspaces)
 * - Auth still initializing -> `null` (never load or write before auth state resolves)
 * - Signed out / invalid user ID -> `null` (never fall back to shared `'live'` storage)
 * - Authenticated owner -> `'owner-{authenticatedUserId}'`
 */
export function resolveWorkspaceScopeKey(params: {
  demoMode: boolean;
  authenticatedUserId?: string | null;
  isAuthInitialized?: boolean;
}): string | null {
  if (params.demoMode) {
    return DEMO_SCOPE_KEY;
  }
  if (params.isAuthInitialized === false) {
    return null;
  }
  return resolveOwnerScopeKey(params.authenticatedUserId);
}

/**
 * Maps a scope key to its v1 storage filename:
 * - `'demo'` -> `binro-workspace-demo-v1.json`
 * - `'live'` -> `binro-workspace-live-v1.json` (legacy shared file, never deleted automatically)
 * - `'owner-{userId}'` -> `binro-workspace-owner-{userId}-v1.json`
 */
export function getWorkspaceStorageFileName(scopeKey: string): string {
  const safe = scopeKey.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 140) || 'invalid';
  return `binro-workspace-${safe}-v${STORAGE_VERSION}.json`;
}

export function isValidWorkspaceSnapshot(value: unknown): value is PersistedWorkspaceSnapshot {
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

export function sanitizeLoadedWorkspaceSnapshot(
  parsed: unknown,
  scopeKey?: string
): PersistedWorkspaceSnapshot | null {
  if (!isValidWorkspaceSnapshot(parsed)) return null;

  // Reject snapshots whose declared ownerId conflicts with the requested owner scope.
  const expectedOwnerId = extractOwnerIdFromScopeKey(scopeKey);
  if (expectedOwnerId && typeof parsed.ownerId === 'string' && parsed.ownerId.trim().length > 0) {
    if (parsed.ownerId.trim() !== expectedOwnerId) {
      return null;
    }
  }

  let sanitized = parsed;
  if (sanitized.tenancyHistory !== undefined && !Array.isArray(sanitized.tenancyHistory)) {
    const { tenancyHistory: _ignored, ...rest } = sanitized;
    void _ignored;
    sanitized = rest;
  }
  if (sanitized.bookings !== undefined && !Array.isArray(sanitized.bookings)) {
    const { bookings: _ignoredBookings, ...rest } = sanitized;
    void _ignoredBookings;
    sanitized = rest;
  }

  return sanitized;
}

/**
 * Verifies whether a write to `scopeKey` is allowed for the given snapshot payload.
 * Rejects writes whose declared `ownerId` disagrees with the target owner scope.
 */
export function canWriteSnapshotToScope(
  scopeKey: string | null | undefined,
  snapshot: Pick<WorkspaceSnapshotPayload, 'ownerId'>
): boolean {
  if (!scopeKey) return false;
  const expectedOwnerId = extractOwnerIdFromScopeKey(scopeKey);
  if (!expectedOwnerId) {
    return scopeKey === DEMO_SCOPE_KEY || scopeKey === LEGACY_LIVE_SCOPE_KEY;
  }
  const declaredOwnerId =
    typeof snapshot.ownerId === 'string' ? snapshot.ownerId.trim() : '';
  if (declaredOwnerId && declaredOwnerId !== expectedOwnerId) {
    return false;
  }
  return true;
}

function inspectOwnedCollection(
  records: readonly { ownerId?: string }[] | undefined,
  expectedOwnerId: string,
  allOwnerIds: Set<string>
): { total: number; unowned: number } {
  if (!Array.isArray(records) || records.length === 0) {
    return { total: 0, unowned: 0 };
  }
  let unowned = 0;
  for (const record of records) {
    const ownerId = normalizeOwnerScopeId(record.ownerId);
    if (!ownerId) {
      unowned += 1;
    } else {
      allOwnerIds.add(ownerId);
    }
  }
  // Expected owner check happens from allOwnerIds outside.
  void expectedOwnerId;
  return { total: records.length, unowned };
}

/**
 * Conservatively evaluates whether the legacy shared `binro-workspace-live-v1.json` snapshot
 * can be safely migrated to `authenticatedOwnerId`.
 *
 * Rules:
 * - Never migrates if the legacy snapshot is missing or empty.
 * - Never migrates if ANY record is missing a trustworthy `ownerId`.
 * - Never migrates if ANY record carries a different or conflicting `ownerId`.
 * - Only migrates when ALL records across every owner-bearing collection carry the exact
 *   matching `authenticatedOwnerId`.
 */
export function evaluateLegacyWorkspaceMigration(params: {
  legacySnapshot: PersistedWorkspaceSnapshot | null;
  authenticatedOwnerId: string;
}): LegacyWorkspaceMigrationEvaluation {
  const safeAuthOwnerId = normalizeOwnerScopeId(params.authenticatedOwnerId);
  const emptyCounts: LegacyCollectionUnownedCounts = {
    properties: 0,
    rooms: 0,
    tenants: 0,
    movedOutTenants: 0,
    tenancyHistory: 0,
    bookings: 0,
    financialRecords: 0,
    staff: 0,
    staffInvitations: 0,
    staffMemberships: 0,
  };

  if (!safeAuthOwnerId) {
    return {
      eligible: false,
      status: 'not_applicable',
      totalRecordCount: 0,
      unownedCounts: emptyCounts,
      conflictingOwnerIds: [],
      issues: ['Invalid authenticated owner ID.'],
    };
  }

  if (!params.legacySnapshot) {
    return {
      eligible: false,
      status: 'no_legacy_workspace',
      totalRecordCount: 0,
      unownedCounts: emptyCounts,
      conflictingOwnerIds: [],
      issues: [],
    };
  }

  const snap = params.legacySnapshot;
  const allOwnerIds = new Set<string>();
  const snapshotOwnerId = normalizeOwnerScopeId(snap.ownerId);
  if (snapshotOwnerId) {
    allOwnerIds.add(snapshotOwnerId);
  }

  const props = inspectOwnedCollection(snap.properties, safeAuthOwnerId, allOwnerIds);
  const rooms = inspectOwnedCollection(snap.rooms, safeAuthOwnerId, allOwnerIds);
  const tenants = inspectOwnedCollection(snap.tenants, safeAuthOwnerId, allOwnerIds);
  const movedOut = inspectOwnedCollection(snap.movedOutTenants, safeAuthOwnerId, allOwnerIds);
  const history = inspectOwnedCollection(snap.tenancyHistory, safeAuthOwnerId, allOwnerIds);
  const bookings = inspectOwnedCollection(snap.bookings, safeAuthOwnerId, allOwnerIds);
  const financials = inspectOwnedCollection(snap.financialRecords, safeAuthOwnerId, allOwnerIds);
  const staff = inspectOwnedCollection(snap.staff, safeAuthOwnerId, allOwnerIds);
  const invitations = inspectOwnedCollection(snap.staffInvitations, safeAuthOwnerId, allOwnerIds);
  const memberships = inspectOwnedCollection(snap.staffMemberships, safeAuthOwnerId, allOwnerIds);

  const unownedCounts: LegacyCollectionUnownedCounts = {
    properties: props.unowned,
    rooms: rooms.unowned,
    tenants: tenants.unowned,
    movedOutTenants: movedOut.unowned,
    tenancyHistory: history.unowned,
    bookings: bookings.unowned,
    financialRecords: financials.unowned,
    staff: staff.unowned,
    staffInvitations: invitations.unowned,
    staffMemberships: memberships.unowned,
  };

  const totalRecordCount =
    props.total +
    rooms.total +
    tenants.total +
    movedOut.total +
    history.total +
    bookings.total +
    financials.total +
    staff.total +
    invitations.total +
    memberships.total;

  if (totalRecordCount === 0) {
    return {
      eligible: false,
      status: 'empty_legacy_workspace',
      totalRecordCount: 0,
      unownedCounts,
      conflictingOwnerIds: [],
      issues: [],
    };
  }

  const conflictingOwnerIds = Array.from(allOwnerIds).filter((id) => id !== safeAuthOwnerId);
  const totalUnowned = Object.values(unownedCounts).reduce((sum, count) => sum + count, 0);

  if (allOwnerIds.size > 1) {
    return {
      eligible: false,
      status: 'ambiguous_mixed_owners',
      totalRecordCount,
      unownedCounts,
      conflictingOwnerIds,
      issues: [
        `Legacy shared workspace contains records from multiple owner IDs (${Array.from(allOwnerIds).join(', ')}). Automatic migration was skipped; original legacy file was preserved for manual resolution.`,
      ],
    };
  }

  if (conflictingOwnerIds.length > 0) {
    return {
      eligible: false,
      status: 'belongs_to_other_owner',
      totalRecordCount,
      unownedCounts,
      conflictingOwnerIds,
      issues: [
        'Legacy shared workspace belongs to a different owner ID. It was not copied into this account; original legacy file was preserved.',
      ],
    };
  }

  if (totalUnowned > 0) {
    return {
      eligible: false,
      status: 'requires_manual_resolution',
      totalRecordCount,
      unownedCounts,
      conflictingOwnerIds: [],
      issues: [
        `Legacy shared workspace contains ${totalUnowned} record(s) without an ownerId. Automatic migration was skipped to prevent assigning ambiguous data to the wrong account; original legacy file was preserved.`,
      ],
    };
  }

  return {
    eligible: true,
    status: 'migrated',
    totalRecordCount,
    unownedCounts,
    conflictingOwnerIds: [],
    issues: [],
  };
}

/**
 * Loads an authenticated owner's isolated workspace snapshot.
 * If no owner snapshot exists yet, safely inspects the legacy `'live'` snapshot:
 * - Migrates ONLY when every record has a matching trustworthy `ownerId`.
 * - Never deletes the original legacy `'live'` snapshot.
 * - Never overwrites an existing owner workspace.
 */
export function loadOrMigrateOwnerWorkspace(params: {
  authenticatedOwnerId: string;
  loadSnapshot: (scopeKey: string) => PersistedWorkspaceSnapshot | null;
  saveSnapshot: (scopeKey: string, snapshot: WorkspaceSnapshotPayload) => boolean;
  nowISO?: string;
}): LoadOrMigrateOwnerWorkspaceResult {
  const ownerScopeKey = resolveOwnerScopeKey(params.authenticatedOwnerId);
  if (!ownerScopeKey) {
    return {
      snapshot: null,
      migrationStatus: 'not_applicable',
      migrationIssues: ['Invalid authenticated owner ID.'],
      didMigrate: false,
    };
  }

  const existingOwnerSnapshot = params.loadSnapshot(ownerScopeKey);
  if (existingOwnerSnapshot) {
    return {
      snapshot: existingOwnerSnapshot,
      migrationStatus: 'already_has_owner_workspace',
      migrationIssues: [],
      didMigrate: false,
    };
  }

  const legacySnapshot = params.loadSnapshot(LEGACY_LIVE_SCOPE_KEY);
  const evaluation = evaluateLegacyWorkspaceMigration({
    legacySnapshot,
    authenticatedOwnerId: params.authenticatedOwnerId,
  });

  if (!evaluation.eligible || !legacySnapshot) {
    return {
      snapshot: null,
      migrationStatus: evaluation.status,
      migrationIssues: evaluation.issues,
      didMigrate: false,
    };
  }

  const migratedAt = params.nowISO ?? new Date().toISOString();
  const payload: WorkspaceSnapshotPayload = {
    ownerId: params.authenticatedOwnerId.trim(),
    legacyMigration: {
      migratedFromScope: LEGACY_LIVE_SCOPE_KEY,
      migratedAt,
    },
    properties: legacySnapshot.properties,
    rooms: legacySnapshot.rooms,
    tenants: legacySnapshot.tenants,
    staff: legacySnapshot.staff,
    staffInvitations: legacySnapshot.staffInvitations,
    staffMemberships: legacySnapshot.staffMemberships,
    customStaffRoles: legacySnapshot.customStaffRoles,
    activeTenantStatuses: legacySnapshot.activeTenantStatuses,
    movedOutTenants: legacySnapshot.movedOutTenants,
    tenancyHistory: legacySnapshot.tenancyHistory,
    bookings: legacySnapshot.bookings,
    financialRecords: legacySnapshot.financialRecords,
    customFloorByProperty: legacySnapshot.customFloorByProperty,
    customAmenitiesByProperty: legacySnapshot.customAmenitiesByProperty,
    selectedPropertyId: legacySnapshot.selectedPropertyId,
  };

  const saved = params.saveSnapshot(ownerScopeKey, payload);
  if (!saved) {
    return {
      snapshot: null,
      migrationStatus: 'requires_manual_resolution',
      migrationIssues: [
        'Failed to write migrated owner workspace snapshot. Original legacy file was preserved.',
      ],
      didMigrate: false,
    };
  }

  return {
    snapshot: {
      version: STORAGE_VERSION,
      updatedAt: migratedAt,
      ...payload,
    },
    migrationStatus: 'migrated',
    migrationIssues: [],
    didMigrate: true,
  };
}

/**
 * Epoch-guarded write controller preventing stale or asynchronous saves from writing
 * a previous owner's data into a newly active owner's workspace during rapid account switching
 * or sign-out.
 */
export type WorkspaceScopeToken = {
  readonly scopeKey: string | null;
  readonly ownerId: string | null;
  readonly epoch: number;
};

export type WorkspaceWriteGuard = {
  activate: (scopeKey: string | null, ownerId?: string | null) => WorkspaceScopeToken;
  deactivate: (token?: WorkspaceScopeToken) => void;
  getCurrentToken: () => WorkspaceScopeToken;
  canCommit: (token: WorkspaceScopeToken, snapshot: Pick<WorkspaceSnapshotPayload, 'ownerId'>) => boolean;
};

export function createWorkspaceWriteGuard(): WorkspaceWriteGuard {
  let epoch = 0;
  let activeToken: WorkspaceScopeToken = {
    scopeKey: null,
    ownerId: null,
    epoch: 0,
  };

  return {
    activate(scopeKey, ownerId = null) {
      epoch += 1;
      activeToken = {
        scopeKey,
        ownerId: normalizeOwnerScopeId(ownerId),
        epoch,
      };
      return activeToken;
    },
    deactivate(token) {
      if (token && token.epoch !== activeToken.epoch) {
        return;
      }
      epoch += 1;
      activeToken = {
        scopeKey: null,
        ownerId: null,
        epoch,
      };
    },
    getCurrentToken() {
      return activeToken;
    },
    canCommit(token, snapshot) {
      if (!token.scopeKey) return false;
      if (token.epoch !== activeToken.epoch) return false;
      if (token.scopeKey !== activeToken.scopeKey) return false;
      if (token.ownerId !== activeToken.ownerId) return false;
      return canWriteSnapshotToScope(token.scopeKey, snapshot);
    },
  };
}
