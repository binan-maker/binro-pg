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
import { validatePropertyForm } from '@/lib/property-form';
import {
  evaluateCustomFloorAssignment,
  formatTenantBlockingDeleteMessage,
  validateCustomAmenityInput,
  validateRoomForm,
} from '@/lib/room-form';
import {
  allocateFirstAvailableBed,
  resolveActiveTenantsForRoomId,
  syncRoomOccupancies,
  validateTenantForm,
  type TenantFormErrors,
  type TenantFormField,
  type TenantFormStep,
} from '@/lib/tenant-form';
import {
  ALL_PROPERTIES_ID,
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
  MovedOutTenantRecord,
} from '@/types/tenants';
import { determineDuePeriod } from '@/utils/finance';
import { getActiveTenantsForRoom } from '@/utils/rooms';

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
  const activeTenantStatuses = demoMode
    ? MOCK_ACTIVE_TENANT_STATUSES
    : EMPTY_ACTIVE_TENANT_STATUSES;
  const movedOutTenants = demoMode ? MOCK_MOVED_OUT_TENANTS : EMPTY_MOVED_OUT_TENANTS;

  const propertyIdCounterRef = useRef(0);
  const roomIdCounterRef = useRef(0);
  const tenantIdCounterRef = useRef(0);
  const dueIdCounterRef = useRef(0);

  const [properties, setProperties] = useState<readonly MockProperty[]>(
    effectiveInitialProperties
  );
  const [rooms, setRooms] = useState<readonly MockRoom[]>(effectiveInitialRooms);
  const [tenants, setTenants] = useState<readonly MockTenant[]>(effectiveInitialTenants);
  const [customFloorByProperty, setCustomFloorByProperty] = useState<
    Readonly<Record<string, string>>
  >({});
  const [customAmenitiesByProperty, setCustomAmenitiesByProperty] = useState<
    Readonly<Record<string, readonly string[]>>
  >({});
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(ALL_PROPERTIES_ID);
  const [isAddPropertyModalOpen, setIsAddPropertyModalOpen] = useState(false);
  const [activeFinanceTab, setActiveFinanceTabState] = useState<FinanceTab>('due');
  const [financialRecords, setFinancialRecords] = useState<readonly MockFinancialRecord[]>(
    effectiveInitialFinancialRecords
  );

  const propertiesRef = useRef(properties);
  const roomsRef = useRef(rooms);
  const tenantsRef = useRef(tenants);
  const financialRecordsRef = useRef(financialRecords);
  const customFloorByPropertyRef = useRef(customFloorByProperty);
  const customAmenitiesByPropertyRef = useRef(customAmenitiesByProperty);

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
    financialRecordsRef.current = financialRecords;
  }, [financialRecords]);

  useEffect(() => {
    customFloorByPropertyRef.current = customFloorByProperty;
  }, [customFloorByProperty]);

  useEffect(() => {
    customAmenitiesByPropertyRef.current = customAmenitiesByProperty;
  }, [customAmenitiesByProperty]);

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

      const createdDueRecords: MockFinancialRecord[] = data.extraDues.map((due) => {
        dueIdCounterRef.current += 1;
        return {
          id: `due-${Date.now()}-${dueIdCounterRef.current}`,
          propertyId: data.propertyId,
          tenantId,
          type: 'due',
          period: determineDuePeriod(data.joiningDate),
          amount: due.amount,
          amountPaise: due.amountPaise,
          category: due.category,
          dueFrom: data.joiningDate,
          dueTo: data.joiningDate,
          description: due.description || due.label,
        };
      });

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

      const updatedTenant: MockTenant = {
        ...tenant,
        propertyId: targetRoom.propertyId,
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

  const addMockDue = useCallback((input: AddMockDueInput): MockFinancialRecord => {
    const newRecord: MockFinancialRecord = {
      id: `mock-fin-due-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      propertyId: input.propertyId,
      tenantId: input.tenantId,
      type: 'due',
      period: determineDuePeriod(input.dueFrom),
      amount: Math.round(input.amount),
      category: input.category,
      dueFrom: input.dueFrom,
      dueTo: input.dueTo,
      description: input.description?.trim() || `${input.category} due (mock)`,
    };
    const nextRecords = [newRecord, ...financialRecordsRef.current];
    financialRecordsRef.current = nextRecords;
    setFinancialRecords(nextRecords);
    return newRecord;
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
