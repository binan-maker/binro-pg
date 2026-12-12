/// <reference types="node" />
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  PROPERTY_ACCESS_COLUMNS,
  PROPERTY_MEMBER_ACCESS_COLUMNS,
  fetchAuthorizedProperties,
} from '@/features/access/repository';
import { createAccessController } from '@/features/access/access-controller';
import { resolveAccessPermissions } from '@/features/access/permissions';
import type {
  AccessQueryClientLike,
  AccessQueryResponse,
  PropertyAccessRow,
  PropertyMemberAccessRow,
} from '@/features/access/types';
import {
  parseAcceptedWardenInvitationPayload,
  parseCreatedWardenInvitationPayload,
  parseRevokedWardenInvitationPayload,
  parseWardenInvitationListPayload,
} from '@/features/invitations/repository';
import {
  parseCompleteOwnerOnboardingPayload,
  parseOwnerOnboardingStatusPayload,
} from '@/features/onboarding/repository';

import {
  createConfiguredSupabaseClient,
  createSupabaseClientRegistry,
} from '../client-core';
import type {
  AuthSessionStorageAdapter,
  Database,
  OwnershipTransferStatus,
  PendingOwnershipTransferRpcRow,
  PropertyWardenInvitationRpcRow,
  PublicFunctionName,
  PublicTableName,
  RpcArgs,
  RpcReturn,
  TableInsert,
  TableRow,
  TableUpdate,
  TypedSupabaseClient,
} from '../types';

type Assert<T extends true> = T;
type IsNever<T> = [T] extends [never] ? true : false;
type HasKey<Obj, Key extends PropertyKey> = Key extends keyof Obj ? true : false;
type Exact<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

// ----------------------------------------------------------------------------
// Compile-time Schema Reconciliation Assertions (Stage 02 -> Stage 14C)
// ----------------------------------------------------------------------------

type _NoAppPrivateSchema = Assert<
  HasKey<Database, 'app_private'> extends false ? true : false
>;
type _NoViews = Assert<IsNever<keyof Database['public']['Views']>>;
type _NoEnums = Assert<IsNever<keyof Database['public']['Enums']>>;
type _NoCompositeTypes = Assert<
  IsNever<keyof Database['public']['CompositeTypes']>
>;

type ExpectedPublicTables =
  | 'profiles'
  | 'properties'
  | 'property_members'
  | 'buildings'
  | 'floors'
  | 'rooms'
  | 'beds'
  | 'tenants'
  | 'tenant_stays'
  | 'rent_agreements'
  | 'rent_agreement_terms'
  | 'rent_billing_periods'
  | 'payment_methods'
  | 'payments'
  | 'payment_allocations'
  | 'security_deposits'
  | 'security_deposit_transactions'
  | 'financial_audit_logs'
  | 'businesses'
  | 'business_properties'
  | 'pending_owner_registrations'
  | 'subscription_plans'
  | 'subscriptions'
  | 'subscription_payments'
  | 'property_member_permissions';

type _All25TablesPresent = Assert<Exact<PublicTableName, ExpectedPublicTables>>;

type ExpectedPublicFunctions =
  | 'transfer_tenant_bed'
  | 'calculate_rent_period_preview'
  | 'preview_agreement_rent_schedule'
  | 'create_rent_agreement'
  | 'activate_rent_agreement'
  | 'update_draft_rent_agreement'
  | 'cancel_draft_rent_agreement'
  | 'end_rent_agreement'
  | 'add_rent_agreement_term'
  | 'update_draft_rent_agreement_term'
  | 'generate_rent_billing_periods'
  | 'record_rent_payment'
  | 'allocate_payment_to_period'
  | 'reverse_payment_allocation'
  | 'reverse_rent_payment'
  | 'record_replacement_payment'
  | 'create_security_deposit'
  | 'record_security_deposit_receipt'
  | 'record_security_deposit_deduction'
  | 'record_security_deposit_refund'
  | 'reverse_security_deposit_transaction'
  | 'settle_security_deposit'
  | 'get_owner_onboarding_status'
  | 'complete_owner_onboarding'
  | 'create_warden_invitation'
  | 'list_property_warden_invitations'
  | 'revoke_warden_invitation'
  | 'accept_warden_invitation'
  | 'list_property_warden_roster'
  | 'suspend_warden_membership'
  | 'reactivate_warden_membership'
  | 'revoke_warden_membership'
  | 'get_my_pending_owner_registrations'
  | 'claim_pending_owner_business'
  | 'reject_pending_owner_business'
  | 'update_my_business_profile'
  | 'get_business_entitlement'
  | 'get_property_entitlement'
  | 'submit_subscription_payment_reference'
  | 'set_warden_permission'
  | 'list_property_warden_permissions'
  | 'get_my_property_permissions'
  | 'list_property_staff_summary'
  | 'get_property_operational_report'
  | 'create_property_room'
  | 'update_property_room'
  | 'create_property_bed'
  | 'update_property_bed'
  | 'admin_create_business_with_owner'
  | 'admin_mark_owner_onboarding_sent'
  | 'admin_cancel_pending_owner_registration'
  | 'admin_assign_warden_to_property'
  | 'admin_add_property_to_business'
  | 'admin_update_business_status'
  | 'admin_list_platform_audit_logs'
  | 'admin_create_subscription'
  | 'admin_update_subscription_status'
  | 'admin_record_subscription_payment'
  | 'admin_verify_subscription_payment'
  | 'admin_reject_or_reverse_subscription_payment'
  | 'create_operator_managed_business'
  | 'initiate_business_ownership_transfer'
  | 'cancel_business_ownership_transfer'
  | 'get_my_pending_ownership_transfers'
  | 'accept_business_ownership_transfer'
  | 'get_my_operator_status'
  | 'get_my_business_ownership_transfer'
  | 'record_pre_auth_consent'
  | 'link_verified_auth_consent'
  | 'get_my_consent_records'
  | 'get_authenticated_account_state'
  | 'register_verified_owner'
  | 'resolve_warden_onboarding_link';

type _All73FunctionsPresent = Assert<
  Exact<PublicFunctionName, ExpectedPublicFunctions>
>;

// Tables where authenticated callers must NEVER insert directly:
type _ProfilesInsertNever = Assert<IsNever<TableInsert<'profiles'>>>;
type _PropertyMembersInsertNever = Assert<
  IsNever<TableInsert<'property_members'>>
>;
type _BillingPeriodsInsertNever = Assert<
  IsNever<TableInsert<'rent_billing_periods'>>
>;
type _PaymentMethodsInsertNever = Assert<
  IsNever<TableInsert<'payment_methods'>>
>;
type _PaymentsInsertNever = Assert<IsNever<TableInsert<'payments'>>>;
type _PaymentAllocationsInsertNever = Assert<
  IsNever<TableInsert<'payment_allocations'>>
>;
type _SecurityDepositsInsertNever = Assert<
  IsNever<TableInsert<'security_deposits'>>
>;
type _SecurityDepositTxInsertNever = Assert<
  IsNever<TableInsert<'security_deposit_transactions'>>
>;
type _RentAgreementsInsertNever = Assert<
  IsNever<TableInsert<'rent_agreements'>>
>;
type _RentAgreementTermsInsertNever = Assert<
  IsNever<TableInsert<'rent_agreement_terms'>>
>;
type _FinancialAuditLogsInsertNever = Assert<
  IsNever<TableInsert<'financial_audit_logs'>>
>;
type _BusinessesInsertNever = Assert<IsNever<TableInsert<'businesses'>>>;
type _BusinessPropertiesInsertNever = Assert<
  IsNever<TableInsert<'business_properties'>>
>;
type _PendingOwnerRegInsertNever = Assert<
  IsNever<TableInsert<'pending_owner_registrations'>>
>;
type _SubscriptionPlansInsertNever = Assert<
  IsNever<TableInsert<'subscription_plans'>>
>;
type _SubscriptionsInsertNever = Assert<IsNever<TableInsert<'subscriptions'>>>;
type _SubscriptionPaymentsInsertNever = Assert<
  IsNever<TableInsert<'subscription_payments'>>
>;
type _MemberPermissionsInsertNever = Assert<
  IsNever<TableInsert<'property_member_permissions'>>
>;

// Read-only / RPC-only tables must NEVER permit direct client updates:
type _RentAgreementsUpdateNever = Assert<
  IsNever<TableUpdate<'rent_agreements'>>
>;
type _RentAgreementTermsUpdateNever = Assert<
  IsNever<TableUpdate<'rent_agreement_terms'>>
>;
type _BillingPeriodsUpdateNever = Assert<
  IsNever<TableUpdate<'rent_billing_periods'>>
>;
type _PaymentMethodsUpdateNever = Assert<
  IsNever<TableUpdate<'payment_methods'>>
>;
type _PaymentsUpdateNever = Assert<IsNever<TableUpdate<'payments'>>>;
type _PaymentAllocationsUpdateNever = Assert<
  IsNever<TableUpdate<'payment_allocations'>>
>;
type _SecurityDepositsUpdateNever = Assert<
  IsNever<TableUpdate<'security_deposits'>>
>;
type _SecurityDepositTxUpdateNever = Assert<
  IsNever<TableUpdate<'security_deposit_transactions'>>
>;
type _FinancialAuditLogsUpdateNever = Assert<
  IsNever<TableUpdate<'financial_audit_logs'>>
>;
type _BusinessesUpdateNever = Assert<IsNever<TableUpdate<'businesses'>>>;
type _BusinessPropertiesUpdateNever = Assert<
  IsNever<TableUpdate<'business_properties'>>
>;
type _PendingOwnerRegUpdateNever = Assert<
  IsNever<TableUpdate<'pending_owner_registrations'>>
>;
type _SubscriptionPlansUpdateNever = Assert<
  IsNever<TableUpdate<'subscription_plans'>>
>;
type _SubscriptionsUpdateNever = Assert<IsNever<TableUpdate<'subscriptions'>>>;
type _SubscriptionPaymentsUpdateNever = Assert<
  IsNever<TableUpdate<'subscription_payments'>>
>;
type _MemberPermissionsUpdateNever = Assert<
  IsNever<TableUpdate<'property_member_permissions'>>
>;

// Restricted column-level UPDATE grants:
type _ProfilesUpdateOnlyFullName = Assert<
  Exact<TableUpdate<'profiles'>, { full_name?: string | null }>
>;
type _PropertyMembersUpdateOnlyStatus = Assert<
  Exact<
    TableUpdate<'property_members'>,
    { status?: 'invited' | 'active' | 'suspended' | 'revoked' }
  >
>;

// Nullable SQL columns on public.properties & public.property_members:
type _PropertiesOwnerNullable = Assert<
  Exact<TableRow<'properties'>['owner_user_id'], string | null>
>;
type _PropertiesCityNullable = Assert<
  Exact<TableRow<'properties'>['city'], string | null>
>;
type _PropertiesStateNullable = Assert<
  Exact<TableRow<'properties'>['state'], string | null>
>;
type _PropertyMembersInvitedByNullable = Assert<
  Exact<TableRow<'property_members'>['invited_by'], string | null>
>;

// Zero-argument & VOID RPC contracts:
type _OnboardingStatusEmptyArgs = Assert<
  Exact<RpcArgs<'get_owner_onboarding_status'>, Record<PropertyKey, never>>
>;
type _ReverseAllocationVoidReturn = Assert<
  Exact<RpcReturn<'reverse_payment_allocation'>, undefined>
>;
type _SettleDepositVoidReturn = Assert<
  Exact<RpcReturn<'settle_security_deposit'>, undefined>
>;

type _OperatorStatusEmptyArgs = Assert<
  Exact<RpcArgs<'get_my_operator_status'>, Record<PropertyKey, never>>
>;
type _PendingOwnershipTransfersEmptyArgs = Assert<
  Exact<RpcArgs<'get_my_pending_ownership_transfers'>, Record<PropertyKey, never>>
>;
type _PendingOwnershipTransfersReturn = Assert<
  Exact<
    RpcReturn<'get_my_pending_ownership_transfers'>,
    PendingOwnershipTransferRpcRow[]
  >
>;
type _OwnershipTransferStatusCheck = Assert<
  Exact<
    OwnershipTransferStatus,
    'pending_acceptance' | 'accepted' | 'cancelled' | 'expired'
  >
>;

const SCHEMA_TYPE_VERIFICATION_PASS = true;
const _typeCheckRefs: [
  _NoAppPrivateSchema,
  _NoViews,
  _NoEnums,
  _NoCompositeTypes,
  _All25TablesPresent,
  _All70FunctionsPresent,
  _ProfilesInsertNever,
  _PropertyMembersInsertNever,
  _BillingPeriodsInsertNever,
  _PaymentMethodsInsertNever,
  _PaymentsInsertNever,
  _PaymentAllocationsInsertNever,
  _SecurityDepositsInsertNever,
  _SecurityDepositTxInsertNever,
  _RentAgreementsInsertNever,
  _RentAgreementTermsInsertNever,
  _FinancialAuditLogsInsertNever,
  _BusinessesInsertNever,
  _BusinessPropertiesInsertNever,
  _PendingOwnerRegInsertNever,
  _SubscriptionPlansInsertNever,
  _SubscriptionsInsertNever,
  _SubscriptionPaymentsInsertNever,
  _MemberPermissionsInsertNever,
  _RentAgreementsUpdateNever,
  _RentAgreementTermsUpdateNever,
  _BillingPeriodsUpdateNever,
  _PaymentMethodsUpdateNever,
  _PaymentsUpdateNever,
  _PaymentAllocationsUpdateNever,
  _SecurityDepositsUpdateNever,
  _SecurityDepositTxUpdateNever,
  _FinancialAuditLogsUpdateNever,
  _BusinessesUpdateNever,
  _BusinessPropertiesUpdateNever,
  _PendingOwnerRegUpdateNever,
  _SubscriptionPlansUpdateNever,
  _SubscriptionsUpdateNever,
  _SubscriptionPaymentsUpdateNever,
  _MemberPermissionsUpdateNever,
  _ProfilesUpdateOnlyFullName,
  _PropertyMembersUpdateOnlyStatus,
  _PropertiesOwnerNullable,
  _PropertiesCityNullable,
  _PropertiesStateNullable,
  _PropertyMembersInvitedByNullable,
  _OnboardingStatusEmptyArgs,
  _ReverseAllocationVoidReturn,
  _SettleDepositVoidReturn,
  _OperatorStatusEmptyArgs,
  _PendingOwnershipTransfersEmptyArgs,
  _PendingOwnershipTransfersReturn,
  _OwnershipTransferStatusCheck,
] = [
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
  SCHEMA_TYPE_VERIFICATION_PASS,
];

function createMemoryStorage(): AuthSessionStorageAdapter {
  const store = new Map<string, string>();
  return {
    isServer: false,
    async getItem(key: string): Promise<string | null> {
      return store.get(key) ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      store.set(key, value);
    },
    async removeItem(key: string): Promise<void> {
      store.delete(key);
    },
  };
}

function createTypedQueryBuilderCheck(client: TypedSupabaseClient) {
  return {
    ownedPropertiesQuery: () =>
      client
        .from('properties')
        .select(PROPERTY_ACCESS_COLUMNS)
        .eq('owner_user_id', 'user-1')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
    membershipsQuery: () =>
      client
        .from('property_members')
        .select(PROPERTY_MEMBER_ACCESS_COLUMNS)
        .eq('user_id', 'user-1')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
    onboardingStatusRpc: () => client.rpc('get_owner_onboarding_status'),
    completeOnboardingRpc: () =>
      client.rpc('complete_owner_onboarding', {
        p_full_name: 'Ramesh Kumar',
        p_property_name: 'Sri Sai Residency',
        p_address_line: '42 Main Road',
        p_locality: null,
        p_city: 'Bengaluru',
        p_state: 'Karnataka',
        p_postal_code: '560029',
        p_idempotency_key: 'idem-1',
      }),
    listInvitationsRpc: () =>
      client.rpc('list_property_warden_invitations', {
        p_property_id: 'prop-1',
      }),
    createInvitationRpc: () =>
      client.rpc('create_warden_invitation', {
        p_property_id: 'prop-1',
        p_invited_phone: '+919876543210',
        p_expires_in_hours: 168,
      }),
    revokeInvitationRpc: () =>
      client.rpc('revoke_warden_invitation', {
        p_invitation_id: 'inv-1',
      }),
    acceptInvitationRpc: () =>
      client.rpc('accept_warden_invitation', {
        p_token: 'binro_inv_sample',
      }),
    transferTenantBedRpc: () =>
      client.rpc('transfer_tenant_bed', {
        p_stay_id: 'stay-1',
        p_target_bed_id: 'bed-2',
        p_transfer_date: '2026-12-01',
        p_notes: null,
      }),
    recordRentPaymentRpc: () =>
      client.rpc('record_rent_payment', {
        p_stay_id: 'stay-1',
        p_payment_date: '2026-12-05',
        p_amount_paise: 1200000,
        p_payment_method_code: 'upi',
        p_reference: 'UTR123',
        p_notes: null,
        p_allocations: null,
        p_idempotency_key: 'pay-idem-1',
      }),
    settleDepositRpc: () =>
      client.rpc('settle_security_deposit', {
        p_deposit_id: 'dep-1',
        p_settlement_notes: 'Settled clean',
      }),
    updateDraftAgreementRpc: () =>
      client.rpc('update_draft_rent_agreement', {
        p_property_id: 'prop-1',
        p_agreement_id: 'agr-1',
        p_billing_cycle: 'monthly',
        p_start_date: '2026-12-01',
        p_end_date: null,
        p_clear_end_date: true,
        p_due_day: 5,
        p_agreement_number: null,
        p_clear_agreement_number: true,
        p_notes: null,
        p_clear_notes: true,
      }),
    cancelDraftAgreementRpc: () =>
      client.rpc('cancel_draft_rent_agreement', {
        p_property_id: 'prop-1',
        p_agreement_id: 'agr-1',
      }),
    endAgreementRpc: () =>
      client.rpc('end_rent_agreement', {
        p_property_id: 'prop-1',
        p_agreement_id: 'agr-1',
        p_end_date: '2026-12-31',
      }),
    addAgreementTermRpc: () =>
      client.rpc('add_rent_agreement_term', {
        p_property_id: 'prop-1',
        p_agreement_id: 'agr-1',
        p_effective_from: '2027-01-01',
        p_rent_amount_paise: 1250000,
        p_notes: 'Revision',
      }),
    updateDraftAgreementTermRpc: () =>
      client.rpc('update_draft_rent_agreement_term', {
        p_property_id: 'prop-1',
        p_agreement_id: 'agr-1',
        p_term_id: 'term-1',
        p_effective_from: '2026-12-05',
        p_rent_amount_paise: 1100000,
        p_notes: null,
        p_clear_notes: true,
      }),
    operatorStatusRpc: () => client.rpc('get_my_operator_status'),
    createOperatorManagedBusinessRpc: () =>
      client.rpc('create_operator_managed_business', {
        p_business_name: 'Sri Sai PG Ventures',
        p_property_name: 'Sri Sai Mens Hostel',
        p_address_line: '42 Main Road',
        p_locality: null,
        p_city: 'Bengaluru',
        p_state: 'Karnataka',
        p_postal_code: '560029',
        p_legal_name: null,
        p_operator_full_name: 'BinRo Field Operator',
      }),
    initiateOwnershipTransferRpc: () =>
      client.rpc('initiate_business_ownership_transfer', {
        p_business_id: 'biz-1',
        p_target_owner_phone: '+919876543210',
        p_target_owner_name: 'Ramesh Kumar',
        p_expires_in_days: 14,
      }),
    cancelOwnershipTransferRpc: () =>
      client.rpc('cancel_business_ownership_transfer', {
        p_transfer_id: 'xfer-1',
        p_reason: 'Incorrect phone number',
      }),
    listPendingOwnershipTransfersRpc: () =>
      client.rpc('get_my_pending_ownership_transfers'),
    acceptOwnershipTransferRpc: () =>
      client.rpc('accept_business_ownership_transfer', {
        p_transfer_id: 'xfer-1',
        p_owner_full_name: 'Ramesh Kumar',
      }),
    recoverBusinessOwnershipTransferRpc: () =>
      client.rpc('get_my_business_ownership_transfer', {
        p_business_id: 'biz-1',
      }),
    recordPreAuthConsentRpc: () =>
      client.rpc('record_pre_auth_consent', {
        p_phone: '+919876543210',
        p_consent_accepted: true,
        p_terms_version: '2026-12-12',
        p_privacy_version: '2026-12-12',
        p_consent_category: 'auth_terms_privacy',
        p_platform: 'android',
      }),
    linkVerifiedAuthConsentRpc: () =>
      client.rpc('link_verified_auth_consent', {
        p_consent_id: 'consent-1',
        p_claim_secret: 'secret-1',
      }),
    getMyConsentRecordsRpc: () => client.rpc('get_my_consent_records'),
    getAuthenticatedAccountStateRpc: () =>
      client.rpc('get_authenticated_account_state'),
    registerVerifiedOwnerRpc: () =>
      client.rpc('register_verified_owner', { p_full_name: 'Ramesh Kumar' }),
    resolveWardenOnboardingLinkRpc: () =>
      client.rpc('resolve_warden_onboarding_link', { p_token: 'binro_inv_abc' }),
  };
}

function walkSourceFiles(dirPath: string): string[] {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (entry.name === '__tests__' || entry.name === 'node_modules') {
      continue;
    }
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkSourceFiles(fullPath));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

describe('Stage 07I-B Database Type Reconciliation & Integration Audit', () => {
  it('verifies singleton TypedSupabaseClient creation and strongly typed query builders without network calls', () => {
    assert.equal(_typeCheckRefs.every(Boolean), true);

    const registry = createSupabaseClientRegistry({
      readEnv: () => ({
        EXPO_PUBLIC_SUPABASE_URL: 'https://project-ref.supabase.co',
        EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key-example-placeholder',
      }),
      createStorage: createMemoryStorage,
    });

    const init = registry.initialize();
    assert.equal(init.ok, true);
    if (!init.ok) {
      throw new Error('Expected registry initialization to succeed.');
    }

    const directClient = createConfiguredSupabaseClient({
      url: 'https://project-ref.supabase.co',
      anonKey: 'anon-key-example-placeholder',
      storage: createMemoryStorage(),
    });

    const buildersA = createTypedQueryBuilderCheck(init.client);
    const buildersB = createTypedQueryBuilderCheck(directClient);

    assert.equal(typeof buildersA.ownedPropertiesQuery, 'function');
    assert.equal(typeof buildersA.membershipsQuery, 'function');
    assert.equal(typeof buildersA.onboardingStatusRpc, 'function');
    assert.equal(typeof buildersB.completeOnboardingRpc, 'function');
    assert.equal(typeof buildersB.listInvitationsRpc, 'function');
    assert.equal(typeof buildersB.transferTenantBedRpc, 'function');
    assert.equal(typeof buildersB.recordRentPaymentRpc, 'function');
    assert.equal(typeof buildersB.settleDepositRpc, 'function');
    assert.equal(typeof buildersB.updateDraftAgreementRpc, 'function');
    assert.equal(typeof buildersB.cancelDraftAgreementRpc, 'function');
    assert.equal(typeof buildersB.endAgreementRpc, 'function');
    assert.equal(typeof buildersB.addAgreementTermRpc, 'function');
    assert.equal(typeof buildersB.updateDraftAgreementTermRpc, 'function');

    registry.reset();
  });

  it('reconciles nullable owner onboarding and warden invitation RPC payloads accurately', () => {
    const onboardingStatus = parseOwnerOnboardingStatusPayload(
      {
        user_id: 'owner-1',
        full_name: null,
        phone_e164: null,
        onboarding_completed: false,
        owned_property_count: 0,
        active_warden_membership_count: 0,
        first_property_id: null,
        first_property_name: null,
      },
      'owner-1'
    );
    assert.equal(onboardingStatus.fullName, null);
    assert.equal(onboardingStatus.phoneE164, null);
    assert.equal(onboardingStatus.firstPropertyId, null);
    assert.equal(onboardingStatus.onboardingCompleted, false);

    const onboardingDone = parseCompleteOwnerOnboardingPayload(
      {
        user_id: 'owner-1',
        full_name: 'Ramesh Kumar',
        property_id: 'prop-1',
        property_name: 'Sri Sai PG',
        city: 'Bengaluru',
        state: 'Karnataka',
        postal_code: '560029',
        country_code: 'IN',
        currency_code: 'INR',
        onboarding_completed: true,
        idempotent_replay: false,
      },
      'owner-1'
    );
    assert.equal(onboardingDone.currencyCode, 'INR');
    assert.equal(onboardingDone.idempotentReplay, false);

    const createdInvite = parseCreatedWardenInvitationPayload({
      invitation_id: 'inv-1',
      property_id: 'prop-1',
      invited_phone_e164: '+919876543210',
      status: 'pending',
      token: 'binro_inv_abc',
      created_at: '2026-12-05T06:00:00.000Z',
      expires_at: '2026-12-12T06:00:00.000Z',
    });
    assert.equal(createdInvite.status, 'pending');

    const typedListRows: PropertyWardenInvitationRpcRow[] = [
      {
        id: 'inv-1',
        property_id: 'prop-1',
        invited_phone_e164: '+919876543210',
        status: 'pending',
        is_expired: false,
        created_by: 'owner-1',
        created_at: '2026-12-05T06:00:00.000Z',
        expires_at: '2026-12-12T06:00:00.000Z',
        accepted_at: null,
        accepted_by: null,
        revoked_at: null,
        revoked_by: null,
      },
    ];
    const parsedList = parseWardenInvitationListPayload(
      typedListRows,
      Date.parse('2026-12-06T00:00:00.000Z')
    );
    assert.equal(parsedList.length, 1);
    assert.equal(parsedList[0]?.status, 'pending');
    assert.equal(parsedList[0]?.acceptedAt, null);

    const revoked = parseRevokedWardenInvitationPayload({
      invitation_id: 'inv-1',
      property_id: 'prop-1',
      invited_phone_e164: '+919876543210',
      status: 'revoked',
      revoked_at: '2026-12-05T07:00:00.000Z',
      revoked_by: 'owner-1',
    });
    assert.equal(revoked.status, 'revoked');

    const accepted = parseAcceptedWardenInvitationPayload({
      invitation_id: 'inv-1',
      property_id: 'prop-1',
      property_name: 'Sri Sai PG',
      property_member_id: 'mem-1',
      user_id: 'warden-1',
      role: 'warden',
      status: 'active',
      accepted_at: '2026-12-05T08:00:00.000Z',
    });
    assert.equal(accepted.role, 'warden');
    assert.equal(accepted.status, 'active');
  });

  it('handles nullable property city/state, multi-property switching, and PostgREST error propagation in AccessRepository', async () => {
    const ownedRows: PropertyAccessRow[] = [
      {
        id: 'prop-owner-1',
        owner_user_id: 'user-1',
        name: 'Nullable Location PG',
        city: null,
        state: null,
        status: 'active',
        currency_code: 'INR',
        created_at: '2026-12-01T00:00:00.000Z',
      },
    ];
    const memberRows: PropertyMemberAccessRow[] = [
      {
        id: 'mem-1',
        property_id: 'prop-warden-1',
        user_id: 'user-1',
        role: 'warden',
        status: 'active',
        created_at: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'mem-suspended',
        property_id: 'prop-warden-2',
        user_id: 'user-1',
        role: 'warden',
        status: 'suspended',
        created_at: '2026-12-03T00:00:00.000Z',
      },
    ];
    const memberProps: PropertyAccessRow[] = [
      {
        id: 'prop-warden-1',
        owner_user_id: 'other-owner',
        name: 'Warden Residency',
        city: 'Pune',
        state: 'Maharashtra',
        status: 'active',
        currency_code: 'INR',
        created_at: '2026-12-02T00:00:00.000Z',
      },
    ];

    const client: AccessQueryClientLike = {
      from(table: 'properties' | 'property_members') {
        if (table === 'properties') {
          let mode: 'eq' | 'in' = 'eq';
          let inVals: readonly string[] = [];
          const chain = {
            select() {
              return chain;
            },
            eq() {
              mode = 'eq';
              return chain;
            },
            in(_col: 'id' | 'owner_user_id', vals: readonly string[]) {
              mode = 'in';
              inVals = vals;
              return chain;
            },
            order() {
              return chain;
            },
            then<
              TResult1 = AccessQueryResponse<PropertyAccessRow>,
              TResult2 = never,
            >(
              onfulfilled?:
                | ((
                    value: AccessQueryResponse<PropertyAccessRow>
                  ) => TResult1 | PromiseLike<TResult1>)
                | null,
              onrejected?:
                | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
                | null
            ) {
              const rows =
                mode === 'eq'
                  ? ownedRows
                  : memberProps.filter((r) => inVals.includes(r.id));
              return Promise.resolve({ data: rows, error: null }).then(
                onfulfilled ?? undefined,
                onrejected ?? undefined
              );
            },
          };
          return chain as never;
        }

        const memberChain = {
          select() {
            return memberChain;
          },
          eq() {
            return memberChain;
          },
          order() {
            return memberChain;
          },
          then<
            TResult1 = AccessQueryResponse<PropertyMemberAccessRow>,
            TResult2 = never,
          >(
            onfulfilled?:
              | ((
                  value: AccessQueryResponse<PropertyMemberAccessRow>
                ) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?:
              | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
              | null
          ) {
            return Promise.resolve({ data: memberRows, error: null }).then(
              onfulfilled ?? undefined,
              onrejected ?? undefined
            );
          },
        };
        return memberChain as never;
      },
    };

    const resolved = await fetchAuthorizedProperties(client, 'user-1');
    assert.equal(resolved.properties.length, 2);
    assert.equal(resolved.inactiveMembershipCount, 1);
    assert.equal(resolved.properties[0]?.role, 'owner');
    assert.equal(resolved.properties[0]?.city, '');
    assert.equal(resolved.properties[0]?.state, '');
    assert.equal(resolved.properties[1]?.role, 'warden');

    const controller = createAccessController({
      resolveClient: () => ({ ok: true, client }),
    });
    controller.syncAuthState({
      isLoading: false,
      isAuthenticated: true,
      userId: 'user-1',
    });
    const firstRefresh = await controller.refreshAccess();
    assert.equal(firstRefresh.ok, true);
    assert.equal(controller.getSnapshot().activeProperty?.role, 'owner');

    const switched = await controller.switchActiveProperty('prop-warden-1');
    assert.equal(switched.ok, true);
    const switchedSnap = controller.getSnapshot();
    assert.equal(switchedSnap.activeProperty?.role, 'warden');
    assert.equal(
      resolveAccessPermissions(switchedSnap.status, switchedSnap.activeProperty)
        .canManageInvitations,
      false
    );
    controller.dispose();

    const failingClient: AccessQueryClientLike = {
      from() {
        const chain = {
          select() {
            return chain;
          },
          eq() {
            return chain;
          },
          in() {
            return chain;
          },
          order() {
            return chain;
          },
          then<TResult1 = AccessQueryResponse<PropertyAccessRow>, TResult2 = never>(
            onfulfilled?:
              | ((
                  value: AccessQueryResponse<PropertyAccessRow>
                ) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
          ) {
            return Promise.resolve({
              data: null,
              error: {
                code: '42501',
                message: 'permission denied for table properties',
              },
            }).then(onfulfilled ?? undefined, onrejected ?? undefined);
          },
        };
        return chain as never;
      },
    };

    await assert.rejects(
      () => fetchAuthorizedProperties(failingClient, 'user-1'),
      (err: unknown) =>
        typeof err === 'object' &&
        err !== null &&
        Reflect.get(err, 'code') === '42501'
    );
  });

  it('enforces static codebase invariants: zero unsafe Supabase casts, zero app_private exposure, and zero direct write bypasses', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const sourceFiles = walkSourceFiles(srcRoot);
    assert.ok(sourceFiles.length > 0);

    const forbiddenPatterns: { label: string; regex: RegExp }[] = [
      { label: 'unsafe unknown cast', regex: /\bas\s+unknown\b/ },
      { label: 'unsafe any cast', regex: /\bas\s+any\b/ },
      { label: 'ts suppression comment', regex: /@ts-(?:ignore|expect-error)/ },
      { label: 'app_private reference in app code', regex: /\bapp_private\b/ },
      {
        label: 'direct property_members insert/upsert/delete',
        regex:
          /from\(['"]property_members['"]\)[\s\S]{0,160}\.(insert|upsert|delete)\(/,
      },
      {
        label: 'direct financial/billing/agreement table mutation',
        regex:
          /from\(['"](?:payments|payment_allocations|security_deposits|security_deposit_transactions|rent_billing_periods|rent_agreements|rent_agreement_terms|financial_audit_logs)['"]\)[\s\S]{0,160}\.(insert|update|upsert|delete)\(/,
      },
    ];

    for (const filePath of sourceFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const codeOnly = content
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '');
      for (const rule of forbiddenPatterns) {
        assert.equal(
          rule.regex.test(codeOnly),
          false,
          `Found ${rule.label} in ${path.relative(process.cwd(), filePath)}`
        );
      }
    }
  });
});
