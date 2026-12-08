import type { PropertyStatus } from '@/lib/supabase/types';

import type {
  ArchiveEligibilitySnapshot,
  OwnedPropertyRecord,
  SettingsDataAdapter,
  UserProfileRecord,
  ValidatedPropertyDetailsPayload,
} from './types';

export const PROFILE_SELECT_COLUMNS =
  'id, full_name, phone_e164, created_at, updated_at' as const;

export const OWNED_PROPERTY_SELECT_COLUMNS =
  'id, owner_user_id, name, address_line, locality, city, state, postal_code, country_code, timezone, currency_code, status, created_at, updated_at' as const;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function readOptionalTrimmed(row: object, key: string): string | null {
  const raw = Reflect.get(row, key);
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parsePropertyStatus(value: unknown): PropertyStatus | null {
  if (value === 'active' || value === 'archived') {
    return value;
  }
  return null;
}

export function parseProfileRow(raw: unknown): UserProfileRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = Reflect.get(raw, 'id');
  const createdAt = Reflect.get(raw, 'created_at');
  const updatedAt = Reflect.get(raw, 'updated_at');

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(createdAt) ||
    !isNonEmptyString(updatedAt)
  ) {
    return null;
  }

  return {
    id: id.trim(),
    fullName: readOptionalTrimmed(raw, 'full_name'),
    phoneE164: readOptionalTrimmed(raw, 'phone_e164'),
    createdAt: createdAt.trim(),
    updatedAt: updatedAt.trim(),
  };
}

export function parseOwnedPropertyRow(raw: unknown): OwnedPropertyRecord | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = Reflect.get(raw, 'id');
  const ownerUserId = Reflect.get(raw, 'owner_user_id');
  const name = Reflect.get(raw, 'name');
  const countryCode = Reflect.get(raw, 'country_code');
  const timezone = Reflect.get(raw, 'timezone');
  const currencyCode = Reflect.get(raw, 'currency_code');
  const status = parsePropertyStatus(Reflect.get(raw, 'status'));
  const createdAt = Reflect.get(raw, 'created_at');
  const updatedAt = Reflect.get(raw, 'updated_at');

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(ownerUserId) ||
    !isNonEmptyString(name) ||
    !status ||
    !isNonEmptyString(createdAt) ||
    !isNonEmptyString(updatedAt)
  ) {
    return null;
  }

  return {
    id: id.trim(),
    ownerUserId: ownerUserId.trim(),
    name: name.trim(),
    addressLine: readOptionalTrimmed(raw, 'address_line'),
    locality: readOptionalTrimmed(raw, 'locality'),
    city: readOptionalTrimmed(raw, 'city'),
    state: readOptionalTrimmed(raw, 'state'),
    postalCode: readOptionalTrimmed(raw, 'postal_code'),
    countryCode: isNonEmptyString(countryCode) ? countryCode.trim() : 'IN',
    timezone: isNonEmptyString(timezone) ? timezone.trim() : 'Asia/Kolkata',
    currencyCode: isNonEmptyString(currencyCode) ? currencyCode.trim() : 'INR',
    status,
    createdAt: createdAt.trim(),
    updatedAt: updatedAt.trim(),
  };
}

export async function fetchOwnProfile(
  adapter: SettingsDataAdapter,
  userId: string
): Promise<UserProfileRecord | null> {
  const trimmedUserId = userId.trim();
  if (!trimmedUserId) {
    throw new Error('Authentication required');
  }

  const res = await adapter.selectOwnProfile(trimmedUserId);
  if (res.error) {
    throw res.error;
  }

  const rows = Array.isArray(res.data) ? res.data : [];
  for (const row of rows) {
    const parsed = parseProfileRow(row);
    if (parsed && parsed.id === trimmedUserId) {
      return parsed;
    }
  }
  return null;
}

export async function updateOwnProfileFullName(
  adapter: SettingsDataAdapter,
  userId: string,
  fullName: string
): Promise<UserProfileRecord> {
  const trimmedUserId = userId.trim();
  const trimmedName = fullName.trim();
  if (!trimmedUserId) {
    throw new Error('Authentication required');
  }
  if (!trimmedName) {
    throw new Error('Full name check constraint failed');
  }

  const res = await adapter.updateOwnProfileFullName(trimmedUserId, trimmedName);
  if (res.error) {
    throw res.error;
  }

  const rows = Array.isArray(res.data) ? res.data : [];
  const parsed = rows.length > 0 ? parseProfileRow(rows[0]) : null;
  if (!parsed || parsed.id !== trimmedUserId) {
    throw new Error('Record not found or not authorized');
  }
  return parsed;
}

export async function fetchOwnedPropertyDetails(
  adapter: SettingsDataAdapter,
  ownerUserId: string,
  propertyId: string
): Promise<OwnedPropertyRecord | null> {
  const trimmedOwner = ownerUserId.trim();
  const trimmedProp = propertyId.trim();
  if (!trimmedOwner || !trimmedProp) {
    throw new Error('Authentication required');
  }

  const res = await adapter.selectOwnedPropertyById(trimmedOwner, trimmedProp);
  if (res.error) {
    throw res.error;
  }

  const rows = Array.isArray(res.data) ? res.data : [];
  for (const row of rows) {
    const parsed = parseOwnedPropertyRow(row);
    if (
      parsed &&
      parsed.id === trimmedProp &&
      parsed.ownerUserId === trimmedOwner
    ) {
      return parsed;
    }
  }
  return null;
}

export async function fetchOwnedArchivedProperties(
  adapter: SettingsDataAdapter,
  ownerUserId: string
): Promise<OwnedPropertyRecord[]> {
  const trimmedOwner = ownerUserId.trim();
  if (!trimmedOwner) {
    throw new Error('Authentication required');
  }

  const res = await adapter.selectOwnedArchivedProperties(trimmedOwner);
  if (res.error) {
    throw res.error;
  }

  const rows = Array.isArray(res.data) ? res.data : [];
  const results: OwnedPropertyRecord[] = [];
  for (const row of rows) {
    const parsed = parseOwnedPropertyRow(row);
    if (
      parsed &&
      parsed.ownerUserId === trimmedOwner &&
      parsed.status === 'archived'
    ) {
      results.push(parsed);
    }
  }
  return results;
}

export async function updateOwnedPropertyDetails(
  adapter: SettingsDataAdapter,
  ownerUserId: string,
  propertyId: string,
  payload: ValidatedPropertyDetailsPayload
): Promise<OwnedPropertyRecord> {
  const trimmedOwner = ownerUserId.trim();
  const trimmedProp = propertyId.trim();
  if (!trimmedOwner || !trimmedProp) {
    throw new Error('Authentication required');
  }

  // Strictly sends ONLY editable address/name columns. Never modifies
  // owner_user_id, currency_code, timezone, country_code, or status.
  const res = await adapter.updateOwnedPropertyDetails(
    trimmedOwner,
    trimmedProp,
    {
      name: payload.name,
      address_line: payload.addressLine,
      locality: payload.locality,
      city: payload.city,
      state: payload.state,
      postal_code: payload.postalCode,
    }
  );
  if (res.error) {
    throw res.error;
  }

  const rows = Array.isArray(res.data) ? res.data : [];
  const parsed = rows.length > 0 ? parseOwnedPropertyRow(rows[0]) : null;
  if (
    !parsed ||
    parsed.id !== trimmedProp ||
    parsed.ownerUserId !== trimmedOwner
  ) {
    throw {
      code: '42501',
      message: 'Only the property owner can edit this property',
    };
  }
  return parsed;
}

/**
 * Inserts an additional property owned by the authenticated owner using
 * `properties.owner_user_id` as the canonical ownership column (never inserts
 * into `property_members`). Protected at the database layer by Stage 07E.1
 * `properties_insert_owner` RLS (`owner_user_id = auth.uid() AND caller_owns_any_property()`).
 */
export async function createAdditionalOwnedProperty(
  adapter: SettingsDataAdapter,
  ownerUserId: string,
  payload: ValidatedPropertyDetailsPayload
): Promise<OwnedPropertyRecord> {
  const trimmedOwner = ownerUserId.trim();
  if (!trimmedOwner) {
    throw new Error('Authentication required');
  }

  const res = await adapter.insertOwnedProperty({
    owner_user_id: trimmedOwner,
    name: payload.name,
    address_line: payload.addressLine,
    locality: payload.locality,
    city: payload.city,
    state: payload.state,
    postal_code: payload.postalCode,
    country_code: 'IN',
    timezone: 'Asia/Kolkata',
    currency_code: 'INR',
    status: 'active',
  });

  if (res.error) {
    throw res.error;
  }

  const rows = Array.isArray(res.data) ? res.data : [];
  const parsed = rows.length > 0 ? parseOwnedPropertyRow(rows[0]) : null;
  if (!parsed || parsed.ownerUserId !== trimmedOwner) {
    throw new Error('Could not verify created property record.');
  }
  return parsed;
}

export function buildArchiveBlockingReasons(counts: {
  activeStayCount: number;
  activeAgreementCount: number;
  openDepositCount: number;
}): string[] {
  const reasons: string[] = [];
  if (counts.activeStayCount > 0) {
    reasons.push(
      `${counts.activeStayCount} active tenant ${counts.activeStayCount === 1 ? 'stay' : 'stays'} must be vacated first`
    );
  }
  if (counts.activeAgreementCount > 0) {
    reasons.push(
      `${counts.activeAgreementCount} active rent ${counts.activeAgreementCount === 1 ? 'agreement' : 'agreements'} must be ended or cancelled first`
    );
  }
  if (counts.openDepositCount > 0) {
    reasons.push(
      `${counts.openDepositCount} open security ${counts.openDepositCount === 1 ? 'deposit' : 'deposits'} must be settled first`
    );
  }
  return reasons;
}

/**
 * Checks whether an owned property has active operational or open deposit
 * records before archiving. Fails closed if any query errors so archival never
 * proceeds on an unknown operational state.
 */
export async function checkPropertyArchiveEligibility(
  adapter: SettingsDataAdapter,
  propertyId: string,
  nowIso: () => string = () => new Date().toISOString()
): Promise<ArchiveEligibilitySnapshot> {
  const trimmedProp = propertyId.trim();
  if (!trimmedProp) {
    throw new Error('Property not found');
  }

  const [staysRes, agreementsRes, depositsRes] = await Promise.all([
    adapter.selectActiveStayIds(trimmedProp),
    adapter.selectActiveAgreementIds(trimmedProp),
    adapter.selectOpenDepositIds(trimmedProp),
  ]);

  if (staysRes.error) throw staysRes.error;
  if (agreementsRes.error) throw agreementsRes.error;
  if (depositsRes.error) throw depositsRes.error;

  const activeStayCount = Array.isArray(staysRes.data) ? staysRes.data.length : 0;
  const activeAgreementCount = Array.isArray(agreementsRes.data)
    ? agreementsRes.data.length
    : 0;
  const openDepositCount = Array.isArray(depositsRes.data)
    ? depositsRes.data.length
    : 0;

  const blockingReasons = buildArchiveBlockingReasons({
    activeStayCount,
    activeAgreementCount,
    openDepositCount,
  });

  return {
    propertyId: trimmedProp,
    activeStayCount,
    activeAgreementCount,
    openDepositCount,
    canArchive: blockingReasons.length === 0,
    blockingReasons,
    checkedAt: nowIso(),
  };
}

/**
 * Transitions an owned property's `status` conditionally (`active -> archived`
 * or `archived -> active`). If 0 rows are modified, inspects the current owned
 * row to distinguish a deterministic idempotent duplicate (`changed: false`)
 * from an unauthorized/missing record (`42501`).
 */
export async function transitionOwnedPropertyStatus(
  adapter: SettingsDataAdapter,
  ownerUserId: string,
  propertyId: string,
  expectedCurrentStatus: PropertyStatus,
  nextStatus: PropertyStatus
): Promise<{ property: OwnedPropertyRecord; changed: boolean }> {
  const trimmedOwner = ownerUserId.trim();
  const trimmedProp = propertyId.trim();
  if (!trimmedOwner || !trimmedProp) {
    throw new Error('Authentication required');
  }

  const updateRes = await adapter.updateOwnedPropertyStatus(
    trimmedOwner,
    trimmedProp,
    expectedCurrentStatus,
    nextStatus
  );
  if (updateRes.error) {
    throw updateRes.error;
  }

  const updatedRows = Array.isArray(updateRes.data) ? updateRes.data : [];
  if (updatedRows.length > 0) {
    const parsed = parseOwnedPropertyRow(updatedRows[0]);
    if (
      parsed &&
      parsed.id === trimmedProp &&
      parsed.ownerUserId === trimmedOwner
    ) {
      return { property: parsed, changed: true };
    }
  }

  const existing = await fetchOwnedPropertyDetails(
    adapter,
    trimmedOwner,
    trimmedProp
  );
  if (existing && existing.status === nextStatus) {
    return { property: existing, changed: false };
  }

  throw {
    code: '42501',
    message: 'Only the property owner can update this property status',
  };
}
