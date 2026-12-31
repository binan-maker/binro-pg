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
  backfillAndReconcileWorkspaceDues,
  buildMissingSecurityDepositDueForTenant,
  createInitialObligationsForNewTenant,
  rupeesToPaiseExact,
} from '@/lib/financial-ledger';
import {
  loadWorkspaceSnapshot,
  saveWorkspaceSnapshot,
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
  allocateFirstAvailableBed,
  resolveActiveTenantsForRoomId,
  syncRoomOccupancies,
  validateTenantForm,
  type TenantFormErrors,
  type TenantFormField,
  type TenantFormStep,
} from '@/lib/tenant-form';
import { deleteTenantAvatar } from '@/lib/tenant-image-storage';
import {
  ALL_PROPERTIES_ID,
  DEPOSIT_PAYMENT_MODE_OPTIONS,
  type AddMockDueInput,
  type AddPropertyInput,
  type AddRoomInput,
  type AddTenantInput,
  type FinanceSection,
  type FinanceTab,
  type MockFinancialRecord,
  type MockProperty,
  type MockRoom,
  type MockStaffMember,
  type MockTenant,
} from '@/types/home';
import type {
  ActiveTenantStatusAssignment,
  AdjustDepositForDuesInput,
  MovedOutTenantRecord,
  RecordDepositRefundInput,
  RecordDuePaymentInput,
  UpdateCollectionInput,
  UpdateMockDueInput,
  UpdateTenantProfileInput,
} from '@/types/tenants';
import { determineDuePeriod, getTodayDateString, isValidDateString } from '@/utils/finance';
import { getActiveTenantsForRoom } from '@/utils/rooms';
import {
  computeTenantDepositBook,
  formatDatePeriodRange,
  formatReceiptNumber,
  getRecordAmountPaise,
  getTenantAllowedPropertyIds,
  paiseToRupees,
} from '@/utils/tenant-details';

const EMPTY_PROPERTIES: readonly MockProperty[] = [];
const EMPTY_ROOMS: readonly MockRoom[] = [];
const EMPTY_TENANTS: readonly MockTenant[] = [];
const EMPTY_STAFF: readonly MockStaffMember[] = [];
const EMPTY_FINANCIAL_RECORDS: readonly MockFinancialRecord[] = [];
const EMPTY_ACTIVE_TENANT_STATUSES: readonly ActiveTenantStatusAssignment[] = [];
const EMPTY_MOVED_OUT_TENANTS: readonly MovedOutTenantRecord[] = [];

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
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  staff: readonly MockStaffMember[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  selectedPropertyId: string;
  selectedProperty: MockProperty | null;
  selectedPropertyLabel: string;
  selectProperty: (propertyId: string) => void;
  addProperty: (input: AddPropertyInput) => MockProperty;
  getRoomById: (roomId: string) => MockRoom | null;
  addRoom: (input: AddRoomInput) => MockRoom;
  updateRoom: (roomId: string, input: AddRoomInput) => MockRoom;
  deleteRoom: (roomId: string) => DeleteRoomResult;
  addTenant: (input: AddTenantInput) => AddTenantResult;
  updateTenant: (tenantId: string, patch: UpdateTenantProfileInput) => TenantActionResult;
  deleteTenant: (tenantId: string) => { ok: true } | { ok: false; message: string };
  checkOutTenant: (tenantId: string) => { ok: true } | { ok: false; message: string };
  moveTenantToRoom: (tenantId: string, targetRoomId: string) => MoveTenantResult;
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
}: {
  children: ReactNode;
  demoMode?: boolean;
  initialProperties?: readonly MockProperty[];
  initialRooms?: readonly MockRoom[];
  initialTenants?: readonly MockTenant[];
  initialFinancialRecords?: readonly MockFinancialRecord[];
}) {
  const effectiveInitialProperties =
    initialProperties ?? (demoMode ? MOCK_PROPERTIES : EMPTY_PROPERTIES);
  const effectiveInitialRooms =
    initialRooms ?? (demoMode ? MOCK_ROOMS : EMPTY_ROOMS);
  const effectiveInitialTenants =
    initialTenants ?? (demoMode ? MOCK_TENANTS : EMPTY_TENANTS);
  const effectiveInitialFinancialRecords =
    initialFinancialRecords ?? (demoMode ? MOCK_FINANCIAL_RECORDS : EMPTY_FINANCIAL_RECORDS);
  const staff = demoMode ? MOCK_STAFF : EMPTY_STAFF;
  const effectiveInitialActiveStatuses = demoMode
    ? MOCK_ACTIVE_TENANT_STATUSES
    : EMPTY_ACTIVE_TENANT_STATUSES;
  const effectiveInitialMovedOut = demoMode ? MOCK_MOVED_OUT_TENANTS : EMPTY_MOVED_OUT_TENANTS;

  const propertyIdCounterRef = useRef(0);
  const roomIdCounterRef = useRef(0);
  const tenantIdCounterRef = useRef(0);
  const dueIdCounterRef = useRef(0);

  const shouldPersistLocally =
    initialProperties === undefined &&
    initialRooms === undefined &&
    initialTenants === undefined &&
    initialFinancialRecords === undefined;
  const workspaceScopeKey = demoMode ? 'demo' : 'live';

  const initialSnapshotRef = useRef<ReturnType<typeof loadWorkspaceSnapshot> | undefined>(undefined);
  if (initialSnapshotRef.current === undefined) {
    initialSnapshotRef.current = shouldPersistLocally
      ? loadWorkspaceSnapshot(workspaceScopeKey)
      : null;
  }
  const initialSnapshot = initialSnapshotRef.current;

  const [properties, setProperties] = useState<readonly MockProperty[]>(
    initialSnapshot?.properties ?? effectiveInitialProperties
  );
  const [rooms, setRooms] = useState<readonly MockRoom[]>(
    initialSnapshot?.rooms ?? effectiveInitialRooms
  );
  const [tenants, setTenants] = useState<readonly MockTenant[]>(
    initialSnapshot?.tenants ?? effectiveInitialTenants
  );
  const [activeTenantStatuses, setActiveTenantStatuses] = useState<
    readonly ActiveTenantStatusAssignment[]
  >(initialSnapshot?.activeTenantStatuses ?? effectiveInitialActiveStatuses);
  const [movedOutTenants, setMovedOutTenants] = useState<readonly MovedOutTenantRecord[]>(
    initialSnapshot?.movedOutTenants ?? effectiveInitialMovedOut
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
    const baseTenants = initialSnapshot?.tenants ?? effectiveInitialTenants;
    const baseMovedOut = initialSnapshot?.movedOutTenants ?? effectiveInitialMovedOut;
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
  const activeTenantStatusesRef = useRef(activeTenantStatuses);
  const movedOutTenantsRef = useRef(movedOutTenants);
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
    activeTenantStatusesRef.current = activeTenantStatuses;
  }, [activeTenantStatuses]);

  useEffect(() => {
    movedOutTenantsRef.current = movedOutTenants;
  }, [movedOutTenants]);

  useEffect(() => {
    financialRecordsRef.current = financialRecords;
  }, [financialRecords]);

  useEffect(() => {
    customFloorByPropertyRef.current = customFloorByProperty;
  }, [customFloorByProperty]);

  useEffect(() => {
    customAmenitiesByPropertyRef.current = customAmenitiesByProperty;
  }, [customAmenitiesByProperty]);

  useEffect(() => {
    if (!shouldPersistLocally) return;
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      if (!initialFinancialStateRef.current?.didBackfill) {
        return;
      }
    }
    saveWorkspaceSnapshot(workspaceScopeKey, {
      properties,
      rooms,
      tenants,
      activeTenantStatuses,
      movedOutTenants,
      financialRecords,
      customFloorByProperty,
      customAmenitiesByProperty,
      selectedPropertyId,
    });
  }, [
    shouldPersistLocally,
    workspaceScopeKey,
    properties,
    rooms,
    tenants,
    activeTenantStatuses,
    movedOutTenants,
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
    const newProperty: MockProperty = {
      id: `prop-${Date.now()}-${propertyIdCounterRef.current}`,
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
    const newRoom: MockRoom = {
      id: nextId,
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
    (input: AddTenantInput): AddTenantResult => {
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
      const targetRoom = roomsRef.current.find(
        (room) => room.id === data.roomId && room.propertyId === data.propertyId
      );
      if (!targetRoom) {
        return {
          ok: false,
          message: 'Selected room could not be found.',
          errors: { roomId: 'Select an available room for this property.' },
          firstInvalidStep: 2,
          firstInvalidField: 'roomId',
        };
      }

      const activeInRoom = resolveActiveTenantsForRoomId(
        targetRoom,
        roomsRef.current,
        tenantsRef.current,
        movedOutTenants,
        excludedIds
      );
      const allocation = allocateFirstAvailableBed(targetRoom, activeInRoom);
      if (!allocation.ok) {
        return {
          ok: false,
          message: allocation.error,
          errors: { roomId: allocation.error },
          firstInvalidStep: 2,
          firstInvalidField: 'roomId',
        };
      }

      tenantIdCounterRef.current += 1;
      const tenantId = `tenant-${Date.now()}-${tenantIdCounterRef.current}`;
      const newTenant: MockTenant = {
        id: tenantId,
        propertyId: data.propertyId,
        roomId: targetRoom.id,
        roomNumber: targetRoom.roomNumber,
        bedLabel: allocation.bedLabel,
        name: data.fullName,
        gender: data.gender,
        profession: data.profession,
        isCustomProfession: data.isCustomProfession,
        phoneCountryCode: data.phoneCountryCode,
        phoneNumber: data.phoneNumber,
        phone: data.phone,
        email: data.email,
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
        createdAt: new Date().toISOString(),
      };

      const createdAtISO = new Date().toISOString();
      const initialObligations = createInitialObligationsForNewTenant(newTenant, createdAtISO);

      const extraDueRecords: MockFinancialRecord[] = data.extraDues.map((due) => {
        dueIdCounterRef.current += 1;
        return {
          id: `due-${Date.now()}-${dueIdCounterRef.current}`,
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
        ...initialObligations,
        ...extraDueRecords,
      ];

      const nextTenants = [...tenantsRef.current, newTenant];
      const nextRooms = syncRoomOccupancies(
        roomsRef.current,
        nextTenants,
        movedOutTenants,
        excludedIds
      );

      tenantsRef.current = nextTenants;
      roomsRef.current = nextRooms;
      setTenants(nextTenants);
      setRooms(nextRooms);

      if (createdDueRecords.length > 0) {
        const nextFinancials = [...createdDueRecords, ...financialRecordsRef.current];
        financialRecordsRef.current = nextFinancials;
        setFinancialRecords(nextFinancials);
      }

      return { ok: true, tenant: newTenant, createdDueRecords };
    },
    [demoMode, movedOutTenants]
  );

  const moveTenantToRoom = useCallback(
    (tenantId: string, targetRoomId: string): MoveTenantResult => {
      const tenant = tenantsRef.current.find((item) => item.id === tenantId);
      if (!tenant) {
        return { ok: false, message: 'Tenant not found.' };
      }
      const targetRoom = roomsRef.current.find((room) => room.id === targetRoomId);
      if (!targetRoom) {
        return { ok: false, message: 'Destination room not found.' };
      }
      if (tenant.roomId === targetRoom.id) {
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
      const allocation = allocateFirstAvailableBed(targetRoom, activeInTarget);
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
        propertyId: targetRoom.propertyId,
        previousPropertyIds: prevPropertyIds.size > 0 ? Array.from(prevPropertyIds) : undefined,
        roomId: targetRoom.id,
        roomNumber: targetRoom.roomNumber,
        bedLabel: allocation.bedLabel,
      };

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
      setTenants(nextTenants);
      setRooms(nextRooms);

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
        propertyId: existing.propertyId,
        roomId: existing.roomId,
        name: nextName,
        gender: patch.gender !== undefined ? patch.gender : existing.gender,
        profession: nextProfession,
        isCustomProfession: nextIsCustomProfession,
        phoneCountryCode: nextPhoneCountryCode,
        phoneNumber: nextPhoneNumber,
        phone: nextPhone,
        email: patch.email !== undefined ? patch.email.trim() || undefined : existing.email,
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

      const excludedIds = demoMode ? undefined : MOCK_TENANT_IDS;
      const nextTenants = tenantsRef.current.filter((item) => item.id !== tenantId);
      const nextStatuses = activeTenantStatusesRef.current.filter(
        (item) => item.tenantId !== tenantId
      );
      const nextFinancials = financialRecordsRef.current.filter(
        (record) => !(record.tenantId === tenantId && record.type === 'due')
      );
      const nextRooms = syncRoomOccupancies(
        roomsRef.current,
        nextTenants,
        movedOutTenantsRef.current,
        excludedIds
      );

      tenantsRef.current = nextTenants;
      activeTenantStatusesRef.current = nextStatuses;
      financialRecordsRef.current = nextFinancials;
      roomsRef.current = nextRooms;
      setTenants(nextTenants);
      setActiveTenantStatuses(nextStatuses);
      setFinancialRecords(nextFinancials);
      setRooms(nextRooms);

      if (
        existing.avatarUri &&
        !nextTenants.some((item) => item.avatarUri === existing.avatarUri) &&
        !movedOutTenantsRef.current.some((item) => item.avatarUri === existing.avatarUri)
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
        status: 'moved_out',
      };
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
      roomsRef.current = nextRooms;
      setTenants(nextTenants);
      setActiveTenantStatuses(nextStatuses);
      setMovedOutTenants(nextMovedOut);
      setRooms(nextRooms);
      return { ok: true };
    },
    [demoMode]
  );

  const addMockDue = useCallback((input: AddMockDueInput): MockFinancialRecord => {
    const amountPaise = Math.max(0, rupeesToPaiseExact(input.amount));
    const exactAmount = paiseToRupees(amountPaise);
    const newRecord: MockFinancialRecord = {
      id: `mock-fin-due-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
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

      const collectionRecord: MockFinancialRecord = {
        id: collectionId,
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

      const nextAmountPaise = Math.round(patch.amount * 100);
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

      // Protect deposit accounting integrity if editing a Security Deposit collection.
      if (existing.category === 'Security Deposit' && existing.tenantId) {
        const tenant = tenantsRef.current.find((item) => item.id === existing.tenantId);
        if (tenant) {
          const book = computeTenantDepositBook(tenant, financialRecordsRef.current);
          const nextReceivedPaise = book.receivedPaise - oldAmountPaise + nextAmountPaise;
          if (nextReceivedPaise < book.adjustedPaise + book.refundedPaise) {
            return {
              ok: false,
              message:
                'Cannot reduce this deposit below what has already been adjusted or refunded.',
            };
          }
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
                    ? Math.round(linkedDue.originalAmount * 100)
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
    []
  );

  const deleteCollection = useCallback(
    (collectionId: string): { ok: true } | { ok: false; message: string } => {
      const existing = financialRecordsRef.current.find(
        (record) => record.id === collectionId && record.type === 'collection'
      );
      if (!existing) {
        return { ok: false, message: 'Collection record could not be found.' };
      }

      const amountPaise = getRecordAmountPaise(existing);

      // Protect deposit accounting integrity if deleting a Security Deposit collection.
      if (existing.category === 'Security Deposit' && existing.tenantId) {
        const tenant = tenantsRef.current.find((item) => item.id === existing.tenantId);
        if (tenant) {
          const book = computeTenantDepositBook(tenant, financialRecordsRef.current);
          const nextReceivedPaise = book.receivedPaise - amountPaise;
          if (nextReceivedPaise < book.adjustedPaise + book.refundedPaise) {
            return {
              ok: false,
              message:
                'Cannot delete this deposit receipt because part of it has already been adjusted or refunded.',
            };
          }
        }
      }

      let nextRecords = financialRecordsRef.current.filter((record) => record.id !== collectionId);

      // Restore linked due amount if present, or recreate it if it was previously removed.
      if (existing.relatedDueId) {
        const linkedDueIndex = nextRecords.findIndex(
          (record) => record.id === existing.relatedDueId && record.type === 'due'
        );
        if (linkedDueIndex >= 0) {
          const linkedDue = nextRecords[linkedDueIndex];
          const restoredPaise = getRecordAmountPaise(linkedDue) + amountPaise;
          const originalPaise =
            typeof linkedDue.originalAmountPaise === 'number' &&
            Number.isSafeInteger(linkedDue.originalAmountPaise)
              ? linkedDue.originalAmountPaise
              : typeof linkedDue.originalAmount === 'number'
                ? Math.round(linkedDue.originalAmount * 100)
                : restoredPaise;
          const restoredDue: MockFinancialRecord = {
            ...linkedDue,
            amount: paiseToRupees(restoredPaise),
            amountPaise: restoredPaise,
            paymentStatus: restoredPaise >= originalPaise ? 'due' : 'partial',
          };
          nextRecords = nextRecords.map((record, idx) =>
            idx === linkedDueIndex ? restoredDue : record
          );
        } else {
          const restoredDue: MockFinancialRecord = {
            id: existing.relatedDueId,
            propertyId: existing.propertyId,
            tenantId: existing.tenantId,
            type: 'due',
            period: determineDuePeriod(existing.dueFrom || existing.dueTo || getTodayDateString()),
            amount: paiseToRupees(amountPaise),
            amountPaise,
            originalAmount: paiseToRupees(amountPaise),
            originalAmountPaise: amountPaise,
            category: existing.relatedDueCategory ?? existing.category ?? 'Rent',
            dueFrom: existing.dueFrom,
            dueTo: existing.dueTo,
            description: `${existing.relatedDueCategory ?? existing.category ?? 'Rent'} due`,
            paymentStatus: 'due',
          };
          nextRecords = [restoredDue, ...nextRecords];
        }
      }

      financialRecordsRef.current = nextRecords;
      setFinancialRecords(nextRecords);
      return { ok: true };
    },
    []
  );

  const adjustDepositForDues = useCallback(
    (input: AdjustDepositForDuesInput): DepositLedgerResult => {
      const tenant = tenantsRef.current.find((item) => item.id === input.tenantId);
      if (!tenant) {
        return { ok: false, message: 'Tenant not found.' };
      }

      const allocations = input.allocations.filter((item) => item.dueId && Number.isFinite(item.amount));
      if (allocations.length === 0) {
        return { ok: false, message: 'Select at least one pending due to adjust.' };
      }

      const seenDueIds = new Set<string>();
      for (const item of allocations) {
        if (seenDueIds.has(item.dueId)) {
          return { ok: false, message: 'Duplicate due selected for adjustment.' };
        }
        seenDueIds.add(item.dueId);
      }

      const allowedPropertyIds = getTenantAllowedPropertyIds(tenant);
      const depositBook = computeTenantDepositBook(tenant, financialRecordsRef.current);
      const availablePaise = depositBook.remainingHeldPaise;
      if (availablePaise <= 0) {
        return { ok: false, message: 'No available security deposit balance to adjust.' };
      }

      const txDate =
        input.date && isValidDateString(input.date) ? input.date : getTodayDateString();
      const trimmedReason = input.reason?.trim() ?? '';
      const recordedBy = input.recordedBy?.trim() || undefined;

      type ResolvedAllocation = {
        due: MockFinancialRecord;
        allocationPaise: number;
        remainingDuePaise: number;
      };
      const resolved: ResolvedAllocation[] = [];
      let totalAllocationPaise = 0;

      for (const item of allocations) {
        const allocationPaise = Math.round(item.amount * 100);
        if (!Number.isSafeInteger(allocationPaise) || allocationPaise <= 0) {
          return { ok: false, message: 'Enter a valid adjustment amount greater than ₹0.' };
        }
        const due = financialRecordsRef.current.find(
          (record) =>
            record.id === item.dueId &&
            record.type === 'due' &&
            record.tenantId === tenant.id &&
            allowedPropertyIds.has(record.propertyId)
        );
        if (!due) {
          return { ok: false, message: 'One of the selected dues could not be found.' };
        }
        const dueOutstandingPaise = getRecordAmountPaise(due);
        if (dueOutstandingPaise <= 0) {
          return { ok: false, message: 'Selected due has already been settled.' };
        }
        if (allocationPaise > dueOutstandingPaise) {
          return {
            ok: false,
            message: `Adjustment cannot exceed the outstanding balance for ${due.category ?? 'the selected due'}.`,
          };
        }
        totalAllocationPaise += allocationPaise;
        resolved.push({
          due,
          allocationPaise,
          remainingDuePaise: dueOutstandingPaise - allocationPaise,
        });
      }

      if (totalAllocationPaise > availablePaise) {
        return {
          ok: false,
          message: 'Total adjustment cannot exceed the available security deposit balance.',
        };
      }

      const dueUpdates = new Map<string, MockFinancialRecord>();
      const createdRecords: MockFinancialRecord[] = [];
      const period = determineDuePeriod(txDate);

      for (const item of resolved) {
        const nextDueAmount = paiseToRupees(item.remainingDuePaise);
        dueUpdates.set(item.due.id, {
          ...item.due,
          amount: nextDueAmount,
          amountPaise: item.remainingDuePaise,
          originalAmount: item.due.originalAmount ?? item.due.amount,
          paymentStatus: item.remainingDuePaise === 0 ? 'paid' : 'partial',
        });

        dueIdCounterRef.current += 1;
        const adjId = `dep-adj-${Date.now()}-${dueIdCounterRef.current}`;
        const category = item.due.category ?? 'Rent';
        const periodLabel = formatDatePeriodRange(item.due.dueFrom, item.due.dueTo);
        const relatedDueLabel =
          item.due.dueFrom || item.due.dueTo ? `${category} ${periodLabel}` : category;

        createdRecords.push({
          id: adjId,
          propertyId: tenant.propertyId,
          tenantId: tenant.id,
          type: 'deposit_adjustment',
          period,
          amount: paiseToRupees(item.allocationPaise),
          amountPaise: item.allocationPaise,
          category,
          dueFrom: item.due.dueFrom,
          dueTo: item.due.dueTo,
          recordedAt: txDate,
          createdAt: new Date().toISOString(),
          receiptNumber: formatReceiptNumber({ id: adjId, type: 'deposit_adjustment' }),
          recordedBy,
          relatedDueId: item.due.id,
          relatedDueLabel,
          relatedDueCategory: category,
          remainingDueAfter: nextDueAmount,
          remainingDueAfterPaise: item.remainingDuePaise,
          description: trimmedReason || `Adjusted against ${category}`,
        });
      }

      const nextRecords: MockFinancialRecord[] = [
        ...createdRecords,
        ...financialRecordsRef.current.map((record) => dueUpdates.get(record.id) ?? record),
      ];
      financialRecordsRef.current = nextRecords;
      setFinancialRecords(nextRecords);

      return {
        ok: true,
        createdRecords,
        remainingHeld: paiseToRupees(Math.max(0, availablePaise - totalAllocationPaise)),
      };
    },
    []
  );

  const recordDepositRefund = useCallback(
    (input: RecordDepositRefundInput): DepositLedgerResult => {
      const tenant = tenantsRef.current.find((item) => item.id === input.tenantId);
      if (!tenant) {
        return { ok: false, message: 'Tenant not found.' };
      }

      const amountPaise = Math.round(input.amount * 100);
      if (!Number.isFinite(input.amount) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0) {
        return { ok: false, message: 'Enter a valid refund amount greater than ₹0.' };
      }

      if (!isValidDateString(input.refundDate)) {
        return { ok: false, message: 'Select a valid refund date.' };
      }

      if (!DEPOSIT_PAYMENT_MODE_OPTIONS.includes(input.paymentMode)) {
        return { ok: false, message: 'Select a valid payment mode.' };
      }

      const depositBook = computeTenantDepositBook(tenant, financialRecordsRef.current);
      if (amountPaise > depositBook.remainingHeldPaise) {
        return {
          ok: false,
          message: 'Refund amount cannot exceed the available security deposit balance.',
        };
      }

      dueIdCounterRef.current += 1;
      const refundId = `dep-ref-${Date.now()}-${dueIdCounterRef.current}`;
      const refundRecord: MockFinancialRecord = {
        id: refundId,
        propertyId: tenant.propertyId,
        tenantId: tenant.id,
        type: 'deposit_refund',
        period: determineDuePeriod(input.refundDate),
        amount: paiseToRupees(amountPaise),
        amountPaise,
        category: 'Security Deposit',
        dueTo: input.refundDate,
        recordedAt: input.refundDate,
        createdAt: new Date().toISOString(),
        receiptNumber: formatReceiptNumber({ id: refundId, type: 'deposit_refund' }),
        paymentMode: input.paymentMode,
        recordedBy: input.recordedBy?.trim() || undefined,
        description: input.note?.trim() || 'Deposit refunded to tenant',
      };

      const nextRecords = [refundRecord, ...financialRecordsRef.current];
      financialRecordsRef.current = nextRecords;
      setFinancialRecords(nextRecords);

      return {
        ok: true,
        createdRecords: [refundRecord],
        remainingHeld: paiseToRupees(Math.max(0, depositBook.remainingHeldPaise - amountPaise)),
        refundId,
      };
    },
    []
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
      properties,
      rooms,
      tenants,
      staff,
      activeTenantStatuses,
      movedOutTenants,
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
      updateTenant,
      deleteTenant,
      checkOutTenant,
      moveTenantToRoom,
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
    properties,
    rooms,
    tenants,
    staff,
    activeTenantStatuses,
    movedOutTenants,
    selectedPropertyId,
    selectProperty,
    addProperty,
    getRoomById,
    addRoom,
    updateRoom,
    deleteRoom,
    addTenant,
    updateTenant,
    deleteTenant,
    checkOutTenant,
    moveTenantToRoom,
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
