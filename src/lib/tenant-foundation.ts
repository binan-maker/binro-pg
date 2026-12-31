import type {
  MockFinancialRecord,
  MockProperty,
  MockRoom,
  MockTenant,
} from '@/types/home';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
  TenancyHistoryEntry,
  TenancyHistoryEventType,
} from '@/types/tenants';
import { getTodayDateString, isValidDateString } from '@/utils/finance';

const UUID_V4_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ExpoCryptoModule = {
  randomUUID?: () => string;
  getRandomBytes?: (byteCount: number) => Uint8Array;
};

let cachedExpoCrypto: ExpoCryptoModule | null | undefined;
function getExpoCrypto(): ExpoCryptoModule | null {
  if (cachedExpoCrypto !== undefined) return cachedExpoCrypto;
  try {
    if (typeof require !== 'function') {
      cachedExpoCrypto = null;
      return null;
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedExpoCrypto = require('expo-crypto') as ExpoCryptoModule;
    return cachedExpoCrypto;
  } catch {
    cachedExpoCrypto = null;
    return null;
  }
}

function formatUuidV4FromBytes(bytes: Uint8Array): string {
  const copy = new Uint8Array(16);
  copy.set(bytes.subarray(0, 16));
  // RFC 4122 version 4 & variant 10xx bits
  copy[6] = (copy[6] & 0x0f) | 0x40;
  copy[8] = (copy[8] & 0x3f) | 0x80;

  const hex = Array.from(copy, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Generates a cryptographically strong RFC 4122 UUID v4 using:
 * 1. `expo-crypto` `randomUUID()` (native Expo/React Native/Hermes)
 * 2. `expo-crypto` `getRandomBytes(16)` fallback if `randomUUID` is unavailable
 * 3. `globalThis.crypto.randomUUID()` (Web & Node.js)
 * 4. `globalThis.crypto.getRandomValues(new Uint8Array(16))`
 *
 * Throws explicitly if no CSPRNG is available rather than falling back to `Math.random()`.
 */
export function generateUuidV4(): string {
  const expoCrypto = getExpoCrypto();
  if (expoCrypto) {
    if (typeof expoCrypto.randomUUID === 'function') {
      try {
        const candidate = expoCrypto.randomUUID();
        if (typeof candidate === 'string' && isUuidV4(candidate)) {
          return candidate.toLowerCase();
        }
      } catch {
        // Fall through to getRandomBytes / globalThis.crypto.
      }
    }
    if (typeof expoCrypto.getRandomBytes === 'function') {
      try {
        const bytes = expoCrypto.getRandomBytes(16);
        if (bytes && bytes.length >= 16) {
          return formatUuidV4FromBytes(bytes);
        }
      } catch {
        // Fall through to globalThis.crypto.
      }
    }
  }

  const webCrypto = globalThis.crypto;
  if (webCrypto) {
    if (typeof webCrypto.randomUUID === 'function') {
      const candidate = webCrypto.randomUUID();
      if (typeof candidate === 'string' && isUuidV4(candidate)) {
        return candidate.toLowerCase();
      }
    }
    if (typeof webCrypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16);
      webCrypto.getRandomValues(bytes);
      return formatUuidV4FromBytes(bytes);
    }
  }

  throw new Error('Secure random UUID generator is unavailable in this environment.');
}

export function isUuidV4(value: string): boolean {
  return UUID_V4_REGEX.test(value.trim());
}

/**
 * Generates a unique permanent UUID v4 tenant ID guaranteed not to collide with `existingIds`.
 */
export function generateTenantId(existingIds?: ReadonlySet<string>): string {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = generateUuidV4();
    if (!existingIds || !existingIds.has(candidate)) {
      return candidate;
    }
  }
  throw new Error('Failed to generate a unique tenant UUID after multiple attempts.');
}

export function normalizeOptionalEmail(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function normalizeOwnerId(raw?: string | null): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export type PropertyRoomValidationResult =
  | { ok: true; property: MockProperty; room: MockRoom }
  | { ok: false; message: string };

/**
 * Validates that both the property and room exist and that the room belongs to the property.
 */
export function validateTenantPropertyRoomRelationship(params: {
  propertyId: string;
  roomId: string | null | undefined;
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
}): PropertyRoomValidationResult {
  const propertyId = params.propertyId.trim();
  if (!propertyId) {
    return { ok: false, message: 'Select a property.' };
  }

  const property = params.properties.find((item) => item.id === propertyId);
  if (!property) {
    return { ok: false, message: 'Selected property could not be found.' };
  }

  const roomId = (params.roomId ?? '').trim();
  if (!roomId) {
    return { ok: false, message: 'Select a room.' };
  }

  const room = params.rooms.find((item) => item.id === roomId);
  if (!room) {
    return { ok: false, message: 'Selected room could not be found.' };
  }

  if (room.propertyId !== property.id) {
    return {
      ok: false,
      message: 'Selected room does not belong to the selected property.',
    };
  }

  return { ok: true, property, room };
}

function resolveDateOnly(rawDate?: string | null, fallbackIso?: string | null): string {
  if (typeof rawDate === 'string') {
    const trimmed = rawDate.trim();
    if (isValidDateString(trimmed)) return trimmed;
    const prefix = trimmed.slice(0, 10);
    if (isValidDateString(prefix)) return prefix;
  }
  if (typeof fallbackIso === 'string') {
    const prefix = fallbackIso.trim().slice(0, 10);
    if (isValidDateString(prefix)) return prefix;
  }
  return getTodayDateString();
}

export function createMoveInTenancyEntry(params: {
  tenant: Pick<
    MockTenant,
    'id' | 'ownerId' | 'propertyId' | 'roomId' | 'roomNumber' | 'bedLabel' | 'joiningDate' | 'createdAt'
  >;
  entryId?: string;
  startDate?: string;
  endDate?: string | null;
  createdAt?: string;
  existingIds?: ReadonlySet<string>;
}): TenancyHistoryEntry {
  const createdAt = params.createdAt ?? params.tenant.createdAt ?? new Date().toISOString();
  const startDate = resolveDateOnly(
    params.startDate ?? params.tenant.joiningDate,
    createdAt
  );
  const ownerId = normalizeOwnerId(params.tenant.ownerId);

  return {
    id: params.entryId ?? generateTenantId(params.existingIds),
    tenantId: params.tenant.id,
    ...(ownerId ? { ownerId } : {}),
    propertyId: params.tenant.propertyId,
    roomId: params.tenant.roomId ?? null,
    roomNumber: params.tenant.roomNumber,
    bedLabel: params.tenant.bedLabel,
    eventType: 'move_in',
    startDate,
    endDate: params.endDate ?? null,
    createdAt,
  };
}

/**
 * Closes any currently open occupancy period for the tenant and appends a new
 * `room_transfer` or `property_transfer` entry linked to the permanent tenant ID.
 */
export function applyTenancyTransfer(params: {
  history: readonly TenancyHistoryEntry[];
  tenant: Pick<
    MockTenant,
    'id' | 'ownerId' | 'propertyId' | 'roomId' | 'roomNumber' | 'bedLabel'
  >;
  targetPropertyId: string;
  targetRoom: Pick<MockRoom, 'id' | 'roomNumber'>;
  nextBedLabel: string;
  transferDate?: string;
  timestampISO?: string;
}): TenancyHistoryEntry[] {
  const timestampISO = params.timestampISO ?? new Date().toISOString();
  const transferDate = resolveDateOnly(params.transferDate, timestampISO);
  const eventType: TenancyHistoryEventType =
    params.tenant.propertyId !== params.targetPropertyId
      ? 'property_transfer'
      : 'room_transfer';
  const existingIds = new Set(params.history.map((entry) => entry.id));
  const ownerId = normalizeOwnerId(params.tenant.ownerId);

  const closedHistory = params.history.map((entry) => {
    if (entry.tenantId !== params.tenant.id || entry.endDate !== null) {
      return entry;
    }
    const safeEndDate = transferDate < entry.startDate ? entry.startDate : transferDate;
    return {
      ...entry,
      endDate: safeEndDate,
      updatedAt: timestampISO,
    };
  });

  const nextEntry: TenancyHistoryEntry = {
    id: generateTenantId(existingIds),
    tenantId: params.tenant.id,
    ...(ownerId ? { ownerId } : {}),
    propertyId: params.targetPropertyId,
    roomId: params.targetRoom.id,
    roomNumber: params.targetRoom.roomNumber,
    bedLabel: params.nextBedLabel,
    eventType,
    startDate: transferDate,
    endDate: null,
    previousPropertyId: params.tenant.propertyId,
    previousRoomId: params.tenant.roomId ?? null,
    previousRoomNumber: params.tenant.roomNumber,
    previousBedLabel: params.tenant.bedLabel,
    createdAt: timestampISO,
  };

  return [...closedHistory, nextEntry];
}

/**
 * Closes any currently open occupancy period for the tenant and appends a `checkout`
 * entry linked to the permanent tenant ID without deleting prior history.
 */
export function applyTenancyCheckout(params: {
  history: readonly TenancyHistoryEntry[];
  tenant: Pick<
    MockTenant,
    'id' | 'ownerId' | 'propertyId' | 'roomId' | 'roomNumber' | 'bedLabel' | 'moveOutDate'
  >;
  checkoutDate?: string;
  timestampISO?: string;
}): TenancyHistoryEntry[] {
  const timestampISO = params.timestampISO ?? new Date().toISOString();
  const checkoutDate = resolveDateOnly(
    params.checkoutDate ?? params.tenant.moveOutDate,
    timestampISO
  );
  const existingIds = new Set(params.history.map((entry) => entry.id));
  const ownerId = normalizeOwnerId(params.tenant.ownerId);

  const closedHistory = params.history.map((entry) => {
    if (entry.tenantId !== params.tenant.id || entry.endDate !== null) {
      return entry;
    }
    const safeEndDate = checkoutDate < entry.startDate ? entry.startDate : checkoutDate;
    return {
      ...entry,
      endDate: safeEndDate,
      updatedAt: timestampISO,
    };
  });

  const checkoutEntry: TenancyHistoryEntry = {
    id: generateTenantId(existingIds),
    tenantId: params.tenant.id,
    ...(ownerId ? { ownerId } : {}),
    propertyId: params.tenant.propertyId,
    roomId: params.tenant.roomId ?? null,
    roomNumber: params.tenant.roomNumber,
    bedLabel: params.tenant.bedLabel,
    eventType: 'checkout',
    startDate: checkoutDate,
    endDate: checkoutDate,
    createdAt: timestampISO,
  };

  return [...closedHistory, checkoutEntry];
}

export function getTenantTenancyHistory(
  history: readonly TenancyHistoryEntry[],
  tenantId: string
): TenancyHistoryEntry[] {
  return history.filter((entry) => entry.tenantId === tenantId);
}

export type TenantFoundationIssueCode =
  | 'duplicate_tenant_id_ambiguous'
  | 'duplicate_tenant_id_repaired'
  | 'blank_tenant_id_repaired'
  | 'mixed_owner_records'
  | 'invalid_property_room_relationship';

export type TenantFoundationIssue = {
  code: TenantFoundationIssueCode;
  tenantId?: string;
  message: string;
  duplicateCount?: number;
  referencingFinancialCount?: number;
  referencingStatusCount?: number;
  referencingHistoryCount?: number;
};

export type NormalizeWorkspaceTenantFoundationInput = {
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  financialRecords: readonly MockFinancialRecord[];
  tenancyHistory?: readonly TenancyHistoryEntry[];
  authenticatedOwnerId?: string | null;
  /**
   * When true, missing `ownerId` fields are backfilled with `authenticatedOwnerId` ONLY if
   * no conflicting owner ID already exists anywhere in the workspace.
   * Defaults to false to prevent a different authenticated account from claiming legacy records.
   */
  allowMissingOwnerBackfill?: boolean;
};

export type NormalizeWorkspaceTenantFoundationResult = {
  tenants: MockTenant[];
  movedOutTenants: MovedOutTenantRecord[];
  tenancyHistory: TenancyHistoryEntry[];
  financialRecords: readonly MockFinancialRecord[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  issues: TenantFoundationIssue[];
  ambiguousDuplicateTenantIds: string[];
  changed: boolean;
};

function countOccurrences(ids: readonly string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const rawId of ids) {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id) continue;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

/**
 * Backward-compatible, idempotent tenant foundation normalization for v1 workspaces.
 *
 * Guarantees:
 * - Preserves all valid unique existing tenant IDs unchanged (including legacy non-UUID IDs).
 * - Never blindly reassigns duplicate IDs that have financial, status, or history references;
 *   preserves original records intact and reports the ambiguity in `issues`.
 * - Assigns a fresh UUID v4 only to blank IDs or unreferenced duplicate records.
 * - Never overwrites an existing `ownerId`. Backfills missing `ownerId` only when explicitly
 *   enabled (`allowMissingOwnerBackfill: true`) and no conflicting owner exists in the workspace.
 * - Never modifies or deletes `financialRecords` or `activeTenantStatuses`.
 * - Seeds deterministic initial `tenancyHistory` entries for unique tenants lacking history so
 *   repeated runs produce zero duplicates and `changed: false`.
 */
export function normalizeWorkspaceTenantFoundation(
  input: NormalizeWorkspaceTenantFoundationInput
): NormalizeWorkspaceTenantFoundationResult {
  const issues: TenantFoundationIssue[] = [];
  const ambiguousSet = new Set<string>();
  let changed = false;

  const existingHistory = Array.isArray(input.tenancyHistory) ? input.tenancyHistory : [];
  const normalizedAuthOwnerId = normalizeOwnerId(input.authenticatedOwnerId);

  // Detect any existing owner IDs across tenants, moved-out tenants, and history.
  const existingOwnerIds = new Set<string>();
  for (const tenant of input.tenants) {
    const ownerId = normalizeOwnerId(tenant.ownerId);
    if (ownerId) existingOwnerIds.add(ownerId);
  }
  for (const tenant of input.movedOutTenants) {
    const ownerId = normalizeOwnerId(tenant.ownerId);
    if (ownerId) existingOwnerIds.add(ownerId);
  }
  for (const entry of existingHistory) {
    const ownerId = normalizeOwnerId(entry.ownerId);
    if (ownerId) existingOwnerIds.add(ownerId);
  }

  const hasConflictingOwner =
    normalizedAuthOwnerId !== undefined &&
    Array.from(existingOwnerIds).some((ownerId) => ownerId !== normalizedAuthOwnerId);

  if (existingOwnerIds.size > 1 || hasConflictingOwner) {
    issues.push({
      code: 'mixed_owner_records',
      message:
        'Workspace contains records linked to multiple or different owner IDs. Missing owner IDs were not backfilled.',
    });
  }

  const canBackfillOwnerId =
    Boolean(input.allowMissingOwnerBackfill) &&
    normalizedAuthOwnerId !== undefined &&
    !hasConflictingOwner &&
    existingOwnerIds.size <= 1;

  // Count duplicate tenant IDs across both active and moved-out tenants.
  const combinedIds = [
    ...input.tenants.map((tenant) => tenant.id),
    ...input.movedOutTenants.map((tenant) => tenant.id),
  ];
  const idCounts = countOccurrences(combinedIds);
  const allKnownIds = new Set<string>(idCounts.keys());

  const duplicateSafeToRepairIds = new Set<string>();
  for (const [tenantId, count] of idCounts.entries()) {
    if (count <= 1) continue;

    const referencingFinancialCount = input.financialRecords.filter(
      (record) => record.tenantId === tenantId
    ).length;
    const referencingStatusCount = input.activeTenantStatuses.filter(
      (assignment) => assignment.tenantId === tenantId
    ).length;
    const referencingHistoryCount = existingHistory.filter(
      (entry) => entry.tenantId === tenantId
    ).length;

    if (
      referencingFinancialCount > 0 ||
      referencingStatusCount > 0 ||
      referencingHistoryCount > 0
    ) {
      ambiguousSet.add(tenantId);
      issues.push({
        code: 'duplicate_tenant_id_ambiguous',
        tenantId,
        duplicateCount: count,
        referencingFinancialCount,
        referencingStatusCount,
        referencingHistoryCount,
        message: `Duplicate tenant ID "${tenantId}" (${count} records) has linked references (${referencingFinancialCount} financial, ${referencingStatusCount} status, ${referencingHistoryCount} history). Original records were preserved without reassignment.`,
      });
    } else {
      duplicateSafeToRepairIds.add(tenantId);
    }
  }

  const seenSafeDuplicateIds = new Set<string>();

  const nextTenants: MockTenant[] = input.tenants.map((tenant) => {
    const trimmedId = typeof tenant.id === 'string' ? tenant.id.trim() : '';
    let nextId = tenant.id;

    if (!trimmedId) {
      nextId = generateTenantId(allKnownIds);
      allKnownIds.add(nextId);
      changed = true;
      issues.push({
        code: 'blank_tenant_id_repaired',
        tenantId: nextId,
        message: `Tenant "${tenant.name}" had a blank ID and was assigned a permanent UUID.`,
      });
    } else if (duplicateSafeToRepairIds.has(trimmedId)) {
      if (seenSafeDuplicateIds.has(trimmedId)) {
        nextId = generateTenantId(allKnownIds);
        allKnownIds.add(nextId);
        changed = true;
        issues.push({
          code: 'duplicate_tenant_id_repaired',
          tenantId: nextId,
          message: `Unreferenced duplicate tenant ID "${trimmedId}" was assigned a new UUID "${nextId}".`,
        });
      } else {
        seenSafeDuplicateIds.add(trimmedId);
      }
    }

    const existingOwnerId = normalizeOwnerId(tenant.ownerId);
    const nextOwnerId =
      existingOwnerId ?? (canBackfillOwnerId ? normalizedAuthOwnerId : undefined);
    const ownerChanged = nextOwnerId !== undefined && existingOwnerId === undefined;

    if (ownerChanged) {
      changed = true;
    }

    if (tenant.propertyId && tenant.roomId) {
      const rel = validateTenantPropertyRoomRelationship({
        propertyId: tenant.propertyId,
        roomId: tenant.roomId,
        properties: input.properties,
        rooms: input.rooms,
      });
      if (!rel.ok) {
        issues.push({
          code: 'invalid_property_room_relationship',
          tenantId: nextId,
          message: `Tenant "${tenant.name}" (${nextId}): ${rel.message}`,
        });
      }
    }

    if (nextId === tenant.id && !ownerChanged) {
      return tenant;
    }

    return {
      ...tenant,
      id: nextId,
      ...(nextOwnerId ? { ownerId: nextOwnerId } : {}),
    };
  });

  const nextMovedOutTenants: MovedOutTenantRecord[] = input.movedOutTenants.map((tenant) => {
    const trimmedId = typeof tenant.id === 'string' ? tenant.id.trim() : '';
    let nextId = tenant.id;

    if (!trimmedId) {
      nextId = generateTenantId(allKnownIds);
      allKnownIds.add(nextId);
      changed = true;
      issues.push({
        code: 'blank_tenant_id_repaired',
        tenantId: nextId,
        message: `Moved-out tenant "${tenant.name}" had a blank ID and was assigned a permanent UUID.`,
      });
    } else if (duplicateSafeToRepairIds.has(trimmedId)) {
      if (seenSafeDuplicateIds.has(trimmedId)) {
        nextId = generateTenantId(allKnownIds);
        allKnownIds.add(nextId);
        changed = true;
        issues.push({
          code: 'duplicate_tenant_id_repaired',
          tenantId: nextId,
          message: `Unreferenced duplicate moved-out tenant ID "${trimmedId}" was assigned a new UUID "${nextId}".`,
        });
      } else {
        seenSafeDuplicateIds.add(trimmedId);
      }
    }

    const existingOwnerId = normalizeOwnerId(tenant.ownerId);
    const nextOwnerId =
      existingOwnerId ?? (canBackfillOwnerId ? normalizedAuthOwnerId : undefined);
    const ownerChanged = nextOwnerId !== undefined && existingOwnerId === undefined;

    if (ownerChanged) {
      changed = true;
    }

    if (nextId === tenant.id && !ownerChanged) {
      return tenant;
    }

    return {
      ...tenant,
      id: nextId,
      ...(nextOwnerId ? { ownerId: nextOwnerId } : {}),
    };
  });

  // Preserve all existing tenancyHistory records verbatim (optionally backfilling missing ownerId only when safe).
  const nextHistory: TenancyHistoryEntry[] = existingHistory.map((entry) => {
    const existingOwnerId = normalizeOwnerId(entry.ownerId);
    if (!existingOwnerId && canBackfillOwnerId && normalizedAuthOwnerId) {
      changed = true;
      return { ...entry, ownerId: normalizedAuthOwnerId };
    }
    return entry;
  });

  const historyIds = new Set(nextHistory.map((entry) => entry.id));
  const tenantIdsWithHistory = new Set(nextHistory.map((entry) => entry.tenantId));

  // Idempotently seed missing history for unique active tenants without history.
  for (const tenant of nextTenants) {
    if (ambiguousSet.has(tenant.id)) continue;
    if (tenantIdsWithHistory.has(tenant.id)) continue;
    const initEntryId = `tenancy-init-${tenant.id}`;
    if (historyIds.has(initEntryId)) continue;

    const entry = createMoveInTenancyEntry({
      tenant,
      entryId: initEntryId,
      endDate: null,
    });
    nextHistory.push(entry);
    historyIds.add(entry.id);
    tenantIdsWithHistory.add(tenant.id);
    changed = true;
  }

  // Idempotently seed missing history for unique moved-out tenants without history.
  for (const tenant of nextMovedOutTenants) {
    if (ambiguousSet.has(tenant.id)) continue;
    if (tenantIdsWithHistory.has(tenant.id)) continue;
    const initEntryId = `tenancy-init-${tenant.id}`;
    const checkoutEntryId = `tenancy-checkout-${tenant.id}`;
    if (historyIds.has(initEntryId) || historyIds.has(checkoutEntryId)) continue;

    const startDate = resolveDateOnly(tenant.joiningDate, tenant.createdAt);
    const hasMoveOutDate =
      typeof tenant.moveOutDate === 'string' && isValidDateString(tenant.moveOutDate.trim());
    const checkoutDate = hasMoveOutDate
      ? (tenant.moveOutDate as string).trim()
      : startDate;
    const safeCheckoutDate = checkoutDate < startDate ? startDate : checkoutDate;
    const createdAt = tenant.createdAt ?? `${startDate}T00:00:00.000Z`;
    const ownerId = normalizeOwnerId(tenant.ownerId);

    const initEntry = createMoveInTenancyEntry({
      tenant,
      entryId: initEntryId,
      startDate,
      endDate: hasMoveOutDate ? safeCheckoutDate : null,
      createdAt,
    });
    nextHistory.push(initEntry);
    historyIds.add(initEntry.id);

    const checkoutEntry: TenancyHistoryEntry = {
      id: checkoutEntryId,
      tenantId: tenant.id,
      ...(ownerId ? { ownerId } : {}),
      propertyId: tenant.propertyId,
      roomId: tenant.roomId ?? null,
      roomNumber: tenant.roomNumber,
      bedLabel: tenant.bedLabel,
      eventType: 'checkout',
      startDate: safeCheckoutDate,
      endDate: safeCheckoutDate,
      createdAt,
    };
    nextHistory.push(checkoutEntry);
    historyIds.add(checkoutEntry.id);
    tenantIdsWithHistory.add(tenant.id);
    changed = true;
  }

  return {
    tenants: nextTenants,
    movedOutTenants: nextMovedOutTenants,
    tenancyHistory: nextHistory,
    financialRecords: input.financialRecords,
    activeTenantStatuses: input.activeTenantStatuses,
    issues,
    ambiguousDuplicateTenantIds: Array.from(ambiguousSet),
    changed,
  };
}
