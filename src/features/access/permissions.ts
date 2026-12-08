import type {
  AccessPermissions,
  AccessStatus,
  AuthorizedProperty,
} from './types';

export const NO_ACCESS_PERMISSIONS: AccessPermissions = Object.freeze({
  role: null,
  hasPropertyAccess: false,
  canManageProperty: false,
  canManageStaff: false,
  canManageInvitations: false,
  canViewRooms: false,
  canManageRooms: false,
  canViewTenants: false,
  canManageTenants: false,
  canViewPayments: false,
  canManagePayments: false,
  canViewDeposits: false,
  canManageDeposits: false,
  canManageRentAgreements: false,
  canViewReports: false,
  canViewAuditReports: false,
});

/**
 * Resolves UI action & visibility permissions from the active database-verified
 * property role, matching the Stage 02–07F PostgreSQL RLS rules.
 *
 * Fails closed whenever access is not actively verified (`owner` or `warden`)
 * or when no active property is selected.
 */
export function resolveAccessPermissions(
  status: AccessStatus,
  activeProperty: AuthorizedProperty | null
): AccessPermissions {
  if (!activeProperty || activeProperty.status !== 'active') {
    return NO_ACCESS_PERMISSIONS;
  }

  if (status !== 'owner' && status !== 'warden') {
    return NO_ACCESS_PERMISSIONS;
  }

  const effectiveRole = activeProperty.role;

  if (effectiveRole === 'owner') {
    return {
      role: 'owner',
      hasPropertyAccess: true,
      canManageProperty: true,
      canManageStaff: true,
      canManageInvitations: true,
      canViewRooms: true,
      canManageRooms: true,
      canViewTenants: true,
      canManageTenants: true,
      canViewPayments: true,
      canManagePayments: true,
      canViewDeposits: true,
      canManageDeposits: true,
      canManageRentAgreements: true,
      canViewReports: true,
      canViewAuditReports: true,
    };
  }

  // Active warden permissions aligned with PostgreSQL RLS:
  // - Inventory (buildings/floors/rooms/beds), staff/invitations, rent agreements,
  //   financial mutations, and financial_audit_logs remain owner-only.
  // - Wardens have active tenant/stay management and read-only visibility on
  //   rooms, rent schedules, payments, deposits, and operational reports.
  return {
    role: 'warden',
    hasPropertyAccess: true,
    canManageProperty: false,
    canManageStaff: false,
    canManageInvitations: false,
    canViewRooms: true,
    canManageRooms: false,
    canViewTenants: true,
    canManageTenants: true,
    canViewPayments: true,
    canManagePayments: false,
    canViewDeposits: true,
    canManageDeposits: false,
    canManageRentAgreements: false,
    canViewReports: true,
    canViewAuditReports: false,
  };
}
