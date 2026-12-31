import {
  ALL_PROPERTIES_ID,
  type InvitationStatus,
  type MockFinancialRecord,
  type MockProperty,
  type MockStaffMember,
  type StaffInvitation,
  type StaffMembership,
  type StaffPermissionKey,
  type StaffPermissions,
  type StaffRoleConfig,
  type StaffStatus,
  type StaffType,
} from '@/types/home';

export const INVITATION_TTL_DAYS = 7;

export function createEmptyPermissions(): StaffPermissions {
  return {
    viewHome: false,
    viewTenants: false,
    addTenants: false,
    editTenants: false,
    removeTenants: false,
    viewFinance: false,
    viewCollections: false,
    recordPayments: false,
    addDues: false,
    addExpenses: false,
    viewReports: false,
    viewProperties: false,
    manageRooms: false,
    editProperty: false,
    viewStaff: false,
    inviteStaff: false,
    manageStaff: false,
    changeStaffPermissions: false,
    viewSettings: false,
    manageSettings: false,
  };
}

export function createFullPermissions(): StaffPermissions {
  return {
    viewHome: true,
    viewTenants: true,
    addTenants: true,
    editTenants: true,
    removeTenants: true,
    viewFinance: true,
    viewCollections: true,
    recordPayments: true,
    addDues: true,
    addExpenses: true,
    viewReports: true,
    viewProperties: true,
    manageRooms: true,
    editProperty: true,
    viewStaff: true,
    inviteStaff: true,
    manageStaff: true,
    changeStaffPermissions: true,
    viewSettings: true,
    manageSettings: true,
  };
}

const SERVICE_BASE_PERMISSIONS: StaffPermissions = {
  ...createEmptyPermissions(),
  viewHome: true,
  viewProperties: true,
};

/**
 * Extensible Admin Staff role catalog.
 * Staff Type ("admin") is separate from Role ("Manager", "Warden", etc.).
 */
export const ADMIN_ROLE_CONFIGS: readonly StaffRoleConfig[] = [
  {
    id: 'admin_manager',
    roleName: 'Manager',
    staffType: 'admin',
    description: 'Runs day-to-day property operations and tenant management',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: {
      ...createEmptyPermissions(),
      viewHome: true,
      viewTenants: true,
      addTenants: true,
      editTenants: true,
      removeTenants: true,
      viewFinance: true,
      viewCollections: true,
      recordPayments: true,
      addDues: true,
      addExpenses: true,
      viewReports: true,
      viewProperties: true,
      manageRooms: true,
      editProperty: false,
      viewStaff: true,
      inviteStaff: false,
      manageStaff: false,
      changeStaffPermissions: false,
      viewSettings: true,
      manageSettings: false,
    },
  },
  {
    id: 'admin_warden',
    roleName: 'Warden',
    staffType: 'admin',
    description: 'Oversees assigned property, rooms, and tenants',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: {
      ...createEmptyPermissions(),
      viewHome: true,
      viewTenants: true,
      addTenants: true,
      editTenants: true,
      removeTenants: false,
      viewFinance: false,
      viewCollections: false,
      recordPayments: false,
      addDues: false,
      addExpenses: false,
      viewReports: false,
      viewProperties: true,
      manageRooms: true,
      editProperty: false,
      viewStaff: false,
      inviteStaff: false,
      manageStaff: false,
      changeStaffPermissions: false,
      viewSettings: false,
      manageSettings: false,
    },
  },
  {
    id: 'admin_accountant',
    roleName: 'Accountant',
    staffType: 'admin',
    description: 'Handles dues, collections, expenses, and reports',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: {
      ...createEmptyPermissions(),
      viewHome: true,
      viewTenants: true,
      viewFinance: true,
      viewCollections: true,
      recordPayments: true,
      addDues: true,
      addExpenses: true,
      viewReports: true,
      viewProperties: true,
      viewSettings: false,
    },
  },
  {
    id: 'admin_receptionist',
    roleName: 'Receptionist',
    staffType: 'admin',
    description: 'Welcomes tenants and manages basic check-in details',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: {
      ...createEmptyPermissions(),
      viewHome: true,
      viewTenants: true,
      addTenants: true,
      editTenants: true,
      viewProperties: true,
    },
  },
  {
    id: 'admin_supervisor',
    roleName: 'Supervisor',
    staffType: 'admin',
    description: 'Supervises rooms, tenants, and daily property operations',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: {
      ...createEmptyPermissions(),
      viewHome: true,
      viewTenants: true,
      editTenants: true,
      viewProperties: true,
      manageRooms: true,
      addExpenses: true,
      viewStaff: true,
    },
  },
  {
    id: 'admin_property_admin',
    roleName: 'Property Administrator',
    staffType: 'admin',
    description: 'Broad operational control across assigned properties',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: {
      ...createFullPermissions(),
      changeStaffPermissions: false,
      manageSettings: false,
    },
  },
  {
    id: 'admin_custom',
    roleName: 'Custom Role',
    staffType: 'admin',
    description: 'Define a custom admin job title and permissions',
    isSystemRole: true,
    isCustomRole: true,
    defaultPermissions: {
      ...createEmptyPermissions(),
      viewHome: true,
      viewProperties: true,
      viewTenants: true,
    },
  },
];

/**
 * Extensible Service Staff role catalog.
 * Zero financial access by default for all service roles.
 */
export const SERVICE_ROLE_CONFIGS: readonly StaffRoleConfig[] = [
  {
    id: 'service_security_guard',
    roleName: 'Security Guard',
    staffType: 'service',
    description: 'Gate security and visitor monitoring',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
  {
    id: 'service_cleaner',
    roleName: 'Cleaner',
    staffType: 'service',
    description: 'Daily cleaning of rooms and common areas',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
  {
    id: 'service_cook',
    roleName: 'Cook',
    staffType: 'service',
    description: 'Meal preparation and kitchen upkeep',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
  {
    id: 'service_maintenance',
    roleName: 'Maintenance Staff',
    staffType: 'service',
    description: 'Repairs, electrical, plumbing, and upkeep',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
  {
    id: 'service_housekeeping',
    roleName: 'Housekeeping',
    staffType: 'service',
    description: 'Room readiness, laundry, and linen service',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
  {
    id: 'service_caretaker',
    roleName: 'Caretaker',
    staffType: 'service',
    description: 'On-site support and property care',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
  {
    id: 'service_other',
    roleName: 'Other Service Staff',
    staffType: 'service',
    description: 'General daily service support',
    isSystemRole: true,
    isCustomRole: false,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
  {
    id: 'service_custom',
    roleName: 'Custom Role',
    staffType: 'service',
    description: 'Define a custom service job title and permissions',
    isSystemRole: true,
    isCustomRole: true,
    defaultPermissions: { ...SERVICE_BASE_PERMISSIONS },
  },
];

export const SYSTEM_ROLE_CONFIGS: readonly StaffRoleConfig[] = [
  ...ADMIN_ROLE_CONFIGS,
  ...SERVICE_ROLE_CONFIGS,
];

export const ADMIN_ROLE_OPTIONS: readonly string[] = ADMIN_ROLE_CONFIGS.map(
  (r) => r.roleName
);
export const SERVICE_ROLE_OPTIONS: readonly string[] = SERVICE_ROLE_CONFIGS.map(
  (r) => r.roleName
);

export type StaffPermissionGroup = {
  id: 'home' | 'tenants' | 'finance' | 'property' | 'staff' | 'settings';
  title: string;
  items: readonly {
    key: StaffPermissionKey;
    title: string;
    subtitle: string;
  }[];
};

export const STAFF_PERMISSION_GROUPS: readonly StaffPermissionGroup[] = [
  {
    id: 'home',
    title: 'Home',
    items: [
      {
        key: 'viewHome',
        title: 'View Home Screen',
        subtitle: 'See assigned property overview and quick summary',
      },
    ],
  },
  {
    id: 'tenants',
    title: 'Tenants',
    items: [
      {
        key: 'viewTenants',
        title: 'View Tenants',
        subtitle: 'Browse tenant profiles and rentbooks',
      },
      {
        key: 'addTenants',
        title: 'Add Tenants',
        subtitle: 'Onboard new tenants into rooms',
      },
      {
        key: 'editTenants',
        title: 'Edit Tenants',
        subtitle: 'Update tenant profiles and room details',
      },
      {
        key: 'removeTenants',
        title: 'Remove Tenants',
        subtitle: 'Check out or remove tenants from rooms',
      },
    ],
  },
  {
    id: 'finance',
    title: 'Finance',
    items: [
      {
        key: 'viewFinance',
        title: 'View Finance',
        subtitle: 'Access the Finance tab and pending dues',
      },
      {
        key: 'viewCollections',
        title: 'View Collections',
        subtitle: 'Inspect recorded payment collections',
      },
      {
        key: 'recordPayments',
        title: 'Record Payments',
        subtitle: 'Collect rent and due payments from tenants',
      },
      {
        key: 'addDues',
        title: 'Add Dues',
        subtitle: 'Create manual dues for tenants',
      },
      {
        key: 'addExpenses',
        title: 'Add Expenses',
        subtitle: 'Log property expenses and bills',
      },
      {
        key: 'viewReports',
        title: 'View Financial Reports',
        subtitle: 'See financial totals and transaction history',
      },
    ],
  },
  {
    id: 'property',
    title: 'Property',
    items: [
      {
        key: 'viewProperties',
        title: 'View Properties',
        subtitle: 'View assigned property details and rooms',
      },
      {
        key: 'manageRooms',
        title: 'Manage Rooms',
        subtitle: 'Add or edit rooms and bed availability',
      },
      {
        key: 'editProperty',
        title: 'Edit Property Information',
        subtitle: 'Update property name, address, or settings',
      },
    ],
  },
  {
    id: 'staff',
    title: 'Staff',
    items: [
      {
        key: 'viewStaff',
        title: 'View Staff',
        subtitle: 'Browse staff members and details',
      },
      {
        key: 'inviteStaff',
        title: 'Invite Staff',
        subtitle: 'Create new staff invitations',
      },
      {
        key: 'manageStaff',
        title: 'Manage Staff',
        subtitle: 'Edit or remove staff records',
      },
      {
        key: 'changeStaffPermissions',
        title: 'Change Staff Permissions',
        subtitle: 'Adjust access rules for other staff',
      },
    ],
  },
  {
    id: 'settings',
    title: 'Settings',
    items: [
      {
        key: 'viewSettings',
        title: 'View Settings',
        subtitle: 'Open app and business settings',
      },
      {
        key: 'manageSettings',
        title: 'Manage Settings',
        subtitle: 'Modify business and payment settings',
      },
    ],
  },
];

export const ALL_PERMISSION_KEYS: readonly StaffPermissionKey[] =
  STAFF_PERMISSION_GROUPS.flatMap((group) => group.items.map((item) => item.key));

export function getRoleConfigsForType(
  staffType: StaffType,
  customRoles: readonly StaffRoleConfig[] = []
): StaffRoleConfig[] {
  const base =
    staffType === 'admin' ? ADMIN_ROLE_CONFIGS : SERVICE_ROLE_CONFIGS;
  const extras = customRoles.filter((role) => role.staffType === staffType);
  const customPlaceholder = base.find((r) => r.isCustomRole);
  const systemWithoutPlaceholder = base.filter((r) => !r.isCustomRole);
  return [
    ...systemWithoutPlaceholder,
    ...extras,
    ...(customPlaceholder ? [customPlaceholder] : []),
  ];
}

export function getRoleConfigById(
  roleId?: string | null,
  customRoles: readonly StaffRoleConfig[] = []
): StaffRoleConfig | null {
  if (!roleId) return null;
  return (
    SYSTEM_ROLE_CONFIGS.find((role) => role.id === roleId) ??
    customRoles.find((role) => role.id === roleId) ??
    null
  );
}

export function getRoleConfigByName(
  roleName: string,
  staffType: StaffType,
  customRoles: readonly StaffRoleConfig[] = []
): StaffRoleConfig | null {
  const target = roleName.trim().toLowerCase();
  if (!target) return null;
  const options = getRoleConfigsForType(staffType, customRoles);
  return (
    options.find((r) => r.roleName.toLowerCase() === target) ??
    (target === 'other' ? options.find((r) => r.isCustomRole) ?? null : null)
  );
}

export function getRoleOptionsForType(
  staffType: StaffType,
  customRoles: readonly StaffRoleConfig[] = []
): readonly string[] {
  return getRoleConfigsForType(staffType, customRoles).map((r) => r.roleName);
}

export function getDefaultPermissionsForRole(
  roleIdOrName: string,
  staffType: StaffType,
  customRoles: readonly StaffRoleConfig[] = []
): StaffPermissions {
  const matched =
    getRoleConfigById(roleIdOrName, customRoles) ??
    getRoleConfigByName(roleIdOrName, staffType, customRoles);
  if (matched) {
    return { ...matched.defaultPermissions };
  }
  return getDefaultPermissionsForType(staffType);
}

export function getDefaultPermissionsForType(staffType: StaffType): StaffPermissions {
  if (staffType === 'admin') {
    const manager = ADMIN_ROLE_CONFIGS[0];
    return { ...manager.defaultPermissions };
  }
  return { ...SERVICE_BASE_PERMISSIONS };
}

export function normalizePermissions(
  raw: Partial<StaffPermissions> | undefined,
  fallbackType: StaffType
): StaffPermissions {
  const base = getDefaultPermissionsForType(fallbackType);
  if (!raw) return base;

  const hasNewSchema = typeof raw.viewHome === 'boolean';
  if (hasNewSchema) {
    const result = createEmptyPermissions();
    for (const key of ALL_PERMISSION_KEYS) {
      result[key] = raw[key] === true;
    }
    return result;
  }

  // Upgrade legacy 6-key saved permission objects seamlessly
  return {
    ...createEmptyPermissions(),
    viewHome: true,
    viewProperties: true,
    viewTenants: raw.canManageTenants === true || base.viewTenants,
    addTenants: raw.canManageTenants === true,
    editTenants: raw.canManageTenants === true,
    removeTenants: raw.canManageTenants === true,
    viewFinance:
      raw.canCollectPayments === true ||
      raw.canAddExpenses === true ||
      raw.canAddDues === true ||
      raw.canViewReports === true,
    viewCollections: raw.canCollectPayments === true || raw.canViewReports === true,
    recordPayments: raw.canCollectPayments === true,
    addDues: raw.canAddDues === true,
    addExpenses: raw.canAddExpenses === true,
    viewReports: raw.canViewReports === true,
    manageRooms: raw.canManageRooms === true,
    editProperty: false,
    viewStaff: base.viewStaff,
    inviteStaff: false,
    manageStaff: false,
    changeStaffPermissions: false,
    viewSettings: base.viewSettings,
    manageSettings: false,
  };
}

export function countEnabledPermissions(permissions: StaffPermissions): number {
  return ALL_PERMISSION_KEYS.reduce(
    (count, key) => count + (permissions[key] === true ? 1 : 0),
    0
  );
}

export function normalizeEmail(raw?: string | null): string {
  return (raw ?? '').trim().toLowerCase();
}

export function isValidEmail(raw: string): boolean {
  const normalized = normalizeEmail(raw);
  if (!normalized) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized);
}

export function sanitizePhoneDigits10(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  return digits.slice(0, 10);
}

export function formatStaffDisplayPhone(raw?: string): string {
  if (!raw || !raw.trim()) return 'Not added';
  const digits = sanitizePhoneDigits10(raw);
  if (digits.length === 10) {
    return `+91 ${digits}`;
  }
  return raw.trim();
}

export function hasValidPhone(raw?: string): boolean {
  if (!raw || !raw.trim()) return false;
  return raw.replace(/[^0-9]/g, '').length >= 10;
}

export function sanitizeSalaryInput(raw: string): string {
  return raw.replace(/[^0-9]/g, '').slice(0, 8);
}

export function normalizeStaffType(
  member: Pick<MockStaffMember, 'staffType' | 'role'>
): StaffType {
  if (member.staffType === 'admin' || member.staffType === 'service') {
    return member.staffType;
  }
  const roleLower = (member.role ?? '').trim().toLowerCase();
  if (
    ADMIN_ROLE_OPTIONS.some(
      (opt) => opt !== 'Custom Role' && opt.toLowerCase() === roleLower
    )
  ) {
    return 'admin';
  }
  return 'service';
}

export function normalizeStaffStatus(
  member: Pick<MockStaffMember, 'status'>
): StaffStatus {
  const allowed: StaffStatus[] = [
    'active',
    'inactive',
    'pending_invitation',
    'declined',
    'expired',
    'revoked',
    'removed',
  ];
  if (member.status && allowed.includes(member.status)) {
    return member.status;
  }
  return 'active';
}

export function getStaffStatusDisplay(status: StaffStatus): {
  label: string;
  bg: string;
  text: string;
} {
  switch (status) {
    case 'active':
      return { label: 'Active', bg: '#ECFDF5', text: '#15803D' };
    case 'pending_invitation':
      return { label: 'Pending', bg: '#FEF3C7', text: '#B45309' };
    case 'declined':
      return { label: 'Declined', bg: '#FEE2E2', text: '#B91C1C' };
    case 'expired':
      return { label: 'Expired', bg: '#F1F5F9', text: '#475569' };
    case 'revoked':
      return { label: 'Revoked', bg: '#FEE2E2', text: '#991B1B' };
    case 'removed':
      return { label: 'Removed', bg: '#F1F5F9', text: '#64748B' };
    case 'inactive':
    default:
      return { label: 'Inactive', bg: '#F1F5F9', text: '#64748B' };
  }
}

export function getInvitationStatusDisplay(status: InvitationStatus): {
  label: string;
  bg: string;
  text: string;
} {
  switch (status) {
    case 'pending':
      return { label: 'Pending', bg: '#FEF3C7', text: '#B45309' };
    case 'accepted':
      return { label: 'Accepted', bg: '#ECFDF5', text: '#15803D' };
    case 'declined':
      return { label: 'Declined', bg: '#FEE2E2', text: '#B91C1C' };
    case 'expired':
      return { label: 'Expired', bg: '#F1F5F9', text: '#475569' };
    case 'revoked':
    default:
      return { label: 'Revoked', bg: '#FEE2E2', text: '#991B1B' };
  }
}

export function getEffectiveInvitationStatus(
  invitation: Pick<StaffInvitation, 'invitationStatus' | 'expiresAt'>,
  nowMs: number = Date.now()
): InvitationStatus {
  if (invitation.invitationStatus === 'pending') {
    const expiresMs = Date.parse(invitation.expiresAt);
    if (Number.isFinite(expiresMs) && expiresMs <= nowMs) {
      return 'expired';
    }
  }
  return invitation.invitationStatus;
}

export function getStaffRoleLabel(
  member: Pick<MockStaffMember, 'role' | 'customRole'>
): string {
  if (
    (member.role === 'Custom Role' || member.role === 'Other') &&
    member.customRole?.trim()
  ) {
    return member.customRole.trim();
  }
  return member.role?.trim() || 'Staff';
}

export function getStaffPermissions(member: MockStaffMember): StaffPermissions {
  return normalizePermissions(member.permissions, normalizeStaffType(member));
}

export function getStaffAssignedPropertyIds(
  member: Pick<
    MockStaffMember,
    'propertyId' | 'assignedPropertyIds' | 'allPropertiesAccess'
  >,
  availablePropertyIds: readonly string[]
): string[] {
  if (member.allPropertiesAccess) {
    return [...availablePropertyIds];
  }
  const validSet = new Set(availablePropertyIds);
  if (Array.isArray(member.assignedPropertyIds)) {
    return Array.from(
      new Set(member.assignedPropertyIds.filter((id) => validSet.has(id)))
    );
  }
  if (member.propertyId && validSet.has(member.propertyId)) {
    return [member.propertyId];
  }
  return [];
}

export function staffMatchesPropertyScope(
  member: Pick<
    MockStaffMember,
    'propertyId' | 'assignedPropertyIds' | 'allPropertiesAccess'
  >,
  propertyScope: string,
  availablePropertyIds?: readonly string[]
): boolean {
  const scope = (propertyScope ?? '').trim();
  if (!scope || scope === ALL_PROPERTIES_ID) {
    return true;
  }
  if (member.allPropertiesAccess) {
    return true;
  }
  if (Array.isArray(member.assignedPropertyIds)) {
    return member.assignedPropertyIds.includes(scope);
  }
  if (availablePropertyIds && !availablePropertyIds.includes(member.propertyId)) {
    return false;
  }
  return member.propertyId === scope;
}

export function formatStaffWorksInLabel(
  member: Pick<
    MockStaffMember,
    'propertyId' | 'assignedPropertyIds' | 'allPropertiesAccess'
  >,
  properties: readonly MockProperty[]
): string {
  if (member.allPropertiesAccess) {
    return 'All Properties';
  }
  const propertyIds = properties.map((p) => p.id);
  const assignedIds = getStaffAssignedPropertyIds(member, propertyIds);

  if (properties.length > 0 && assignedIds.length === properties.length) {
    return 'All Properties';
  }
  if (assignedIds.length === 0) {
    return 'No Property Assigned';
  }
  if (assignedIds.length === 1) {
    const match = properties.find((p) => p.id === assignedIds[0]);
    return match?.name ?? '1 Property';
  }
  return `${assignedIds.length} Properties`;
}

export function formatPropertyNamesList(
  propertyIds: readonly string[],
  allPropertiesAccess: boolean,
  properties: readonly MockProperty[]
): string {
  if (allPropertiesAccess) return 'All Properties';
  if (propertyIds.length === 0) return 'None';
  const names = propertyIds
    .map((id) => properties.find((p) => p.id === id)?.name)
    .filter((name): name is string => Boolean(name));
  if (names.length === 0) return `${propertyIds.length} Properties`;
  return names.join(', ');
}

export function computePropertyAccessDiff(
  initialIds: readonly string[],
  draftIds: readonly string[]
): { toAdd: number; toRemove: number; hasChanges: boolean } {
  const initialSet = new Set(initialIds);
  const draftSet = new Set(draftIds);
  let toAdd = 0;
  let toRemove = 0;

  for (const id of draftSet) {
    if (!initialSet.has(id)) toAdd += 1;
  }
  for (const id of initialSet) {
    if (!draftSet.has(id)) toRemove += 1;
  }

  return {
    toAdd,
    toRemove,
    hasChanges: toAdd > 0 || toRemove > 0,
  };
}

export function formatAccessDiffCaption(toAdd: number, toRemove: number): string {
  const parts: string[] = [];
  if (toAdd > 0) parts.push(`${toAdd} to add`);
  if (toRemove > 0) parts.push(`${toRemove} to remove`);
  return parts.join(' · ');
}

/**
 * Evaluates whether the active session can perform an action.
 * Owners always retain full access; simulated/local staff sessions strictly
 * obey their active StaffMembership permissions and status.
 */
export function evaluateStaffPermission(
  membership: StaffMembership | null,
  permissionKey: StaffPermissionKey
): boolean {
  if (!membership) return true; // Owner session
  if (membership.status !== 'active') return false;
  const normalized = normalizePermissions(membership.permissions, membership.staffType);
  return normalized[permissionKey] === true;
}

export function evaluateStaffPropertyAccess(
  membership: StaffMembership | null,
  propertyId: string
): boolean {
  if (!membership) return true; // Owner session
  if (membership.status !== 'active') return false;
  if (membership.allPropertiesAccess) return true;
  if (propertyId === ALL_PROPERTIES_ID) return membership.propertyIds.length > 0;
  return membership.propertyIds.includes(propertyId);
}

function getFinancialRecordPaise(record: MockFinancialRecord): number {
  if (
    typeof record.amountPaise === 'number' &&
    Number.isFinite(record.amountPaise) &&
    Number.isSafeInteger(record.amountPaise)
  ) {
    return record.amountPaise;
  }
  return Math.round(record.amount * 100);
}

export function computeStaffMoneyHandled(
  member: Pick<MockStaffMember, 'id' | 'name'>,
  financialRecords: readonly MockFinancialRecord[]
): {
  collectedRupees: number;
  spentRupees: number;
  transactions: MockFinancialRecord[];
} {
  const targetId = member.id.trim().toLowerCase();
  const targetName = member.name.trim().toLowerCase();

  const transactions = financialRecords.filter((record) => {
    if (record.type !== 'collection' && record.type !== 'expense') {
      return false;
    }
    const recordedBy = (record.recordedBy ?? '').trim().toLowerCase();
    if (!recordedBy) return false;
    return recordedBy === targetId || (Boolean(targetName) && recordedBy === targetName);
  });

  let collectedPaise = 0;
  let spentPaise = 0;

  for (const tx of transactions) {
    if (tx.type === 'collection') {
      collectedPaise += getFinancialRecordPaise(tx);
    } else if (tx.type === 'expense') {
      spentPaise += getFinancialRecordPaise(tx);
    }
  }

  return {
    collectedRupees: collectedPaise / 100,
    spentRupees: spentPaise / 100,
    transactions,
  };
}

export type StaffFormErrors = {
  name?: string;
  email?: string;
  phone?: string;
  whatsappNumber?: string;
  monthlySalary?: string;
  role?: string;
  customRole?: string;
  propertyAccess?: string;
};

export function validateStaffInvitationForm(input: {
  isEditMode: boolean;
  isLegacyNoEmail?: boolean;
  name: string;
  email: string;
  phone: string;
  whatsappSameAsPhone: boolean;
  whatsappNumber: string;
  monthlySalaryText: string;
  role: string;
  customRole: string;
  allPropertiesAccess: boolean;
  propertyIds: readonly string[];
  availablePropertyCount: number;
}): StaffFormErrors {
  const errors: StaffFormErrors = {};

  if (!input.name.trim()) {
    errors.name = 'Enter the staff member’s full name.';
  }

  const requireEmail = !input.isEditMode || !input.isLegacyNoEmail || input.email.trim().length > 0;
  if (requireEmail) {
    if (!input.email.trim()) {
      errors.email = 'Enter a Google email address for this invitation.';
    } else if (!isValidEmail(input.email)) {
      errors.email = 'Enter a valid email address (e.g. ramesh@gmail.com).';
    }
  }

  // Phone is optional contact information only
  if (input.phone.trim()) {
    const phoneDigits = sanitizePhoneDigits10(input.phone);
    if (phoneDigits.length !== 10) {
      errors.phone = 'Enter a valid 10-digit mobile number or leave blank.';
    }
  }

  // WhatsApp is optional
  if (!input.whatsappSameAsPhone && input.whatsappNumber.trim()) {
    const waDigits = sanitizePhoneDigits10(input.whatsappNumber);
    if (waDigits.length !== 10) {
      errors.whatsappNumber = 'Enter a valid 10-digit WhatsApp number or leave blank.';
    }
  }

  const salaryValue = Number(input.monthlySalaryText.replace(/,/g, '').trim());
  if (
    !input.monthlySalaryText.trim() ||
    !Number.isFinite(salaryValue) ||
    salaryValue < 0
  ) {
    errors.monthlySalary = 'Enter a valid monthly salary.';
  }

  if (!input.role.trim()) {
    errors.role = 'Select a role.';
  } else if (
    (input.role === 'Custom Role' || input.role === 'Other') &&
    !input.customRole.trim()
  ) {
    errors.customRole = 'Enter the custom role name.';
  }

  if (
    !input.isEditMode &&
    input.availablePropertyCount > 0 &&
    !input.allPropertiesAccess &&
    input.propertyIds.length === 0
  ) {
    errors.propertyAccess = 'Select at least one property for this staff member.';
  }

  return errors;
}
