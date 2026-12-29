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
import type { AppRoute } from '@/web/types';

const STORAGE_KEY = 'binro_pg_web_state_v1';

const EMPTY_PROPERTIES: readonly MockProperty[] = [];
const EMPTY_ROOMS: readonly MockRoom[] = [];
const EMPTY_TENANTS: readonly MockTenant[] = [];
const EMPTY_STAFF: readonly MockStaffMember[] = [];
const EMPTY_FINANCIAL_RECORDS: readonly MockFinancialRecord[] = [];
const EMPTY_ACTIVE_TENANT_STATUSES: readonly ActiveTenantStatusAssignment[] = [];
const EMPTY_MOVED_OUT_TENANTS: readonly MovedOutTenantRecord[] = [];
const EMPTY_CUSTOM_AMENITIES: readonly string[] = [];

type PersistedState = {
  isDemoMode: boolean;
  ownerName: string;
  businessName: string;
  properties: MockProperty[];
  rooms: MockRoom[];
  tenants: MockTenant[];
  staff: MockStaffMember[];
  activeTenantStatuses: ActiveTenantStatusAssignment[];
  movedOutTenants: MovedOutTenantRecord[];
  financialRecords: MockFinancialRecord[];
  customFloorByProperty: Record<string, string>;
  customAmenitiesByProperty: Record<string, string[]>;
  selectedPropertyId: string;
};

function loadInitialState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (parsed && Array.isArray(parsed.properties)) {
        return {
          isDemoMode: Boolean(parsed.isDemoMode),
          ownerName: typeof parsed.ownerName === 'string' ? parsed.ownerName : '',
          businessName: typeof parsed.businessName === 'string' ? parsed.businessName : '',
          properties: parsed.properties,
          rooms: Array.isArray(parsed.rooms) ? parsed.rooms : [],
          tenants: Array.isArray(parsed.tenants) ? parsed.tenants : [],
          staff: Array.isArray(parsed.staff) ? parsed.staff : [],
          activeTenantStatuses: Array.isArray(parsed.activeTenantStatuses)
            ? parsed.activeTenantStatuses
            : [],
          movedOutTenants: Array.isArray(parsed.movedOutTenants)
            ? parsed.movedOutTenants
            : [],
          financialRecords: Array.isArray(parsed.financialRecords)
            ? parsed.financialRecords
            : [],
          customFloorByProperty:
            parsed.customFloorByProperty && typeof parsed.customFloorByProperty === 'object'
              ? parsed.customFloorByProperty
              : {},
          customAmenitiesByProperty:
            parsed.customAmenitiesByProperty &&
            typeof parsed.customAmenitiesByProperty === 'object'
              ? parsed.customAmenitiesByProperty
              : {},
          selectedPropertyId:
            typeof parsed.selectedPropertyId === 'string'
              ? parsed.selectedPropertyId
              : ALL_PROPERTIES_ID,
        };
      }
    }
  } catch {
    // Ignore storage parse errors and start cleanly
  }

  return {
    isDemoMode: false,
    ownerName: '',
    businessName: '',
    properties: [...EMPTY_PROPERTIES],
    rooms: [...EMPTY_ROOMS],
    tenants: [...EMPTY_TENANTS],
    staff: [...EMPTY_STAFF],
    activeTenantStatuses: [...EMPTY_ACTIVE_TENANT_STATUSES],
    movedOutTenants: [...EMPTY_MOVED_OUT_TENANTS],
    financialRecords: [...EMPTY_FINANCIAL_RECORDS],
    customFloorByProperty: {},
    customAmenitiesByProperty: {},
    selectedPropertyId: ALL_PROPERTIES_ID,
  };
}

export type ActionNotice = {
  title: string;
  message: string;
  note?: string;
};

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

type AppStateContextValue = {
  // Navigation
  route: AppRoute;
  navigate: (nextRoute: AppRoute) => void;
  goBack: (fallback?: AppRoute) => void;
  // Profile
  ownerName: string;
  businessName: string;
  setOwnerName: (name: string) => void;
  setBusinessName: (name: string) => void;
  // Data mode
  isDemoMode: boolean;
  loadSampleData: () => void;
  resetAllData: () => void;
  // Entities
  properties: readonly MockProperty[];
  rooms: readonly MockRoom[];
  tenants: readonly MockTenant[];
  staff: readonly MockStaffMember[];
  activeTenantStatuses: readonly ActiveTenantStatusAssignment[];
  movedOutTenants: readonly MovedOutTenantRecord[];
  financialRecords: readonly MockFinancialRecord[];
  // Property selection
  selectedPropertyId: string;
  selectedProperty: MockProperty | null;
  selectedPropertyLabel: string;
  selectProperty: (propertyId: string) => void;
  // CRUD
  addProperty: (input: AddPropertyInput) => MockProperty;
  getRoomById: (roomId: string) => MockRoom | null;
  addRoom: (input: AddRoomInput) => MockRoom;
  updateRoom: (roomId: string, input: AddRoomInput) => MockRoom;
  deleteRoom: (roomId: string) => DeleteRoomResult;
  addTenant: (input: AddTenantInput) => AddTenantResult;
  getCustomFloorForProperty: (propertyId: string) => string | null;
  setCustomFloorForProperty: (propertyId: string, rawFloor: string) => CustomConfigResult;
  getCustomAmenitiesForProperty: (propertyId: string) => readonly string[];
  addCustomAmenityForProperty: (propertyId: string, rawName: string) => CustomConfigResult;
  addMockDue: (input: AddMockDueInput) => MockFinancialRecord;
  // Modals & Finance tabs
  isAddPropertyModalOpen: boolean;
  openAddPropertyModal: () => void;
  closeAddPropertyModal: () => void;
  notice: ActionNotice | null;
  setNotice: (notice: ActionNotice | null) => void;
  activeFinanceTab: FinanceTab;
  setActiveFinanceTab: (tab: FinanceTab) => void;
  setFinanceSection: (section: FinanceSection) => void;
};

const AppStateContext = createContext<AppStateContextValue | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const initialRef = useRef<PersistedState | null>(null);
  if (!initialRef.current) {
    initialRef.current = loadInitialState();
  }
  const initial = initialRef.current;

  const [history, setHistory] = useState<AppRoute[]>([{ name: 'home' }]);
  const route = useMemo<AppRoute>(() => history[history.length - 1] ?? { name: 'home' }, [history]);

  const [isDemoMode, setIsDemoMode] = useState<boolean>(initial.isDemoMode);
  const [ownerName, setOwnerNameState] = useState<string>(initial.ownerName);
  const [businessName, setBusinessNameState] = useState<string>(initial.businessName);
  const [properties, setProperties] = useState<readonly MockProperty[]>(initial.properties);
  const [rooms, setRooms] = useState<readonly MockRoom[]>(initial.rooms);
  const [tenants, setTenants] = useState<readonly MockTenant[]>(initial.tenants);
  const [staff, setStaff] = useState<readonly MockStaffMember[]>(initial.staff);
  const [activeTenantStatuses, setActiveTenantStatuses] = useState<
    readonly ActiveTenantStatusAssignment[]
  >(initial.activeTenantStatuses);
  const [movedOutTenants, setMovedOutTenants] = useState<readonly MovedOutTenantRecord[]>(
    initial.movedOutTenants
  );
  const [financialRecords, setFinancialRecords] = useState<readonly MockFinancialRecord[]>(
    initial.financialRecords
  );
  const [customFloorByProperty, setCustomFloorByProperty] = useState<
    Readonly<Record<string, string>>
  >(initial.customFloorByProperty);
  const [customAmenitiesByProperty, setCustomAmenitiesByProperty] = useState<
    Readonly<Record<string, readonly string[]>>
  >(initial.customAmenitiesByProperty);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(
    initial.selectedPropertyId
  );

  const [isAddPropertyModalOpen, setIsAddPropertyModalOpen] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [activeFinanceTab, setActiveFinanceTabState] = useState<FinanceTab>('due');

  const idCounterRef = useRef(0);
  const propertiesRef = useRef(properties);
  const roomsRef = useRef(rooms);
  const tenantsRef = useRef(tenants);
  const financialRecordsRef = useRef(financialRecords);
  const customFloorRef = useRef(customFloorByProperty);
  const customAmenitiesRef = useRef(customAmenitiesByProperty);

  useEffect(() => {
    propertiesRef.current = properties;
    roomsRef.current = rooms;
    tenantsRef.current = tenants;
    financialRecordsRef.current = financialRecords;
    customFloorRef.current = customFloorByProperty;
    customAmenitiesRef.current = customAmenitiesByProperty;

    try {
      const payload: PersistedState = {
        isDemoMode,
        ownerName,
        businessName,
        properties: [...properties],
        rooms: [...rooms],
        tenants: [...tenants],
        staff: [...staff],
        activeTenantStatuses: [...activeTenantStatuses],
        movedOutTenants: [...movedOutTenants],
        financialRecords: [...financialRecords],
        customFloorByProperty: { ...customFloorByProperty },
        customAmenitiesByProperty: Object.fromEntries(
          Object.entries(customAmenitiesByProperty).map(([k, v]) => [k, [...v]])
        ),
        selectedPropertyId,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore quota errors
    }
  }, [
    isDemoMode,
    ownerName,
    businessName,
    properties,
    rooms,
    tenants,
    staff,
    activeTenantStatuses,
    movedOutTenants,
    financialRecords,
    customFloorByProperty,
    customAmenitiesByProperty,
    selectedPropertyId,
  ]);

  const navigate = useCallback((nextRoute: AppRoute) => {
    setHistory((prev) => {
      const isRootTab =
        nextRoute.name === 'home' ||
        nextRoute.name === 'finance' ||
        nextRoute.name === 'tenants' ||
        nextRoute.name === 'property';
      if (isRootTab) {
        return [nextRoute];
      }
      return [...prev, nextRoute];
    });
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const goBack = useCallback((fallback: AppRoute = { name: 'home' }) => {
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : [fallback]));
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const setOwnerName = useCallback((name: string) => setOwnerNameState(name), []);
  const setBusinessName = useCallback((name: string) => setBusinessNameState(name), []);

  const openAddPropertyModal = useCallback(() => setIsAddPropertyModalOpen(true), []);
  const closeAddPropertyModal = useCallback(() => setIsAddPropertyModalOpen(false), []);

  const setActiveFinanceTab = useCallback((tab: FinanceTab) => {
    setActiveFinanceTabState(tab);
  }, []);

  const setFinanceSection = useCallback((section: FinanceSection) => {
    setActiveFinanceTabState(section);
  }, []);

  const loadSampleData = useCallback(() => {
    setIsDemoMode(true);
    setProperties([...MOCK_PROPERTIES]);
    setRooms([...MOCK_ROOMS]);
    setTenants([...MOCK_TENANTS]);
    setStaff([...MOCK_STAFF]);
    setActiveTenantStatuses([...MOCK_ACTIVE_TENANT_STATUSES]);
    setMovedOutTenants([...MOCK_MOVED_OUT_TENANTS]);
    setFinancialRecords([...MOCK_FINANCIAL_RECORDS]);
    setSelectedPropertyId(ALL_PROPERTIES_ID);
  }, []);

  const resetAllData = useCallback(() => {
    setIsDemoMode(false);
    setProperties([]);
    setRooms([]);
    setTenants([]);
    setStaff([]);
    setActiveTenantStatuses([]);
    setMovedOutTenants([]);
    setFinancialRecords([]);
    setCustomFloorByProperty({});
    setCustomAmenitiesByProperty({});
    setSelectedPropertyId(ALL_PROPERTIES_ID);
  }, []);

  const selectProperty = useCallback((propertyId: string) => {
    if (
      propertyId === ALL_PROPERTIES_ID ||
      propertiesRef.current.some((p) => p.id === propertyId)
    ) {
      setSelectedPropertyId(propertyId);
    }
  }, []);

  const addProperty = useCallback((input: AddPropertyInput): MockProperty => {
    const validation = validatePropertyForm(input);
    if (!validation.valid) {
      const firstError =
        validation.errors[validation.firstInvalidField] ?? 'Invalid property details.';
      throw new Error(firstError);
    }

    idCounterRef.current += 1;
    const newProperty: MockProperty = {
      id: `prop-${Date.now()}-${idCounterRef.current}`,
      name: validation.value.name,
      country: validation.value.country,
      countryCode: validation.value.countryCode,
      state: validation.value.state,
      stateCode: validation.value.stateCode,
      city: validation.value.city,
      pincode: validation.value.pincode,
      ...(validation.value.ownerName ? { ownerName: validation.value.ownerName } : {}),
      ...(validation.value.ownerPhone ? { ownerPhone: validation.value.ownerPhone } : {}),
      ...(validation.value.type ? { type: validation.value.type } : {}),
      ...(validation.value.area ? { area: validation.value.area } : {}),
      ...(validation.value.fullAddress ? { fullAddress: validation.value.fullAddress } : {}),
    };

    const next = [...propertiesRef.current, newProperty];
    propertiesRef.current = next;
    setProperties(next);
    setSelectedPropertyId(newProperty.id);
    setIsAddPropertyModalOpen(false);
    return newProperty;
  }, []);

  const getCustomFloorForProperty = useCallback(
    (propertyId: string): string | null =>
      propertyId ? (customFloorByProperty[propertyId] ?? null) : null,
    [customFloorByProperty]
  );

  const setCustomFloorForProperty = useCallback(
    (propertyId: string, rawFloor: string): CustomConfigResult => {
      if (!propertyId || !propertiesRef.current.some((p) => p.id === propertyId)) {
        return { ok: false, error: 'Select a valid property first.' };
      }
      const existing = customFloorRef.current[propertyId] ?? null;
      const result = evaluateCustomFloorAssignment(existing, rawFloor);
      if (!result.ok) return result;
      if (!existing) {
        const nextMap = { ...customFloorRef.current, [propertyId]: result.value };
        customFloorRef.current = nextMap;
        setCustomFloorByProperty(nextMap);
      }
      return result;
    },
    []
  );

  const getCustomAmenitiesForProperty = useCallback(
    (propertyId: string): readonly string[] =>
      propertyId
        ? (customAmenitiesByProperty[propertyId] ?? EMPTY_CUSTOM_AMENITIES)
        : EMPTY_CUSTOM_AMENITIES,
    [customAmenitiesByProperty]
  );

  const addCustomAmenityForProperty = useCallback(
    (propertyId: string, rawName: string): CustomConfigResult => {
      if (!propertyId || !propertiesRef.current.some((p) => p.id === propertyId)) {
        return { ok: false, error: 'Select a valid property first.' };
      }
      const existingList = customAmenitiesRef.current[propertyId] ?? EMPTY_CUSTOM_AMENITIES;
      const result = validateCustomAmenityInput(rawName, existingList);
      if (!result.valid) return { ok: false, error: result.error };
      const nextMap = {
        ...customAmenitiesRef.current,
        [propertyId]: [...existingList, result.value],
      };
      customAmenitiesRef.current = nextMap;
      setCustomAmenitiesByProperty(nextMap);
      return { ok: true, value: result.value };
    },
    []
  );

  const getRoomById = useCallback(
    (roomId: string): MockRoom | null =>
      roomId ? (rooms.find((r) => r.id === roomId) ?? null) : null,
    [rooms]
  );

  const addRoom = useCallback((input: AddRoomInput): MockRoom => {
    const validation = validateRoomForm(input, {
      existingRooms: roomsRef.current,
      validPropertyIds: propertiesRef.current.map((p) => p.id),
      configuredCustomFloor: customFloorRef.current[input.propertyId] ?? null,
    });
    if (!validation.valid) {
      throw new Error(validation.errors[validation.firstInvalidField] ?? 'Invalid room details.');
    }

    idCounterRef.current += 1;
    const newRoom: MockRoom = {
      id: `room-${Date.now()}-${idCounterRef.current}`,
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
    const next = [...roomsRef.current, newRoom];
    roomsRef.current = next;
    setRooms(next);
    return newRoom;
  }, []);

  const updateRoom = useCallback(
    (roomId: string, input: AddRoomInput): MockRoom => {
      const existing = roomsRef.current.find((r) => r.id === roomId);
      if (!existing) throw new Error('Room not found.');

      const activeTenantsForRoom = resolveActiveTenantsForRoomId(
        existing,
        roomsRef.current,
        tenantsRef.current,
        movedOutTenants
      );
      const occupiedBeds = Math.max(activeTenantsForRoom.length, existing.occupiedBeds);

      const validation = validateRoomForm(
        { ...input, propertyId: existing.propertyId },
        {
          existingRooms: roomsRef.current,
          validPropertyIds: propertiesRef.current.map((p) => p.id),
          configuredCustomFloor: customFloorRef.current[existing.propertyId] ?? null,
          excludeRoomId: existing.id,
          existingOccupiedBeds: occupiedBeds,
        }
      );
      if (!validation.valid) {
        throw new Error(validation.errors[validation.firstInvalidField] ?? 'Invalid room details.');
      }

      const updatedRoom: MockRoom = {
        ...existing,
        roomNumber: validation.value.roomNumber,
        floor: validation.value.floor,
        totalBeds: validation.value.totalBeds,
        occupiedBeds:
          activeTenantsForRoom.length > 0 ? activeTenantsForRoom.length : existing.occupiedBeds,
        rentPerBed: validation.value.rentPerBed,
        rentPerBedPaise: validation.value.rentPerBedPaise,
        hasIndividualMeter: validation.value.hasIndividualMeter,
        isAC: validation.value.isAC,
        amenities: validation.value.amenities,
        photos: validation.value.photos,
      };
      const nextRooms = roomsRef.current.map((r) => (r.id === existing.id ? updatedRoom : r));
      roomsRef.current = nextRooms;
      setRooms(nextRooms);

      if (existing.roomNumber !== updatedRoom.roomNumber) {
        const nextTenants = tenantsRef.current.map((t) =>
          t.roomId === existing.id ? { ...t, roomNumber: updatedRoom.roomNumber } : t
        );
        tenantsRef.current = nextTenants;
        setTenants(nextTenants);
      }

      return updatedRoom;
    },
    [movedOutTenants]
  );

  const deleteRoom = useCallback(
    (roomId: string): DeleteRoomResult => {
      const existing = roomsRef.current.find((r) => r.id === roomId);
      if (!existing) {
        return { ok: false, reason: 'not_found', message: 'This room no longer exists.' };
      }
      const assignedActiveTenants = getActiveTenantsForRoom(
        existing,
        tenantsRef.current,
        movedOutTenants,
        undefined,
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
      const nextRooms = roomsRef.current.filter((r) => r.id !== roomId);
      roomsRef.current = nextRooms;
      setRooms(nextRooms);
      return { ok: true, deletedRoomId: roomId };
    },
    [movedOutTenants]
  );

  const addTenant = useCallback(
    (input: AddTenantInput): AddTenantResult => {
      const validation = validateTenantForm(input, {
        properties: propertiesRef.current,
        rooms: roomsRef.current,
        tenants: tenantsRef.current,
        movedOutTenants,
      });
      if (!validation.valid) {
        return {
          ok: false,
          message:
            validation.errors[validation.firstInvalidField] ??
            'Please review the highlighted fields.',
          errors: validation.errors,
          firstInvalidStep: validation.firstInvalidStep,
          firstInvalidField: validation.firstInvalidField,
        };
      }

      const data = validation.value;
      const targetRoom = roomsRef.current.find(
        (r) => r.id === data.roomId && r.propertyId === data.propertyId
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
        movedOutTenants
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

      idCounterRef.current += 1;
      const tenantId = `tenant-${Date.now()}-${idCounterRef.current}`;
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
        idCounterRef.current += 1;
        return {
          id: `due-${Date.now()}-${idCounterRef.current}`,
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
      const nextRooms = syncRoomOccupancies(roomsRef.current, nextTenants, movedOutTenants);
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
    [movedOutTenants]
  );

  const addMockDue = useCallback((input: AddMockDueInput): MockFinancialRecord => {
    idCounterRef.current += 1;
    const newRecord: MockFinancialRecord = {
      id: `fin-due-${Date.now()}-${idCounterRef.current}`,
      propertyId: input.propertyId,
      tenantId: input.tenantId,
      type: 'due',
      period: determineDuePeriod(input.dueFrom),
      amount: Math.round(input.amount),
      category: input.category,
      dueFrom: input.dueFrom,
      dueTo: input.dueTo,
      description: input.description?.trim() || `${input.category} due`,
    };
    const next = [newRecord, ...financialRecordsRef.current];
    financialRecordsRef.current = next;
    setFinancialRecords(next);
    return newRecord;
  }, []);

  const value = useMemo<AppStateContextValue>(() => {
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
      route,
      navigate,
      goBack,
      ownerName,
      businessName,
      setOwnerName,
      setBusinessName,
      isDemoMode,
      loadSampleData,
      resetAllData,
      properties,
      rooms,
      tenants,
      staff,
      activeTenantStatuses,
      movedOutTenants,
      financialRecords,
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
      getCustomFloorForProperty,
      setCustomFloorForProperty,
      getCustomAmenitiesForProperty,
      addCustomAmenityForProperty,
      addMockDue,
      isAddPropertyModalOpen,
      openAddPropertyModal,
      closeAddPropertyModal,
      notice,
      setNotice,
      activeFinanceTab,
      setActiveFinanceTab,
      setFinanceSection,
    };
  }, [
    route,
    navigate,
    goBack,
    ownerName,
    businessName,
    setOwnerName,
    setBusinessName,
    isDemoMode,
    loadSampleData,
    resetAllData,
    properties,
    rooms,
    tenants,
    staff,
    activeTenantStatuses,
    movedOutTenants,
    financialRecords,
    selectedPropertyId,
    selectProperty,
    addProperty,
    getRoomById,
    addRoom,
    updateRoom,
    deleteRoom,
    addTenant,
    getCustomFloorForProperty,
    setCustomFloorForProperty,
    getCustomAmenitiesForProperty,
    addCustomAmenityForProperty,
    addMockDue,
    isAddPropertyModalOpen,
    openAddPropertyModal,
    closeAddPropertyModal,
    notice,
    activeFinanceTab,
    setActiveFinanceTab,
    setFinanceSection,
  ]);

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
}

export function useAppState() {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
