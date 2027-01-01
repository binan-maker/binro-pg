import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { DEMO_MODE_ENABLED } from '@/constants/app-mode';
import { useOptionalAuth } from '@/context/auth-context';
import {
  MOCK_FINANCIAL_RECORDS,
  MOCK_PROPERTIES,
  MOCK_ROOMS,
  MOCK_STAFF,
  MOCK_TENANTS,
} from '@/data/mock-home-data';
import {
  MOCK_ACTIVE_TENANT_STATUSES,
  MOCK_MOVED_OUT_TENANTS,
} from '@/data/mock-tenants-data';
import {
  allocateBedWithBookingHolds,
  createBookingRecord,
  evaluateBookingAcceptance,
  evaluateBookingCancellation,
  linkBookingToMovedInTenant,
  normalizeWorkspaceBookings,
  prepareBookingDirectMoveIn,
  updateBookingRecord,
  validateBookingMoveInTarget,
} from '@/lib/bookings';
import {
  backfillAndReconcileWorkspaceDues,
  buildMissingSecurityDepositDueForTenant,
  createInitialObligationsForNewTenant,
  rupeesToPaiseExact,
} from '@/lib/financial-ledger';
import {
  checkFinancialRecordOwnerAccess,
  findTenantAcrossActiveAndMovedOut,
  planCollectionDeletion,
  planDepositAdjustmentForDues,
  planDepositRefund,
  planTenantDeletion,
  validateSecurityDepositCollectionEdit,
} from '@/lib/financial-integrity';
import {
  DEMO_SCOPE_KEY,
  createWorkspaceWriteGuard,
  isOwnerScopeKey,
  loadOwnerWorkspace,
  loadWorkspaceSnapshot,
  resolveWorkspaceScopeKey,
  saveWorkspaceSnapshot,
  type LegacyMigrationStatus,
  type PersistedWorkspaceSnapshot,
  type WorkspaceScopeToken,
  type WorkspaceWriteGuard,
} from '@/lib/local-workspace-storage';
import { validatePropertyForm } from '@/lib/property-form';
import {
  evaluateCustomFloorAssignment,
  formatTenantBlockingDeleteMessage,
  validateCustomAmenityInput,
  validateRoomForm,
} from '@/lib/room-form';
import {
  TENANT_PROFESSION_OPTIONS,
  formatTenantPhone,
  resolveActiveTenantsForRoomId,
  syncRoomOccupancies,
  validateTenantForm,
  type TenantFormErrors,
  type TenantFormField,
  type TenantFormStep,
} from '@/lib/tenant-form';
import { deleteTenantAvatar } from '@/lib/tenant-image-storage';
import {
  applyTenancyCheckout,
  applyTenancyTransfer,
  createMoveInTenancyEntry,
  generateTenantId,
  normalizeOptionalEmail,
  normalizeOwnerId,
  normalizeWorkspaceTenantFoundation,
  validateTenantPropertyRoomRelationship,
  type TenantFoundationIssue,
} from '@/lib/tenant-foundation';
import {
  INVITATION_TTL_DAYS,
  evaluateStaffPermission,
  getDefaultPermissionsForRole,
  normalizeEmail,
  sanitizePhoneDigits10,
} from '@/lib/staff';
import {
  DEMO_OWNER_ID,
  buildInvitationAndStaffRecords,
  evaluateInvitationAcceptance,
  evaluateInvitationDecline,
  type StaffActionResult,
} from '@/lib/staff-service';
import {
  ALL_PROPERTIES_ID,
  DEPOSIT_PAYMENT_MODE_OPTIONS,
  type AddMockDueInput,
  type AddPropertyInput,
  type AddRoomInput,
  type AddStaffInput,
  type AddTenantInput,
  type CreateStaffInvitationInput,
  type FinanceSection,
  type FinanceTab,
  type MockFinancialRecord,
  type MockProperty,
  type MockRoom,
  type MockStaffMember,
  type MockTenant,
  type StaffInvitation,
  type StaffMembership,
  type StaffPermissionKey,
  type StaffPermissions,
  type StaffRoleConfig,
  type StaffType,
  type UpdateStaffInput,
} from '@/types/home';
import type {
  AddBookingInput,
  BookingActionResult,
  BookingRecord,
} from '@/types/bookings';
import type {
  ActiveTenantStatusAssignment,
  AdjustDepositForDuesInput,
  MovedOutTenantRecord,
  RecordDepositRefundInput,
  RecordDuePaymentInput,
  TenancyHistoryEntry,
  UpdateCollectionInput,
  UpdateMockDueInput,
  UpdateTenantProfileInput,
} from '@/types/tenants';
import { determineDuePeriod, getTodayDateString, isValidDateString } from '@/utils/finance';
import { getActiveTenantsForRoom } from '@/utils/rooms';
import {
  formatDatePeriodRange,
  formatReceiptNumber,
  getRecordAmountPaise,
  paiseToRupees,
} from '@/utils/tenant-details';

const EMPTY_PROPERTIES: readonly MockProperty[] = [];
const EMPTY_ROOMS: readonly MockRoom[] = [];
const EMPTY_TENANTS: readonly MockTenant[] = [];
const EMPTY_STAFF: readonly MockStaffMember[] = [];
const EMPTY_STAFF_INVITATIONS: readonly StaffInvitation[] = [];
const EMPTY_STAFF_MEMBERSHIPS: readonly StaffMembership[] = [];
const EMPTY_CUSTOM_STAFF_ROLES: readonly StaffRoleConfig[] = [];
const EMPTY_FINANCIAL_RECORDS: readonly MockFinancialRecord[] = [];
const EMPTY_ACTIVE_TENANT_STATUSES: readonly ActiveTenantStatusAssignment[] = [];
const EMPTY_MOVED_OUT_TENANTS: readonly MovedOutTenantRecord[] = [];
const EMPTY_BOOKINGS: readonly BookingRecord[] = [];

const EMPTY_CUSTOM_AMENITIES: readonly string[] = [];

const MOCK_TENANT_IDS = new Set(MOCK_TENANTS.map((tenant) => tenant.id));

type CustomConfigResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

export type DeleteRoomResult =
  | { ok: true; deletedRoomId: string }
  | {
      ok: false;
      reason: 'not_found' | 'has_tenants';
      message: string;
      activeTenantCount?: number;
    };

export type AddTenantResult =
  | { ok: true; tenant: MockTenant; createdDueRecords: MockFinancialRecord[] }
  | {
      ok: false;
      message: string;
      errors?: TenantFormErrors;
      firstInvalidStep?: TenantFormStep;
      firstInvalidField?: TenantFormField;
    };

export type MoveTenantResult =
  | { ok: true; tenant: MockTenant }
  | { ok: false; message: string };

export type TenantActionResult =
  | { ok: true; tenant: MockTenant }
  | { ok: false; message: string };

export type DueActionResult =
  | { ok: true; record: MockFinancialRecord }
  | { ok: false; message: string };

export type DepositLedgerResult =
  | {
      ok: true;
      createdRecords: MockFinancialRecord[];
      remainingHeld: number;
      refundId?: string;
    }
  | { ok: false; message: string };

type PropertyContextValue = {
  isDemoMode: boolean;
  workspaceScopeKey: string | null;
  isWorkspaceReady: boolean;
  legacyMigrationStatus: LegacyMigrationStatus;
  legacyMigrationIssues: readonly string[];
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  staff: readonly MockStaffMember[];
  staffInvitations: readonly StaffInvitation[];
  staffMemberships: readonly StaffMembership[];
  customStaffRoles: readonly StaffRoleConfig[];
  activeStaffMembership: StaffMembership | null;
  activeStaffMember: MockStaffMember | null;
  hasStaffPermission: (permissionKey: StaffPermissionKey) => boolean;
  startStaffSimulation: (membershipId: string) => boolean;
  exitStaffSimulation: () => void;
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  tenancyHistory: readonly TenancyHistoryEntry[];
  bookings: readonly BookingRecord[];
  tenantFoundationIssues: readonly TenantFoundationIssue[];
  selectedPropertyId: string;
  selectedProperty: MockProperty | null;
  selectedPropertyLabel: string;
  selectProperty: (propertyId: string) => void;
  addProperty: (input: AddPropertyInput) => MockProperty;
  getRoomById: (roomId: string) => MockRoom | null;
  addRoom: (input: AddRoomInput) => MockRoom;
  updateRoom: (roomId: string, input: AddRoomInput) => MockRoom;
  deleteRoom: (roomId: string) => DeleteRoomResult;
  addTenant: (input: AddTenantInput, options?: { bookingId?: string }) => AddTenantResult;
  addBooking: (input: AddBookingInput) => BookingActionResult;
  updateBooking: (bookingId: string, input: AddBookingInput) => BookingActionResult;
  acceptBooking: (bookingId: string, options?: { actorName?: string }) => BookingActionResult;
  acceptAndMoveInBooking: (
    bookingId: string,
    options?: { actorName?: string }
  ) =>
    | { ok: true; booking: BookingRecord; tenant: MockTenant }
    | { ok: false; message: string };
  cancelBooking: (
    bookingId: string,
    options?: { reason?: string; actorName?: string }
  ) => BookingActionResult;
  updateTenant: (tenantId: string, patch: UpdateTenantProfileInput) => TenantActionResult;
  deleteTenant: (tenantId: string) => { ok: true } | { ok: false; message: string };
  checkOutTenant: (tenantId: string) => { ok: true } | { ok: false; message: string };
  moveTenantToRoom: (
    tenantId: string,
    targetRoomId: string,
    targetPropertyId?: string
  ) => MoveTenantResult;
  createStaffInvitation: (
    input: CreateStaffInvitationInput
  ) => StaffActionResult<{ invitation: StaffInvitation; staffMember: MockStaffMember }>;
  resendStaffInvitation: (invitationId: string) => StaffActionResult<StaffInvitation>;
  revokeStaffInvitation: (invitationId: string) => StaffActionResult<StaffInvitation>;
  acceptStaffInvitation: (params: {
    invitationId: string;
    authenticatedEmail: string;
    authenticatedUserId?: string;
  }) => StaffActionResult<{
    invitation: StaffInvitation;
    membership: StaffMembership;
    staffMember: MockStaffMember;
  }>;
  declineStaffInvitation: (params: {
    invitationId: string;
    authenticatedEmail: string;
  }) => StaffActionResult<{ invitation: StaffInvitation; staffMember: MockStaffMember }>;
  addCustomStaffRole: (input: {
    roleName: string;
    staffType: StaffType;
    description?: string;
    defaultPermissions: StaffPermissions;
  }) => StaffRoleConfig;
  addStaff: (input: AddStaffInput) => MockStaffMember;
  updateStaff: (staffId: string, patch: UpdateStaffInput) => MockStaffMember | null;
  updateStaffPropertyAccess: (
    staffId: string,
    access: { allPropertiesAccess: boolean; assignedPropertyIds: readonly string[] }
  ) => MockStaffMember | null;
  updateStaffPermissions: (
    staffId: string,
    permissions: StaffPermissions
  ) => MockStaffMember | null;
  removeStaff: (staffId: string) => { ok: true } | { ok: false; message: string };
  getCustomFloorForProperty: (propertyId: string) => string | null;
  setCustomFloorForProperty: (propertyId: string, rawFloor: string) => CustomConfigResult;
  getCustomAmenitiesForProperty: (propertyId: string) => readonly string[];
  addCustomAmenityForProperty: (propertyId: string, rawName: string) => CustomConfigResult;
  isAddPropertyModalOpen: boolean;
  openAddPropertyModal: () => void;
  closeAddPropertyModal: () => void;
  financeSection: FinanceSection;
  setFinanceSection: (section: FinanceSection) => void;
  activeFinanceTab: FinanceTab;
  setActiveFinanceTab: (tab: FinanceTab) => void;
  financialRecords: readonly MockFinancialRecord[];
  addMockDue: (input: AddMockDueInput) => MockFinancialRecord;
  recordPaymentForDue: (input: RecordDuePaymentInput) => DueActionResult;
  markDueAsPaid: (dueId: string) => DueActionResult;
  updateMockDue: (dueId: string, patch: UpdateMockDueInput) => DueActionResult;
  deleteMockDue: (dueId: string) => { ok: true } | { ok: false; message: string };
  updateCollection: (collectionId: string, patch: UpdateCollectionInput) => DueActionResult;
  deleteCollection: (collectionId: string) => { ok: true } | { ok: false; message: string };
  adjustDepositForDues: (input: AdjustDepositForDuesInput) => DepositLedgerResult;
  recordDepositRefund: (input: RecordDepositRefundInput) => DepositLedgerResult;
  ensureSecurityDepositDue: (tenantId: string) => MockFinancialRecord | null;
  reconcileRecurringDues: () => MockFinancialRecord[];
};

const PropertyContext = createContext<PropertyContextValue | null>(null);

export function PropertyProvider({
  children,
  demoMode = DEMO_MODE_ENABLED,
  initialProperties,
  initialRooms,
  initialTenants,
  initialFinancialRecords,
  authenticatedOwnerId,
}: {
  children: ReactNode;
  demoMode?: boolean;
  initialProperties?: readonly MockProperty[];
  initialRooms?: readonly MockRoom[];
  initialTenants?: readonly MockTenant[];
  initialFinancialRecords?: readonly MockFinancialRecord[];
  authenticatedOwnerId?: string | null;
}) {
  const optionalAuth = useOptionalAuth();
  const hasExplicitOwnerProp = authenticatedOwnerId !== undefined;
  const isAuthInitialized = hasExplicitOwnerProp
    ? true
    : optionalAuth
      ? optionalAuth.isInitialized
      : true;
  const rawOwnerId = hasExplicitOwnerProp
    ? authenticatedOwnerId
    : isAuthInitialized
      ? (optionalAuth?.user?.id ?? null)
      : null;
  const resolvedOwnerId = normalizeOwnerId(rawOwnerId) ?? null;

  const hasCustomInitialData =
    initialProperties !== undefined ||
    initialRooms !== undefined ||
    initialTenants !== undefined ||
    initialFinancialRecords !== undefined;

  const workspaceScopeKey = hasCustomInitialData
    ? null
    : resolveWorkspaceScopeKey({
        demoMode,
        authenticatedUserId: resolvedOwnerId,
        isAuthInitialized,
      });

  const boundOwnerId = isOwnerScopeKey(workspaceScopeKey) ? resolvedOwnerId : null;
  const providerKey = hasCustomInitialData
    ? 'custom'
    : (workspaceScopeKey ?? 'signed-out');

  const writeGuardRef = useRef<WorkspaceWriteGuard | null>(null);
  if (writeGuardRef.current === null) {
    writeGuardRef.current = createWorkspaceWriteGuard();
  }

  return (
    <PropertyProviderInner
      key={providerKey}
      demoMode={demoMode}
      workspaceScopeKey={workspaceScopeKey}
      boundOwnerId={boundOwnerId}
      isWorkspaceReady={hasCustomInitialData || demoMode || workspaceScopeKey !== null}
      writeGuard={writeGuardRef.current}
      initialProperties={initialProperties}
      initialRooms={initialRooms}
      initialTenants={initialTenants}
      initialFinancialRecords={initialFinancialRecords}
    >
      {children}
    </PropertyProviderInner>
  );
}

function PropertyProviderInner({
  children,
  demoMode,
  workspaceScopeKey,
  boundOwnerId,
  isWorkspaceReady,
  writeGuard,
  initialProperties,
  initialRooms,
  initialTenants,
  initialFinancialRecords,
}: {
  children: ReactNode;
  demoMode: boolean;
  workspaceScopeKey: string | null;
  boundOwnerId: string | null;
  isWorkspaceReady: boolean;
  writeGuard: WorkspaceWriteGuard;
  initialProperties?: readonly MockProperty[];
  initialRooms?: readonly MockRoom[];
  initialTenants?: readonly MockTenant[];
  initialFinancialRecords?: readonly MockFinancialRecord[];
}) {
  const currentOwnerId = boundOwnerId ?? undefined;
  const currentOwnerIdRef = useRef<string | undefined>(currentOwnerId);
  useEffect(() => {
    currentOwnerIdRef.current = currentOwnerId;
  }, [currentOwnerId]);

  const effectiveInitialProperties =
    initialProperties ?? (demoMode ? MOCK_PROPERTIES : EMPTY_PROPERTIES);
  const effectiveInitialRooms =
    initialRooms ?? (demoMode ? MOCK_ROOMS : EMPTY_ROOMS);
  const effectiveInitialTenants =
    initialTenants ?? (demoMode ? MOCK_TENANTS : EMPTY_TENANTS);
  const effectiveInitialFinancialRecords =
    initialFinancialRecords ?? (demoMode ? MOCK_FINANCIAL_RECORDS : EMPTY_FINANCIAL_RECORDS);
  const effectiveInitialStaff = demoMode ? MOCK_STAFF : EMPTY_STAFF;
  const effectiveInitialActiveStatuses = demoMode
    ? MOCK_ACTIVE_TENANT_STATUSES
    : EMPTY_ACTIVE_TENANT_STATUSES;
  const effectiveInitialMovedOut = demoMode ? MOCK_MOVED_OUT_TENANTS : EMPTY_MOVED_OUT_TENANTS;

  const propertyIdCounterRef = useRef(0);
  const roomIdCounterRef = useRef(0);
  const staffIdCounterRef = useRef(0);
  const dueIdCounterRef = useRef(0);

  const shouldPersistLocally =
    workspaceScopeKey !== null &&
    initialProperties === undefined &&
    initialRooms === undefined &&
    initialTenants === undefined &&
    initialFinancialRecords === undefined;

  const initialLoadRef = useRef<{
    snapshot: PersistedWorkspaceSnapshot | null;
    migrationStatus: LegacyMigrationStatus;
    migrationIssues: string[];
  } | null>(null);
  if (initialLoadRef.current === null) {
    if (!shouldPersistLocally || !workspaceScopeKey) {
      initialLoadRef.current = {
        snapshot: null,
        migrationStatus: 'not_applicable',
        migrationIssues: [],
      };
    } else if (isOwnerScopeKey(workspaceScopeKey) && boundOwnerId) {
      const result = loadOwnerWorkspace(boundOwnerId);
      initialLoadRef.current = {
        snapshot: result.snapshot,
        migrationStatus: result.migrationStatus,
        migrationIssues: result.migrationIssues,
      };
    } else {
      initialLoadRef.current = {
        snapshot: loadWorkspaceSnapshot(DEMO_SCOPE_KEY),
        migrationStatus: 'not_applicable',
        migrationIssues: [],
      };
    }
  }
  const initialSnapshot = initialLoadRef.current.snapshot;
  const legacyMigrationStatus = initialLoadRef.current.migrationStatus;
  const legacyMigrationIssues = initialLoadRef.current.migrationIssues;

  const initialFoundationRef = useRef<ReturnType<typeof normalizeWorkspaceTenantFoundation> | null>(
    null
  );
  if (initialFoundationRef.current === null) {
    initialFoundationRef.current = normalizeWorkspaceTenantFoundation({
      properties: initialSnapshot?.properties ?? effectiveInitialProperties,
      rooms: initialSnapshot?.rooms ?? effectiveInitialRooms,
      tenants: initialSnapshot?.tenants ?? effectiveInitialTenants,
      movedOutTenants: initialSnapshot?.movedOutTenants ?? effectiveInitialMovedOut,
      activeTenantStatuses: initialSnapshot?.activeTenantStatuses ?? effectiveInitialActiveStatuses,
      financialRecords: initialSnapshot?.financialRecords ?? effectiveInitialFinancialRecords,
      tenancyHistory: initialSnapshot?.tenancyHistory,
      authenticatedOwnerId: currentOwnerId,
      // Do not silently backfill missing ownerId onto existing unowned records on load.
      allowMissingOwnerBackfill: false,
    });
  }
  const initialFoundation = initialFoundationRef.current;

  const [properties, setProperties] = useState<readonly MockProperty[]>(
    initialSnapshot?.properties ?? effectiveInitialProperties
  );
  const [rooms, setRooms] = useState<readonly MockRoom[]>(
    initialSnapshot?.rooms ?? effectiveInitialRooms
  );
  const [tenants, setTenants] = useState<readonly MockTenant[]>(initialFoundation.tenants);
  const [staff, setStaff] = useState<readonly MockStaffMember[]>(() => {
    const raw = initialSnapshot?.staff ?? effectiveInitialStaff;
    // Preserve legacy phone-only staff records and flag them cleanly for email setup
    return raw.map((member) => {
      const hasEmail = Boolean(member.email && member.email.trim());
      if (!hasEmail && member.requiresEmailSetup === undefined) {
        return { ...member, requiresEmailSetup: true };
      }
      return member;
    });
  });
  const [staffInvitations, setStaffInvitations] = useState<readonly StaffInvitation[]>(
    initialSnapshot?.staffInvitations ?? EMPTY_STAFF_INVITATIONS
  );
  const [staffMemberships, setStaffMemberships] = useState<readonly StaffMembership[]>(
    initialSnapshot?.staffMemberships ?? EMPTY_STAFF_MEMBERSHIPS
  );
  const [customStaffRoles, setCustomStaffRoles] = useState<readonly StaffRoleConfig[]>(
    initialSnapshot?.customStaffRoles ?? EMPTY_CUSTOM_STAFF_ROLES
  );
  const [simulatedMembershipId, setSimulatedMembershipId] = useState<string | null>(null);
  const [activeTenantStatuses, setActiveTenantStatuses] = useState<
    readonly ActiveTenantStatusAssignment[]
  >(initialSnapshot?.activeTenantStatuses ?? effectiveInitialActiveStatuses);
  const [movedOutTenants, setMovedOutTenants] = useState<readonly MovedOutTenantRecord[]>(
    initialFoundation.movedOutTenants
  );
  const [tenancyHistory, setTenancyHistory] = useState<readonly TenancyHistoryEntry[]>(
    initialFoundation.tenancyHistory
  );
  const initialBookingsRef = useRef<{ bookings: BookingRecord[]; changed: boolean } | null>(null);
  if (initialBookingsRef.current === null) {
    initialBookingsRef.current = normalizeWorkspaceBookings({
      bookings: initialSnapshot?.bookings ?? EMPTY_BOOKINGS,
      authenticatedOwnerId: currentOwnerId,
      allowMissingOwnerBackfill: false,
    });
  }
  const initialBookings = initialBookingsRef.current;
  const [bookings, setBookings] = useState<readonly BookingRecord[]>(initialBookings.bookings);
  const [tenantFoundationIssues] = useState<readonly TenantFoundationIssue[]>(
    initialFoundation.issues
  );
  const [customFloorByProperty, setCustomFloorByProperty] = useState<
    Readonly<Record<string, string>>
  >(initialSnapshot?.customFloorByProperty ?? {});
  const [customAmenitiesByProperty, setCustomAmenitiesByProperty] = useState<
    Readonly<Record<string, readonly string[]>>
  >(initialSnapshot?.customAmenitiesByProperty ?? {});
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(
    initialSnapshot?.selectedPropertyId ?? ALL_PROPERTIES_ID
  );
  const [isAddPropertyModalOpen, setIsAddPropertyModalOpen] = useState(false);
  const [activeFinanceTab, setActiveFinanceTabState] = useState<FinanceTab>('due');
  const initialFinancialStateRef = useRef<{
    records: readonly MockFinancialRecord[];
    didBackfill: boolean;
  } | null>(null);
  if (initialFinancialStateRef.current === null) {
    const baseTenants = initialFoundation.tenants;
    const baseMovedOut = initialFoundation.movedOutTenants;
    const baseRecords = initialSnapshot?.financialRecords ?? effectiveInitialFinancialRecords;

    if (!demoMode && shouldPersistLocally) {
      const reconciled = backfillAndReconcileWorkspaceDues({
        tenants: baseTenants,
        movedOutTenants: baseMovedOut,
        financialRecords: baseRecords,
        includeRecurringCurrentCycle: true,
      });
      initialFinancialStateRef.current = {
        records: reconciled.financialRecords,
        didBackfill: reconciled.changed,
      };
    } else {
      initialFinancialStateRef.current = {
        records: baseRecords,
        didBackfill: false,
      };
    }
  }

  const [financialRecords, setFinancialRecords] = useState<readonly MockFinancialRecord[]>(
    initialFinancialStateRef.current.records
  );

  const propertiesRef = useRef(properties);
  const roomsRef = useRef(rooms);
  const tenantsRef = useRef(tenants);
  const staffRef = useRef(staff);
  const staffInvitationsRef = useRef(staffInvitations);
  const staffMembershipsRef = useRef(staffMemberships);
  const customStaffRolesRef = useRef(customStaffRoles);
  const activeTenantStatusesRef = useRef(activeTenantStatuses);
  const movedOutTenantsRef = useRef(movedOutTenants);
  const tenancyHistoryRef = useRef(tenancyHistory);
  const bookingsRef = useRef(bookings);
  const financialRecordsRef = useRef(financialRecords);
  const customFloorByPropertyRef = useRef(customFloorByProperty);
  const customAmenitiesByPropertyRef = useRef(customAmenitiesByProperty);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    propertiesRef.current = properties;
  }, [properties]);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    tenantsRef.current = tenants;
  }, [tenants]);

  useEffect(() => {
    staffRef.current = staff;
  }, [staff]);

  useEffect(() => {
    staffInvitationsRef.current = staffInvitations;
  }, [staffInvitations]);

  useEffect(() => {
    staffMembershipsRef.current = staffMemberships;
  }, [staffMemberships]);

  useEffect(() => {
    customStaffRolesRef.current = customStaffRoles;
  }, [customStaffRoles]);

  useEffect(() => {
    activeTenantStatusesRef.current = activeTenantStatuses;
  }, [activeTenantStatuses]);

  useEffect(() => {
    movedOutTenantsRef.current = movedOutTenants;
  }, [movedOutTenants]);

  useEffect(() => {
    tenancyHistoryRef.current = tenancyHistory;
  }, [tenancyHistory]);

  useEffect(() => {
    bookingsRef.current = bookings;
  }, [bookings]);

  useEffect(() => {
    financialRecordsRef.current = financialRecords;
  }, [financialRecords]);

  useEffect(() => {
    customFloorByPropertyRef.current = customFloorByProperty;
  }, [customFloorByProperty]);

  useEffect(() => {
    customAmenitiesByPropertyRef.current = customAmenitiesByProperty;
  }, [customAmenitiesByProperty]);

  const isScopeActiveRef = useRef(false);
  const scopeTokenRef = useRef<WorkspaceScopeToken | null>(null);

  useEffect(() => {
    isScopeActiveRef.current = true;
    const token = writeGuard.activate(workspaceScopeKey, boundOwnerId);
    scopeTokenRef.current = token;
    return () => {
      isScopeActiveRef.current = false;
      writeGuard.deactivate(token);
    };
  }, [writeGuard, workspaceScopeKey, boundOwnerId]);

  useEffect(() => {
    if (!shouldPersistLocally || !workspaceScopeKey) return;
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (
        !initialFinancialStateRef.current?.didBackfill &&
        !initialFoundation.changed &&
        !initialBookings.changed
      ) {
        return;
      }
    }
    const token = scopeTokenRef.current;
    if (!isScopeActiveRef.current || !token) return;

    const payload = {
      ...(boundOwnerId ? { ownerId: boundOwnerId } : {}),
      properties,
      rooms,
      tenants,
      staff,
      staffInvitations,
      staffMemberships,
      customStaffRoles,
      activeTenantStatuses,
      movedOutTenants,
      tenancyHistory,
      bookings,
      financialRecords,
      customFloorByProperty,
      customAmenitiesByProperty,
      selectedPropertyId,
    };

    if (!writeGuard.canCommit(token, payload)) return;
    saveWorkspaceSnapshot(workspaceScopeKey, payload);
  }, [
    shouldPersistLocally,
    workspaceScopeKey,
    boundOwnerId,
    writeGuard,
    initialFoundation.changed,
    initialBookings.changed,
    properties,
    rooms,
    tenants,
    staff,
    staffInvitations,
    staffMemberships,
    customStaffRoles,
    activeTenantStatuses,
    movedOutTenants,
    tenancyHistory,
    bookings,
    financialRecords,
    customFloorByProperty,
    customAmenitiesByProperty,
    selectedPropertyId,
  ]);

  const openAddPropertyModal = useCallback(() => {
    setIsAddPropertyModalOpen(true);
  }, []);

  const closeAddPropertyModal = useCallback(() => {
    setIsAddPropertyModalOpen(false);
  }, []);

  const setActiveFinanceTab = useCallback((tab: FinanceTab) => {
    setActiveFinanceTabState(tab);
  }, []);

  const setFinanceSection = useCallback((section: FinanceSection) => {
    setActiveFinanceTabState(section);
  }, []);

  const selectProperty = useCallback(
    (propertyId: string) => {
      if (
        propertyId === ALL_PROPERTIES_ID ||
        properties.some((p) => p.id === propertyId)
      ) {
        setSelectedPropertyId(propertyId);
      }
    },
    [properties]
  );

  const addProperty = useCallback((input: AddPropertyInput): MockProperty => {
    const validation = validatePropertyForm(input);
    if (!validation.valid) {
      const firstError = validation.errors[validation.firstInvalidField] ?? 'Invalid property details.';
      throw new Error(firstError);
    }

    propertyIdCounterRef.current += 1;
    const ownerId = currentOwnerIdRef.current;
    const newProperty: MockProperty = {
      id: `prop-${Date.now()}-${propertyIdCounterRef.current}`,
      ...(ownerId ? { ownerId } : {}),
      name: validation.value.name,
      country: validation.value.country,
      countryCode: validation.value.countryCode,
      state: validation.value.state,
      stateCode: validation.value.stateCode,
      city: validation.value.city,
      pincode: validation.value.pincode,
    };

    if (validation.value.ownerName) {
      newProperty.ownerName = validation.value.ownerName;
    }
    if (validation.value.ownerPhone) {
      newProperty.ownerPhone = validation.value.ownerPhone;
    }
    if (validation.value.type) {
      newProperty.type = validation.value.type;
    }
    if (validation.value.area) {
      newProperty.area = validation.value.area;
    }
    if (validation.value.fullAddress) {
      newProperty.fullAddress = validation.value.fullAddress;
    }

    propertiesRef.current = [...propertiesRef.current, newProperty];
    setProperties((prev) => [...prev, newProperty]);
    setSelectedPropertyId(newProperty.id);
    setIsAddPropertyModalOpen(false);
    return newProperty;
  }, []);

  const getCustomFloorForProperty = useCallback(
    (propertyId: string): string | null => {
      if (!propertyId) return null;
      return customFloorByProperty[propertyId] ?? null;
    },
    [customFloorByProperty]
  );

  const setCustomFloorForProperty = useCallback(
    (propertyId: string, rawFloor: string): CustomConfigResult => {
      if (!propertyId || !propertiesRef.current.some((p) => p.id === propertyId)) {
        return { ok: false, error: 'Select a valid property first.' };
      }

      const existing = customFloorByPropertyRef.current[propertyId] ?? null;
      const result = evaluateCustomFloorAssignment(existing, rawFloor);
      if (!result.ok) {
        return result;
      }

      if (!existing) {
        const nextMap = {
          ...customFloorByPropertyRef.current,
          [propertyId]: result.value,
        };
        customFloorByPropertyRef.current = nextMap;
        setCustomFloorByProperty(nextMap);
      }

      return result;
    },
    []
  );

  const getCustomAmenitiesForProperty = useCallback(
    (propertyId: string): readonly string[] => {
      if (!propertyId) return EMPTY_CUSTOM_AMENITIES;
      return customAmenitiesByProperty[propertyId] ?? EMPTY_CUSTOM_AMENITIES;
    },
    [customAmenitiesByProperty]
  );

  const addCustomAmenityForProperty = useCallback(
    (propertyId: string, rawName: string): CustomConfigResult => {
      if (!propertyId || !propertiesRef.current.some((p) => p.id === propertyId)) {
        return { ok: false, error: 'Select a valid property first.' };
      }

      const existingList = customAmenitiesByPropertyRef.current[propertyId] ?? EMPTY_CUSTOM_AMENITIES;
      const result = validateCustomAmenityInput(rawName, existingList);
      if (!result.valid) {
        return { ok: false, error: result.error };
      }

      const nextList = [...existingList, result.value];
      const nextMap = {
        ...customAmenitiesByPropertyRef.current,
        [propertyId]: nextList,
      };
      customAmenitiesByPropertyRef.current = nextMap;
      setCustomAmenitiesByProperty(nextMap);

      return { ok: true, value: result.value };
    },
    []
  );

  const addRoom = useCallback((input: AddRoomInput): MockRoom => {
    const validPropertyIds = propertiesRef.current.map((p) => p.id);
    const configuredCustomFloor = customFloorByPropertyRef.current[input.propertyId] ?? null;
    const validation = validateRoomForm(input, {
      existingRooms: roomsRef.current,
      validPropertyIds,
      configuredCustomFloor,
    });

    if (!validation.valid) {
      const firstError = validation.errors[validation.firstInvalidField] ?? 'Invalid room details.';
      throw new Error(firstError);
    }

    roomIdCounterRef.current += 1;
    const nextId = `room-${Date.now()}-${roomIdCounterRef.current}`;
    const ownerId = currentOwnerIdRef.current;
    const newRoom: MockRoom = {
      id: nextId,
      ...(ownerId ? { ownerId } : {}),
      propertyId: validation.value.propertyId,
      roomNumber: validation.value.roomNumber,
      floor: validation.value.floor,
      totalBeds: validation.value.totalBeds,
      occupiedBeds: 0,
      rentPerBed: validation.value.rentPerBed,
      rentPerBedPaise: validation.value.rentPerBedPaise,
      hasIndividualMeter: validation.value.hasIndividualMeter,
      isAC: validation.value.isAC,
      amenities: validation.value.amenities,
      photos: validation.value.photos,
      createdAt: new Date().toISOString(),
    };

    roomsRef.current = [...roomsRef.current, newRoom];
    setRooms((prev) => (prev.some((room) => room.id === newRoom.id) ? prev : [...prev, newRoom]));
    return newRoom;
  }, []);

  const getRoomById = useCallback(
    (roomId: string): MockRoom | null => {
      if (!roomId) return null;
      return rooms.find((room) => room.id === roomId) ?? null;
    },
    [rooms]
  );

  const updateRoom = useCallback(
    (roomId: string, input: AddRoomInput): MockRoom => {
      const existing = roomsRef.current.find((room) => room.id === roomId);
      if (!existing) {
        throw new Error('Room not found.');
      }

      const validPropertyIds = propertiesRef.current.map((p) => p.id);
      const configuredCustomFloor = customFloorByPropertyRef.current[existing.propertyId] ?? null;
      const activeTenantsForRoom = resolveActiveTenantsForRoomId(
        existing,
        roomsRef.current,
        tenantsRef.current,
        movedOutTenants,
        demoMode ? undefined : MOCK_TENANT_IDS
      );
      const occupiedBeds = Math.max(activeTenantsForRoom.length, existing.occupiedBeds);

      // Preserve the original room ID, property ID, occupiedBeds, and createdAt.
      const validation = validateRoomForm(
        {
          ...input,
          propertyId: existing.propertyId,
        },
        {
          existingRooms: roomsRef.current,
          validPropertyIds,
          configuredCustomFloor,
          excludeRoomId: existing.id,
          existingOccupiedBeds: occupiedBeds,
        }
      );

      if (!validation.valid) {
        const firstError = validation.errors[validation.firstInvalidField] ?? 'Invalid room details.';
        throw new Error(firstError);
      }

      const updatedRoom: MockRoom = {
        ...existing,
        id: existing.id,
        propertyId: existing.propertyId,
        roomNumber: validation.value.roomNumber,
        floor: validation.value.floor,
        totalBeds: validation.value.totalBeds,
        occupiedBeds: activeTenantsForRoom.length > 0 ? activeTenantsForRoom.length : existing.occupiedBeds,
        rentPerBed: validation.value.rentPerBed,
        rentPerBedPaise: validation.value.rentPerBedPaise,
        hasIndividualMeter: validation.value.hasIndividualMeter,
        isAC: validation.value.isAC,
        amenities: validation.value.amenities,
        photos: validation.value.photos,
        createdAt: existing.createdAt,
      };

      const nextRooms = roomsRef.current.map((room) =>
        room.id === existing.id ? updatedRoom : room
      );
      roomsRef.current = nextRooms;
      setRooms(nextRooms);

      // Keep display roomNumber snapshot synced for tenants linked by permanent roomId.
      const hasLinkedTenantRename =
        existing.roomNumber !== updatedRoom.roomNumber &&
        tenantsRef.current.some((tenant) => tenant.roomId === existing.id);
      if (hasLinkedTenantRename) {
        const nextTenants = tenantsRef.current.map((tenant) =>
          tenant.roomId === existing.id
            ? { ...tenant, roomNumber: updatedRoom.roomNumber }
            : tenant
        );
        tenantsRef.current = nextTenants;
        setTenants(nextTenants);
      }

      return updatedRoom;
    },
    [demoMode, movedOutTenants]
  );

  const deleteRoom = useCallback(
    (roomId: string): DeleteRoomResult => {
      const existing = roomsRef.current.find((room) => room.id === roomId);
      if (!existing) {
        return {
          ok: false,
          reason: 'not_found',
          message: 'This room no longer exists.',
        };
      }

      const assignedActiveTenants = getActiveTenantsForRoom(
        existing,
        tenantsRef.current,
        movedOutTenants,
        demoMode ? undefined : MOCK_TENANT_IDS,
        roomsRef.current
      );
      const blockingCount = Math.max(assignedActiveTenants.length, Math.max(0, existing.occupiedBeds));
      if (blockingCount > 0) {
        return {
          ok: false,
          reason: 'has_tenants',
          activeTenantCount: blockingCount,
          message: formatTenantBlockingDeleteMessage(existing.roomNumber, blockingCount),
        };
      }

      const nextRooms = roomsRef.current.filter((room) => room.id !== roomId);
      roomsRef.current = nextRooms;
      setRooms(nextRooms);
      return { ok: true, deletedRoomId: roomId };
    },
    [demoMode, movedOutTenants]
  );

  const addTenant = useCallback(
    (input: AddTenantInput, options?: { bookingId?: string }): AddTenantResult => {
      const requestedBookingId = options?.bookingId?.trim() || undefined;
      const linkedBooking = requestedBookingId
        ? bookingsRef.current.find((item) => item.id === requestedBookingId)
        : undefined;
      if (requestedBookingId) {
        if (!linkedBooking) {
          return {
            ok: false,
            message: 'The linked booking could not be found.',
          };
        }
        if (linkedBooking.status !== 'accepted') {
          return {
            ok: false,
            message: 'Accept this booking before completing tenant move-in.',
          };
        }
        if (linkedBooking.linkedTenantId) {
          return {
            ok: false,
            message: 'A tenant has already been moved in from this booking.',
          };
        }
        if (!demoMode) {
          const authOwner = normalizeOwnerId(currentOwnerIdRef.current);
          const bookingOwner = normalizeOwnerId(linkedBooking.ownerId);
          if (!authOwner || authOwner === DEMO_OWNER_ID || !bookingOwner || bookingOwner !== authOwner) {
            return {
              ok: false,
              message: 'This booking belongs to a different owner account.',
            };
          }
        }
      }

      const excludedIds = demoMode ? undefined : MOCK_TENANT_IDS;
      const validation = validateTenantForm(input, {
        properties: propertiesRef.current,
        rooms: roomsRef.current,
        tenants: tenantsRef.current,
        movedOutTenants,
        excludedTenantIds: excludedIds,
      });

      if (!validation.valid) {
        const message =
          validation.errors[validation.firstInvalidField] ?? 'Please review the highlighted fields.';
        return {
          ok: false,
          message,
          errors: validation.errors,
          firstInvalidStep: validation.firstInvalidStep,
          firstInvalidField: validation.firstInvalidField,
        };
      }

      const data = validation.value;
      const relationship = validateTenantPropertyRoomRelationship({
        propertyId: data.propertyId,
        roomId: data.roomId,
        properties: propertiesRef.current,
        rooms: roomsRef.current,
      });
      if (!relationship.ok) {
        return {
          ok: false,
          message: relationship.message,
          errors: { roomId: relationship.message },
          firstInvalidStep: 2,
          firstInvalidField: 'roomId',
        };
      }
      const targetRoom = relationship.room;

      if (linkedBooking) {
        const moveInTargetCheck = validateBookingMoveInTarget({
          booking: linkedBooking,
          propertyId: relationship.property.id,
          roomId: targetRoom.id,
          currentOwnerId: currentOwnerIdRef.current,
          isDemoMode: demoMode,
        });
        if (!moveInTargetCheck.ok) {
          const targetField = moveInTargetCheck.field ?? 'roomId';
          return {
            ok: false,
            message: moveInTargetCheck.message,
            errors: { [targetField]: moveInTargetCheck.message },
            firstInvalidStep: 2,
            firstInvalidField: targetField,
          };
        }
      }

      const activeInRoom = resolveActiveTenantsForRoomId(
        targetRoom,
        roomsRef.current,
        tenantsRef.current,
        movedOutTenants,
        excludedIds
      );
      const allocation = allocateBedWithBookingHolds({
        room: targetRoom,
        activeTenantsForRoom: activeInRoom,
        bookings: bookingsRef.current,
        excludeBookingId: linkedBooking?.id,
        excludedTenantIds: excludedIds,
        preferredBedLabel: linkedBooking?.bedLabel,
      });
      if (!allocation.ok) {
        return {
          ok: false,
          message: allocation.error,
          errors: { roomId: allocation.error },
          firstInvalidStep: 2,
          firstInvalidField: 'roomId',
        };
      }

      const resolvedBedLabel = allocation.bedLabel;

      const existingTenantIds = new Set<string>([
        ...tenantsRef.current.map((item) => item.id),
        ...movedOutTenantsRef.current.map((item) => item.id),
      ]);
      const tenantId = generateTenantId(existingTenantIds);
      const createdAtISO = new Date().toISOString();
      const ownerId = currentOwnerIdRef.current;
      const newTenant: MockTenant = {
        id: tenantId,
        ...(ownerId ? { ownerId } : {}),
        propertyId: relationship.property.id,
        roomId: targetRoom.id,
        roomNumber: targetRoom.roomNumber,
        bedLabel: resolvedBedLabel,
        name: data.fullName,
        gender: data.gender,
        profession: data.profession,
        isCustomProfession: data.isCustomProfession,
        phoneCountryCode: data.phoneCountryCode,
        phoneNumber: data.phoneNumber,
        phone: data.phone,
        email: normalizeOptionalEmail(data.email),
        permanentAddress: data.permanentAddress,
        pincode: data.pincode,
        state: data.state,
        stateCode: data.stateCode,
        city: data.city,
        isCustomCity: data.isCustomCity,
        area: data.area,
        joiningDate: data.joiningDate,
        ...(data.moveOutDate ? { moveOutDate: data.moveOutDate } : {}),
        lockInPeriod: data.lockInPeriod,
        noticePeriod: data.noticePeriod,
        agreementPeriod: data.agreementPeriod,
        rentalType: data.rentalType,
        rentAmount: data.rentAmount,
        rentAmountPaise: data.rentAmountPaise,
        securityDeposit: data.securityDeposit,
        securityDepositPaise: data.securityDepositPaise,
        rentBillingCycleType: data.rentBillingCycleType,
        rentBillingCycleDay: data.rentBillingCycleDay,
        createdAt: createdAtISO,
      };

      const initialObligations = createInitialObligationsForNewTenant(newTenant, createdAtISO);

      const extraDueRecords: MockFinancialRecord[] = data.extraDues.map((due) => {
        dueIdCounterRef.current += 1;
        return {
          id: `due-${Date.now()}-${dueIdCounterRef.current}`,
          ...(ownerId ? { ownerId } : {}),
          propertyId: data.propertyId,
          tenantId,
          type: 'due',
          period: determineDuePeriod(data.joiningDate),
          amount: due.amount,
          amountPaise: due.amountPaise,
          originalAmount: due.amount,
          originalAmountPaise: due.amountPaise,
          category: due.category,
          dueFrom: data.joiningDate,
          dueTo: data.joiningDate,
          paymentStatus: 'due',
          createdAt: createdAtISO,
          description: due.description || due.label,
        };
      });

      const createdDueRecords: MockFinancialRecord[] = [
        ...initialObligations.map((record) =>
          ownerId ? { ...record, ownerId } : record
        ),
        ...extraDueRecords,
      ];

      const existingHistoryIds = new Set(tenancyHistoryRef.current.map((entry) => entry.id));
      const moveInEntry = createMoveInTenancyEntry({
        tenant: newTenant,
        startDate: data.joiningDate,
        endDate: null,
        createdAt: createdAtISO,
        existingIds: existingHistoryIds,
      });
      const nextHistory = [...tenancyHistoryRef.current, moveInEntry];

      const linkResult = linkedBooking
        ? linkBookingToMovedInTenant({
            booking: linkedBooking,
            tenant: newTenant,
            currentOwnerId: currentOwnerIdRef.current,
            isDemoMode: demoMode,
            actualMoveInDate: data.joiningDate,
            timestamp: createdAtISO,
          })
        : null;
      if (linkResult && !linkResult.ok) {
        return {
          ok: false,
          message: linkResult.message,
        };
      }

      const nextTenants = [...tenantsRef.current, newTenant];
      const nextRooms = syncRoomOccupancies(
        roomsRef.current,
        nextTenants,
        movedOutTenants,
        excludedIds
      );

      tenantsRef.current = nextTenants;
      roomsRef.current = nextRooms;
      tenancyHistoryRef.current = nextHistory;
      setTenants(nextTenants);
      setRooms(nextRooms);
      setTenancyHistory(nextHistory);

      if (createdDueRecords.length > 0) {
        const nextFinancials = [...createdDueRecords, ...financialRecordsRef.current];
        financialRecordsRef.current = nextFinancials;
        setFinancialRecords(nextFinancials);
      }

      if (linkedBooking && linkResult?.ok) {
        const nextBookings = bookingsRef.current.map((item) =>
          item.id === linkedBooking.id ? linkResult.booking : item
        );
        bookingsRef.current = nextBookings;
        setBookings(nextBookings);
      }

      return { ok: true, tenant: newTenant, createdDueRecords };
    },
    [demoMode, movedOutTenants]
  );

  const addBooking = useCallback(
    (input: AddBookingInput): BookingActionResult => {
      const result = createBookingRecord({
        input,
        properties: propertiesRef.current,
        rooms: roomsRef.current,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        bookings: bookingsRef.current,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
      });
      if (!result.ok) {
        return result;
      }
      const nextBookings = [result.booking, ...bookingsRef.current];
      bookingsRef.current = nextBookings;
      setBookings(nextBookings);
      return result;
    },
    [demoMode]
  );

  const updateBooking = useCallback(
    (bookingId: string, input: AddBookingInput): BookingActionResult => {
      const target = bookingsRef.current.find((item) => item.id === bookingId);
      if (!target) {
        return { ok: false, message: 'Booking not found.' };
      }
      const result = updateBookingRecord({
        booking: target,
        input,
        properties: propertiesRef.current,
        rooms: roomsRef.current,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        bookings: bookingsRef.current,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
      });
      if (!result.ok) {
        return result;
      }
      const nextBookings = bookingsRef.current.map((item) =>
        item.id === bookingId ? result.booking : item
      );
      bookingsRef.current = nextBookings;
      setBookings(nextBookings);
      return result;
    },
    [demoMode]
  );

  const acceptBooking = useCallback(
    (bookingId: string, options?: { actorName?: string }): BookingActionResult => {
      const target = bookingsRef.current.find((item) => item.id === bookingId);
      if (!target) {
        return { ok: false, message: 'Booking not found.' };
      }
      const result = evaluateBookingAcceptance({
        booking: target,
        properties: propertiesRef.current,
        rooms: roomsRef.current,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        bookings: bookingsRef.current,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
        actorName: options?.actorName,
      });
      if (!result.ok) {
        return result;
      }
      const nextBookings = bookingsRef.current.map((item) =>
        item.id === bookingId ? result.booking : item
      );
      bookingsRef.current = nextBookings;
      setBookings(nextBookings);
      return result;
    },
    [demoMode]
  );

  const acceptAndMoveInBooking = useCallback(
    (
      bookingId: string,
      options?: { actorName?: string }
    ):
      | { ok: true; booking: BookingRecord; tenant: MockTenant }
      | { ok: false; message: string } => {
      const target = bookingsRef.current.find((item) => item.id === bookingId);
      if (!target) {
        return { ok: false, message: 'Booking not found.' };
      }
      const excludedIds = demoMode ? undefined : MOCK_TENANT_IDS;
      const prepared = prepareBookingDirectMoveIn({
        booking: target,
        properties: propertiesRef.current,
        rooms: roomsRef.current,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        bookings: bookingsRef.current,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
        excludedTenantIds: excludedIds,
        actorName: options?.actorName,
      });
      if (!prepared.ok) {
        return prepared;
      }

      const { booking: updatedBooking, tenant: newTenant } = prepared;
      const createdAtISO = updatedBooking.updatedAt;
      const ownerId = currentOwnerIdRef.current;
      const initialObligations = createInitialObligationsForNewTenant(newTenant, createdAtISO).map(
        (record) => (ownerId ? { ...record, ownerId } : record)
      );

      const existingHistoryIds = new Set(tenancyHistoryRef.current.map((entry) => entry.id));
      const moveInEntry = createMoveInTenancyEntry({
        tenant: newTenant,
        startDate: newTenant.joiningDate ?? updatedBooking.expectedMoveInDate,
        endDate: null,
        createdAt: createdAtISO,
        existingIds: existingHistoryIds,
      });

      const nextTenants = [...tenantsRef.current, newTenant];
      const nextRooms = syncRoomOccupancies(
        roomsRef.current,
        nextTenants,
        movedOutTenantsRef.current,
        excludedIds
      );
      const nextHistory = [...tenancyHistoryRef.current, moveInEntry];
      const nextBookings = bookingsRef.current.map((item) =>
        item.id === bookingId ? updatedBooking : item
      );

      tenantsRef.current = nextTenants;
      roomsRef.current = nextRooms;
      tenancyHistoryRef.current = nextHistory;
      bookingsRef.current = nextBookings;

      setTenants(nextTenants);
      setRooms(nextRooms);
      setTenancyHistory(nextHistory);
      setBookings(nextBookings);

      if (initialObligations.length > 0) {
        const nextFinancials = [...initialObligations, ...financialRecordsRef.current];
        financialRecordsRef.current = nextFinancials;
        setFinancialRecords(nextFinancials);
      }

      return { ok: true, booking: updatedBooking, tenant: newTenant };
    },
    [demoMode]
  );

  const cancelBooking = useCallback(
    (
      bookingId: string,
      options?: { reason?: string; actorName?: string }
    ): BookingActionResult => {
      const target = bookingsRef.current.find((item) => item.id === bookingId);
      if (!target) {
        return { ok: false, message: 'Booking not found.' };
      }
      const result = evaluateBookingCancellation({
        booking: target,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
        reason: options?.reason,
        actorName: options?.actorName,
      });
      if (!result.ok) {
        return result;
      }
      const nextBookings = bookingsRef.current.map((item) =>
        item.id === bookingId ? result.booking : item
      );
      bookingsRef.current = nextBookings;
      setBookings(nextBookings);
      return result;
    },
    [demoMode]
  );

  const moveTenantToRoom = useCallback(
    (
      tenantId: string,
      targetRoomId: string,
      targetPropertyId?: string
    ): MoveTenantResult => {
      const tenant = tenantsRef.current.find((item) => item.id === tenantId);
      if (!tenant) {
        return { ok: false, message: 'Tenant not found.' };
      }
      const rawTargetRoom = roomsRef.current.find((room) => room.id === targetRoomId);
      if (!rawTargetRoom) {
        return { ok: false, message: 'Destination room not found.' };
      }
      const resolvedPropertyId = targetPropertyId?.trim() || rawTargetRoom.propertyId;
      const relationship = validateTenantPropertyRoomRelationship({
        propertyId: resolvedPropertyId,
        roomId: targetRoomId,
        properties: propertiesRef.current,
        rooms: roomsRef.current,
      });
      if (!relationship.ok) {
        return { ok: false, message: relationship.message };
      }
      const targetRoom = relationship.room;
      if (tenant.roomId === targetRoom.id && tenant.propertyId === relationship.property.id) {
        return { ok: true, tenant };
      }

      const excludedIds = demoMode ? undefined : MOCK_TENANT_IDS;
      const activeInTarget = resolveActiveTenantsForRoomId(
        targetRoom,
        roomsRef.current,
        tenantsRef.current.filter((item) => item.id !== tenantId),
        movedOutTenants,
        excludedIds
      );
      const allocation = allocateBedWithBookingHolds({
        room: targetRoom,
        activeTenantsForRoom: activeInTarget,
        bookings: bookingsRef.current,
        excludedTenantIds: excludedIds,
      });
      if (!allocation.ok) {
        return { ok: false, message: allocation.error };
      }

      const prevPropertyIds = new Set(tenant.previousPropertyIds ?? []);
      if (tenant.propertyId !== targetRoom.propertyId && tenant.propertyId) {
        prevPropertyIds.add(tenant.propertyId);
      }
      prevPropertyIds.delete(targetRoom.propertyId);

      const updatedTenant: MockTenant = {
        ...tenant,
        id: tenant.id,
        ownerId: tenant.ownerId,
        propertyId: relationship.property.id,
        previousPropertyIds: prevPropertyIds.size > 0 ? Array.from(prevPropertyIds) : undefined,
        roomId: targetRoom.id,
        roomNumber: targetRoom.roomNumber,
        bedLabel: allocation.bedLabel,
      };

      const nextHistory = applyTenancyTransfer({
        history: tenancyHistoryRef.current,
        tenant,
        targetPropertyId: relationship.property.id,
        targetRoom,
        nextBedLabel: allocation.bedLabel,
      });

      const nextTenants = tenantsRef.current.map((item) =>
        item.id === tenantId ? updatedTenant : item
      );
      const nextRooms = syncRoomOccupancies(
        roomsRef.current,
        nextTenants,
        movedOutTenants,
        excludedIds
      );

      tenantsRef.current = nextTenants;
      roomsRef.current = nextRooms;
      tenancyHistoryRef.current = nextHistory;
      setTenants(nextTenants);
      setRooms(nextRooms);
      setTenancyHistory(nextHistory);

      return { ok: true, tenant: updatedTenant };
    },
    [demoMode, movedOutTenants]
  );

  const updateTenant = useCallback(
    (tenantId: string, patch: UpdateTenantProfileInput): TenantActionResult => {
      const existing = tenantsRef.current.find((item) => item.id === tenantId);
      if (!existing) {
        return { ok: false, message: 'Tenant not found.' };
      }

      const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
      if (!nextName) {
        return { ok: false, message: 'Tenant name cannot be empty.' };
      }

      const nextPhoneCountryCode =
        patch.phoneCountryCode !== undefined
          ? patch.phoneCountryCode.trim() || '+91'
          : (existing.phoneCountryCode ?? '+91');
      const nextPhoneNumber =
        patch.phoneNumber !== undefined
          ? patch.phoneNumber.replace(/[^0-9]/g, '').slice(0, 10)
          : existing.phoneNumber;
      const nextPhone =
        patch.phoneNumber !== undefined
          ? nextPhoneNumber
            ? formatTenantPhone(nextPhoneCountryCode, nextPhoneNumber)
            : undefined
          : existing.phone;

      const nextProfession =
        patch.profession !== undefined
          ? patch.profession.trim() || undefined
          : existing.profession;
      const presetProfessions = TENANT_PROFESSION_OPTIONS.filter((opt) => opt !== 'Other');
      const nextIsCustomProfession =
        patch.isCustomProfession !== undefined
          ? patch.isCustomProfession
          : patch.profession !== undefined
            ? nextProfession
              ? !presetProfessions.some(
                  (preset) => preset.toLowerCase() === nextProfession.toLowerCase()
                )
              : undefined
            : existing.isCustomProfession;

      const nextPincode =
        patch.pincode !== undefined
          ? patch.pincode.replace(/[^0-9]/g, '').slice(0, 6) || undefined
          : existing.pincode;

      const nextState =
        patch.state !== undefined ? patch.state.trim() || undefined : existing.state;
      const nextStateCode =
        patch.stateCode !== undefined
          ? patch.stateCode.trim().toUpperCase() || undefined
          : existing.stateCode;
      const nextAvatarUri =
        patch.avatarUri !== undefined
          ? patch.avatarUri.trim() || undefined
          : existing.avatarUri;

      const updated: MockTenant = {
        ...existing,
        id: existing.id,
        ownerId: existing.ownerId,
        propertyId: existing.propertyId,
        previousPropertyIds: existing.previousPropertyIds,
        roomId: existing.roomId,
        name: nextName,
        gender: patch.gender !== undefined ? patch.gender : existing.gender,
        profession: nextProfession,
        isCustomProfession: nextIsCustomProfession,
        phoneCountryCode: nextPhoneCountryCode,
        phoneNumber: nextPhoneNumber,
        phone: nextPhone,
        email:
          patch.email !== undefined ? normalizeOptionalEmail(patch.email) : existing.email,
        permanentAddress:
          patch.permanentAddress !== undefined
            ? patch.permanentAddress.trim() || undefined
            : existing.permanentAddress,
        pincode: nextPincode,
        state: nextState,
        stateCode: nextStateCode,
        avatarUri: nextAvatarUri,
        rentAmount: patch.rentAmount !== undefined ? patch.rentAmount : existing.rentAmount,
        rentAmountPaise:
          patch.rentAmount !== undefined
            ? typeof patch.rentAmount === 'number' && Number.isFinite(patch.rentAmount)
              ? Math.round(patch.rentAmount * 100)
              : undefined
            : existing.rentAmountPaise,
        securityDeposit:
          patch.securityDeposit !== undefined
            ? patch.securityDeposit
            : existing.securityDeposit,
        securityDepositPaise:
          patch.securityDeposit !== undefined
            ? typeof patch.securityDeposit === 'number' && Number.isFinite(patch.securityDeposit)
              ? Math.round(patch.securityDeposit * 100)
              : undefined
            : existing.securityDepositPaise,
        rentalType: patch.rentalType !== undefined ? patch.rentalType : existing.rentalType,
        joiningDate: patch.joiningDate !== undefined ? patch.joiningDate : existing.joiningDate,
        moveOutDate:
          patch.moveOutDate !== undefined
            ? patch.moveOutDate === null
              ? null
              : patch.moveOutDate.trim() || null
            : existing.moveOutDate,
        lockInPeriod:
          patch.lockInPeriod !== undefined ? patch.lockInPeriod : existing.lockInPeriod,
        noticePeriod:
          patch.noticePeriod !== undefined ? patch.noticePeriod : existing.noticePeriod,
        agreementPeriod:
          patch.agreementPeriod !== undefined
            ? patch.agreementPeriod
            : existing.agreementPeriod,
        rentBillingCycleType:
          patch.rentBillingCycleType !== undefined
            ? patch.rentBillingCycleType
            : existing.rentBillingCycleType,
        rentBillingCycleDay:
          patch.rentBillingCycleDay !== undefined
            ? patch.rentBillingCycleDay
            : existing.rentBillingCycleDay,
      };

      const nextTenants = tenantsRef.current.map((item) =>
        item.id === tenantId ? updated : item
      );
      tenantsRef.current = nextTenants;
      setTenants(nextTenants);

      // Clean up replaced managed avatar file if no other tenant still references it.
      if (
        patch.avatarUri !== undefined &&
        existing.avatarUri &&
        existing.avatarUri !== nextAvatarUri &&
        !nextTenants.some((item) => item.avatarUri === existing.avatarUri)
      ) {
        deleteTenantAvatar(existing.avatarUri);
      }

      return { ok: true, tenant: updated };
    },
    []
  );

  const deleteTenant = useCallback(
    (tenantId: string): { ok: true } | { ok: false; message: string } => {
      const existing = tenantsRef.current.find((item) => item.id === tenantId);
      if (!existing) {
        return { ok: false, message: 'Tenant not found.' };
      }

      const ownerCheck = checkFinancialRecordOwnerAccess({
        record: existing,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
      });
      if (!ownerCheck.ok) {
        return ownerCheck;
      }

      const excludedIds = demoMode ? undefined : MOCK_TENANT_IDS;
      const plan = planTenantDeletion({
        tenant: existing,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        financialRecords: financialRecordsRef.current,
        tenancyHistory: tenancyHistoryRef.current,
      });
      const nextStatuses = activeTenantStatusesRef.current.filter(
        (item) => item.tenantId !== tenantId
      );
      const nextRooms = syncRoomOccupancies(
        roomsRef.current,
        plan.nextTenants,
        plan.nextMovedOutTenants,
        excludedIds
      );

      tenantsRef.current = plan.nextTenants;
      activeTenantStatusesRef.current = nextStatuses;
      movedOutTenantsRef.current = plan.nextMovedOutTenants;
      tenancyHistoryRef.current = plan.nextTenancyHistory;
      financialRecordsRef.current = plan.nextFinancialRecords;
      roomsRef.current = nextRooms;
      setTenants(plan.nextTenants);
      setActiveTenantStatuses(nextStatuses);
      setMovedOutTenants(plan.nextMovedOutTenants);
      setTenancyHistory(plan.nextTenancyHistory);
      setFinancialRecords(plan.nextFinancialRecords);
      setRooms(nextRooms);

      if (
        !plan.keepAvatar &&
        existing.avatarUri &&
        !plan.nextTenants.some((item) => item.avatarUri === existing.avatarUri) &&
        !plan.nextMovedOutTenants.some((item) => item.avatarUri === existing.avatarUri)
      ) {
        deleteTenantAvatar(existing.avatarUri);
      }

      return { ok: true };
    },
    [demoMode]
  );

  const checkOutTenant = useCallback(
    (tenantId: string): { ok: true } | { ok: false; message: string } => {
      const existing = tenantsRef.current.find((item) => item.id === tenantId);
      if (!existing) {
        return { ok: false, message: 'Tenant not found.' };
      }

      const excludedIds = demoMode ? undefined : MOCK_TENANT_IDS;
      const movedOutRecord: MovedOutTenantRecord = {
        ...existing,
        id: existing.id,
        ownerId: existing.ownerId,
        status: 'moved_out',
      };
      const nextHistory = applyTenancyCheckout({
        history: tenancyHistoryRef.current,
        tenant: existing,
      });
      const nextTenants = tenantsRef.current.filter((item) => item.id !== tenantId);
      const nextStatuses = activeTenantStatusesRef.current.filter(
        (item) => item.tenantId !== tenantId
      );
      const nextMovedOut = [
        movedOutRecord,
        ...movedOutTenantsRef.current.filter((item) => item.id !== tenantId),
      ];
      const nextRooms = syncRoomOccupancies(
        roomsRef.current,
        nextTenants,
        nextMovedOut,
        excludedIds
      );

      tenantsRef.current = nextTenants;
      activeTenantStatusesRef.current = nextStatuses;
      movedOutTenantsRef.current = nextMovedOut;
      tenancyHistoryRef.current = nextHistory;
      roomsRef.current = nextRooms;
      setTenants(nextTenants);
      setActiveTenantStatuses(nextStatuses);
      setMovedOutTenants(nextMovedOut);
      setTenancyHistory(nextHistory);
      setRooms(nextRooms);
      return { ok: true };
    },
    [demoMode]
  );

  const addMockDue = useCallback((input: AddMockDueInput): MockFinancialRecord => {
    const amountPaise = Math.max(0, rupeesToPaiseExact(input.amount));
    const exactAmount = paiseToRupees(amountPaise);
    const ownerId = currentOwnerIdRef.current;
    const newRecord: MockFinancialRecord = {
      id: `mock-fin-due-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      ...(ownerId ? { ownerId } : {}),
      propertyId: input.propertyId,
      tenantId: input.tenantId,
      type: 'due',
      period: determineDuePeriod(input.dueFrom),
      amount: exactAmount,
      amountPaise,
      originalAmount: exactAmount,
      originalAmountPaise: amountPaise,
      paymentStatus: 'due',
      category: input.category,
      dueFrom: input.dueFrom,
      dueTo: input.dueTo,
      createdAt: new Date().toISOString(),
      description: input.description?.trim() || `${input.category} due`,
    };
    const nextRecords = [newRecord, ...financialRecordsRef.current];
    financialRecordsRef.current = nextRecords;
    setFinancialRecords(nextRecords);
    return newRecord;
  }, []);

  const recordPaymentForDue = useCallback(
    (input: RecordDuePaymentInput): DueActionResult => {
      const existing = financialRecordsRef.current.find(
        (record) => record.id === input.dueId && record.type === 'due'
      );
      if (!existing) {
        return { ok: false, message: 'Due record could not be found.' };
      }

      const outstandingPaise = getRecordAmountPaise(existing);
      if (outstandingPaise <= 0) {
        return { ok: false, message: 'This due has already been settled.' };
      }

      const paymentPaise = Math.round(input.amount * 100);
      if (
        !Number.isFinite(input.amount) ||
        !Number.isSafeInteger(paymentPaise) ||
        paymentPaise <= 0
      ) {
        return { ok: false, message: 'Enter a valid payment amount greater than ₹0.' };
      }

      if (paymentPaise > outstandingPaise) {
        return { ok: false, message: 'Payment amount cannot exceed the remaining due balance.' };
      }

      if (!isValidDateString(input.paymentDate)) {
        return { ok: false, message: 'Select a valid payment date.' };
      }

      if (!DEPOSIT_PAYMENT_MODE_OPTIONS.includes(input.paymentMode)) {
        return { ok: false, message: 'Select a valid payment mode.' };
      }

      const remainingDuePaise = Math.max(0, outstandingPaise - paymentPaise);
      const originalAmountPaise =
        typeof existing.originalAmountPaise === 'number' &&
        Number.isSafeInteger(existing.originalAmountPaise)
          ? existing.originalAmountPaise
          : typeof existing.originalAmount === 'number' && existing.originalAmount > 0
            ? Math.round(existing.originalAmount * 100)
            : outstandingPaise;

      const updatedDue: MockFinancialRecord = {
        ...existing,
        amount: paiseToRupees(remainingDuePaise),
        amountPaise: remainingDuePaise,
        originalAmount: paiseToRupees(originalAmountPaise),
        originalAmountPaise,
        paymentStatus: remainingDuePaise === 0 ? 'paid' : 'partial',
      };

      dueIdCounterRef.current += 1;
      const collectionId = `col-${Date.now()}-${dueIdCounterRef.current}`;
      const category = existing.category ?? 'Rent';
      const periodLabel = formatDatePeriodRange(existing.dueFrom, existing.dueTo);
      const relatedDueLabel =
        existing.dueFrom || existing.dueTo ? `${category} ${periodLabel}` : category;

      const recordOwnerId = existing.ownerId ?? currentOwnerIdRef.current;
      const collectionRecord: MockFinancialRecord = {
        id: collectionId,
        ...(recordOwnerId ? { ownerId: recordOwnerId } : {}),
        propertyId: existing.propertyId,
        tenantId: existing.tenantId,
        type: 'collection',
        period: determineDuePeriod(input.paymentDate),
        amount: paiseToRupees(paymentPaise),
        amountPaise: paymentPaise,
        category,
        dueFrom: existing.dueFrom,
        dueTo: existing.dueTo,
        recordedAt: input.paymentDate,
        createdAt: new Date().toISOString(),
        receiptNumber: formatReceiptNumber({ id: collectionId, type: 'collection' }),
        paymentMode: input.paymentMode,
        recordedBy: input.recordedBy?.trim() || undefined,
        referenceNumber: input.referenceNumber?.trim() || undefined,
        relatedDueId: existing.id,
        relatedDueLabel,
        relatedDueCategory: category,
        remainingDueAfter: paiseToRupees(remainingDuePaise),
        remainingDueAfterPaise: remainingDuePaise,
        description:
          input.note?.trim() ||
          existing.description ||
          `${category} payment received`,
      };

      const nextRecords = [
        collectionRecord,
        ...financialRecordsRef.current.map((record) =>
          record.id === existing.id ? updatedDue : record
        ),
      ];
      financialRecordsRef.current = nextRecords;
      setFinancialRecords(nextRecords);
      return { ok: true, record: collectionRecord };
    },
    []
  );

  const markDueAsPaid = useCallback(
    (dueId: string): DueActionResult => {
      const existing = financialRecordsRef.current.find(
        (record) => record.id === dueId && record.type === 'due'
      );
      if (!existing) {
        return { ok: false, message: 'Due record could not be found.' };
      }
      const outstanding = paiseToRupees(getRecordAmountPaise(existing));
      return recordPaymentForDue({
        dueId,
        amount: outstanding,
        paymentDate: getTodayDateString(),
        paymentMode: 'Cash',
        note: existing.description || `${existing.category ?? 'Due'} payment received`,
      });
    },
    [recordPaymentForDue]
  );

  const updateMockDue = useCallback(
    (dueId: string, patch: UpdateMockDueInput): DueActionResult => {
      const existing = financialRecordsRef.current.find(
        (record) => record.id === dueId && record.type === 'due'
      );
      if (!existing) {
        return { ok: false, message: 'Due record could not be found.' };
      }
      if (!Number.isFinite(patch.amount) || patch.amount <= 0) {
        return { ok: false, message: 'Enter a valid amount greater than 0.' };
      }

      const nextAmountPaise = Math.max(0, rupeesToPaiseExact(patch.amount));
      const existingOriginalPaise =
        typeof existing.originalAmountPaise === 'number' &&
        Number.isSafeInteger(existing.originalAmountPaise)
          ? existing.originalAmountPaise
          : typeof existing.originalAmount === 'number' && existing.originalAmount > 0
            ? rupeesToPaiseExact(existing.originalAmount)
            : getRecordAmountPaise(existing);
      const nextOriginalPaise = Math.max(existingOriginalPaise, nextAmountPaise);
      const updated: MockFinancialRecord = {
        ...existing,
        category: patch.category,
        amount: paiseToRupees(nextAmountPaise),
        amountPaise: nextAmountPaise,
        originalAmount: paiseToRupees(nextOriginalPaise),
        originalAmountPaise: nextOriginalPaise,
        paymentStatus:
          nextAmountPaise === 0
            ? 'paid'
            : nextAmountPaise < nextOriginalPaise
              ? 'partial'
              : 'due',
        period: determineDuePeriod(patch.dueFrom),
        dueFrom: patch.dueFrom,
        dueTo: patch.dueTo,
        description: patch.description?.trim() || `${patch.category} due`,
      };
      const nextRecords = financialRecordsRef.current.map((record) =>
        record.id === dueId ? updated : record
      );
      financialRecordsRef.current = nextRecords;
      setFinancialRecords(nextRecords);
      return { ok: true, record: updated };
    },
    []
  );

  const deleteMockDue = useCallback(
    (dueId: string): { ok: true } | { ok: false; message: string } => {
      const exists = financialRecordsRef.current.some(
        (record) => record.id === dueId && record.type === 'due'
      );
      if (!exists) {
        return { ok: false, message: 'Due record could not be found.' };
      }
      const nextRecords = financialRecordsRef.current.filter((record) => record.id !== dueId);
      financialRecordsRef.current = nextRecords;
      setFinancialRecords(nextRecords);
      return { ok: true };
    },
    []
  );

  const updateCollection = useCallback(
    (collectionId: string, patch: UpdateCollectionInput): DueActionResult => {
      const existing = financialRecordsRef.current.find(
        (record) => record.id === collectionId && record.type === 'collection'
      );
      if (!existing) {
        return { ok: false, message: 'Collection record could not be found.' };
      }

      const ownerCheck = checkFinancialRecordOwnerAccess({
        record: existing,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
      });
      if (!ownerCheck.ok) {
        return ownerCheck;
      }

      const nextAmountPaise = rupeesToPaiseExact(patch.amount);
      if (
        !Number.isFinite(patch.amount) ||
        !Number.isSafeInteger(nextAmountPaise) ||
        nextAmountPaise <= 0
      ) {
        return { ok: false, message: 'Enter a valid amount greater than ₹0.' };
      }

      if (!isValidDateString(patch.paymentDate)) {
        return { ok: false, message: 'Select a valid payment date.' };
      }

      const oldAmountPaise = getRecordAmountPaise(existing);

      // Protect deposit accounting integrity across active, moved-out, and orphaned records.
      if (existing.category === 'Security Deposit' && existing.tenantId) {
        const tenantLookup = findTenantAcrossActiveAndMovedOut(
          existing.tenantId,
          tenantsRef.current,
          movedOutTenantsRef.current
        );
        const depositCheck = validateSecurityDepositCollectionEdit({
          existing,
          nextAmountPaise,
          tenant: tenantLookup?.tenant ?? null,
          financialRecords: financialRecordsRef.current,
        });
        if (!depositCheck.ok) {
          return depositCheck;
        }
      }

      let linkedDueUpdate: MockFinancialRecord | null = null;
      let nextRemainingDuePaise = existing.remainingDueAfterPaise;

      if (existing.relatedDueId) {
        const linkedDue = financialRecordsRef.current.find(
          (record) => record.id === existing.relatedDueId && record.type === 'due'
        );
        if (linkedDue) {
          const currentDuePaise = getRecordAmountPaise(linkedDue);
          const deltaPaise = nextAmountPaise - oldAmountPaise;
          const updatedDuePaise = currentDuePaise - deltaPaise;
          if (updatedDuePaise < 0) {
            return {
              ok: false,
              message: 'Updated amount cannot exceed the original linked due balance.',
            };
          }
          nextRemainingDuePaise = updatedDuePaise;
          const originalPaise =
            typeof linkedDue.originalAmountPaise === 'number' &&
            Number.isSafeInteger(linkedDue.originalAmountPaise)
              ? linkedDue.originalAmountPaise
              : Math.max(
                  updatedDuePaise,
                  typeof linkedDue.originalAmount === 'number'
                    ? rupeesToPaiseExact(linkedDue.originalAmount)
                    : 0
                );
          linkedDueUpdate = {
            ...linkedDue,
            amount: paiseToRupees(updatedDuePaise),
            amountPaise: updatedDuePaise,
            paymentStatus:
              updatedDuePaise === 0
                ? 'paid'
                : originalPaise > updatedDuePaise
                  ? 'partial'
                  : 'due',
          };
        }
      }

      const updatedCollection: MockFinancialRecord = {
        ...existing,
        amount: paiseToRupees(nextAmountPaise),
        amountPaise: nextAmountPaise,
        period: determineDuePeriod(patch.paymentDate),
        recordedAt: patch.paymentDate,
        paymentMode: patch.paymentMode,
        referenceNumber:
          patch.referenceNumber !== undefined
            ? patch.referenceNumber.trim() || undefined
            : existing.referenceNumber,
        description:
          patch.note !== undefined ? patch.note.trim() || existing.description : existing.description,
        remainingDueAfter:
          typeof nextRemainingDuePaise === 'number'
            ? paiseToRupees(nextRemainingDuePaise)
            : existing.remainingDueAfter,
        remainingDueAfterPaise: nextRemainingDuePaise,
      };

      const nextRecords = financialRecordsRef.current.map((record) => {
        if (record.id === collectionId) return updatedCollection;
        if (linkedDueUpdate && record.id === linkedDueUpdate.id) return linkedDueUpdate;
        return record;
      });
      financialRecordsRef.current = nextRecords;
      setFinancialRecords(nextRecords);
      return { ok: true, record: updatedCollection };
    },
    [demoMode]
  );

  const deleteCollection = useCallback(
    (collectionId: string): { ok: true } | { ok: false; message: string } => {
      const existing = financialRecordsRef.current.find(
        (record) => record.id === collectionId && record.type === 'collection'
      );
      if (!existing) {
        return { ok: false, message: 'Collection record could not be found.' };
      }

      const plan = planCollectionDeletion({
        collection: existing,
        financialRecords: financialRecordsRef.current,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
      });
      if (!plan.ok) {
        return plan;
      }

      financialRecordsRef.current = plan.nextFinancialRecords;
      setFinancialRecords(plan.nextFinancialRecords);
      return { ok: true };
    },
    [demoMode]
  );

  const adjustDepositForDues = useCallback(
    (input: AdjustDepositForDuesInput): DepositLedgerResult => {
      const plan = planDepositAdjustmentForDues({
        tenantId: input.tenantId,
        allocations: input.allocations,
        reason: input.reason,
        recordedBy: input.recordedBy,
        date: input.date,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        financialRecords: financialRecordsRef.current,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
        createAdjustmentId: () => {
          dueIdCounterRef.current += 1;
          return `dep-adj-${Date.now()}-${dueIdCounterRef.current}`;
        },
        formatReceiptNumber,
        formatPeriodRange: formatDatePeriodRange,
      });
      if (!plan.ok) {
        return plan;
      }

      financialRecordsRef.current = plan.nextFinancialRecords;
      setFinancialRecords(plan.nextFinancialRecords);

      return {
        ok: true,
        createdRecords: plan.createdRecords,
        remainingHeld: plan.remainingHeld,
      };
    },
    [demoMode]
  );

  const recordDepositRefund = useCallback(
    (input: RecordDepositRefundInput): DepositLedgerResult => {
      const plan = planDepositRefund({
        tenantId: input.tenantId,
        amount: input.amount,
        refundDate: input.refundDate,
        paymentMode: input.paymentMode,
        note: input.note,
        recordedBy: input.recordedBy,
        activeTenants: tenantsRef.current,
        movedOutTenants: movedOutTenantsRef.current,
        financialRecords: financialRecordsRef.current,
        currentOwnerId: currentOwnerIdRef.current,
        isDemoMode: demoMode,
        createRefundId: () => {
          dueIdCounterRef.current += 1;
          return `dep-ref-${Date.now()}-${dueIdCounterRef.current}`;
        },
        formatReceiptNumber,
      });
      if (!plan.ok) {
        return plan;
      }

      financialRecordsRef.current = plan.nextFinancialRecords;
      setFinancialRecords(plan.nextFinancialRecords);

      return {
        ok: true,
        createdRecords: [plan.refundRecord],
        remainingHeld: plan.remainingHeld,
        refundId: plan.refundId,
      };
    },
    [demoMode]
  );
  const ensureSecurityDepositDue = useCallback((tenantId: string): MockFinancialRecord | null => {
    const tenant = tenantsRef.current.find((item) => item.id === tenantId);
    if (!tenant) return null;

    const existingOutstanding = financialRecordsRef.current.find(
      (record) =>
        record.tenantId === tenant.id &&
        record.propertyId === tenant.propertyId &&
        record.type === 'due' &&
        record.category === 'Security Deposit' &&
        getRecordAmountPaise(record) > 0
    );
    if (existingOutstanding) {
      return existingOutstanding;
    }

    const created = buildMissingSecurityDepositDueForTenant({
      tenant,
      existingRecords: financialRecordsRef.current,
    });
    if (!created) return null;

    const nextRecords = [created, ...financialRecordsRef.current];
    financialRecordsRef.current = nextRecords;
    setFinancialRecords(nextRecords);
    return created;
  }, []);

  const reconcileRecurringDues = useCallback((): MockFinancialRecord[] => {
    const result = backfillAndReconcileWorkspaceDues({
      tenants: tenantsRef.current,
      movedOutTenants: movedOutTenantsRef.current,
      financialRecords: financialRecordsRef.current,
      includeRecurringCurrentCycle: true,
    });
    if (result.changed) {
      financialRecordsRef.current = result.financialRecords;
      setFinancialRecords(result.financialRecords);
    }
    return result.addedRecords;
  }, []);

  useEffect(() => {
    if (demoMode || !shouldPersistLocally) return;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        reconcileRecurringDues();
      }
    });
    return () => {
      subscription.remove();
    };
  }, [demoMode, reconcileRecurringDues, shouldPersistLocally]);
  const createStaffInvitation = useCallback(
    (
      input: CreateStaffInvitationInput
    ): StaffActionResult<{ invitation: StaffInvitation; staffMember: MockStaffMember }> => {
      const expectedOwnerId = demoMode ? DEMO_OWNER_ID : currentOwnerIdRef.current;
      if (!expectedOwnerId) {
        return {
          ok: false,
          code: 'owner_auth_required',
          message: 'Please sign in as the property owner before creating a staff invitation.',
        };
      }
      const requestedOwnerId = typeof input.ownerId === 'string' ? input.ownerId.trim() : '';
      if (!requestedOwnerId || requestedOwnerId === 'local-owner') {
        return {
          ok: false,
          code: 'owner_auth_required',
          message: 'Please sign in as the property owner before creating a staff invitation.',
        };
      }
      if (requestedOwnerId !== expectedOwnerId) {
        return {
          ok: false,
          code: 'owner_mismatch',
          message: 'Invitation owner does not match the active workspace account.',
        };
      }

      staffIdCounterRef.current += 1;
      const suffix = `${Date.now()}-${staffIdCounterRef.current}`;
      const result = buildInvitationAndStaffRecords({
        input: { ...input, ownerId: expectedOwnerId },
        existingInvitations: staffInvitationsRef.current,
        existingStaff: staffRef.current,
        allPropertyIds: propertiesRef.current.map((p) => p.id),
        invitationId: `inv-${suffix}`,
        staffMemberId: `staff-${suffix}`,
        expectedOwnerId,
      });
      if (!result.ok) {
        return result;
      }

      const nextInvitations = [result.data.invitation, ...staffInvitationsRef.current];
      const nextStaff = [result.data.staffMember, ...staffRef.current];
      staffInvitationsRef.current = nextInvitations;
      staffRef.current = nextStaff;
      setStaffInvitations(nextInvitations);
      setStaff(nextStaff);
      return result;
    },
    [demoMode]
  );

  const resendStaffInvitation = useCallback(
    (invitationId: string): StaffActionResult<StaffInvitation> => {
      const target = staffInvitationsRef.current.find((inv) => inv.id === invitationId);
      if (!target) {
        return { ok: false, code: 'not_found', message: 'Invitation not found.' };
      }
      if (target.invitationStatus === 'accepted') {
        return {
          ok: false,
          code: 'already_accepted',
          message: 'This invitation has already been accepted.',
        };
      }
      const nowIso = new Date().toISOString();
      const newExpiresIso = new Date(
        Date.now() + INVITATION_TTL_DAYS * 24 * 60 * 60 * 1000
      ).toISOString();
      const updatedInvitation: StaffInvitation = {
        ...target,
        invitationStatus: 'pending',
        expiresAt: newExpiresIso,
        revokedAt: undefined,
        declinedAt: undefined,
        lastSimulatedResendAt: nowIso,
      };
      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.id === invitationId ? updatedInvitation : inv
      );
      const nextStaff = staffRef.current.map((member) =>
        member.id === target.staffMemberId
          ? { ...member, status: 'pending_invitation' as const, updatedAt: nowIso }
          : member
      );
      staffInvitationsRef.current = nextInvitations;
      staffRef.current = nextStaff;
      setStaffInvitations(nextInvitations);
      setStaff(nextStaff);
      return { ok: true, data: updatedInvitation };
    },
    []
  );

  const revokeStaffInvitation = useCallback(
    (invitationId: string): StaffActionResult<StaffInvitation> => {
      const target = staffInvitationsRef.current.find((inv) => inv.id === invitationId);
      if (!target) {
        return { ok: false, code: 'not_found', message: 'Invitation not found.' };
      }
      if (target.invitationStatus === 'accepted') {
        return {
          ok: false,
          code: 'already_accepted',
          message: 'Accepted invitations must be removed from Staff Details instead.',
        };
      }
      const nowIso = new Date().toISOString();
      const updatedInvitation: StaffInvitation = {
        ...target,
        invitationStatus: 'revoked',
        revokedAt: nowIso,
      };
      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.id === invitationId ? updatedInvitation : inv
      );
      const nextStaff = staffRef.current.map((member) =>
        member.id === target.staffMemberId
          ? { ...member, status: 'revoked' as const, updatedAt: nowIso }
          : member
      );
      staffInvitationsRef.current = nextInvitations;
      staffRef.current = nextStaff;
      setStaffInvitations(nextInvitations);
      setStaff(nextStaff);
      return { ok: true, data: updatedInvitation };
    },
    []
  );

  const acceptStaffInvitation = useCallback(
    (params: {
      invitationId: string;
      authenticatedEmail: string;
      authenticatedUserId?: string;
    }): StaffActionResult<{
      invitation: StaffInvitation;
      membership: StaffMembership;
      staffMember: MockStaffMember;
    }> => {
      const target = staffInvitationsRef.current.find(
        (inv) => inv.id === params.invitationId
      );
      if (!target) {
        return { ok: false, code: 'not_found', message: 'Invitation not found.' };
      }
      const existingMembership =
        staffMembershipsRef.current.find(
          (m) => m.staffMemberId === target.staffMemberId
        ) ?? null;

      staffIdCounterRef.current += 1;
      const evalResult = evaluateInvitationAcceptance({
        invitation: target,
        authenticatedEmail: params.authenticatedEmail,
        authenticatedUserId: params.authenticatedUserId,
        existingMembership,
        membershipId: `mem-${Date.now()}-${staffIdCounterRef.current}`,
      });
      if (!evalResult.ok) {
        if (evalResult.code === 'expired') {
          const nextInvitations = staffInvitationsRef.current.map((inv) =>
            inv.id === target.id ? { ...inv, invitationStatus: 'expired' as const } : inv
          );
          const nextStaff = staffRef.current.map((m) =>
            m.id === target.staffMemberId ? { ...m, status: 'expired' as const } : m
          );
          staffInvitationsRef.current = nextInvitations;
          staffRef.current = nextStaff;
          setStaffInvitations(nextInvitations);
          setStaff(nextStaff);
        }
        return evalResult;
      }

      const { updatedInvitation, membership } = evalResult.data;
      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.id === updatedInvitation.id ? updatedInvitation : inv
      );
      const nextMemberships = existingMembership
        ? staffMembershipsRef.current.map((m) =>
            m.id === membership.id ? membership : m
          )
        : [membership, ...staffMembershipsRef.current];

      let updatedStaffMember: MockStaffMember | null = null;
      const nextStaff = staffRef.current.map((member) => {
        if (member.id !== updatedInvitation.staffMemberId) return member;
        updatedStaffMember = {
          ...member,
          status: 'active',
          permissions: { ...membership.permissions },
          assignedPropertyIds: [...membership.propertyIds],
          allPropertiesAccess: membership.allPropertiesAccess,
          updatedAt: updatedInvitation.acceptedAt,
        };
        return updatedStaffMember;
      });
      if (!updatedStaffMember) {
        updatedStaffMember = {
          id: updatedInvitation.staffMemberId,
          ownerId: updatedInvitation.ownerId,
          propertyId: updatedInvitation.propertyIds[0] ?? '',
          assignedPropertyIds: [...updatedInvitation.propertyIds],
          allPropertiesAccess: updatedInvitation.allPropertiesAccess,
          name: updatedInvitation.fullName,
          email: updatedInvitation.email,
          normalizedEmail: updatedInvitation.normalizedEmail,
          roleId: updatedInvitation.roleId,
          role: updatedInvitation.roleName,
          customRole: updatedInvitation.customRole,
          staffType: updatedInvitation.staffType,
          phone: updatedInvitation.phone,
          whatsappNumber: updatedInvitation.whatsappNumber,
          whatsappSameAsPhone: updatedInvitation.whatsappSameAsPhone,
          monthlySalary: updatedInvitation.monthlySalary,
          monthlySalaryPaise: updatedInvitation.monthlySalary * 100,
          status: 'active',
          avatarUri: updatedInvitation.avatarUri,
          permissions: { ...membership.permissions },
          invitationId: updatedInvitation.id,
          createdAt: updatedInvitation.createdAt,
          updatedAt: updatedInvitation.acceptedAt,
        };
        nextStaff.unshift(updatedStaffMember);
      }

      staffInvitationsRef.current = nextInvitations;
      staffMembershipsRef.current = nextMemberships;
      staffRef.current = nextStaff;
      setStaffInvitations(nextInvitations);
      setStaffMemberships(nextMemberships);
      setStaff(nextStaff);

      return {
        ok: true,
        data: {
          invitation: updatedInvitation,
          membership,
          staffMember: updatedStaffMember,
        },
      };
    },
    []
  );

  const declineStaffInvitation = useCallback(
    (params: {
      invitationId: string;
      authenticatedEmail: string;
    }): StaffActionResult<{ invitation: StaffInvitation; staffMember: MockStaffMember }> => {
      const target = staffInvitationsRef.current.find(
        (inv) => inv.id === params.invitationId
      );
      if (!target) {
        return { ok: false, code: 'not_found', message: 'Invitation not found.' };
      }
      const evalResult = evaluateInvitationDecline({
        invitation: target,
        authenticatedEmail: params.authenticatedEmail,
      });
      if (!evalResult.ok) {
        return evalResult;
      }

      const updatedInvitation = evalResult.data;
      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.id === updatedInvitation.id ? updatedInvitation : inv
      );
      let updatedStaffMember: MockStaffMember | null = null;
      const nextStaff = staffRef.current.map((member) => {
        if (member.id !== updatedInvitation.staffMemberId) return member;
        updatedStaffMember = {
          ...member,
          status: 'declined',
          assignedPropertyIds: [],
          allPropertiesAccess: false,
          updatedAt: updatedInvitation.declinedAt,
        };
        return updatedStaffMember;
      });
      staffInvitationsRef.current = nextInvitations;
      staffRef.current = nextStaff;
      setStaffInvitations(nextInvitations);
      setStaff(nextStaff);

      const resolvedMember =
        updatedStaffMember ??
        staffRef.current.find((m) => m.id === updatedInvitation.staffMemberId)!;
      return {
        ok: true,
        data: { invitation: updatedInvitation, staffMember: resolvedMember },
      };
    },
    []
  );

  const addCustomStaffRole = useCallback(
    (input: {
      roleName: string;
      staffType: StaffType;
      description?: string;
      defaultPermissions: StaffPermissions;
    }): StaffRoleConfig => {
      staffIdCounterRef.current += 1;
      const created: StaffRoleConfig = {
        id: `custom_${input.staffType}_${Date.now()}_${staffIdCounterRef.current}`,
        roleName: input.roleName.trim(),
        staffType: input.staffType,
        description: input.description?.trim() || 'Custom staff role',
        defaultPermissions: { ...input.defaultPermissions },
        isSystemRole: false,
        isCustomRole: true,
      };
      const nextRoles = [...customStaffRolesRef.current, created];
      customStaffRolesRef.current = nextRoles;
      setCustomStaffRoles(nextRoles);
      return created;
    },
    []
  );

  const addStaff = useCallback((input: AddStaffInput): MockStaffMember => {
    staffIdCounterRef.current += 1;
    const id = `staff-${Date.now()}-${staffIdCounterRef.current}`;
    const phoneDigits = input.phone ? sanitizePhoneDigits10(input.phone) : '';
    const waDigits = input.whatsappSameAsPhone
      ? phoneDigits
      : input.whatsappNumber
        ? sanitizePhoneDigits10(input.whatsappNumber)
        : '';
    const formattedPhone = phoneDigits.length === 10 ? `+91 ${phoneDigits}` : undefined;
    const formattedWa =
      waDigits.length === 10 ? `+91 ${waDigits}` : formattedPhone;
    const allIds = propertiesRef.current.map((p) => p.id);
    const requestedAllAccess =
      input.allPropertiesAccess === true ||
      (!input.propertyId && (!input.assignedPropertyIds || input.assignedPropertyIds.length === 0));
    const normalizedAssigned = requestedAllAccess
      ? allIds
      : Array.from(
          new Set(
            (
              input.assignedPropertyIds ??
              (input.propertyId && input.propertyId !== ALL_PROPERTIES_ID
                ? [input.propertyId]
                : [])
            ).filter((propId) => propId && propId !== ALL_PROPERTIES_ID)
          )
        );
    const primaryPropertyId =
      normalizedAssigned[0] ??
      (input.propertyId && input.propertyId !== ALL_PROPERTIES_ID
        ? input.propertyId
        : (allIds[0] ?? ''));
    const safeSalary = Number.isFinite(input.monthlySalary)
      ? Math.max(0, Math.round(input.monthlySalary))
      : 0;
    const normalizedEmail = input.email ? normalizeEmail(input.email) : undefined;
    const resolvedPermissions =
      input.permissions ??
      getDefaultPermissionsForRole(
        input.roleId ?? input.role,
        input.staffType,
        customStaffRolesRef.current
      );

    const staffOwnerId = currentOwnerIdRef.current;
    const created: MockStaffMember = {
      id,
      ...(staffOwnerId ? { ownerId: staffOwnerId } : {}),
      propertyId: primaryPropertyId,
      assignedPropertyIds: normalizedAssigned,
      allPropertiesAccess: requestedAllAccess,
      name: input.name.trim(),
      email: input.email?.trim() || undefined,
      normalizedEmail,
      roleId: input.roleId,
      role: input.role.trim(),
      customRole:
        input.role === 'Custom Role' || input.role === 'Other'
          ? input.customRole?.trim() || undefined
          : undefined,
      staffType: input.staffType,
      phone: formattedPhone,
      whatsappNumber: formattedWa,
      whatsappSameAsPhone: input.whatsappSameAsPhone,
      monthlySalary: safeSalary,
      monthlySalaryPaise: safeSalary * 100,
      status: input.status ?? 'active',
      avatarUri: input.avatarUri?.trim() || undefined,
      permissions: { ...resolvedPermissions },
      requiresEmailSetup: !normalizedEmail,
      createdAt: new Date().toISOString(),
    };

    const nextStaff = [created, ...staffRef.current];
    staffRef.current = nextStaff;
    setStaff(nextStaff);
    return created;
  }, []);

  const updateStaff = useCallback(
    (staffId: string, patch: UpdateStaffInput): MockStaffMember | null => {
      let updated: MockStaffMember | null = null;
      const nowIso = new Date().toISOString();
      const nextStaff = staffRef.current.map((member) => {
        if (member.id !== staffId) return member;
        const nextPhoneRaw = patch.phone !== undefined ? patch.phone : (member.phone ?? '');
        const phoneDigits = nextPhoneRaw ? sanitizePhoneDigits10(nextPhoneRaw) : '';
        const formattedPhone = phoneDigits.length === 10 ? `+91 ${phoneDigits}` : undefined;
        const nextSameAsPhone = patch.whatsappSameAsPhone ?? member.whatsappSameAsPhone ?? true;
        const nextWaRaw = nextSameAsPhone
          ? formattedPhone ?? ''
          : patch.whatsappNumber !== undefined
            ? patch.whatsappNumber
            : (member.whatsappNumber ?? '');
        const waDigits = nextWaRaw ? sanitizePhoneDigits10(nextWaRaw) : '';
        const formattedWa =
          waDigits.length === 10 ? `+91 ${waDigits}` : formattedPhone;
        const nextSalary =
          typeof patch.monthlySalary === 'number' && Number.isFinite(patch.monthlySalary)
            ? Math.max(0, Math.round(patch.monthlySalary))
            : (member.monthlySalary ?? 0);
        const nextRole = patch.role !== undefined ? patch.role.trim() : member.role;
        const nextCustomRole =
          nextRole === 'Custom Role' || nextRole === 'Other'
            ? (patch.customRole !== undefined ? patch.customRole.trim() : member.customRole) ||
              undefined
            : undefined;
        const nextEmailRaw = patch.email !== undefined ? patch.email.trim() : (member.email ?? '');
        const nextNormalizedEmail = nextEmailRaw ? normalizeEmail(nextEmailRaw) : undefined;

        updated = {
          ...member,
          name: patch.name !== undefined ? patch.name.trim() : member.name,
          email: nextEmailRaw || undefined,
          normalizedEmail: nextNormalizedEmail,
          requiresEmailSetup: !nextNormalizedEmail,
          phone: formattedPhone,
          whatsappNumber: formattedWa,
          whatsappSameAsPhone: nextSameAsPhone,
          monthlySalary: nextSalary,
          monthlySalaryPaise: nextSalary * 100,
          staffType: patch.staffType ?? member.staffType,
          roleId: patch.roleId ?? member.roleId,
          role: nextRole,
          customRole: nextCustomRole,
          status: patch.status ?? member.status ?? 'active',
          avatarUri:
            patch.avatarUri !== undefined
              ? patch.avatarUri.trim() || undefined
              : member.avatarUri,
          permissions: patch.permissions ? { ...patch.permissions } : member.permissions,
          updatedAt: nowIso,
        };
        return updated;
      });
      if (!updated) return null;
      const finalUpdated = updated as MockStaffMember;
      staffRef.current = nextStaff;
      setStaff(nextStaff);

      // Keep linked membership & pending invitation in sync cleanly
      const nextMemberships = staffMembershipsRef.current.map((mem) =>
        mem.staffMemberId === staffId
          ? {
              ...mem,
              email: finalUpdated.email ?? mem.email,
              normalizedEmail: finalUpdated.normalizedEmail ?? mem.normalizedEmail,
              roleId: finalUpdated.roleId ?? mem.roleId,
              roleName:
                (finalUpdated.role === 'Custom Role' || finalUpdated.role === 'Other') &&
                finalUpdated.customRole
                  ? finalUpdated.customRole
                  : finalUpdated.role,
              staffType: finalUpdated.staffType ?? mem.staffType,
              permissions: finalUpdated.permissions
                ? { ...finalUpdated.permissions }
                : mem.permissions,
              status:
                finalUpdated.status === 'inactive'
                  ? ('inactive' as const)
                  : finalUpdated.status === 'removed' || finalUpdated.status === 'revoked'
                    ? ('revoked' as const)
                    : mem.status,
            }
          : mem
      );
      staffMembershipsRef.current = nextMemberships;
      setStaffMemberships(nextMemberships);

      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.staffMemberId === staffId && inv.invitationStatus === 'pending'
          ? {
              ...inv,
              fullName: finalUpdated.name,
              email: finalUpdated.email ?? inv.email,
              normalizedEmail: finalUpdated.normalizedEmail ?? inv.normalizedEmail,
              phone: finalUpdated.phone,
              whatsappNumber: finalUpdated.whatsappNumber,
              monthlySalary: finalUpdated.monthlySalary ?? inv.monthlySalary,
              staffType: finalUpdated.staffType ?? inv.staffType,
              roleId: finalUpdated.roleId ?? inv.roleId,
              roleName: finalUpdated.role,
              customRole: finalUpdated.customRole,
              permissions: finalUpdated.permissions
                ? { ...finalUpdated.permissions }
                : inv.permissions,
            }
          : inv
      );
      staffInvitationsRef.current = nextInvitations;
      setStaffInvitations(nextInvitations);

      return finalUpdated;
    },
    []
  );

  const updateStaffPropertyAccess = useCallback(
    (
      staffId: string,
      access: { allPropertiesAccess: boolean; assignedPropertyIds: readonly string[] }
    ): MockStaffMember | null => {
      let updated: MockStaffMember | null = null;
      const validIds = new Set(propertiesRef.current.map((p) => p.id));
      const cleanIds = Array.from(
        new Set(access.assignedPropertyIds.filter((id) => validIds.has(id)))
      );
      const nowIso = new Date().toISOString();
      const nextStaff = staffRef.current.map((member) => {
        if (member.id !== staffId) return member;
        const primaryPropertyId =
          cleanIds[0] ?? (access.allPropertiesAccess ? (propertiesRef.current[0]?.id ?? '') : '');
        updated = {
          ...member,
          propertyId: primaryPropertyId,
          assignedPropertyIds: cleanIds,
          allPropertiesAccess: access.allPropertiesAccess,
          updatedAt: nowIso,
        };
        return updated;
      });
      if (!updated) return null;
      staffRef.current = nextStaff;
      setStaff(nextStaff);

      const nextMemberships = staffMembershipsRef.current.map((mem) =>
        mem.staffMemberId === staffId
          ? {
              ...mem,
              propertyIds: cleanIds,
              allPropertiesAccess: access.allPropertiesAccess,
            }
          : mem
      );
      staffMembershipsRef.current = nextMemberships;
      setStaffMemberships(nextMemberships);

      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.staffMemberId === staffId && inv.invitationStatus === 'pending'
          ? {
              ...inv,
              propertyIds: cleanIds,
              allPropertiesAccess: access.allPropertiesAccess,
            }
          : inv
      );
      staffInvitationsRef.current = nextInvitations;
      setStaffInvitations(nextInvitations);

      return updated;
    },
    []
  );

  const updateStaffPermissions = useCallback(
    (staffId: string, permissions: StaffPermissions): MockStaffMember | null => {
      let updated: MockStaffMember | null = null;
      const nowIso = new Date().toISOString();
      const nextStaff = staffRef.current.map((member) => {
        if (member.id !== staffId) return member;
        updated = {
          ...member,
          permissions: { ...permissions },
          updatedAt: nowIso,
        };
        return updated;
      });
      if (!updated) return null;
      staffRef.current = nextStaff;
      setStaff(nextStaff);

      const nextMemberships = staffMembershipsRef.current.map((mem) =>
        mem.staffMemberId === staffId
          ? { ...mem, permissions: { ...permissions } }
          : mem
      );
      staffMembershipsRef.current = nextMemberships;
      setStaffMemberships(nextMemberships);

      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.staffMemberId === staffId && inv.invitationStatus === 'pending'
          ? { ...inv, permissions: { ...permissions } }
          : inv
      );
      staffInvitationsRef.current = nextInvitations;
      setStaffInvitations(nextInvitations);

      return updated;
    },
    []
  );

  /**
   * Revokes access and marks staff as removed while preserving the historical
   * staff record and ALL financial transaction history (never deletes ledger data).
   */
  const removeStaff = useCallback(
    (staffId: string): { ok: true } | { ok: false; message: string } => {
      const target = staffRef.current.find((member) => member.id === staffId);
      if (!target) {
        return { ok: false, message: 'Staff member not found.' };
      }
      const nowIso = new Date().toISOString();
      const nextStaff = staffRef.current.map((member) =>
        member.id === staffId
          ? {
              ...member,
              status: 'removed' as const,
              assignedPropertyIds: [],
              allPropertiesAccess: false,
              updatedAt: nowIso,
            }
          : member
      );
      const nextMemberships = staffMembershipsRef.current.map((mem) =>
        mem.staffMemberId === staffId
          ? {
              ...mem,
              status: 'revoked' as const,
              propertyIds: [],
              allPropertiesAccess: false,
              revokedAt: nowIso,
            }
          : mem
      );
      const nextInvitations = staffInvitationsRef.current.map((inv) =>
        inv.staffMemberId === staffId && inv.invitationStatus === 'pending'
          ? {
              ...inv,
              invitationStatus: 'revoked' as const,
              revokedAt: nowIso,
            }
          : inv
      );
      staffRef.current = nextStaff;
      staffMembershipsRef.current = nextMemberships;
      staffInvitationsRef.current = nextInvitations;
      setStaff(nextStaff);
      setStaffMemberships(nextMemberships);
      setStaffInvitations(nextInvitations);
      setSimulatedMembershipId((current) => {
        const mem = nextMemberships.find((m) => m.id === current);
        return mem && mem.staffMemberId === staffId ? null : current;
      });
      return { ok: true };
    },
    []
  );

  const activeStaffMembership = useMemo(() => {
    if (!simulatedMembershipId) return null;
    const found = staffMemberships.find((m) => m.id === simulatedMembershipId);
    if (!found || found.status !== 'active') return null;
    return found;
  }, [simulatedMembershipId, staffMemberships]);

  const activeStaffMember = useMemo(() => {
    if (!activeStaffMembership) return null;
    return staff.find((m) => m.id === activeStaffMembership.staffMemberId) ?? null;
  }, [activeStaffMembership, staff]);

  const hasStaffPermission = useCallback(
    (permissionKey: StaffPermissionKey): boolean =>
      evaluateStaffPermission(activeStaffMembership, permissionKey),
    [activeStaffMembership]
  );

  const startStaffSimulation = useCallback((membershipId: string): boolean => {
    const found = staffMembershipsRef.current.find(
      (m) => m.id === membershipId && m.status === 'active'
    );
    if (!found) return false;
    setSimulatedMembershipId(found.id);
    if (!found.allPropertiesAccess && found.propertyIds.length > 0) {
      setSelectedPropertyId(found.propertyIds[0]);
    }
    return true;
  }, []);

  const exitStaffSimulation = useCallback(() => {
    setSimulatedMembershipId(null);
  }, []);

  const financeSection: FinanceSection =
    activeFinanceTab === 'refunds' ? 'due' : activeFinanceTab;

  const value = useMemo<PropertyContextValue>(() => {
    const selectedProperty =
      selectedPropertyId === ALL_PROPERTIES_ID
        ? null
        : (properties.find((p) => p.id === selectedPropertyId) ?? null);

    let selectedPropertyLabel = 'All Properties';
    if (properties.length === 0) {
      selectedPropertyLabel = 'No Properties';
    } else if (selectedProperty) {
      selectedPropertyLabel = selectedProperty.name;
    }

    return {
      isDemoMode: demoMode,
      workspaceScopeKey,
      isWorkspaceReady,
      legacyMigrationStatus,
      legacyMigrationIssues,
      properties,
      rooms,
      tenants,
      staff,
      staffInvitations,
      staffMemberships,
      customStaffRoles,
      activeStaffMembership,
      activeStaffMember,
      hasStaffPermission,
      startStaffSimulation,
      exitStaffSimulation,
      activeTenantStatuses,
      movedOutTenants,
      tenancyHistory,
      bookings,
      tenantFoundationIssues,
      selectedPropertyId:
        selectedPropertyId === ALL_PROPERTIES_ID || selectedProperty
          ? selectedPropertyId
          : ALL_PROPERTIES_ID,
      selectedProperty,
      selectedPropertyLabel,
      selectProperty,
      addProperty,
      getRoomById,
      addRoom,
      updateRoom,
      deleteRoom,
      addTenant,
      addBooking,
      updateBooking,
      acceptBooking,
      acceptAndMoveInBooking,
      cancelBooking,
      updateTenant,
      deleteTenant,
      checkOutTenant,
      moveTenantToRoom,
      createStaffInvitation,
      resendStaffInvitation,
      revokeStaffInvitation,
      acceptStaffInvitation,
      declineStaffInvitation,
      addCustomStaffRole,
      addStaff,
      updateStaff,
      updateStaffPropertyAccess,
      updateStaffPermissions,
      removeStaff,
      getCustomFloorForProperty,
      setCustomFloorForProperty,
      getCustomAmenitiesForProperty,
      addCustomAmenityForProperty,
      isAddPropertyModalOpen,
      openAddPropertyModal,
      closeAddPropertyModal,
      financeSection,
      setFinanceSection,
      activeFinanceTab,
      setActiveFinanceTab,
      financialRecords,
      addMockDue,
      recordPaymentForDue,
      markDueAsPaid,
      updateMockDue,
      deleteMockDue,
      updateCollection,
      deleteCollection,
      adjustDepositForDues,
      recordDepositRefund,
      ensureSecurityDepositDue,
      reconcileRecurringDues,
    };
  }, [
    demoMode,
    workspaceScopeKey,
    isWorkspaceReady,
    legacyMigrationStatus,
    legacyMigrationIssues,
    properties,
    rooms,
    tenants,
    staff,
    staffInvitations,
    staffMemberships,
    customStaffRoles,
    activeStaffMembership,
    activeStaffMember,
    hasStaffPermission,
    startStaffSimulation,
    exitStaffSimulation,
    activeTenantStatuses,
    movedOutTenants,
    tenancyHistory,
    bookings,
    tenantFoundationIssues,
    selectedPropertyId,
    selectProperty,
    addProperty,
    getRoomById,
    addRoom,
    updateRoom,
    deleteRoom,
    addTenant,
    addBooking,
    updateBooking,
    acceptBooking,
    acceptAndMoveInBooking,
    cancelBooking,
    updateTenant,
    deleteTenant,
    checkOutTenant,
    moveTenantToRoom,
    createStaffInvitation,
    resendStaffInvitation,
    revokeStaffInvitation,
    acceptStaffInvitation,
    declineStaffInvitation,
    addCustomStaffRole,
    addStaff,
    updateStaff,
    updateStaffPropertyAccess,
    updateStaffPermissions,
    removeStaff,
    getCustomFloorForProperty,
    setCustomFloorForProperty,
    getCustomAmenitiesForProperty,
    addCustomAmenityForProperty,
    isAddPropertyModalOpen,
    openAddPropertyModal,
    closeAddPropertyModal,
    financeSection,
    setFinanceSection,
    activeFinanceTab,
    setActiveFinanceTab,
    financialRecords,
    addMockDue,
    recordPaymentForDue,
    markDueAsPaid,
    updateMockDue,
    deleteMockDue,
    updateCollection,
    deleteCollection,
    adjustDepositForDues,
    recordDepositRefund,
    ensureSecurityDepositDue,
    reconcileRecurringDues,
  ]);

  return <PropertyContext.Provider value={value}>{children}</PropertyContext.Provider>;
}

export function usePropertySelection() {
  const context = useContext(PropertyContext);
  if (!context) {
    throw new Error('usePropertySelection must be used within a PropertyProvider');
  }
  return context;
}
