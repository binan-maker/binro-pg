export type InternalAdminRole = 'platform_admin' | 'support_admin';

export type InternalAdminStatus = 'active' | 'suspended' | 'revoked';

export interface InternalAdminRow {
  id: string;
  auth_user_id: string | null;
  display_name: string;
  role: string;
  status: string;
}

export interface VerifiedPlatformAdmin {
  id: string;
  authUserId: string;
  displayName: string;
  role: 'platform_admin';
  status: 'active';
}

export interface PortalOverviewMetrics {
  total_businesses: number;
  pending_owner_businesses: number;
  active_businesses: number;
  suspended_businesses: number;
  archived_businesses: number;
  pending_owner_onboarding: number;
  active_subscriptions: number;
  trial_subscriptions: number;
  expired_subscriptions: number;
  pending_subscriptions: number;
  suspended_subscriptions: number;
  payments_awaiting_verification: number;
  generated_at: string;
}

export type BusinessStatus =
  | 'pending_owner'
  | 'active'
  | 'suspended'
  | 'archived';

export interface AdminBusinessListItem {
  id: string;
  name: string;
  legal_name: string | null;
  status: BusinessStatus;
  onboarding_status: string;
  owner_user_id: string | null;
  owner_full_name: string | null;
  pending_registration_id: string | null;
  pending_registration_status: string | null;
  property_count: number;
  active_property_count: number;
  subscription_id: string | null;
  subscription_status: string | null;
  effective_subscription_status: string | null;
  access_policy: string | null;
  plan_code: string | null;
  plan_name: string | null;
  claimed_at: string | null;
  created_at: string;
  updated_at: string;
  total_count: number;
}

export interface BusinessEntitlementPayload {
  business_id: string | null;
  business_status?: BusinessStatus;
  has_subscription: boolean;
  subscription_id?: string | null;
  stored_status?: string | null;
  effective_status: string;
  access_policy: string;
  can_read: boolean;
  can_write: boolean;
  is_effectively_expired: boolean;
  plan_code?: string | null;
  plan_name?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  trial_starts_at?: string | null;
  trial_ends_at?: string | null;
  is_complimentary_trial?: boolean;
}

export interface AdminBusinessDetail {
  business: {
    id: string;
    name: string;
    legal_name: string | null;
    status: BusinessStatus;
    onboarding_status: string;
    owner_user_id: string | null;
    created_by_admin_id: string | null;
    created_by_user_id: string | null;
    claimed_at: string | null;
    created_at: string;
    updated_at: string;
  };
  owner: {
    user_id: string;
    full_name: string | null;
    phone_e164: string | null;
  } | null;
  entitlement: BusinessEntitlementPayload;
  properties: Array<{
    id: string;
    name: string;
    address_line: string | null;
    locality: string | null;
    city: string | null;
    state: string | null;
    postal_code: string | null;
    country_code: string | null;
    timezone: string | null;
    currency_code: string | null;
    status: string;
    owner_user_id: string | null;
    active_warden_count: number;
    created_at: string;
    updated_at: string;
  }>;
  pending_registrations: Array<{
    id: string;
    pending_phone_e164: string;
    pending_owner_name: string | null;
    status: string;
    onboarding_channel: string | null;
    onboarding_sent_at: string | null;
    verified_at: string | null;
    accepted_at: string | null;
    rejected_at: string | null;
    cancelled_at: string | null;
    claimed_by_user_id: string | null;
    rejection_or_cancel_reason: string | null;
    notes: string | null;
    created_at: string;
    updated_at: string;
  }>;
  latest_subscription: {
    id: string;
    plan_id: string;
    plan_code: string;
    plan_name: string;
    price_paise: number;
    status: string;
    start_date: string | null;
    end_date: string | null;
    trial_starts_at: string | null;
    trial_ends_at: string | null;
    is_complimentary_trial: boolean;
    notes: string | null;
    created_at: string;
    updated_at: string;
  } | null;
}

export type OnboardingChannel =
  | 'manual'
  | 'sms_link'
  | 'whatsapp_link'
  | 'email'
  | 'in_person';

export interface CreateBusinessWithOwnerResult {
  business_id: string;
  property_id: string;
  registration_id: string;
  pending_phone_e164: string;
  business_status: string;
  onboarding_status: string;
  initial_warden_membership_id: string | null;
}

export interface MarkOwnerOnboardingSentResult {
  registration_id: string;
  business_id: string;
  status: string;
  onboarding_channel: OnboardingChannel;
  onboarding_sent_at: string;
}

export interface CancelPendingOwnerResult {
  registration_id: string;
  business_id: string;
  status: string;
  cancelled_at: string;
}

export interface AddPropertyToBusinessResult {
  business_id: string;
  property_id: string;
  owner_user_id: string | null;
}

export interface UpdateBusinessStatusResult {
  business_id: string;
  previous_status: BusinessStatus;
  new_status: 'active' | 'suspended' | 'archived';
}

export interface PendingOwnerRegistrationItem {
  id: string;
  business_id: string;
  business_name: string;
  business_status: BusinessStatus;
  pending_phone_e164: string;
  pending_owner_name: string | null;
  status: string;
  onboarding_channel: string | null;
  onboarding_sent_at: string | null;
  verified_at: string | null;
  accepted_at: string | null;
  rejected_at: string | null;
  cancelled_at: string | null;
  claimed_by_user_id: string | null;
  created_by_admin_id: string | null;
  cancelled_by_admin_id: string | null;
  rejection_or_cancel_reason: string | null;
  notes: string | null;
  primary_property_id: string | null;
  primary_property_name: string | null;
  primary_property_city: string | null;
  property_count: number;
  created_at: string;
  updated_at: string;
  total_count: number;
}

export interface SubscriptionPlanItem {
  id: string;
  code: string;
  name: string;
  description: string | null;
  price_paise: number;
  currency_code: string;
  billing_duration_days: number;
  trial_days: number;
  is_active: boolean;
  features: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface SubscriptionListItem {
  id: string;
  business_id: string;
  business_name: string;
  business_status: BusinessStatus;
  property_id: string | null;
  property_name: string | null;
  plan_id: string;
  plan_code: string;
  plan_name: string;
  price_paise: number;
  status: string;
  effective_status: string;
  is_effectively_expired: boolean;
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
  total_count: number;
}

export interface SubscriptionPaymentListItem {
  id: string;
  subscription_id: string;
  business_id: string;
  business_name: string;
  plan_code: string;
  plan_name: string;
  subscription_status: string;
  amount_paise: number;
  currency_code: string;
  payment_date: string;
  payment_method: string;
  provider: string | null;
  provider_payment_ref: string | null;
  transaction_reference: string | null;
  verification_status: string;
  recorded_by_type: string;
  recorded_by_admin_id: string | null;
  recorded_by_admin_name: string | null;
  verified_by_admin_id: string | null;
  verified_by_admin_name: string | null;
  verified_at: string | null;
  rejection_or_reversal_reason: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  total_count: number;
}

export interface PlatformAuditLogItem {
  id: string;
  entity_type: string;
  entity_id: string;
  business_id: string | null;
  property_id: string | null;
  action: string;
  actor_type: string;
  actor_admin_id: string | null;
  actor_user_id: string | null;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface MutationActionResult<T = unknown> {
  ok: boolean;
  message: string;
  fieldErrors?: Record<string, string>;
  data?: T;
}

export type SubscriptionStatus =
  | 'pending'
  | 'trial'
  | 'active'
  | 'expired'
  | 'suspended'
  | 'cancelled';

export type PaymentMethod =
  | 'upi'
  | 'bank_transfer'
  | 'razorpay'
  | 'stripe'
  | 'cash'
  | 'other';

export type PaymentVerificationStatus =
  | 'recorded'
  | 'pending_verification'
  | 'verified'
  | 'rejected'
  | 'reversed'
  | 'refunded';

export interface CreateSubscriptionResult {
  subscription_id: string;
  business_id: string;
  plan_code: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  trial_ends_at: string | null;
}

export interface UpdateSubscriptionStatusResult {
  subscription_id: string;
  business_id: string;
  previous_status: string;
  new_status: string;
  end_date: string | null;
}

export interface RecordSubscriptionPaymentResult {
  payment_id: string;
  subscription_id: string;
  business_id: string;
  amount_paise: number;
  verification_status: 'recorded' | 'pending_verification';
}

export interface VerifySubscriptionPaymentResult {
  payment_id: string;
  verification_status: 'verified';
  verified_at: string;
  subscription_id: string;
  subscription_status: string;
  subscription_end_date: string | null;
}

export interface RejectOrReversePaymentResult {
  payment_id: string;
  previous_status: string;
  new_status: 'rejected' | 'reversed' | 'refunded';
  reason: string;
}

export type TenantStatus = 'active' | 'archived';

export type TenantOccupancyFilter = 'all' | 'occupied' | 'unassigned';

export type TenantStayStatus = 'active' | 'vacated' | 'transferred';

export interface AdminTenantListItem {
  tenant_id: string;
  property_id: string;
  property_name: string;
  property_status: string;
  business_id: string | null;
  business_name: string | null;
  business_status: BusinessStatus | null;
  full_name: string;
  phone_e164: string | null;
  alternate_phone_e164: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone_e164: string | null;
  status: TenantStatus;
  has_active_stay: boolean;
  active_stay_id: string | null;
  check_in_date: string | null;
  bed_id: string | null;
  bed_label: string | null;
  room_id: string | null;
  room_label: string | null;
  floor_id: string | null;
  floor_label: string | null;
  building_id: string | null;
  building_name: string | null;
  created_by_admin_id: string | null;
  created_by_admin_name: string | null;
  import_batch_id: string | null;
  created_at: string;
  updated_at: string;
  total_count: number;
}

export interface AdminTenantCurrentOccupancy {
  stay_id: string;
  status: TenantStayStatus;
  check_in_date: string;
  notes: string | null;
  bed_id: string;
  bed_label: string;
  bed_is_active: boolean;
  room_id: string;
  room_label: string;
  room_is_active: boolean;
  floor_id: string;
  floor_label: string;
  floor_is_active: boolean;
  building_id: string;
  building_name: string;
  building_is_active: boolean;
  created_by_admin_id: string | null;
  created_by_admin_name: string | null;
  import_batch_id: string | null;
  created_at: string;
}

export interface AdminTenantStayItem {
  stay_id: string;
  status: TenantStayStatus;
  previous_stay_id: string | null;
  check_in_date: string;
  check_out_date: string | null;
  notes: string | null;
  bed_id: string;
  bed_label: string;
  room_id: string;
  room_label: string;
  floor_id: string;
  floor_label: string;
  building_id: string;
  building_name: string;
  created_by_admin_id: string | null;
  created_by_admin_name: string | null;
  import_batch_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AdminTenantAuditLogItem {
  id: string;
  entity_type: string;
  entity_id: string;
  action: string;
  actor_type: string;
  actor_admin_id: string | null;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  reason: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface AdminTenantDetail {
  tenant: {
    id: string;
    property_id: string;
    full_name: string;
    phone_e164: string | null;
    alternate_phone_e164: string | null;
    emergency_contact_name: string | null;
    emergency_contact_phone_e164: string | null;
    notes: string | null;
    status: TenantStatus;
    created_by_admin_id: string | null;
    created_by_admin_name: string | null;
    import_batch_id: string | null;
    created_at: string;
    updated_at: string;
  };
  business: {
    id: string;
    name: string;
    legal_name: string | null;
    status: BusinessStatus;
    onboarding_status: string;
  } | null;
  property: {
    id: string;
    name: string;
    city: string | null;
    state: string | null;
    status: string;
  };
  current_occupancy: AdminTenantCurrentOccupancy | null;
  stays: AdminTenantStayItem[];
  audit_logs: AdminTenantAuditLogItem[];
}

export interface PropertyInventoryBedItem {
  property_id: string;
  property_name: string;
  property_status: string;
  business_id: string;
  business_name: string;
  business_status: BusinessStatus;
  building_id: string;
  building_name: string;
  building_is_active: boolean;
  floor_id: string;
  floor_label: string;
  floor_sort_order: number;
  floor_is_active: boolean;
  room_id: string;
  room_label: string;
  room_is_active: boolean;
  bed_id: string;
  bed_label: string;
  bed_is_active: boolean;
  is_effectively_active: boolean;
  is_occupied: boolean;
  active_stay_id: string | null;
  active_tenant_id: string | null;
  active_tenant_name: string | null;
  active_check_in_date: string | null;
}
