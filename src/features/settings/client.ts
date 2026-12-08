import {
  initializeSupabaseClient,
  SupabaseConfigurationError,
  type PropertyStatus,
} from '@/lib/supabase';

import {
  OWNED_PROPERTY_SELECT_COLUMNS,
  PROFILE_SELECT_COLUMNS,
} from './repository';
import type {
  PropertyCreateColumnsInsert,
  PropertyEditableColumnsUpdate,
  SettingsAdapterResolverResult,
  SettingsDataAdapter,
} from './types';

/**
 * Runtime Supabase adapter for Stage 12 Phase 6 settings & property operations.
 * Isolated from pure repository/controller modules so Bun unit tests execute
 * without loading React Native native bindings.
 */
export function resolveSingletonSettingsAdapter(): SettingsAdapterResolverResult {
  const initResult = initializeSupabaseClient();
  if (!initResult.ok) {
    return {
      ok: false,
      error: new SupabaseConfigurationError(
        initResult.message,
        initResult.issues
      ),
      message: initResult.message,
    };
  }

  const supabase = initResult.client;

  const adapter: SettingsDataAdapter = {
    async selectOwnProfile(userId: string) {
      const res = await supabase
        .from('profiles')
        .select(PROFILE_SELECT_COLUMNS)
        .eq('id', userId)
        .limit(1);
      return { data: res.data, error: res.error };
    },

    async updateOwnProfileFullName(userId: string, fullName: string) {
      const res = await supabase
        .from('profiles')
        .update({ full_name: fullName })
        .eq('id', userId)
        .select(PROFILE_SELECT_COLUMNS);
      return { data: res.data, error: res.error };
    },

    async selectOwnedPropertyById(ownerUserId: string, propertyId: string) {
      const res = await supabase
        .from('properties')
        .select(OWNED_PROPERTY_SELECT_COLUMNS)
        .eq('id', propertyId)
        .eq('owner_user_id', ownerUserId)
        .limit(1);
      return { data: res.data, error: res.error };
    },

    async selectOwnedArchivedProperties(ownerUserId: string) {
      const res = await supabase
        .from('properties')
        .select(OWNED_PROPERTY_SELECT_COLUMNS)
        .eq('owner_user_id', ownerUserId)
        .eq('status', 'archived')
        .order('updated_at', { ascending: false })
        .order('id', { ascending: true });
      return { data: res.data, error: res.error };
    },

    async updateOwnedPropertyDetails(
      ownerUserId: string,
      propertyId: string,
      values: PropertyEditableColumnsUpdate
    ) {
      const res = await supabase
        .from('properties')
        .update({
          name: values.name,
          address_line: values.address_line,
          locality: values.locality,
          city: values.city,
          state: values.state,
          postal_code: values.postal_code,
        })
        .eq('id', propertyId)
        .eq('owner_user_id', ownerUserId)
        .select(OWNED_PROPERTY_SELECT_COLUMNS);
      return { data: res.data, error: res.error };
    },

    async insertOwnedProperty(values: PropertyCreateColumnsInsert) {
      const res = await supabase
        .from('properties')
        .insert({
          owner_user_id: values.owner_user_id,
          name: values.name,
          address_line: values.address_line,
          locality: values.locality,
          city: values.city,
          state: values.state,
          postal_code: values.postal_code,
          country_code: values.country_code,
          timezone: values.timezone,
          currency_code: values.currency_code,
          status: values.status,
        })
        .select(OWNED_PROPERTY_SELECT_COLUMNS);
      return { data: res.data, error: res.error };
    },

    async updateOwnedPropertyStatus(
      ownerUserId: string,
      propertyId: string,
      expectedCurrentStatus: PropertyStatus,
      nextStatus: PropertyStatus
    ) {
      const res = await supabase
        .from('properties')
        .update({ status: nextStatus })
        .eq('id', propertyId)
        .eq('owner_user_id', ownerUserId)
        .eq('status', expectedCurrentStatus)
        .select(OWNED_PROPERTY_SELECT_COLUMNS);
      return { data: res.data, error: res.error };
    },

    async selectActiveStayIds(propertyId: string) {
      const res = await supabase
        .from('tenant_stays')
        .select('id')
        .eq('property_id', propertyId)
        .eq('status', 'active');
      return { data: res.data, error: res.error };
    },

    async selectActiveAgreementIds(propertyId: string) {
      const res = await supabase
        .from('rent_agreements')
        .select('id')
        .eq('property_id', propertyId)
        .eq('status', 'active');
      return { data: res.data, error: res.error };
    },

    async selectOpenDepositIds(propertyId: string) {
      const res = await supabase
        .from('security_deposits')
        .select('id')
        .eq('property_id', propertyId)
        .eq('status', 'open');
      return { data: res.data, error: res.error };
    },
  };

  return { ok: true, adapter };
}
