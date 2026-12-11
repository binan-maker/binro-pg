import type { BusinessStatus, PropertyStatus } from '@/lib/supabase/types';

import type {
  OwnedBusinessPropertyItem,
  OwnedBusinessSummary,
  OwnershipBusinessAdapter,
} from './types';

export const BUSINESS_SUMMARY_SELECT_COLUMNS =
  'id, name, legal_name, status, owner_user_id, onboarding_status, created_at, updated_at' as const;

export const BUSINESS_PROPERTY_LINK_COLUMNS =
  'property_id, business_id' as const;

export const OWNED_PROPERTY_SUMMARY_COLUMNS =
  'id, owner_user_id, name, city, state, status' as const;

export const PROFILE_FULL_NAME_COLUMNS = 'id, full_name' as const;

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

function parseBusinessStatus(value: unknown): BusinessStatus | null {
  if (
    value === 'pending_owner' ||
    value === 'active' ||
    value === 'suspended' ||
    value === 'archived'
  ) {
    return value;
  }
  return null;
}

function parsePropertyStatus(value: unknown): PropertyStatus | null {
  if (value === 'active' || value === 'archived') {
    return value;
  }
  return null;
}

export interface ParsedBusinessRow {
  id: string;
  name: string;
  legalName: string | null;
  status: BusinessStatus;
  ownerUserId: string;
  onboardingStatus: string;
  createdAt: string;
  updatedAt: string;
}

export function parseOwnedBusinessRow(
  raw: unknown,
  expectedOwnerUserId: string
): ParsedBusinessRow | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }

  const id = Reflect.get(raw, 'id');
  const name = Reflect.get(raw, 'name');
  const status = parseBusinessStatus(Reflect.get(raw, 'status'));
  const ownerUserId = Reflect.get(raw, 'owner_user_id');
  const onboardingStatus = Reflect.get(raw, 'onboarding_status');
  const createdAt = Reflect.get(raw, 'created_at');
  const updatedAt = Reflect.get(raw, 'updated_at');

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(name) ||
    !status ||
    !isNonEmptyString(ownerUserId) ||
    ownerUserId.trim() !== expectedOwnerUserId ||
    !isNonEmptyString(onboardingStatus) ||
    !isNonEmptyString(createdAt) ||
    !isNonEmptyString(updatedAt)
  ) {
    return null;
  }

  return {
    id: id.trim(),
    name: name.trim(),
    legalName: readOptionalTrimmed(raw, 'legal_name'),
    status,
    ownerUserId: ownerUserId.trim(),
    onboardingStatus: onboardingStatus.trim(),
    createdAt: createdAt.trim(),
    updatedAt: updatedAt.trim(),
  };
}

export function parseBusinessPropertyLinkRow(
  raw: unknown
): { propertyId: string; businessId: string } | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const propertyId = Reflect.get(raw, 'property_id');
  const businessId = Reflect.get(raw, 'business_id');
  if (!isNonEmptyString(propertyId) || !isNonEmptyString(businessId)) {
    return null;
  }
  return {
    propertyId: propertyId.trim(),
    businessId: businessId.trim(),
  };
}

export function parseOwnedPropertySummaryRow(
  raw: unknown,
  expectedOwnerUserId: string
): OwnedBusinessPropertyItem | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = Reflect.get(raw, 'id');
  const ownerUserId = Reflect.get(raw, 'owner_user_id');
  const name = Reflect.get(raw, 'name');
  const status = parsePropertyStatus(Reflect.get(raw, 'status'));

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(ownerUserId) ||
    ownerUserId.trim() !== expectedOwnerUserId ||
    !isNonEmptyString(name) ||
    !status
  ) {
    return null;
  }

  return {
    propertyId: id.trim(),
    name: name.trim(),
    city: readOptionalTrimmed(raw, 'city'),
    state: readOptionalTrimmed(raw, 'state'),
    status,
  };
}

/**
 * Fetches businesses strictly owned by `ownerUserId` along with their linked
 * properties via RLS-protected queries on `public.businesses`,
 * `public.business_properties`, and `public.properties`.
 */
export async function fetchOwnedBusinessesWithProperties(
  adapter: OwnershipBusinessAdapter,
  ownerUserId: string
): Promise<OwnedBusinessSummary[]> {
  const trimmedOwnerId = ownerUserId.trim();
  if (!trimmedOwnerId) {
    throw new Error('Authentication required');
  }

  const businessesRes = await adapter.selectOwnedBusinesses(trimmedOwnerId);
  if (businessesRes.error) {
    throw businessesRes.error;
  }

  const businessRows = Array.isArray(businessesRes.data)
    ? businessesRes.data
    : [];
  const parsedBusinesses: ParsedBusinessRow[] = [];
  for (const row of businessRows) {
    const parsed = parseOwnedBusinessRow(row, trimmedOwnerId);
    if (parsed) {
      parsedBusinesses.push(parsed);
    }
  }

  if (parsedBusinesses.length === 0) {
    return [];
  }

  const businessIds = parsedBusinesses.map((b) => b.id);
  const [linksRes, propsRes] = await Promise.all([
    adapter.selectBusinessPropertyLinks(businessIds),
    adapter.selectOwnedPropertySummaries(trimmedOwnerId),
  ]);

  if (linksRes.error) {
    throw linksRes.error;
  }
  if (propsRes.error) {
    throw propsRes.error;
  }

  const propertyMap = new Map<string, OwnedBusinessPropertyItem>();
  const propRows = Array.isArray(propsRes.data) ? propsRes.data : [];
  for (const row of propRows) {
    const parsed = parseOwnedPropertySummaryRow(row, trimmedOwnerId);
    if (parsed) {
      propertyMap.set(parsed.propertyId, parsed);
    }
  }

  const propertiesByBusiness = new Map<string, OwnedBusinessPropertyItem[]>();
  const linkRows = Array.isArray(linksRes.data) ? linksRes.data : [];
  for (const row of linkRows) {
    const link = parseBusinessPropertyLinkRow(row);
    if (!link) {
      continue;
    }
    const property = propertyMap.get(link.propertyId);
    if (!property) {
      continue;
    }
    const bucket = propertiesByBusiness.get(link.businessId) ?? [];
    if (!bucket.some((existing) => existing.propertyId === property.propertyId)) {
      bucket.push(property);
      propertiesByBusiness.set(link.businessId, bucket);
    }
  }

  return parsedBusinesses.map((biz) => {
    const linked = (propertiesByBusiness.get(biz.id) ?? []).slice().sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'active' ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
    return {
      ...biz,
      properties: linked,
    };
  });
}

/**
 * Reads caller's current `profiles.full_name` (if any) without fabricating or
 * inferring profile identity from metadata.
 */
export async function fetchCallerProfileFullName(
  adapter: OwnershipBusinessAdapter,
  userId: string
): Promise<string | null> {
  const trimmedUserId = userId.trim();
  if (!trimmedUserId) {
    return null;
  }

  const res = await adapter.selectOwnProfileFullName(trimmedUserId);
  if (res.error) {
    throw res.error;
  }

  const rows = Array.isArray(res.data) ? res.data : [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      continue;
    }
    const id = Reflect.get(row, 'id');
    if (typeof id === 'string' && id.trim() === trimmedUserId) {
      return readOptionalTrimmed(row, 'full_name');
    }
  }
  return null;
}
