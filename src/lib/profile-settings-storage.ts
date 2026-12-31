import { Platform } from 'react-native';

import {
  DEFAULT_BUSINESS_SCOPE_KEY,
  createEmptyProfileSettingsSnapshot,
  createEmptySupportTicketsSnapshot,
  getProfileSettingsFileName,
  getSupportTicketsFileName,
  sanitizeProfileSettingsSnapshot,
  sanitizeSupportTicketsSnapshot,
} from '@/lib/profile-settings-core';
import { normalizeOwnerScopeId } from '@/lib/workspace-isolation';
import type {
  AppPreferences,
  BusinessProfileRecord,
  LocalProfileOverrides,
  PersistedProfileSettingsSnapshot,
  PersistedSupportTicketsSnapshot,
} from '@/types/profile-support';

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

export function readOwnerJsonFile(fileName: string): unknown | null {
  if (Platform.OS === 'web') {
    try {
      if (typeof globalThis.localStorage === 'undefined') return null;
      const raw = globalThis.localStorage.getItem(fileName);
      if (!raw) return null;
      return JSON.parse(raw) as unknown;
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
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

export function writeOwnerJsonFile(fileName: string, payload: unknown): boolean {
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

export function loadOwnerProfileSettings(ownerId: string | null | undefined): PersistedProfileSettingsSnapshot | null {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId) return null;
  const parsed = readOwnerJsonFile(getProfileSettingsFileName(safeOwnerId));
  return sanitizeProfileSettingsSnapshot(parsed, safeOwnerId);
}

export function saveOwnerProfileSettings(
  ownerId: string | null | undefined,
  snapshot: PersistedProfileSettingsSnapshot
): boolean {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId || snapshot.ownerId !== safeOwnerId) return false;
  const payload: PersistedProfileSettingsSnapshot = {
    ...snapshot,
    ownerId: safeOwnerId,
    updatedAt: new Date().toISOString(),
  };
  return writeOwnerJsonFile(getProfileSettingsFileName(safeOwnerId), payload);
}

export function updateOwnerProfileOverrides(
  ownerId: string,
  overrides: Omit<LocalProfileOverrides, 'ownerId' | 'updatedAt'>
): PersistedProfileSettingsSnapshot | null {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId) return null;
  const current =
    loadOwnerProfileSettings(safeOwnerId) ?? createEmptyProfileSettingsSnapshot(safeOwnerId);
  const nowISO = new Date().toISOString();
  const next: PersistedProfileSettingsSnapshot = {
    ...current,
    updatedAt: nowISO,
    profileOverrides: {
      ownerId: safeOwnerId,
      avatarRef: overrides.avatarRef,
      fullName: overrides.fullName.trim(),
      gender: overrides.gender,
      profession: overrides.profession,
      contactPhone: overrides.contactPhone.replace(/[^0-9]/g, '').slice(0, 10),
      pincode: overrides.pincode.replace(/[^0-9]/g, '').slice(0, 6),
      stateCode: overrides.stateCode,
      stateName: overrides.stateName,
      updatedAt: nowISO,
    },
  };
  return saveOwnerProfileSettings(safeOwnerId, next) ? next : null;
}

export function updateOwnerBusinessProfile(
  ownerId: string,
  propertyId: string | null | undefined,
  input: Pick<BusinessProfileRecord, 'businessType' | 'businessName' | 'ownerName'>
): PersistedProfileSettingsSnapshot | null {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId) return null;
  const scopeKey = propertyId?.trim() || DEFAULT_BUSINESS_SCOPE_KEY;
  const current =
    loadOwnerProfileSettings(safeOwnerId) ?? createEmptyProfileSettingsSnapshot(safeOwnerId);
  const nowISO = new Date().toISOString();
  const nextRecord: BusinessProfileRecord = {
    ownerId: safeOwnerId,
    propertyId: scopeKey,
    businessType: input.businessType,
    businessName: input.businessName.trim(),
    ownerName: input.ownerName.trim(),
    updatedAt: nowISO,
  };
  const next: PersistedProfileSettingsSnapshot = {
    ...current,
    updatedAt: nowISO,
    businessProfilesByProperty: {
      ...current.businessProfilesByProperty,
      [scopeKey]: nextRecord,
    },
  };
  return saveOwnerProfileSettings(safeOwnerId, next) ? next : null;
}

export function updateOwnerAppPreferences(
  ownerId: string,
  patch: Partial<Omit<AppPreferences, 'updatedAt'>>
): PersistedProfileSettingsSnapshot | null {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId) return null;
  const current =
    loadOwnerProfileSettings(safeOwnerId) ?? createEmptyProfileSettingsSnapshot(safeOwnerId);
  const nowISO = new Date().toISOString();
  const next: PersistedProfileSettingsSnapshot = {
    ...current,
    updatedAt: nowISO,
    preferences: {
      ...current.preferences,
      ...patch,
      updatedAt: nowISO,
    },
  };
  return saveOwnerProfileSettings(safeOwnerId, next) ? next : null;
}

export function loadOwnerSupportTicketsSnapshot(
  ownerId: string | null | undefined
): PersistedSupportTicketsSnapshot | null {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId) return null;
  const parsed = readOwnerJsonFile(getSupportTicketsFileName(safeOwnerId));
  return sanitizeSupportTicketsSnapshot(parsed, safeOwnerId);
}

export function saveOwnerSupportTicketsSnapshot(
  ownerId: string | null | undefined,
  snapshot: PersistedSupportTicketsSnapshot
): boolean {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId || snapshot.ownerId !== safeOwnerId) return false;
  const payload: PersistedSupportTicketsSnapshot = {
    ...snapshot,
    ownerId: safeOwnerId,
    updatedAt: new Date().toISOString(),
  };
  return writeOwnerJsonFile(getSupportTicketsFileName(safeOwnerId), payload);
}

export function getOrCreateOwnerSupportSnapshot(ownerId: string): PersistedSupportTicketsSnapshot {
  return loadOwnerSupportTicketsSnapshot(ownerId) ?? createEmptySupportTicketsSnapshot(ownerId);
}
