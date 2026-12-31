import { useCallback, useEffect, useMemo, useState } from 'react';

import { useAuth } from '@/context/auth-context';
import {
  DEFAULT_BUSINESS_SCOPE_KEY,
  createEmptyProfileSettingsSnapshot,
  generateOwnerDisplayId,
} from '@/lib/profile-settings-core';
import {
  loadOwnerProfileSettings,
  updateOwnerAppPreferences,
  updateOwnerBusinessProfile,
  updateOwnerProfileOverrides,
} from '@/lib/profile-settings-storage';
import { createDefaultAppPreferences } from '@/lib/support-constants';
import {
  localSupportTicketRepository,
  type AddSupportTicketReplyInput,
  type CreateSupportTicketInput,
} from '@/lib/support-ticket-service';
import { extractIndianPhoneDigits } from '@/lib/onboarding';
import type {
  AppPreferences,
  BusinessProfileRecord,
  LocalProfileOverrides,
  PersistedProfileSettingsSnapshot,
  SupportTicketRecord,
} from '@/types/profile-support';

type Listener = () => void;
const listeners = new Set<Listener>();

function emitOwnerProfileSettingsChange() {
  listeners.forEach((listener) => listener());
}

export function notifyOwnerProfileSettingsChanged() {
  emitOwnerProfileSettingsChange();
}

export function useOwnerProfileSettings() {
  const { user, profile, signOut } = useAuth();
  const ownerId = user?.id ?? null;
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const handleChange = () => setRevision((value) => value + 1);
    listeners.add(handleChange);
    return () => {
      listeners.delete(handleChange);
    };
  }, []);

  const settingsSnapshot: PersistedProfileSettingsSnapshot | null = useMemo(() => {
    void revision;
    if (!ownerId) return null;
    return loadOwnerProfileSettings(ownerId) ?? createEmptyProfileSettingsSnapshot(ownerId);
  }, [ownerId, revision]);

  const tickets: readonly SupportTicketRecord[] = useMemo(() => {
    void revision;
    if (!ownerId) return [];
    return localSupportTicketRepository.listTickets(ownerId);
  }, [ownerId, revision]);

  const authDisplayName = useMemo(() => {
    if (profile && profile.user_id === ownerId) {
      const parts = [profile.first_name, profile.middle_name, profile.last_name]
        .map((part) => (typeof part === 'string' ? part.trim() : ''))
        .filter(Boolean);
      if (parts.length > 0) return parts.join(' ');
    }
    const metaName =
      typeof user?.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name.trim()
        : typeof user?.user_metadata?.name === 'string'
          ? user.user_metadata.name.trim()
          : '';
    if (metaName) return metaName;
    if (user?.email) {
      return user.email.split('@')[0] ?? 'Owner';
    }
    return 'Owner';
  }, [ownerId, profile, user]);

  const authPhoneDigits = useMemo(() => {
    if (profile && profile.user_id === ownerId) {
      return extractIndianPhoneDigits(profile.phone_number);
    }
    return '';
  }, [ownerId, profile]);

  const authAvatarUrl = useMemo(() => {
    const raw =
      typeof user?.user_metadata?.avatar_url === 'string'
        ? user.user_metadata.avatar_url.trim()
        : typeof user?.user_metadata?.picture === 'string'
          ? user.user_metadata.picture.trim()
          : '';
    return raw || null;
  }, [user]);

  const overrides = settingsSnapshot?.profileOverrides ?? null;
  const effectiveFullName = overrides?.fullName?.trim() || authDisplayName;
  const effectiveAvatarRef = overrides ? overrides.avatarRef : authAvatarUrl;
  const effectivePersonalPhone = overrides?.contactPhone ?? authPhoneDigits;
  const ownerDisplayId = useMemo(() => generateOwnerDisplayId(ownerId), [ownerId]);
  const preferences: AppPreferences = useMemo(
    () => settingsSnapshot?.preferences ?? createDefaultAppPreferences(),
    [settingsSnapshot]
  );

  const getBusinessProfile = useCallback(
    (propertyId?: string | null): BusinessProfileRecord | null => {
      if (!settingsSnapshot) return null;
      const key = propertyId?.trim() || DEFAULT_BUSINESS_SCOPE_KEY;
      return settingsSnapshot.businessProfilesByProperty[key] ?? null;
    },
    [settingsSnapshot]
  );

  const saveProfileOverrides = useCallback(
    (next: Omit<LocalProfileOverrides, 'ownerId' | 'updatedAt'>): boolean => {
      if (!ownerId) return false;
      const updated = updateOwnerProfileOverrides(ownerId, next);
      if (updated) {
        emitOwnerProfileSettingsChange();
        return true;
      }
      return false;
    },
    [ownerId]
  );

  const saveBusinessProfile = useCallback(
    (
      propertyId: string | null | undefined,
      input: Pick<BusinessProfileRecord, 'businessType' | 'businessName' | 'ownerName'>
    ): boolean => {
      if (!ownerId) return false;
      const updated = updateOwnerBusinessProfile(ownerId, propertyId, input);
      if (updated) {
        emitOwnerProfileSettingsChange();
        return true;
      }
      return false;
    },
    [ownerId]
  );

  const savePreferences = useCallback(
    (patch: Partial<Omit<AppPreferences, 'updatedAt'>>): boolean => {
      if (!ownerId) return false;
      const updated = updateOwnerAppPreferences(ownerId, patch);
      if (updated) {
        emitOwnerProfileSettingsChange();
        return true;
      }
      return false;
    },
    [ownerId]
  );

  const createTicket = useCallback(
    (input: CreateSupportTicketInput): SupportTicketRecord | null => {
      if (!ownerId) return null;
      const created = localSupportTicketRepository.createTicket(ownerId, input);
      if (created) {
        emitOwnerProfileSettingsChange();
      }
      return created;
    },
    [ownerId]
  );

  const addTicketReply = useCallback(
    (input: AddSupportTicketReplyInput): SupportTicketRecord | null => {
      if (!ownerId) return null;
      const updated = localSupportTicketRepository.addOwnerReply(ownerId, input);
      if (updated) {
        emitOwnerProfileSettingsChange();
      }
      return updated;
    },
    [ownerId]
  );

  const setTicketClosedState = useCallback(
    (ticketId: string, closed: boolean): SupportTicketRecord | null => {
      if (!ownerId) return null;
      const updated = localSupportTicketRepository.setTicketClosedState(ownerId, ticketId, closed);
      if (updated) {
        emitOwnerProfileSettingsChange();
      }
      return updated;
    },
    [ownerId]
  );

  const getTicketById = useCallback(
    (ticketId: string): SupportTicketRecord | null => {
      if (!ownerId) return null;
      return localSupportTicketRepository.getTicketById(ownerId, ticketId);
    },
    [ownerId]
  );

  return {
    ownerId,
    ownerDisplayId,
    user,
    profile,
    signOut,
    authEmail: user?.email ?? '',
    authDisplayName,
    authPhoneDigits,
    authAvatarUrl,
    overrides,
    effectiveFullName,
    effectiveAvatarRef,
    effectivePersonalPhone,
    preferences,
    tickets,
    getBusinessProfile,
    saveProfileOverrides,
    saveBusinessProfile,
    savePreferences,
    createTicket,
    addTicketReply,
    setTicketClosedState,
    getTicketById,
  };
}
