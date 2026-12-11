import 'server-only';

import { getAdminServerClient } from '@/lib/supabase/admin-client';
import {
  auditLogFilterSchema,
  businessFilterSchema,
  pendingRegistrationFilterSchema,
  subscriptionFilterSchema,
  subscriptionPaymentFilterSchema,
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
  CancelPendingOwnerResult,
  CreateBusinessWithOwnerResult,
  CreateSubscriptionResult,
  MarkOwnerOnboardingSentResult,
  PendingOwnerRegistrationItem,
  PlatformAuditLogItem,
  PortalOverviewMetrics,
  RecordSubscriptionPaymentResult,
  RejectOrReversePaymentResult,
  SubscriptionListItem,
  SubscriptionPaymentListItem,
  SubscriptionPlanItem,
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

