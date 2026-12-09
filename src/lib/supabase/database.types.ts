/**
 * Migration-derived TypeScript schema contract for BinRo PG `public` schema.
 *
 * Source of truth: SQL migrations from Stage 02 through Stage 13B:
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
 *
 * Security notes:
 * - Unexposed `app_private` tables, triggers, and helpers are intentionally excluded.
 * - Tables without client `INSERT` / `UPDATE` grants (or revoked in Stage 07F) type
 *   `Insert: never` and/or `Update: never` so unauthorized direct table mutations
 *   fail at compile time.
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
          owner_user_id: string;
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
          invited_by: string;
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
