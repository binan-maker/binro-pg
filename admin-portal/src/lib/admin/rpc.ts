import 'server-only';

import { getAdminServerClient } from '@/lib/supabase/admin-client';
import {
  auditLogFilterSchema,
  businessFilterSchema,
  pendingRegistrationFilterSchema,
  propertyInventoryQuerySchema,
  subscriptionFilterSchema,
  subscriptionPaymentFilterSchema,
  tenantFilterSchema,
  uuidSchema,
} from '@/lib/validation/admin-queries';
import {
  addPropertyToBusinessSchema,
  cancelPendingOwnerSchema,
  createBusinessWithOwnerSchema,
  markOnboardingSentSchema,
  updateBusinessStatusSchema,
  type AddPropertyToBusinessInput,
  type CancelPendingOwnerInput,
  type CreateBusinessWithOwnerInput,
  type MarkOnboardingSentInput,
  type UpdateBusinessStatusInput,
} from '@/lib/validation/business-actions';
import {
  createSubscriptionSchema,
  recordSubscriptionPaymentSchema,
  rejectOrReversePaymentSchema,
  updateSubscriptionStatusSchema,
  verifySubscriptionPaymentSchema,
  type CreateSubscriptionInput,
  type RecordSubscriptionPaymentInput,
  type RejectOrReversePaymentInput,
  type UpdateSubscriptionStatusInput,
  type VerifySubscriptionPaymentInput,
} from '@/lib/validation/subscription-actions';
import type {
  AddPropertyToBusinessResult,
  AdminBusinessDetail,
  AdminBusinessListItem,
  AdminTenantAuditLogItem,
  AdminTenantCurrentOccupancy,
  AdminTenantDetail,
  AdminTenantListItem,
  AdminTenantStayItem,
  BusinessStatus,
  CancelPendingOwnerResult,
  CreateBusinessWithOwnerResult,
  CreateSubscriptionResult,
  MarkOwnerOnboardingSentResult,
  PendingOwnerRegistrationItem,
  PlatformAuditLogItem,
  PortalOverviewMetrics,
  PropertyInventoryBedItem,
  RecordSubscriptionPaymentResult,
  RejectOrReversePaymentResult,
  SubscriptionListItem,
  SubscriptionPaymentListItem,
  SubscriptionPlanItem,
  TenantStatus,
  TenantStayStatus,
  UpdateBusinessStatusResult,
  UpdateSubscriptionStatusResult,
  VerifiedPlatformAdmin,
  VerifySubscriptionPaymentResult,
} from '@/types/admin';

function assertVerifiedPlatformAdmin(admin: VerifiedPlatformAdmin): void {
  if (!admin || admin.status !== 'active' || admin.role !== 'platform_admin') {
    throw new Error('Unauthorized internal administrator context.');
  }
}

export class AdminRpcDomainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AdminRpcDomainError';
  }
}

function mapKnownRpcError(error: { code?: string; message?: string } | null): string {
  const message = error?.message ?? '';

  if (message.includes('Business not found')) {
    return 'The selected business could not be found.';
  }
  if (message.includes('Target business does not exist')) {
    return 'The target business does not exist.';
  }
  if (message.includes('Cannot add property to an archived business')) {
    return 'Properties cannot be added to an archived business.';
  }
  if (message.includes('Unclaimed business without an owner cannot be marked active')) {
    return 'An unclaimed business without a verified owner cannot be marked active.';
  }
  if (message.includes('Pending owner registration not found')) {
    return 'The pending owner registration record was not found.';
  }
  if (message.includes('Onboarding can only be marked sent from pending_verification')) {
    return 'Onboarding can only be marked sent while status is Pending Verification.';
  }
  if (message.includes('Cannot cancel pending owner registration in terminal status')) {
    return 'This registration is already in a terminal state and cannot be cancelled.';
  }
  if (message.includes('pending_owner_reg_active_business_uidx')) {
    return 'This business already has an active owner registration.';
  }
  if (message.includes('Valid Indian mobile phone number is required')) {
    return 'A valid Indian mobile number (+91) is required for the pending owner.';
  }
  if (message.includes('postal_code must be a valid 6-digit Indian PIN code')) {
    return 'PIN code must be a valid 6-digit Indian postal code.';
  }
  if (message.includes('subscriptions_one_live_business_uidx')) {
    return 'This business already has an active, trial, pending, or suspended subscription. Update that subscription instead of creating a duplicate.';
  }
  if (message.includes('subscriptions_date_order_chk')) {
    return 'Invalid subscription date range: end date must be on or after start date.';
  }
  if (message.includes('Cancelled subscription is terminal')) {
    return 'Cancelled subscriptions are terminal and cannot be reopened.';
  }
  if (message.includes('Active subscription plan')) {
    return 'Selected subscription plan is unavailable or inactive.';
  }
  if (message.includes('Business does not exist')) {
    return 'The target business does not exist.';
  }
  if (message.includes('Parent subscription not found')) {
    return 'The parent subscription for this payment could not be found.';
  }
  if (message.includes('Subscription not found')) {
    return 'The target subscription record was not found.';
  }
  if (message.includes('Subscription payment not found')) {
    return 'The target subscription payment record was not found.';
  }
  if (
    message.includes(
      'Only recorded or pending_verification payments may be verified',
    )
  ) {
    return 'Only payments in recorded or pending verification status can be verified.';
  }
  if (message.includes('Terminal subscription payment status')) {
    return 'This payment is already in a terminal status and cannot be changed.';
  }
  if (message.includes('Invalid payment verification transition')) {
    return 'This status transition is not allowed from the payment’s current verification status.';
  }
  if (message.includes('subscription_payments_provider_ref_uidx')) {
    return 'A payment with this provider and provider payment reference already exists.';
  }
  if (message.includes('amount_paise must be greater than zero')) {
    return 'Payment amount must be greater than zero.';
  }
  if (message.includes('Recorded payments must start in recorded or pending_verification')) {
    return 'Recorded payments must begin in recorded or pending verification status.';
  }

  return 'The requested administrative operation could not be completed.';
}

export async function fetchPortalOverview(
  admin: VerifiedPlatformAdmin,
): Promise<PortalOverviewMetrics> {
  assertVerifiedPlatformAdmin(admin);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_get_portal_overview', {
    p_admin_id: admin.id,
  });

  if (error || !data || typeof data !== 'object') {
    throw new Error('Unable to load platform overview metrics from database.');
  }

  return data as PortalOverviewMetrics;
}

export async function listBusinesses(
  admin: VerifiedPlatformAdmin,
  rawParams: Record<string, unknown> = {},
): Promise<AdminBusinessListItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const params = businessFilterSchema.parse(rawParams);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_list_businesses', {
    p_admin_id: admin.id,
    p_search: params.search,
    p_status: params.status,
    p_limit: params.limit,
    p_offset: params.offset,
  });

  if (error) {
    throw new Error('Unable to load businesses directory.');
  }

  return (Array.isArray(data) ? data : []) as AdminBusinessListItem[];
}

export async function getBusinessDetail(
  admin: VerifiedPlatformAdmin,
  businessId: string,
): Promise<AdminBusinessDetail | null> {
  assertVerifiedPlatformAdmin(admin);
  const parsedId = uuidSchema.parse(businessId);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_get_business_detail', {
    p_admin_id: admin.id,
    p_business_id: parsedId,
  });

  if (error) {
    if (
      error.code === '23503' ||
      error.message?.includes('Business not found')
    ) {
      return null;
    }
    throw new Error('Unable to load business detail record.');
  }

  if (!data || typeof data !== 'object') {
    return null;
  }

  return data as AdminBusinessDetail;
}

export async function listPendingOwnerRegistrations(
  admin: VerifiedPlatformAdmin,
  rawParams: Record<string, unknown> = {},
): Promise<PendingOwnerRegistrationItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const params = pendingRegistrationFilterSchema.parse(rawParams);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_list_pending_owner_registrations',
    {
      p_admin_id: admin.id,
      p_status: params.status,
      p_search: params.search,
      p_limit: params.limit,
      p_offset: params.offset,
    },
  );

  if (error) {
    throw new Error('Unable to load pending owner registrations.');
  }

  return (Array.isArray(data) ? data : []) as PendingOwnerRegistrationItem[];
}

export async function listSubscriptionPlans(
  admin: VerifiedPlatformAdmin,
  includeInactive = true,
): Promise<SubscriptionPlanItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_list_subscription_plans', {
    p_admin_id: admin.id,
    p_include_inactive: Boolean(includeInactive),
  });

  if (error) {
    throw new Error('Unable to load subscription plans.');
  }

  return (Array.isArray(data) ? data : []) as SubscriptionPlanItem[];
}

export async function listSubscriptions(
  admin: VerifiedPlatformAdmin,
  rawParams: Record<string, unknown> = {},
): Promise<SubscriptionListItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const params = subscriptionFilterSchema.parse(rawParams);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_list_subscriptions', {
    p_admin_id: admin.id,
    p_business_id: params.businessId,
    p_status: params.status,
    p_limit: params.limit,
    p_offset: params.offset,
  });

  if (error) {
    throw new Error('Unable to load subscriptions.');
  }

  return (Array.isArray(data) ? data : []) as SubscriptionListItem[];
}

export async function listSubscriptionPayments(
  admin: VerifiedPlatformAdmin,
  rawParams: Record<string, unknown> = {},
): Promise<SubscriptionPaymentListItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const params = subscriptionPaymentFilterSchema.parse(rawParams);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_list_subscription_payments', {
    p_admin_id: admin.id,
    p_verification_status: params.verificationStatus,
    p_business_id: params.businessId,
    p_subscription_id: params.subscriptionId,
    p_limit: params.limit,
    p_offset: params.offset,
  });

  if (error) {
    throw new Error('Unable to load subscription payments.');
  }

  return (Array.isArray(data) ? data : []) as SubscriptionPaymentListItem[];
}

export async function listPlatformAuditLogs(
  admin: VerifiedPlatformAdmin,
  rawParams: Record<string, unknown> = {},
): Promise<PlatformAuditLogItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const params = auditLogFilterSchema.parse(rawParams);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_list_platform_audit_logs', {
    p_admin_id: admin.id,
    p_business_id: params.businessId,
    p_property_id: params.propertyId,
    p_limit: params.limit,
    p_offset: params.offset,
  });

  if (error) {
    throw new Error('Unable to load platform audit logs.');
  }

  return (Array.isArray(data) ? data : []) as PlatformAuditLogItem[];
}

export async function createBusinessWithOwner(
  admin: VerifiedPlatformAdmin,
  rawInput: CreateBusinessWithOwnerInput,
): Promise<CreateBusinessWithOwnerResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = createBusinessWithOwnerSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_create_business_with_owner',
    {
      p_admin_id: admin.id,
      p_business_name: input.businessName,
      p_property_name: input.propertyName,
      p_address_line: input.addressLine,
      p_city: input.city,
      p_state: input.state,
      p_postal_code: input.postalCode,
      p_pending_owner_phone: input.pendingOwnerPhone,
      p_pending_owner_name: input.pendingOwnerName,
      p_legal_name: input.legalName,
      p_locality: input.locality,
      p_initial_warden_user_id: null,
      p_notes: input.notes,
    },
  );

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as CreateBusinessWithOwnerResult;
}

export async function markOwnerOnboardingSent(
  admin: VerifiedPlatformAdmin,
  rawInput: MarkOnboardingSentInput,
): Promise<MarkOwnerOnboardingSentResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = markOnboardingSentSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_mark_owner_onboarding_sent',
    {
      p_admin_id: admin.id,
      p_registration_id: input.registrationId,
      p_channel: input.channel,
    },
  );

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as MarkOwnerOnboardingSentResult;
}

export async function cancelPendingOwnerRegistration(
  admin: VerifiedPlatformAdmin,
  rawInput: CancelPendingOwnerInput,
): Promise<CancelPendingOwnerResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = cancelPendingOwnerSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_cancel_pending_owner_registration',
    {
      p_admin_id: admin.id,
      p_registration_id: input.registrationId,
      p_reason: input.reason,
    },
  );

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as CancelPendingOwnerResult;
}

export async function addPropertyToBusiness(
  admin: VerifiedPlatformAdmin,
  rawInput: AddPropertyToBusinessInput,
): Promise<AddPropertyToBusinessResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = addPropertyToBusinessSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_add_property_to_business', {
    p_admin_id: admin.id,
    p_business_id: input.businessId,
    p_property_name: input.propertyName,
    p_address_line: input.addressLine,
    p_city: input.city,
    p_state: input.state,
    p_postal_code: input.postalCode,
    p_locality: input.locality,
  });

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as AddPropertyToBusinessResult;
}

export async function updateBusinessStatus(
  admin: VerifiedPlatformAdmin,
  rawInput: UpdateBusinessStatusInput,
): Promise<UpdateBusinessStatusResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = updateBusinessStatusSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_update_business_status', {
    p_admin_id: admin.id,
    p_business_id: input.businessId,
    p_new_status: input.newStatus,
    p_reason: input.reason,
  });

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as UpdateBusinessStatusResult;
}

export async function getSubscriptionDetailById(
  admin: VerifiedPlatformAdmin,
  subscriptionId: string,
  businessIdHint?: string | null,
): Promise<SubscriptionListItem | null> {
  assertVerifiedPlatformAdmin(admin);
  const parsedSubId = uuidSchema.parse(subscriptionId);

  if (businessIdHint) {
    const parsedHint = uuidSchema.safeParse(businessIdHint);
    if (parsedHint.success) {
      const scopedRows = await listSubscriptions(admin, {
        businessId: parsedHint.data,
        limit: 200,
        offset: 0,
      });
      const match = scopedRows.find((row) => row.id === parsedSubId);
      if (match) {
        return match;
      }
    }
  }

  const pageSize = 200;
  for (let page = 0; page < 5; page += 1) {
    const offset = page * pageSize;
    const rows = await listSubscriptions(admin, {
      limit: pageSize,
      offset,
    });
    const match = rows.find((row) => row.id === parsedSubId);
    if (match) {
      return match;
    }
    if (rows.length < pageSize) {
      break;
    }
  }

  return null;
}

export async function createSubscription(
  admin: VerifiedPlatformAdmin,
  rawInput: CreateSubscriptionInput,
): Promise<CreateSubscriptionResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = createSubscriptionSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_create_subscription', {
    p_admin_id: admin.id,
    p_business_id: input.businessId,
    p_plan_code: input.planCode,
    p_status: input.status,
    p_start_date: input.startDate,
    p_end_date: input.endDate,
    p_trial_days: input.trialDays,
    p_is_complimentary_trial: input.isComplimentaryTrial,
    p_notes: input.notes,
  });

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as CreateSubscriptionResult;
}

export async function updateSubscriptionStatus(
  admin: VerifiedPlatformAdmin,
  rawInput: UpdateSubscriptionStatusInput,
): Promise<UpdateSubscriptionStatusResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = updateSubscriptionStatusSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_update_subscription_status',
    {
      p_admin_id: admin.id,
      p_subscription_id: input.subscriptionId,
      p_new_status: input.newStatus,
      p_end_date: input.endDate,
      p_reason: input.reason,
    },
  );

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as UpdateSubscriptionStatusResult;
}

export async function recordSubscriptionPayment(
  admin: VerifiedPlatformAdmin,
  rawInput: RecordSubscriptionPaymentInput,
): Promise<RecordSubscriptionPaymentResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = recordSubscriptionPaymentSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_record_subscription_payment',
    {
      p_admin_id: admin.id,
      p_subscription_id: input.subscriptionId,
      p_amount_paise: input.amountPaise,
      p_payment_date: input.paymentDate,
      p_payment_method: input.paymentMethod,
      p_transaction_reference: input.transactionReference,
      p_provider: input.provider,
      p_provider_payment_ref: input.providerPaymentRef,
      p_verification_status: input.verificationStatus,
      p_notes: input.notes,
    },
  );

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as RecordSubscriptionPaymentResult;
}

export async function verifySubscriptionPayment(
  admin: VerifiedPlatformAdmin,
  rawInput: VerifySubscriptionPaymentInput,
): Promise<VerifySubscriptionPaymentResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = verifySubscriptionPaymentSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_verify_subscription_payment',
    {
      p_admin_id: admin.id,
      p_payment_id: input.paymentId,
      p_activate_subscription: input.activateSubscription,
      p_extend_from_date: input.extendFromDate,
      p_notes: input.notes,
    },
  );

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as VerifySubscriptionPaymentResult;
}

export async function rejectOrReverseSubscriptionPayment(
  admin: VerifiedPlatformAdmin,
  rawInput: RejectOrReversePaymentInput,
): Promise<RejectOrReversePaymentResult> {
  assertVerifiedPlatformAdmin(admin);
  const input = rejectOrReversePaymentSchema.parse(rawInput);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_reject_or_reverse_subscription_payment',
    {
      p_admin_id: admin.id,
      p_payment_id: input.paymentId,
      p_new_status: input.newStatus,
      p_reason: input.reason,
    },
  );

  if (error || !data || typeof data !== 'object') {
    throw new AdminRpcDomainError(mapKnownRpcError(error));
  }

  return data as RejectOrReversePaymentResult;
}

const DISALLOWED_AUDIT_RECORD_KEYS = new Set([
  'actor_user_id',
  'created_by',
  'closed_by',
  'owner_user_id',
  'user_id',
]);

function sanitizeAuditRecord(
  value: unknown,
): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  const result: Record<string, unknown> = {};
  for (const [key, entryValue] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (!DISALLOWED_AUDIT_RECORD_KEYS.has(key)) {
      result[key] = entryValue;
    }
  }
  return result;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asRequiredString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function asNumber(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return fallback;
}

export async function listTenants(
  admin: VerifiedPlatformAdmin,
  rawParams: Record<string, unknown> = {},
): Promise<AdminTenantListItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const params = tenantFilterSchema.parse(rawParams);
  const offset = (params.page - 1) * params.limit;
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_list_tenants', {
    p_admin_id: admin.id,
    p_business_id: params.businessId,
    p_property_id: params.propertyId,
    p_status: params.status,
    p_occupancy: params.occupancy,
    p_search: params.search,
    p_limit: params.limit,
    p_offset: offset,
  });

  if (error) {
    throw new Error('Unable to load tenants directory.');
  }

  if (!Array.isArray(data)) {
    return [];
  }

  return data.map((row) => {
    const raw = (row ?? {}) as Record<string, unknown>;
    return {
      tenant_id: asRequiredString(raw.tenant_id),
      property_id: asRequiredString(raw.property_id),
      property_name: asRequiredString(raw.property_name),
      property_status: asRequiredString(raw.property_status),
      business_id: asNullableString(raw.business_id),
      business_name: asNullableString(raw.business_name),
      business_status: asNullableString(raw.business_status) as BusinessStatus | null,
      full_name: asRequiredString(raw.full_name),
      phone_e164: asNullableString(raw.phone_e164),
      alternate_phone_e164: asNullableString(raw.alternate_phone_e164),
      emergency_contact_name: asNullableString(raw.emergency_contact_name),
      emergency_contact_phone_e164: asNullableString(
        raw.emergency_contact_phone_e164,
      ),
      status: asRequiredString(raw.status, 'active') as TenantStatus,
      has_active_stay: asBoolean(raw.has_active_stay),
      active_stay_id: asNullableString(raw.active_stay_id),
      check_in_date: asNullableString(raw.check_in_date),
      bed_id: asNullableString(raw.bed_id),
      bed_label: asNullableString(raw.bed_label),
      room_id: asNullableString(raw.room_id),
      room_label: asNullableString(raw.room_label),
      floor_id: asNullableString(raw.floor_id),
      floor_label: asNullableString(raw.floor_label),
      building_id: asNullableString(raw.building_id),
      building_name: asNullableString(raw.building_name),
      created_by_admin_id: asNullableString(raw.created_by_admin_id),
      created_by_admin_name: asNullableString(raw.created_by_admin_name),
      import_batch_id: asNullableString(raw.import_batch_id),
      created_at: asRequiredString(raw.created_at),
      updated_at: asRequiredString(raw.updated_at),
      total_count: asNumber(raw.total_count, 0),
    };
  });
}

export async function getTenantDetail(
  admin: VerifiedPlatformAdmin,
  tenantId: string,
): Promise<AdminTenantDetail | null> {
  assertVerifiedPlatformAdmin(admin);
  const parsedId = uuidSchema.parse(tenantId);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc('admin_get_tenant_detail', {
    p_admin_id: admin.id,
    p_tenant_id: parsedId,
  });

  if (error) {
    if (
      error.code === '23503' ||
      error.message?.includes('Tenant not found')
    ) {
      return null;
    }
    throw new Error('Unable to load tenant detail record.');
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return null;
  }

  const raw = data as Record<string, unknown>;
  const rawTenant = raw.tenant;
  const rawProperty = raw.property;

  if (
    !rawTenant ||
    typeof rawTenant !== 'object' ||
    Array.isArray(rawTenant) ||
    !rawProperty ||
    typeof rawProperty !== 'object' ||
    Array.isArray(rawProperty)
  ) {
    throw new Error('Unable to load tenant detail record.');
  }

  const tenantObj = rawTenant as Record<string, unknown>;
  const propertyObj = rawProperty as Record<string, unknown>;
  const businessObj =
    raw.business &&
    typeof raw.business === 'object' &&
    !Array.isArray(raw.business)
      ? (raw.business as Record<string, unknown>)
      : null;

  const occupancyObj =
    raw.current_occupancy &&
    typeof raw.current_occupancy === 'object' &&
    !Array.isArray(raw.current_occupancy)
      ? (raw.current_occupancy as Record<string, unknown>)
      : null;

  const currentOccupancy: AdminTenantCurrentOccupancy | null = occupancyObj
    ? {
        stay_id: asRequiredString(occupancyObj.stay_id),
        status: asRequiredString(occupancyObj.status, 'active') as TenantStayStatus,
        check_in_date: asRequiredString(occupancyObj.check_in_date),
        notes: asNullableString(occupancyObj.notes),
        bed_id: asRequiredString(occupancyObj.bed_id),
        bed_label: asRequiredString(occupancyObj.bed_label),
        bed_is_active: asBoolean(occupancyObj.bed_is_active),
        room_id: asRequiredString(occupancyObj.room_id),
        room_label: asRequiredString(occupancyObj.room_label),
        room_is_active: asBoolean(occupancyObj.room_is_active),
        floor_id: asRequiredString(occupancyObj.floor_id),
        floor_label: asRequiredString(occupancyObj.floor_label),
        floor_is_active: asBoolean(occupancyObj.floor_is_active),
        building_id: asRequiredString(occupancyObj.building_id),
        building_name: asRequiredString(occupancyObj.building_name),
        building_is_active: asBoolean(occupancyObj.building_is_active),
        created_by_admin_id: asNullableString(occupancyObj.created_by_admin_id),
        created_by_admin_name: asNullableString(
          occupancyObj.created_by_admin_name,
        ),
        import_batch_id: asNullableString(occupancyObj.import_batch_id),
        created_at: asRequiredString(occupancyObj.created_at),
      }
    : null;

  const rawStays = Array.isArray(raw.stays) ? raw.stays : [];
  const stays: AdminTenantStayItem[] = rawStays
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item),
    )
    .map((stay) => ({
      stay_id: asRequiredString(stay.stay_id),
      status: asRequiredString(stay.status, 'active') as TenantStayStatus,
      previous_stay_id: asNullableString(stay.previous_stay_id),
      check_in_date: asRequiredString(stay.check_in_date),
      check_out_date: asNullableString(stay.check_out_date),
      notes: asNullableString(stay.notes),
      bed_id: asRequiredString(stay.bed_id),
      bed_label: asRequiredString(stay.bed_label),
      room_id: asRequiredString(stay.room_id),
      room_label: asRequiredString(stay.room_label),
      floor_id: asRequiredString(stay.floor_id),
      floor_label: asRequiredString(stay.floor_label),
      building_id: asRequiredString(stay.building_id),
      building_name: asRequiredString(stay.building_name),
      created_by_admin_id: asNullableString(stay.created_by_admin_id),
      created_by_admin_name: asNullableString(stay.created_by_admin_name),
      import_batch_id: asNullableString(stay.import_batch_id),
      created_at: asRequiredString(stay.created_at),
      updated_at: asRequiredString(stay.updated_at),
    }));

  const rawAuditLogs = Array.isArray(raw.audit_logs) ? raw.audit_logs : [];
  const auditLogs: AdminTenantAuditLogItem[] = rawAuditLogs
    .filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item),
    )
    .map((log) => ({
      id: asRequiredString(log.id),
      entity_type: asRequiredString(log.entity_type),
      entity_id: asRequiredString(log.entity_id),
      action: asRequiredString(log.action),
      actor_type: asRequiredString(log.actor_type),
      actor_admin_id: asNullableString(log.actor_admin_id),
      previous_state: sanitizeAuditRecord(log.previous_state),
      new_state: sanitizeAuditRecord(log.new_state),
      reason: asNullableString(log.reason),
      metadata: sanitizeAuditRecord(log.metadata) ?? {},
      created_at: asRequiredString(log.created_at),
    }));

  return {
    tenant: {
      id: asRequiredString(tenantObj.id),
      property_id: asRequiredString(tenantObj.property_id),
      full_name: asRequiredString(tenantObj.full_name),
      phone_e164: asNullableString(tenantObj.phone_e164),
      alternate_phone_e164: asNullableString(tenantObj.alternate_phone_e164),
      emergency_contact_name: asNullableString(
        tenantObj.emergency_contact_name,
      ),
      emergency_contact_phone_e164: asNullableString(
        tenantObj.emergency_contact_phone_e164,
      ),
      notes: asNullableString(tenantObj.notes),
      status: asRequiredString(tenantObj.status, 'active') as TenantStatus,
      created_by_admin_id: asNullableString(tenantObj.created_by_admin_id),
      created_by_admin_name: asNullableString(tenantObj.created_by_admin_name),
      import_batch_id: asNullableString(tenantObj.import_batch_id),
      created_at: asRequiredString(tenantObj.created_at),
      updated_at: asRequiredString(tenantObj.updated_at),
    },
    business: businessObj
      ? {
          id: asRequiredString(businessObj.id),
          name: asRequiredString(businessObj.name),
          legal_name: asNullableString(businessObj.legal_name),
          status: asRequiredString(businessObj.status) as BusinessStatus,
          onboarding_status: asRequiredString(businessObj.onboarding_status),
        }
      : null,
    property: {
      id: asRequiredString(propertyObj.id),
      name: asRequiredString(propertyObj.name),
      city: asNullableString(propertyObj.city),
      state: asNullableString(propertyObj.state),
      status: asRequiredString(propertyObj.status),
    },
    current_occupancy: currentOccupancy,
    stays,
    audit_logs: auditLogs,
  };
}

function mapPropertyInventoryError(error: {
  code?: string;
  message?: string;
}): string | null {
  const message = error.message ?? '';

  if (
    error.code === '23503' ||
    message.includes('Target property or linked business not found')
  ) {
    return 'The selected property could not be found or is not linked to an eligible business.';
  }
  if (message.includes('Target property must be active')) {
    return 'Property bed inventory is only available for active properties.';
  }
  if (message.includes('not eligible for internal tenant operations')) {
    return 'Property bed inventory is only available for properties under active or pending-owner businesses.';
  }
  if (message.includes('property_id is required')) {
    return 'Select a valid property to browse bed inventory.';
  }
  if (error.code === '23514') {
    return 'This property is not currently eligible for bed inventory lookup.';
  }

  return null;
}

export async function listPropertyInventoryBeds(
  admin: VerifiedPlatformAdmin,
  rawParams: {
    propertyId: string;
    includeInactive?: boolean;
  },
): Promise<PropertyInventoryBedItem[]> {
  assertVerifiedPlatformAdmin(admin);
  const params = propertyInventoryQuerySchema.parse(rawParams);
  const client = getAdminServerClient();

  const { data, error } = await client.rpc(
    'admin_list_property_inventory_beds',
    {
      p_admin_id: admin.id,
      p_property_id: params.propertyId,
      p_include_inactive: params.includeInactive,
    },
  );

  if (error) {
    const domainMessage = mapPropertyInventoryError(error);
    if (domainMessage) {
      throw new AdminRpcDomainError(domainMessage);
    }
    throw new Error('Unable to load property bed inventory.');
  }

  if (!Array.isArray(data)) {
    return [];
  }

  return data.map((row) => {
    const raw = (row ?? {}) as Record<string, unknown>;
    return {
      property_id: asRequiredString(raw.property_id),
      property_name: asRequiredString(raw.property_name),
      property_status: asRequiredString(raw.property_status),
      business_id: asRequiredString(raw.business_id),
      business_name: asRequiredString(raw.business_name),
      business_status: asRequiredString(raw.business_status) as BusinessStatus,
      building_id: asRequiredString(raw.building_id),
      building_name: asRequiredString(raw.building_name),
      building_is_active: asBoolean(raw.building_is_active),
      floor_id: asRequiredString(raw.floor_id),
      floor_label: asRequiredString(raw.floor_label),
      floor_sort_order: asNumber(raw.floor_sort_order, 0),
      floor_is_active: asBoolean(raw.floor_is_active),
      room_id: asRequiredString(raw.room_id),
      room_label: asRequiredString(raw.room_label),
      room_is_active: asBoolean(raw.room_is_active),
      bed_id: asRequiredString(raw.bed_id),
      bed_label: asRequiredString(raw.bed_label),
      bed_is_active: asBoolean(raw.bed_is_active),
      is_effectively_active: asBoolean(raw.is_effectively_active),
      is_occupied: asBoolean(raw.is_occupied),
      active_stay_id: asNullableString(raw.active_stay_id),
      active_tenant_id: asNullableString(raw.active_tenant_id),
      active_tenant_name: asNullableString(raw.active_tenant_name),
      active_check_in_date: asNullableString(raw.active_check_in_date),
    };
  });
}

