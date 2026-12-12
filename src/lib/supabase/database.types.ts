/**
 * Migration-derived TypeScript schema contract for BinRo PG `public` schema.
 *
 * Source of truth: SQL migrations from Stage 02 through Stage 14C:
 * - supabase/migrations/20261129204500_stage_02_core_foundation.sql
 * - supabase/migrations/20261129210000_stage_02a_hardening.sql
 * - supabase/migrations/20261129211500_stage_02a_1_update_and_correlation_fix.sql
 * - supabase/migrations/20261130052000_stage_03_tenants_and_occupancy.sql
 * - supabase/migrations/20261130080000_stage_03a_occupied_reassignment_guards.sql
 * - supabase/migrations/20261130100000_stage_04_rent_agreements_and_calculations.sql
 * - supabase/migrations/20261130120000_stage_04a_trigger_owner_auth_order.sql
 * - supabase/migrations/20261201100000_stage_05a_financial_schema_and_security.sql
 * - supabase/migrations/20261201120000_stage_05b_financial_rpcs_and_reconciliation.sql
 * - supabase/migrations/20261201130000_stage_05b_1_allocation_parser_runtime_fix.sql
 * - supabase/migrations/20261205020000_stage_07e_owner_onboarding.sql
 * - supabase/migrations/20261205035000_stage_07e_1_onboarding_hardening.sql
 * - supabase/migrations/20261205050000_stage_07e_2_deterministic_first_property.sql
 * - supabase/migrations/20261205063000_stage_07f_warden_invitations.sql
 * - supabase/migrations/20261208100000_stage_12_phase5_warden_roster_and_lifecycle.sql
 * - supabase/migrations/20261208120000_stage_13_property_archival_guard.sql
 * - supabase/migrations/20261208140000_stage_13a_activate_rent_agreement_rpc.sql
 * - supabase/migrations/20261208160000_stage_13b_agreement_write_path_closure.sql
 * - supabase/migrations/20261208180000_stage_13c_agreement_role_split_and_trigger_guards.sql
 * - supabase/migrations/20261208200000_stage_13d_agreement_delete_trigger_closure.sql
 * - supabase/migrations/20261209100000_stage_14a_admin_businesses_pending_owners.sql
 * - supabase/migrations/20261209110000_stage_14b_subscriptions_and_payments.sql
 * - supabase/migrations/20261209120000_stage_14c_granular_warden_permissions.sql
 * - supabase/migrations/20261210120000_stage_16_ownership_transfer.sql
 * - supabase/migrations/20261210130000_stage_16a1_read_rpcs.sql
 *
 * Security notes:
 * - Unexposed `app_private` tables, triggers, and helpers are intentionally excluded.
 * - Tables without client `INSERT` / `UPDATE` grants (or revoked in Stage 07F/14) type
 *   `Insert: never` and/or `Update: never` so unauthorized direct table mutations
 *   fail at compile time.
 * - Internal `admin_*` RPCs are `service_role` only in PostgreSQL and must never be
 *   invoked with client anon/authenticated credentials.
 */

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type PropertyStatus = 'active' | 'archived';
export type PropertyMemberRole = 'warden';
export type PropertyMemberStatus = 'invited' | 'active' | 'suspended' | 'revoked';
export type TenantStatus = 'active' | 'archived';
export type TenantStayStatus = 'active' | 'vacated' | 'transferred';
export type BillingCycle = 'monthly' | 'daily';
export type RentAgreementStatus = 'draft' | 'active' | 'ended' | 'cancelled';
export type RentBillingPeriodStatus = 'calculated' | 'superseded';
export type PaymentStatus = 'posted' | 'reversed';
export type PaymentAllocationStatus = 'active' | 'reversed';
export type PaymentAllocationSource = 'manual' | 'reconciliation';
export type SecurityDepositStatus = 'open' | 'settled';
export type SecurityDepositTransactionType = 'receipt' | 'deduction' | 'refund';
export type SecurityDepositTransactionStatus = 'posted' | 'reversed';
export type FinancialAuditEntityType =
  | 'payment'
  | 'payment_allocation'
  | 'security_deposit'
  | 'security_deposit_transaction'
  | 'billing_period';

export type BusinessStatus = 'pending_owner' | 'active' | 'suspended' | 'archived';
export type BusinessOnboardingStatus =
  | 'not_applicable'
  | 'pending_verification'
  | 'onboarding_sent'
  | 'verified'
  | 'accepted'
  | 'rejected'
  | 'cancelled';
export type PendingOwnerRegistrationStatus =
  | 'pending_verification'
  | 'onboarding_sent'
  | 'verified'
  | 'accepted'
  | 'rejected'
  | 'cancelled';
export type PendingOwnerOnboardingChannel =
  | 'manual'
  | 'sms_link'
  | 'whatsapp_link'
  | 'email'
  | 'in_person';
export type SubscriptionStatus =
  | 'pending'
  | 'trial'
  | 'active'
  | 'expired'
  | 'suspended'
  | 'cancelled';
export type SubscriptionAccessPolicy = 'full_access' | 'read_only_grace' | 'blocked';
export type SubscriptionPaymentMethod =
  | 'upi'
  | 'bank_transfer'
  | 'razorpay'
  | 'stripe'
  | 'cash'
  | 'other';
export type SubscriptionPaymentVerificationStatus =
  | 'recorded'
  | 'pending_verification'
  | 'verified'
  | 'rejected'
  | 'reversed'
  | 'refunded';
export type SubscriptionPaymentRecorderType = 'internal_admin' | 'owner' | 'system';
export type WardenFeatureKey =
  | 'tenant_management'
  | 'room_bed_management'
  | 'occupancy_management'
  | 'rent_agreement_operations'
  | 'pg_payment_operations'
  | 'reports'
  | 'staff_management'
  | 'subscription_management'
  | 'internal_payment_verification'
  | 'business_administration';
export type WardenAccessLevel = 'edit' | 'view_only' | 'none';

export type CalculateRentPeriodPreviewRow = {
  occupied_days: number;
  denominator_days: number;
  due_date: string;
  calculated_amount_paise: number;
  term_slices: Json;
};

export type PreviewAgreementRentScheduleRow = {
  period_start: string;
  period_end_exclusive: string;
  due_date: string;
  occupied_days: number;
  denominator_days: number;
  calculated_amount_paise: number;
  term_slices: Json;
};

export type PropertyWardenInvitationRpcRow = {
  id: string;
  property_id: string;
  invited_phone_e164: string;
  status: string;
  is_expired: boolean;
  created_by: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  accepted_by: string | null;
  revoked_at: string | null;
  revoked_by: string | null;
};

export type PropertyWardenRosterRpcRow = {
  membership_id: string;
  property_id: string;
  user_id: string;
  role: string;
  status: string;
  full_name: string | null;
  phone_e164: string | null;
  invited_by: string | null;
  joined_at: string;
  updated_at: string;
  invitation_accepted_at: string | null;
};

export type PlatformAuditLogRpcRow = {
  id: string;
  entity_type: string;
  entity_id: string;
  business_id: string | null;
  property_id: string | null;
  action: string;
  actor_type: string;
  actor_admin_id: string | null;
  actor_user_id: string | null;
  previous_state: Json | null;
  new_state: Json | null;
  reason: string | null;
  metadata: Json;
  created_at: string;
};

export type PropertyWardenPermissionRpcRow = {
  permission_id: string;
  property_id: string;
  membership_id: string;
  user_id: string;
  member_status: string;
  feature_key: WardenFeatureKey;
  access_level: WardenAccessLevel;
  updated_by: string | null;
  updated_at: string;
};

export type PropertyStaffSummaryRpcRow = {
  membership_id: string;
  role: string;
  status: string;
  full_name: string | null;
};

export type OwnershipTransferStatus =
  | 'pending_acceptance'
  | 'accepted'
  | 'cancelled'
  | 'expired';

export type PendingOwnershipTransferRpcRow = {
  transfer_id: string;
  business_id: string;
  business_name: string;
  legal_name: string | null;
  target_owner_name: string | null;
  target_owner_phone_e164: string;
  status: OwnershipTransferStatus;
  property_count: number;
  property_names: string[];
  expires_at: string;
  created_at: string;
};

export interface OperatorStatusRpcPayload {
  is_operator: boolean;
}

export interface OperatorManagedBusinessCreateRpcPayload {
  business_id: string;
  business_name: string;
  legal_name: string | null;
  property_id: string;
  property_name: string;
  owner_user_id: string;
  subscription_id: string;
  subscription_status: 'trial';
  plan_code: 'trial_14d';
  trial_ends_at: string;
  created_at: string;
}

export interface InitiatedOwnershipTransferRpcPayload {
  transfer_id: string;
  business_id: string;
  business_name: string;
  from_owner_user_id: string;
  target_owner_phone_e164: string;
  target_owner_name: string | null;
  property_count: number;
  status: 'pending_acceptance';
  expires_at: string;
}

export interface CancelledOwnershipTransferRpcPayload {
  transfer_id: string;
  business_id: string;
  status: 'cancelled';
  cancelled_at: string;
}

export interface AcceptedOwnershipTransferRpcPayload {
  transfer_id: string;
  business_id: string;
  business_name: string;
  previous_owner_user_id: string;
  owner_user_id: string;
  property_ids: string[];
  first_property_id: string;
  revoked_warden_membership_count: number;
  status: 'accepted';
  accepted_at: string;
}

export type BusinessOwnershipTransferRecoveryRpcPayload =
  | {
      has_transfer: false;
      business_id: string;
      business_name: string;
      business_status: BusinessStatus;
      property_count: number;
      transfer_id: null;
      status: null;
      is_actionable_pending: false;
      is_expired: false;
      can_cancel: false;
      target_owner_phone_e164: null;
      target_owner_name: null;
      reason: null;
      expires_at: null;
      accepted_at: null;
      cancelled_at: null;
      created_at: null;
      updated_at: null;
    }
  | {
      has_transfer: true;
      business_id: string;
      business_name: string;
      business_status: BusinessStatus;
      property_count: number;
      transfer_id: string;
      status: OwnershipTransferStatus;
      is_actionable_pending: boolean;
      is_expired: boolean;
      can_cancel: boolean;
      target_owner_phone_e164: string;
      target_owner_name: string | null;
      reason: string | null;
      expires_at: string;
      accepted_at: string | null;
      cancelled_at: string | null;
      created_at: string;
      updated_at: string;
    };

export type AuthenticatedAccountStateKey =
  | 'blocked'
  | 'active_owner'
  | 'active_warden'
  | 'incoming_transfer_pending'
  | 'pending_owner_claim'
  | 'archived_owner'
  | 'owner_onboarding_required'
  | 'warden_inactive'
  | 'owner_registration_required';

export type RecommendedAuthDestination =
  | '/'
  | '/onboarding'
  | '/sign-up'
  | '/ownership-transfer'
  | '/no-access';

export interface AuthenticatedAccountStateRpcPayload {
  user_id: string;
  phone_e164: string | null;
  phone_confirmed: boolean;
  full_name: string | null;
  has_owner_registration: boolean;
  owned_active_property_count: number;
  owned_archived_property_count: number;
  active_warden_membership_count: number;
  inactive_warden_membership_count: number;
  pending_incoming_transfer_count: number;
  pending_owner_claim_count: number;
  is_blocked: boolean;
  can_access_dashboard: boolean;
  account_state: AuthenticatedAccountStateKey;
  recommended_destination: RecommendedAuthDestination;
}

export interface RegisterVerifiedOwnerRpcPayload {
  status: 'registered' | 'already_registered' | 'pending_owner_claim';
  already_registered: boolean;
  existing_role: 'owner' | 'warden' | 'pending_owner' | null;
  user_id: string;
  phone_e164: string;
  full_name: string | null;
  has_owner_registration: boolean;
  onboarding_completed: boolean;
  can_access_dashboard: boolean;
  account_state: AuthenticatedAccountStateKey;
  recommended_destination: RecommendedAuthDestination;
}

export type WardenOnboardingLinkStatus =
  | 'pending'
  | 'expired'
  | 'revoked'
  | 'accepted'
  | 'inactive_property'
  | 'invalid';

export interface ResolveWardenOnboardingLinkRpcPayload {
  valid: boolean;
  status: WardenOnboardingLinkStatus;
  property_id: string | null;
  property_name: string | null;
  expires_at: string | null;
}

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string | null;
          phone_e164: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: {
          full_name?: string | null;
        };
        Relationships: [];
      };
      properties: {
        Row: {
          id: string;
          owner_user_id: string | null;
          name: string;
          address_line: string | null;
          locality: string | null;
          city: string | null;
          state: string | null;
          postal_code: string | null;
          country_code: string;
          timezone: string;
          currency_code: string;
          status: PropertyStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_user_id?: string;
          name: string;
          address_line?: string | null;
          locality?: string | null;
          city?: string | null;
          state?: string | null;
          postal_code?: string | null;
          country_code?: string;
          timezone?: string;
          currency_code?: string;
          status?: PropertyStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          address_line?: string | null;
          locality?: string | null;
          city?: string | null;
          state?: string | null;
          postal_code?: string | null;
          country_code?: string;
          timezone?: string;
          currency_code?: string;
          status?: PropertyStatus;
        };
        Relationships: [];
      };
      property_members: {
        Row: {
          id: string;
          property_id: string;
          user_id: string;
          role: PropertyMemberRole;
          status: PropertyMemberStatus;
          invited_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: {
          status?: PropertyMemberStatus;
        };
        Relationships: [
          {
            foreignKeyName: 'property_members_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
        ];
      };
      buildings: {
        Row: {
          id: string;
          property_id: string;
          name: string;
          is_active: boolean;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          name: string;
          is_active?: boolean;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          name?: string;
          is_active?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'buildings_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
        ];
      };
      floors: {
        Row: {
          id: string;
          property_id: string;
          building_id: string;
          floor_label: string;
          sort_order: number;
          is_active: boolean;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          building_id: string;
          floor_label: string;
          sort_order?: number;
          is_active?: boolean;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          building_id?: string;
          floor_label?: string;
          sort_order?: number;
          is_active?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'floors_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'floors_building_property_fkey';
            columns: ['building_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'buildings';
            referencedColumns: ['id', 'property_id'];
          },
        ];
      };
      rooms: {
        Row: {
          id: string;
          property_id: string;
          floor_id: string;
          room_label: string;
          is_active: boolean;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          floor_id: string;
          room_label: string;
          is_active?: boolean;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          floor_id?: string;
          room_label?: string;
          is_active?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'rooms_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rooms_floor_property_fkey';
            columns: ['floor_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'floors';
            referencedColumns: ['id', 'property_id'];
          },
        ];
      };
      beds: {
        Row: {
          id: string;
          property_id: string;
          room_id: string;
          bed_label: string;
          is_active: boolean;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          room_id: string;
          bed_label: string;
          is_active?: boolean;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          room_id?: string;
          bed_label?: string;
          is_active?: boolean;
        };
        Relationships: [
          {
            foreignKeyName: 'beds_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'beds_room_property_fkey';
            columns: ['room_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'rooms';
            referencedColumns: ['id', 'property_id'];
          },
        ];
      };
      tenants: {
        Row: {
          id: string;
          property_id: string;
          full_name: string;
          phone_e164: string | null;
          alternate_phone_e164: string | null;
          emergency_contact_name: string | null;
          emergency_contact_phone_e164: string | null;
          notes: string | null;
          status: TenantStatus;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          full_name: string;
          phone_e164?: string | null;
          alternate_phone_e164?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone_e164?: string | null;
          notes?: string | null;
          status?: TenantStatus;
          created_by?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          full_name?: string;
          phone_e164?: string | null;
          alternate_phone_e164?: string | null;
          emergency_contact_name?: string | null;
          emergency_contact_phone_e164?: string | null;
          notes?: string | null;
          status?: TenantStatus;
        };
        Relationships: [
          {
            foreignKeyName: 'tenants_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
        ];
      };
      tenant_stays: {
        Row: {
          id: string;
          property_id: string;
          tenant_id: string;
          bed_id: string;
          previous_stay_id: string | null;
          check_in_date: string;
          check_out_date: string | null;
          status: TenantStayStatus;
          notes: string | null;
          created_by: string;
          closed_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          property_id: string;
          tenant_id: string;
          bed_id: string;
          previous_stay_id?: string | null;
          check_in_date: string;
          check_out_date?: string | null;
          status?: TenantStayStatus;
          notes?: string | null;
          created_by?: string;
          closed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          check_out_date?: string | null;
          status?: TenantStayStatus;
          notes?: string | null;
          closed_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: 'tenant_stays_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'tenant_stays_tenant_property_fkey';
            columns: ['tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'tenants';
            referencedColumns: ['id', 'property_id'];
          },
          {
            foreignKeyName: 'tenant_stays_bed_property_fkey';
            columns: ['bed_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'beds';
            referencedColumns: ['id', 'property_id'];
          },
          {
            foreignKeyName: 'tenant_stays_previous_stay_property_fkey';
            columns: ['previous_stay_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'tenant_stays';
            referencedColumns: ['id', 'property_id'];
          },
        ];
      };
      rent_agreements: {
        Row: {
          id: string;
          property_id: string;
          tenant_id: string;
          stay_id: string;
          agreement_number: string | null;
          billing_cycle: BillingCycle;
          start_date: string;
          end_date: string | null;
          due_day: number;
          status: RentAgreementStatus;
          notes: string | null;
          created_by: string;
          updated_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'rent_agreements_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rent_agreements_stay_tenant_property_fkey';
            columns: ['stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'tenant_stays';
            referencedColumns: ['id', 'tenant_id', 'property_id'];
          },
        ];
      };
      rent_agreement_terms: {
        Row: {
          id: string;
          property_id: string;
          agreement_id: string;
          effective_from: string;
          rent_amount_paise: number;
          notes: string | null;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'rent_agreement_terms_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rent_agreement_terms_agreement_property_fkey';
            columns: ['agreement_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'rent_agreements';
            referencedColumns: ['id', 'property_id'];
          },
        ];
      };
      rent_billing_periods: {
        Row: {
          id: string;
          property_id: string;
          agreement_id: string;
          stay_id: string;
          tenant_id: string;
          billing_cycle: BillingCycle;
          period_start: string;
          period_end_exclusive: string;
          due_date: string;
          occupied_days: number;
          denominator_days: number;
          calculated_amount_paise: number;
          term_slices: Json;
          status: RentBillingPeriodStatus;
          created_by: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'rent_billing_periods_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'rent_billing_periods_agreement_scope_fkey';
            columns: ['agreement_id', 'stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'rent_agreements';
            referencedColumns: ['id', 'stay_id', 'tenant_id', 'property_id'];
          },
        ];
      };
      payment_methods: {
        Row: {
          code: string;
          label: string;
          requires_reference: boolean;
          is_active: boolean;
          sort_order: number;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      payments: {
        Row: {
          id: string;
          property_id: string;
          stay_id: string;
          tenant_id: string;
          payment_date: string;
          amount_paise: number;
          payment_method_code: string;
          reference: string | null;
          notes: string | null;
          status: PaymentStatus;
          supersedes_payment_id: string | null;
          reversed_at: string | null;
          reversed_by: string | null;
          reversal_reason: string | null;
          idempotency_key: string | null;
          idempotency_request_hash: string | null;
          recorded_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'payments_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payments_stay_tenant_property_fkey';
            columns: ['stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'tenant_stays';
            referencedColumns: ['id', 'tenant_id', 'property_id'];
          },
          {
            foreignKeyName: 'payments_payment_method_code_fkey';
            columns: ['payment_method_code'];
            isOneToOne: false;
            referencedRelation: 'payment_methods';
            referencedColumns: ['code'];
          },
          {
            foreignKeyName: 'payments_supersedes_payment_scope_fkey';
            columns: ['supersedes_payment_id', 'stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id', 'stay_id', 'tenant_id', 'property_id'];
          },
        ];
      };
      payment_allocations: {
        Row: {
          id: string;
          payment_id: string;
          billing_period_id: string;
          stay_id: string;
          tenant_id: string;
          property_id: string;
          amount_paise: number;
          status: PaymentAllocationStatus;
          allocation_source: PaymentAllocationSource;
          reconciled_from_allocation_id: string | null;
          reversed_at: string | null;
          reversed_by: string | null;
          reversal_reason: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'payment_allocations_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'payment_allocations_payment_scope_fkey';
            columns: ['payment_id', 'stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id', 'stay_id', 'tenant_id', 'property_id'];
          },
          {
            foreignKeyName: 'payment_allocations_period_scope_fkey';
            columns: ['billing_period_id', 'stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'rent_billing_periods';
            referencedColumns: ['id', 'stay_id', 'tenant_id', 'property_id'];
          },
          {
            foreignKeyName: 'payment_allocations_reconciled_from_scope_fkey';
            columns: ['reconciled_from_allocation_id', 'stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'payment_allocations';
            referencedColumns: ['id', 'stay_id', 'tenant_id', 'property_id'];
          },
        ];
      };
      security_deposits: {
        Row: {
          id: string;
          property_id: string;
          stay_id: string;
          tenant_id: string;
          expected_amount_paise: number | null;
          status: SecurityDepositStatus;
          notes: string | null;
          settled_at: string | null;
          settled_by: string | null;
          settlement_notes: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'security_deposits_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'security_deposits_stay_tenant_property_fkey';
            columns: ['stay_id', 'tenant_id', 'property_id'];
            isOneToOne: true;
            referencedRelation: 'tenant_stays';
            referencedColumns: ['id', 'tenant_id', 'property_id'];
          },
        ];
      };
      security_deposit_transactions: {
        Row: {
          id: string;
          deposit_id: string;
          property_id: string;
          stay_id: string;
          tenant_id: string;
          transaction_type: SecurityDepositTransactionType;
          transaction_date: string;
          amount_paise: number;
          payment_method_code: string | null;
          reference: string | null;
          reason: string | null;
          status: SecurityDepositTransactionStatus;
          reversed_at: string | null;
          reversed_by: string | null;
          reversal_reason: string | null;
          idempotency_key: string | null;
          idempotency_request_hash: string | null;
          recorded_by: string;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'security_deposit_transactions_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'security_deposit_tx_deposit_scope_fkey';
            columns: ['deposit_id', 'stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'security_deposits';
            referencedColumns: ['id', 'stay_id', 'tenant_id', 'property_id'];
          },
          {
            foreignKeyName: 'security_deposit_transactions_payment_method_code_fkey';
            columns: ['payment_method_code'];
            isOneToOne: false;
            referencedRelation: 'payment_methods';
            referencedColumns: ['code'];
          },
        ];
      };
      financial_audit_logs: {
        Row: {
          id: string;
          property_id: string;
          stay_id: string;
          tenant_id: string;
          correlation_id: string;
          transaction_xid: string;
          entity_type: FinancialAuditEntityType;
          entity_id: string;
          payment_id: string | null;
          payment_allocation_id: string | null;
          security_deposit_id: string | null;
          security_deposit_transaction_id: string | null;
          billing_period_id: string | null;
          action: string;
          amount_paise: number | null;
          actor_id: string;
          reason: string | null;
          before_data: Json | null;
          after_data: Json;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'financial_audit_logs_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'financial_audit_logs_stay_tenant_property_fkey';
            columns: ['stay_id', 'tenant_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'tenant_stays';
            referencedColumns: ['id', 'tenant_id', 'property_id'];
          },
          {
            foreignKeyName: 'financial_audit_logs_payment_id_fkey';
            columns: ['payment_id'];
            isOneToOne: false;
            referencedRelation: 'payments';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'financial_audit_logs_payment_allocation_id_fkey';
            columns: ['payment_allocation_id'];
            isOneToOne: false;
            referencedRelation: 'payment_allocations';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'financial_audit_logs_security_deposit_id_fkey';
            columns: ['security_deposit_id'];
            isOneToOne: false;
            referencedRelation: 'security_deposits';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'financial_audit_logs_security_deposit_transaction_id_fkey';
            columns: ['security_deposit_transaction_id'];
            isOneToOne: false;
            referencedRelation: 'security_deposit_transactions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'financial_audit_logs_billing_period_id_fkey';
            columns: ['billing_period_id'];
            isOneToOne: false;
            referencedRelation: 'rent_billing_periods';
            referencedColumns: ['id'];
          },
        ];
      };
      businesses: {
        Row: {
          id: string;
          name: string;
          legal_name: string | null;
          status: BusinessStatus;
          owner_user_id: string | null;
          onboarding_status: BusinessOnboardingStatus;
          created_by_admin_id: string | null;
          created_by_user_id: string | null;
          claimed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      business_properties: {
        Row: {
          property_id: string;
          business_id: string;
          created_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'business_properties_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: true;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'business_properties_business_id_fkey';
            columns: ['business_id'];
            isOneToOne: false;
            referencedRelation: 'businesses';
            referencedColumns: ['id'];
          },
        ];
      };
      pending_owner_registrations: {
        Row: {
          id: string;
          business_id: string;
          pending_phone_e164: string;
          pending_owner_name: string | null;
          status: PendingOwnerRegistrationStatus;
          onboarding_channel: PendingOwnerOnboardingChannel | null;
          onboarding_sent_at: string | null;
          verified_at: string | null;
          accepted_at: string | null;
          rejected_at: string | null;
          cancelled_at: string | null;
          claimed_by_user_id: string | null;
          created_by_admin_id: string;
          cancelled_by_admin_id: string | null;
          rejection_or_cancel_reason: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'pending_owner_registrations_business_id_fkey';
            columns: ['business_id'];
            isOneToOne: false;
            referencedRelation: 'businesses';
            referencedColumns: ['id'];
          },
        ];
      };
      subscription_plans: {
        Row: {
          id: string;
          code: string;
          name: string;
          description: string | null;
          price_paise: number;
          currency_code: string;
          billing_duration_days: number;
          trial_days: number;
          is_active: boolean;
          features: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [];
      };
      subscriptions: {
        Row: {
          id: string;
          business_id: string;
          property_id: string | null;
          plan_id: string;
          status: SubscriptionStatus;
          start_date: string | null;
          end_date: string | null;
          trial_starts_at: string | null;
          trial_ends_at: string | null;
          is_complimentary_trial: boolean;
          notes: string | null;
          created_by_admin_id: string | null;
          updated_by_admin_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'subscriptions_business_id_fkey';
            columns: ['business_id'];
            isOneToOne: false;
            referencedRelation: 'businesses';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'subscriptions_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'subscriptions_plan_id_fkey';
            columns: ['plan_id'];
            isOneToOne: false;
            referencedRelation: 'subscription_plans';
            referencedColumns: ['id'];
          },
        ];
      };
      subscription_payments: {
        Row: {
          id: string;
          subscription_id: string;
          business_id: string;
          amount_paise: number;
          currency_code: string;
          payment_date: string;
          payment_method: SubscriptionPaymentMethod;
          provider: string | null;
          provider_payment_ref: string | null;
          transaction_reference: string | null;
          verification_status: SubscriptionPaymentVerificationStatus;
          recorded_by_type: SubscriptionPaymentRecorderType;
          recorded_by_user_id: string | null;
          recorded_by_admin_id: string | null;
          verified_by_admin_id: string | null;
          verified_at: string | null;
          rejection_or_reversal_reason: string | null;
          notes: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'subscription_payments_subscription_id_fkey';
            columns: ['subscription_id'];
            isOneToOne: false;
            referencedRelation: 'subscriptions';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'subscription_payments_business_id_fkey';
            columns: ['business_id'];
            isOneToOne: false;
            referencedRelation: 'businesses';
            referencedColumns: ['id'];
          },
        ];
      };
      property_member_permissions: {
        Row: {
          id: string;
          property_id: string;
          membership_id: string;
          feature_key: WardenFeatureKey;
          access_level: WardenAccessLevel;
          updated_by: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: never;
        Update: never;
        Relationships: [
          {
            foreignKeyName: 'property_member_permissions_property_id_fkey';
            columns: ['property_id'];
            isOneToOne: false;
            referencedRelation: 'properties';
            referencedColumns: ['id'];
          },
          {
            foreignKeyName: 'property_member_permissions_member_property_fk';
            columns: ['membership_id', 'property_id'];
            isOneToOne: false;
            referencedRelation: 'property_members';
            referencedColumns: ['id', 'property_id'];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      transfer_tenant_bed: {
        Args: {
          p_stay_id: string;
          p_target_bed_id: string;
          p_transfer_date: string;
          p_notes?: string | null;
        };
        Returns: string;
      };
      calculate_rent_period_preview: {
        Args: {
          p_billing_cycle: string;
          p_agreement_start: string;
          p_agreement_end_exclusive: string | null;
          p_due_day: number;
          p_period_start: string;
          p_period_end_exclusive: string;
          p_terms: Json;
        };
        Returns: CalculateRentPeriodPreviewRow[];
      };
      preview_agreement_rent_schedule: {
        Args: {
          p_agreement_id: string;
          p_through_date_exclusive: string;
        };
        Returns: PreviewAgreementRentScheduleRow[];
      };
      create_rent_agreement: {
        Args: {
          p_property_id: string;
          p_stay_id: string;
          p_billing_cycle: string;
          p_start_date: string;
          p_rent_amount_paise: number;
          p_due_day?: number;
          p_end_date?: string | null;
          p_agreement_number?: string | null;
          p_activate?: boolean;
          p_notes?: string | null;
          p_term_notes?: string | null;
        };
        Returns: string;
      };
      activate_rent_agreement: {
        Args: {
          p_property_id: string;
          p_agreement_id: string;
        };
        Returns: Database['public']['Tables']['rent_agreements']['Row'][];
      };
      update_draft_rent_agreement: {
        Args: {
          p_property_id: string;
          p_agreement_id: string;
          p_billing_cycle?: string | null;
          p_start_date?: string | null;
          p_end_date?: string | null;
          p_clear_end_date?: boolean;
          p_due_day?: number | null;
          p_agreement_number?: string | null;
          p_clear_agreement_number?: boolean;
          p_notes?: string | null;
          p_clear_notes?: boolean;
        };
        Returns: Database['public']['Tables']['rent_agreements']['Row'][];
      };
      cancel_draft_rent_agreement: {
        Args: {
          p_property_id: string;
          p_agreement_id: string;
        };
        Returns: Database['public']['Tables']['rent_agreements']['Row'][];
      };
      end_rent_agreement: {
        Args: {
          p_property_id: string;
          p_agreement_id: string;
          p_end_date: string | null;
        };
        Returns: Database['public']['Tables']['rent_agreements']['Row'][];
      };
      add_rent_agreement_term: {
        Args: {
          p_property_id: string;
          p_agreement_id: string;
          p_effective_from: string;
          p_rent_amount_paise: number;
          p_notes?: string | null;
        };
        Returns: Database['public']['Tables']['rent_agreement_terms']['Row'][];
      };
      update_draft_rent_agreement_term: {
        Args: {
          p_property_id: string;
          p_agreement_id: string;
          p_term_id: string;
          p_effective_from?: string | null;
          p_rent_amount_paise?: number | null;
          p_notes?: string | null;
          p_clear_notes?: boolean;
        };
        Returns: Database['public']['Tables']['rent_agreement_terms']['Row'][];
      };
      generate_rent_billing_periods: {
        Args: {
          p_agreement_id: string;
          p_through_date_exclusive: string;
        };
        Returns: number;
      };
      record_rent_payment: {
        Args: {
          p_stay_id: string;
          p_payment_date: string;
          p_amount_paise: number;
          p_payment_method_code: string;
          p_reference?: string | null;
          p_notes?: string | null;
          p_allocations?: Json | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      allocate_payment_to_period: {
        Args: {
          p_payment_id: string;
          p_billing_period_id: string;
          p_amount_paise: number;
        };
        Returns: string;
      };
      reverse_payment_allocation: {
        Args: {
          p_allocation_id: string;
          p_reversal_reason: string;
        };
        Returns: undefined;
      };
      reverse_rent_payment: {
        Args: {
          p_payment_id: string;
          p_reversal_reason: string;
        };
        Returns: undefined;
      };
      record_replacement_payment: {
        Args: {
          p_supersedes_payment_id: string;
          p_payment_date: string;
          p_amount_paise: number;
          p_payment_method_code: string;
          p_reference?: string | null;
          p_notes?: string | null;
          p_allocations?: Json | null;
        };
        Returns: string;
      };
      create_security_deposit: {
        Args: {
          p_stay_id: string;
          p_expected_amount_paise?: number | null;
          p_notes?: string | null;
        };
        Returns: string;
      };
      record_security_deposit_receipt: {
        Args: {
          p_deposit_id: string;
          p_transaction_date: string;
          p_amount_paise: number;
          p_payment_method_code: string;
          p_reference?: string | null;
          p_reason?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: string;
      };
      record_security_deposit_deduction: {
        Args: {
          p_deposit_id: string;
          p_transaction_date: string;
          p_amount_paise: number;
          p_reason: string;
        };
        Returns: string;
      };
      record_security_deposit_refund: {
        Args: {
          p_deposit_id: string;
          p_transaction_date: string;
          p_amount_paise: number;
          p_payment_method_code: string;
          p_reference?: string | null;
          p_reason?: string | null;
        };
        Returns: string;
      };
      reverse_security_deposit_transaction: {
        Args: {
          p_transaction_id: string;
          p_reversal_reason: string;
        };
        Returns: undefined;
      };
      settle_security_deposit: {
        Args: {
          p_deposit_id: string;
          p_settlement_notes?: string | null;
        };
        Returns: undefined;
      };
      get_owner_onboarding_status: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      complete_owner_onboarding: {
        Args: {
          p_full_name: string;
          p_property_name: string;
          p_address_line: string;
          p_locality?: string | null;
          p_city: string;
          p_state: string;
          p_postal_code: string;
          p_idempotency_key?: string | null;
        };
        Returns: Json;
      };
      create_warden_invitation: {
        Args: {
          p_property_id: string;
          p_invited_phone: string;
          p_expires_in_hours?: number;
        };
        Returns: Json;
      };
      list_property_warden_invitations: {
        Args: {
          p_property_id: string;
        };
        Returns: PropertyWardenInvitationRpcRow[];
      };
      revoke_warden_invitation: {
        Args: {
          p_invitation_id: string;
        };
        Returns: Json;
      };
      accept_warden_invitation: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
      list_property_warden_roster: {
        Args: {
          p_property_id: string;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: PropertyWardenRosterRpcRow[];
      };
      suspend_warden_membership: {
        Args: {
          p_property_id: string;
          p_membership_id: string;
        };
        Returns: Json;
      };
      reactivate_warden_membership: {
        Args: {
          p_property_id: string;
          p_membership_id: string;
        };
        Returns: Json;
      };
      revoke_warden_membership: {
        Args: {
          p_property_id: string;
          p_membership_id: string;
        };
        Returns: Json;
      };
      get_my_pending_owner_registrations: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      claim_pending_owner_business: {
        Args: {
          p_registration_id?: string | null;
          p_owner_full_name?: string | null;
        };
        Returns: Json;
      };
      reject_pending_owner_business: {
        Args: {
          p_registration_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      update_my_business_profile: {
        Args: {
          p_business_id: string;
          p_name: string;
          p_legal_name?: string | null;
        };
        Returns: Json;
      };
      get_business_entitlement: {
        Args: {
          p_business_id: string;
        };
        Returns: Json;
      };
      get_property_entitlement: {
        Args: {
          p_property_id: string;
        };
        Returns: Json;
      };
      submit_subscription_payment_reference: {
        Args: {
          p_subscription_id: string;
          p_amount_paise: number;
          p_payment_date: string;
          p_payment_method: string;
          p_transaction_reference?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      set_warden_permission: {
        Args: {
          p_property_id: string;
          p_membership_id: string;
          p_feature_key: string;
          p_access_level: string;
        };
        Returns: Json;
      };
      list_property_warden_permissions: {
        Args: {
          p_property_id: string;
          p_membership_id?: string | null;
        };
        Returns: PropertyWardenPermissionRpcRow[];
      };
      get_my_property_permissions: {
        Args: {
          p_property_id: string;
        };
        Returns: Json;
      };
      list_property_staff_summary: {
        Args: {
          p_property_id: string;
        };
        Returns: PropertyStaffSummaryRpcRow[];
      };
      get_property_operational_report: {
        Args: {
          p_property_id: string;
        };
        Returns: Json;
      };
      create_property_room: {
        Args: {
          p_property_id: string;
          p_floor_id: string;
          p_room_label: string;
        };
        Returns: string;
      };
      update_property_room: {
        Args: {
          p_room_id: string;
          p_room_label?: string | null;
          p_is_active?: boolean | null;
          p_floor_id?: string | null;
        };
        Returns: Json;
      };
      create_property_bed: {
        Args: {
          p_property_id: string;
          p_room_id: string;
          p_bed_label: string;
        };
        Returns: string;
      };
      update_property_bed: {
        Args: {
          p_bed_id: string;
          p_bed_label?: string | null;
          p_is_active?: boolean | null;
          p_room_id?: string | null;
        };
        Returns: Json;
      };
      admin_create_business_with_owner: {
        Args: {
          p_admin_id: string;
          p_business_name: string;
          p_property_name: string;
          p_address_line: string;
          p_city: string;
          p_state: string;
          p_postal_code: string;
          p_pending_owner_phone: string;
          p_pending_owner_name?: string | null;
          p_legal_name?: string | null;
          p_locality?: string | null;
          p_initial_warden_user_id?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      admin_mark_owner_onboarding_sent: {
        Args: {
          p_admin_id: string;
          p_registration_id: string;
          p_channel?: string;
        };
        Returns: Json;
      };
      admin_cancel_pending_owner_registration: {
        Args: {
          p_admin_id: string;
          p_registration_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      admin_assign_warden_to_property: {
        Args: {
          p_admin_id: string;
          p_property_id: string;
          p_warden_user_id: string;
        };
        Returns: Json;
      };
      admin_add_property_to_business: {
        Args: {
          p_admin_id: string;
          p_business_id: string;
          p_property_name: string;
          p_address_line: string;
          p_city: string;
          p_state: string;
          p_postal_code: string;
          p_locality?: string | null;
        };
        Returns: Json;
      };
      admin_update_business_status: {
        Args: {
          p_admin_id: string;
          p_business_id: string;
          p_new_status: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      admin_list_platform_audit_logs: {
        Args: {
          p_admin_id: string;
          p_business_id?: string | null;
          p_property_id?: string | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: PlatformAuditLogRpcRow[];
      };
      admin_create_subscription: {
        Args: {
          p_admin_id: string;
          p_business_id: string;
          p_plan_code: string;
          p_status?: string;
          p_start_date?: string | null;
          p_end_date?: string | null;
          p_trial_days?: number | null;
          p_is_complimentary_trial?: boolean;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      admin_update_subscription_status: {
        Args: {
          p_admin_id: string;
          p_subscription_id: string;
          p_new_status: string;
          p_end_date?: string | null;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      admin_record_subscription_payment: {
        Args: {
          p_admin_id: string;
          p_subscription_id: string;
          p_amount_paise: number;
          p_payment_date: string;
          p_payment_method: string;
          p_transaction_reference?: string | null;
          p_provider?: string | null;
          p_provider_payment_ref?: string | null;
          p_verification_status?: string;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      admin_verify_subscription_payment: {
        Args: {
          p_admin_id: string;
          p_payment_id: string;
          p_activate_subscription?: boolean;
          p_extend_from_date?: string | null;
          p_notes?: string | null;
        };
        Returns: Json;
      };
      admin_reject_or_reverse_subscription_payment: {
        Args: {
          p_admin_id: string;
          p_payment_id: string;
          p_new_status: string;
          p_reason: string;
        };
        Returns: Json;
      };
      create_operator_managed_business: {
        Args: {
          p_business_name: string;
          p_property_name: string;
          p_address_line: string;
          p_city: string;
          p_state: string;
          p_postal_code: string;
          p_locality?: string | null;
          p_legal_name?: string | null;
          p_operator_full_name?: string | null;
        };
        Returns: Json;
      };
      initiate_business_ownership_transfer: {
        Args: {
          p_business_id: string;
          p_target_owner_phone: string;
          p_target_owner_name?: string | null;
          p_expires_in_days?: number | null;
        };
        Returns: Json;
      };
      cancel_business_ownership_transfer: {
        Args: {
          p_transfer_id: string;
          p_reason?: string | null;
        };
        Returns: Json;
      };
      get_my_pending_ownership_transfers: {
        Args: Record<PropertyKey, never>;
        Returns: PendingOwnershipTransferRpcRow[];
      };
      accept_business_ownership_transfer: {
        Args: {
          p_transfer_id: string;
          p_owner_full_name?: string | null;
        };
        Returns: Json;
      };
      get_my_operator_status: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      get_my_business_ownership_transfer: {
        Args: {
          p_business_id: string;
        };
        Returns: Json;
      };
      record_pre_auth_consent: {
        Args: {
          p_phone: string;
          p_consent_accepted: boolean;
          p_terms_version: string;
          p_privacy_version: string;
          p_consent_category?: string;
          p_platform?: string | null;
        };
        Returns: Json;
      };
      link_verified_auth_consent: {
        Args: {
          p_consent_id: string;
          p_claim_secret: string;
        };
        Returns: Json;
      };
      get_my_consent_records: {
        Args: Record<PropertyKey, never>;
        Returns: {
          id: string;
          consent_category: string;
          terms_version: string;
          privacy_version: string;
          pre_auth_accepted_at: string;
          linked_at: string;
        }[];
      };
      get_authenticated_account_state: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      register_verified_owner: {
        Args: {
          p_full_name: string;
        };
        Returns: Json;
      };
      resolve_warden_onboarding_link: {
        Args: {
          p_token: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
}

export type PublicSchema = Database['public'];
export type PublicTableName = keyof PublicSchema['Tables'];
export type TableRow<T extends PublicTableName> = PublicSchema['Tables'][T]['Row'];
export type TableInsert<T extends PublicTableName> = PublicSchema['Tables'][T]['Insert'];
export type TableUpdate<T extends PublicTableName> = PublicSchema['Tables'][T]['Update'];

export type PublicFunctionName = keyof PublicSchema['Functions'];
export type RpcArgs<F extends PublicFunctionName> = PublicSchema['Functions'][F]['Args'];
export type RpcReturn<F extends PublicFunctionName> = PublicSchema['Functions'][F]['Returns'];
