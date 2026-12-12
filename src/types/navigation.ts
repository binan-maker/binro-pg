import { Href } from 'expo-router';

export const APP_ROUTES = {
  HOME: '/' as Href,
  ROOMS: '/rooms' as Href,
  TENANTS: '/tenants' as Href,
  PAYMENTS: '/payments' as Href,
  DEPOSITS: '/deposits' as Href,
  REPORTS: '/reports' as Href,
  REPORTS_MONTHLY_COLLECTION: '/reports/monthly-collection' as Href,
  REPORTS_PENDING_RENT: '/reports/pending-rent' as Href,
  REPORTS_OCCUPANCY: '/reports/occupancy' as Href,
  REPORTS_ACTIVE_TENANTS: '/reports/active-tenants' as Href,
  REPORTS_SECURITY_DEPOSITS: '/reports/security-deposits' as Href,
  REPORTS_AUDIT: '/reports/audit' as Href,
  STAFF: '/staff' as Href,
  SETTINGS: '/settings' as Href,
  SETTINGS_PROFILE: '/settings/profile' as Href,
  SETTINGS_EDIT_PROPERTY: '/settings/edit-property' as Href,
  SETTINGS_ADD_PROPERTY: '/settings/add-property' as Href,
  SETTINGS_ARCHIVED_PROPERTIES: '/settings/archived-properties' as Href,
  SETTINGS_OWNERSHIP_TRANSFER: '/settings/ownership-transfer' as Href,
  INCOMING_OWNERSHIP_TRANSFER: '/ownership-transfer' as Href,
  SIGN_IN: '/sign-in' as Href,
  SIGN_UP: '/sign-up' as Href,
  VERIFY_OTP: '/verify-otp' as Href,
  OWNER_ONBOARDING: '/onboarding' as Href,
  NO_ACCESS: '/no-access' as Href,
  LOADING: '/loading' as Href,
  INVITE: '/invite' as Href,
  RENT_PREVIEW: '/rent-preview' as Href,
} as const;

export function buildBuildingRoute(buildingId: string): Href {
  return `/structure/building/${encodeURIComponent(buildingId)}` as Href;
}

export function buildFloorRoute(floorId: string): Href {
  return `/structure/floor/${encodeURIComponent(floorId)}` as Href;
}

export function buildRoomRoute(roomId: string): Href {
  return `/structure/room/${encodeURIComponent(roomId)}` as Href;
}

export function buildTenantDetailRoute(
  tenantId: string,
  options?: {
    openAgreementSetupForStayId?: string;
  }
): Href {
  const base = `/tenants/${encodeURIComponent(tenantId)}`;
  if (options?.openAgreementSetupForStayId) {
    return `${base}?openAgreementSetupForStayId=${encodeURIComponent(options.openAgreementSetupForStayId)}` as Href;
  }
  return base as Href;
}

export function buildAllocateStayRoute(params?: {
  tenantId?: string;
  bedId?: string;
}): Href {
  const queryParts: string[] = [];
  if (params?.tenantId) {
    queryParts.push(`tenantId=${encodeURIComponent(params.tenantId)}`);
  }
  if (params?.bedId) {
    queryParts.push(`bedId=${encodeURIComponent(params.bedId)}`);
  }
  const suffix = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
  return `/stays/allocate${suffix}` as Href;
}

export function buildTransferStayRoute(stayId: string): Href {
  return `/stays/transfer?stayId=${encodeURIComponent(stayId)}` as Href;
}

export function buildRecordPaymentRoute(params?: {
  tenantId?: string;
  stayId?: string;
}): Href {
  const queryParts: string[] = [];
  if (params?.tenantId) {
    queryParts.push(`tenantId=${encodeURIComponent(params.tenantId)}`);
  }
  if (params?.stayId) {
    queryParts.push(`stayId=${encodeURIComponent(params.stayId)}`);
  }
  const suffix = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
  return `/payments/record${suffix}` as Href;
}

export function buildPaymentDetailRoute(paymentId: string): Href {
  return `/payments/${encodeURIComponent(paymentId)}` as Href;
}

export function buildReplacePaymentRoute(paymentId: string): Href {
  return `/payments/replace/${encodeURIComponent(paymentId)}` as Href;
}

export function buildDepositDetailRoute(depositId: string): Href {
  return `/deposits/${encodeURIComponent(depositId)}` as Href;
}

export function buildCreateDepositRoute(params?: {
  tenantId?: string;
  stayId?: string;
}): Href {
  const queryParts: string[] = [];
  if (params?.tenantId) {
    queryParts.push(`tenantId=${encodeURIComponent(params.tenantId)}`);
  }
  if (params?.stayId) {
    queryParts.push(`stayId=${encodeURIComponent(params.stayId)}`);
  }
  const suffix = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
  return `/deposits/create${suffix}` as Href;
}
