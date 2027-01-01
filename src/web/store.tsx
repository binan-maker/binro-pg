import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
import {
  createBookingRecord,
  evaluateBookingCancellation,
  prepareBookingDirectMoveIn,
  updateBookingRecord,
} from '@/lib/bookings';
import { DEMO_OWNER_ID } from '@/lib/staff-service';
import { getBedLabelForIndex } from '@/lib/tenant-form';
import { generateTenantId } from '@/lib/tenant-foundation';
import type {
  AddBookingInput,
  BookingActionResult,
  BookingRecord,
} from '@/types/bookings';
import {
  ALL_PROPERTIES_ID,
  type AddDueInputLike,
  type AddTenantInput,
  type HomeDataset,
  type MockFinancialRecord,
  type MockProperty,
  type MockRoom,
  type MockStaffMember,
  type MockTenant,
} from './types-ext';
import type {
  ActiveTenantStatusAssignment,
  MovedOutTenantRecord,
} from '@/types/tenants';
import { determineDuePeriod, getTodayDateString } from '@/utils/finance';

const STORAGE_KEY = 'binro_pg_web_workspace_v1';

export type ActionNotice = {
  title: string;
  message: string;
  tone?: 'error' | 'success' | 'info';
};

type WorkspaceSnapshot = {
  properties: MockProperty[];
  rooms: MockRoom[];
  tenants: MockTenant[];
  movedOutTenants: MovedOutTenantRecord[];
  activeStatuses: ActiveTenantStatusAssignment[];
  staff: MockStaffMember[];
  financialRecords: MockFinancialRecord[];
  bookings: BookingRecord[];
  selectedPropertyId: string;
};

function createInitialBookings(): BookingRecord[] {
  const today = getTodayDateString();
  const createdAt = `${today}T09:00:00.000Z`;
  return [
    {
      id: 'mock-booking-1',
      ownerId: DEMO_OWNER_ID,
      propertyId: 'mock-prop-1',
      roomId: 'mock-room-202',
      roomNumber: '202',
      fullName: 'Abhinav',
      phoneCountryCode: '+91',
      phoneNumber: '9746802039',
      phone: '+91 9746802039',
      gender: 'Male',
      rentalType: 'Monthly',
      expectedRentAmount: 9500,
      expectedDepositAmount: 15000,
      bookingDate: today,
      expectedMoveInDate: shiftISO(today, 2),
      actualMoveInDate: null,
      status: 'pending',
      linkedTenantId: null,
      createdAt,
      updatedAt: createdAt,
      history: [
        {
          id: 'mock-bh-1',
          type: 'created',
          timestamp: createdAt,
          actorName: 'Owner',
          note: 'Booking created for Room 202',
        },
      ],
    },
    {
      id: 'mock-booking-2',
      ownerId: DEMO_OWNER_ID,
      propertyId: 'mock-prop-2',
      roomId: 'mock-room-303',
      roomNumber: '303',
      fullName: 'Kavya Nair',
      phoneCountryCode: '+91',
      phoneNumber: '9845012345',
      phone: '+91 9845012345',
      gender: 'Female',
      rentalType: 'Monthly',
      expectedRentAmount: 7800,
      expectedDepositAmount: 10000,
      bookingDate: shiftISO(today, -1),
      expectedMoveInDate: shiftISO(today, 12),
      actualMoveInDate: null,
      status: 'pending',
      linkedTenantId: null,
      createdAt,
      updatedAt: createdAt,
      history: [
        {
          id: 'mock-bh-2',
          type: 'created',
          timestamp: createdAt,
          actorName: 'Owner',
          note: 'Booking created for Room 303',
        },
      ],
    },
  ];
}

function shiftISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

function syncRoomOccupancy(
  rooms: readonly MockRoom[],
  tenants: readonly MockTenant[]
): MockRoom[] {
  const countByRoom = new Map<string, number>();
  for (const tenant of tenants) {
    const key = tenant.roomId
      ? `id:${tenant.roomId}`
      : `num:${tenant.propertyId}:${tenant.roomNumber}`;
    countByRoom.set(key, (countByRoom.get(key) ?? 0) + 1);
  }
  return rooms.map((room) => {
    const byId = countByRoom.get(`id:${room.id}`) ?? 0;
    const byNum = countByRoom.get(`num:${room.propertyId}:${room.roomNumber}`) ?? 0;
    return { ...room, occupiedBeds: Math.min(room.totalBeds, byId + byNum) };
  });
}

function buildSeedState(): WorkspaceSnapshot {
  const properties = MOCK_PROPERTIES.map((p) => ({ ...p, ownerId: DEMO_OWNER_ID }));
  const rooms = MOCK_ROOMS.map((r) => ({ ...r, ownerId: DEMO_OWNER_ID }));
  const roomByPropAndNum = new Map(rooms.map((r) => [`${r.propertyId}:${r.roomNumber}`, r.id]));
  const tenants: MockTenant[] = MOCK_TENANTS.map((t) => ({
    ...t,
    ownerId: DEMO_OWNER_ID,
    roomId: roomByPropAndNum.get(`${t.propertyId}:${t.roomNumber}`) ?? null,
    phoneCountryCode: '+91',
    phoneNumber: '987654321' + t.id.slice(-1),
    phone: '+91 987654321' + t.id.slice(-1),
    rentAmount: t.propertyId === 'mock-prop-1' ? 8500 : 6500,
    securityDeposit: 12000,
    joiningDate: '2026-10-01',
    rentalType: 'Monthly',
  }));
  return {
    properties,
    rooms: syncRoomOccupancy(rooms, tenants),
    tenants,
    movedOutTenants: MOCK_MOVED_OUT_TENANTS.map((m) => ({ ...m, ownerId: DEMO_OWNER_ID })),
    activeStatuses: [...MOCK_ACTIVE_TENANT_STATUSES],
    staff: MOCK_STAFF.map((s) => ({ ...s, ownerId: DEMO_OWNER_ID })),
    financialRecords: MOCK_FINANCIAL_RECORDS.map((f) => ({ ...f, ownerId: DEMO_OWNER_ID })),
    bookings: createInitialBookings(),
    selectedPropertyId: ALL_PROPERTIES_ID,
  };
}

function loadState(): WorkspaceSnapshot {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return buildSeedState();
    const parsed = JSON.parse(raw) as Partial<WorkspaceSnapshot>;
    if (!Array.isArray(parsed.properties) || !Array.isArray(parsed.rooms) || !Array.isArray(parsed.tenants)) {
      return buildSeedState();
    }
    return {
      properties: parsed.properties,
      rooms: syncRoomOccupancy(parsed.rooms, parsed.tenants),
      tenants: parsed.tenants,
      movedOutTenants: Array.isArray(parsed.movedOutTenants) ? parsed.movedOutTenants : [],
      activeStatuses: Array.isArray(parsed.activeStatuses) ? parsed.activeStatuses : [],
      staff: Array.isArray(parsed.staff) ? parsed.staff : [],
      financialRecords: Array.isArray(parsed.financialRecords) ? parsed.financialRecords : [],
      bookings: Array.isArray(parsed.bookings) ? parsed.bookings : createInitialBookings(),
      selectedPropertyId:
        typeof parsed.selectedPropertyId === 'string'
          ? parsed.selectedPropertyId
          : ALL_PROPERTIES_ID,
    };
  } catch {
    return buildSeedState();
  }
}

type WorkspaceContextValue = {
  properties: MockProperty[];
  rooms: MockRoom[];
  tenants: MockTenant[];
  movedOutTenants: MovedOutTenantRecord[];
  activeStatuses: ActiveTenantStatusAssignment[];
  staff: MockStaffMember[];
  financialRecords: MockFinancialRecord[];
  bookings: BookingRecord[];
  selectedPropertyId: string;
  dataset: HomeDataset;
  setSelectedPropertyId: (id: string) => void;
  addTenant: (input: AddTenantInput) => { ok: true; tenant: MockTenant } | { ok: false; message: string };
  addBooking: (input: AddBookingInput) => BookingActionResult;
  updateBooking: (bookingId: string, input: AddBookingInput) => BookingActionResult;
  acceptAndMoveInBooking: (bookingId: string) => { ok: true; booking: BookingRecord; tenant: MockTenant } | { ok: false; message: string };
  cancelBooking: (bookingId: string, reason?: string) => BookingActionResult;
  addDue: (input: AddDueInputLike) => { ok: true } | { ok: false; message: string };
  recordCollection: (input: { propertyId: string; amount: number; description: string; tenantId?: string }) => void;
  addExpense: (input: { propertyId: string; amount: number; description: string }) => void;
  addRoom: (input: { propertyId: string; roomNumber: string; floor: string; totalBeds: number; rentPerBed?: number }) => { ok: true } | { ok: false; message: string };
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<WorkspaceSnapshot>(() => loadState());

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in restricted iframe environments.
    }
  }, [state]);

  const setSelectedPropertyId = useCallback((id: string) => {
    setState((prev) => ({ ...prev, selectedPropertyId: id }));
  }, []);

  const addTenant = useCallback(
    (input: AddTenantInput): { ok: true; tenant: MockTenant } | { ok: false; message: string } => {
      const targetRoom = state.rooms.find(
        (r) => r.id === input.roomId && r.propertyId === input.propertyId
      );
      if (!targetRoom) {
        return { ok: false, message: 'Please select a valid property and room.' };
      }
      const existingInRoom = state.tenants.filter(
        (t) =>
          t.roomId === targetRoom.id ||
          (!t.roomId && t.propertyId === targetRoom.propertyId && t.roomNumber === targetRoom.roomNumber)
      );
      if (existingInRoom.length >= targetRoom.totalBeds) {
        return { ok: false, message: `Room ${targetRoom.roomNumber} is currently full.` };
      }

      const takenLabels = new Set(existingInRoom.map((t) => t.bedLabel.toLowerCase()));
      let bedLabel = getBedLabelForIndex(0);
      for (let i = 0; i < targetRoom.totalBeds; i += 1) {
        const candidate = getBedLabelForIndex(i);
        if (!takenLabels.has(candidate.toLowerCase())) {
          bedLabel = candidate;
          break;
        }
      }

      const rentAmount = Number(String(input.rentAmount).replace(/[₹,\s]/g, '')) || 0;
      const securityDeposit = Number(String(input.securityDeposit).replace(/[₹,\s]/g, '')) || 0;
      const phoneDigits = input.phoneNumber.replace(/\D/g, '').slice(0, 10);
      const code = input.phoneCountryCode || '+91';
      const nowISO = new Date().toISOString();
      const tenantId = generateTenantId(new Set(state.tenants.map((t) => t.id)));

      const tenant: MockTenant = {
        id: tenantId,
        ownerId: DEMO_OWNER_ID,
        propertyId: input.propertyId,
        roomId: targetRoom.id,
        roomNumber: targetRoom.roomNumber,
        bedLabel,
        name: input.fullName.trim(),
        gender: input.gender || undefined,
        profession: input.profession === 'Other' ? input.customProfession.trim() : input.profession || undefined,
        phoneCountryCode: code,
        phoneNumber: phoneDigits,
        phone: `${code} ${phoneDigits}`.trim(),
        email: input.email.trim() || undefined,
        permanentAddress: input.permanentAddress.trim() || undefined,
        pincode: input.pincode.trim() || undefined,
        stateCode: input.stateCode || undefined,
        city: input.city.trim() || undefined,
        area: input.area.trim() || undefined,
        joiningDate: input.joiningDate,
        rentalType: input.rentalType || undefined,
        rentAmount,
        rentAmountPaise: rentAmount * 100,
        securityDeposit,
        securityDepositPaise: securityDeposit * 100,
        createdAt: nowISO,
      };

      const newFinancials: MockFinancialRecord[] = [];
      if (rentAmount > 0) {
        newFinancials.push({
          id: `fin-rent-${tenantId}`,
          ownerId: DEMO_OWNER_ID,
          propertyId: input.propertyId,
          type: 'due',
          period: determineDuePeriod(input.joiningDate),
          amount: rentAmount,
          description: `Initial rent due for ${tenant.name}`,
          tenantId,
          category: 'Rent',
          dueFrom: input.joiningDate,
          dueTo: input.joiningDate,
          createdAt: nowISO,
        });
      }

      setState((prev) => {
        const nextTenants = [tenant, ...prev.tenants];
        return {
          ...prev,
          tenants: nextTenants,
          rooms: syncRoomOccupancy(prev.rooms, nextTenants),
          financialRecords: [...newFinancials, ...prev.financialRecords],
        };
      });

      return { ok: true, tenant };
    },
    [state.rooms, state.tenants]
  );

  const addBooking = useCallback(
    (input: AddBookingInput): BookingActionResult => {
      const result = createBookingRecord({
        input: { ...input, actorName: 'Owner' },
        properties: state.properties,
        rooms: state.rooms,
        activeTenants: state.tenants,
        movedOutTenants: state.movedOutTenants,
        bookings: state.bookings,
        currentOwnerId: DEMO_OWNER_ID,
        isDemoMode: true,
      });
      if (!result.ok) return result;
      setState((prev) => ({
        ...prev,
        bookings: [result.booking, ...prev.bookings],
      }));
      return result;
    },
    [state.bookings, state.movedOutTenants, state.properties, state.rooms, state.tenants]
  );

  const updateBooking = useCallback(
    (bookingId: string, input: AddBookingInput): BookingActionResult => {
      const existing = state.bookings.find((b) => b.id === bookingId);
      if (!existing) {
        return { ok: false, message: 'Booking not found.' };
      }
      const result = updateBookingRecord({
        booking: existing,
        input,
        properties: state.properties,
        rooms: state.rooms,
        activeTenants: state.tenants,
        movedOutTenants: state.movedOutTenants,
        bookings: state.bookings,
        currentOwnerId: DEMO_OWNER_ID,
        isDemoMode: true,
      });
      if (!result.ok) return result;
      setState((prev) => ({
        ...prev,
        bookings: prev.bookings.map((b) => (b.id === bookingId ? result.booking : b)),
      }));
      return result;
    },
    [state.bookings, state.movedOutTenants, state.properties, state.rooms, state.tenants]
  );

  const acceptAndMoveInBooking = useCallback(
    (
      bookingId: string
    ):
      | { ok: true; booking: BookingRecord; tenant: MockTenant }
      | { ok: false; message: string } => {
      const existing = state.bookings.find((b) => b.id === bookingId);
      if (!existing) {
        return { ok: false, message: 'Booking not found.' };
      }
      const result = prepareBookingDirectMoveIn({
        booking: existing,
        properties: state.properties,
        rooms: state.rooms,
        activeTenants: state.tenants,
        movedOutTenants: state.movedOutTenants,
        bookings: state.bookings,
        currentOwnerId: DEMO_OWNER_ID,
        isDemoMode: true,
        actorName: 'Owner',
      });
      if (!result.ok) return result;

      const newFinancials: MockFinancialRecord[] = [];
      const moveInDate = result.booking.actualMoveInDate ?? getTodayDateString();
      if ((result.tenant.rentAmount ?? 0) > 0) {
        newFinancials.push({
          id: `fin-rent-${result.tenant.id}`,
          ownerId: DEMO_OWNER_ID,
          propertyId: result.tenant.propertyId,
          type: 'due',
          period: determineDuePeriod(moveInDate),
          amount: result.tenant.rentAmount ?? 0,
          description: `Initial rent due for ${result.tenant.name}`,
          tenantId: result.tenant.id,
          category: 'Rent',
          dueFrom: moveInDate,
          dueTo: moveInDate,
          createdAt: result.booking.updatedAt,
        });
      }

      setState((prev) => {
        const nextTenants = [result.tenant, ...prev.tenants];
        return {
          ...prev,
          tenants: nextTenants,
          rooms: syncRoomOccupancy(prev.rooms, nextTenants),
          bookings: prev.bookings.map((b) => (b.id === bookingId ? result.booking : b)),
          financialRecords: [...newFinancials, ...prev.financialRecords],
        };
      });

      return result;
    },
    [state.bookings, state.movedOutTenants, state.properties, state.rooms, state.tenants]
  );

  const cancelBooking = useCallback(
    (bookingId: string, reason?: string): BookingActionResult => {
      const existing = state.bookings.find((b) => b.id === bookingId);
      if (!existing) {
        return { ok: false, message: 'Booking not found.' };
      }
      const result = evaluateBookingCancellation({
        booking: existing,
        currentOwnerId: DEMO_OWNER_ID,
        isDemoMode: true,
        reason,
        actorName: 'Owner',
      });
      if (!result.ok) return result;
      setState((prev) => ({
        ...prev,
        bookings: prev.bookings.map((b) => (b.id === bookingId ? result.booking : b)),
      }));
      return result;
    },
    [state.bookings]
  );

  const addDue = useCallback(
    (input: AddDueInputLike): { ok: true } | { ok: false; message: string } => {
      if (!input.amount || input.amount <= 0) {
        return { ok: false, message: 'Enter an amount greater than 0.' };
      }
      const record: MockFinancialRecord = {
        id: `fin-due-${Date.now()}`,
        ownerId: DEMO_OWNER_ID,
        propertyId: input.propertyId,
        type: 'due',
        period: determineDuePeriod(input.dueFrom),
        amount: Math.round(input.amount),
        description: input.description.trim() || `${input.category} due`,
        tenantId: input.tenantId,
        category: input.category,
        dueFrom: input.dueFrom,
        dueTo: input.dueTo,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        financialRecords: [record, ...prev.financialRecords],
      }));
      return { ok: true };
    },
    []
  );

  const recordCollection = useCallback(
    (input: { propertyId: string; amount: number; description: string; tenantId?: string }) => {
      const record: MockFinancialRecord = {
        id: `fin-col-${Date.now()}`,
        ownerId: DEMO_OWNER_ID,
        propertyId: input.propertyId,
        type: 'collection',
        period: 'today',
        amount: Math.round(input.amount),
        description: input.description.trim() || 'Payment recorded',
        tenantId: input.tenantId,
        recordedAt: getTodayDateString(),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        financialRecords: [record, ...prev.financialRecords],
      }));
    },
    []
  );

  const addExpense = useCallback(
    (input: { propertyId: string; amount: number; description: string }) => {
      const record: MockFinancialRecord = {
        id: `fin-exp-${Date.now()}`,
        ownerId: DEMO_OWNER_ID,
        propertyId: input.propertyId,
        type: 'expense',
        period: 'this_month',
        amount: Math.round(input.amount),
        description: input.description.trim() || 'Property expense',
        recordedAt: getTodayDateString(),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        financialRecords: [record, ...prev.financialRecords],
      }));
    },
    []
  );

  const addRoom = useCallback(
    (input: {
      propertyId: string;
      roomNumber: string;
      floor: string;
      totalBeds: number;
      rentPerBed?: number;
    }): { ok: true } | { ok: false; message: string } => {
      const num = input.roomNumber.trim();
      if (!num) return { ok: false, message: 'Enter a room number.' };
      if (state.rooms.some((r) => r.propertyId === input.propertyId && r.roomNumber.toLowerCase() === num.toLowerCase())) {
        return { ok: false, message: `Room ${num} already exists in this property.` };
      }
      const room: MockRoom = {
        id: `room-${Date.now()}`,
        ownerId: DEMO_OWNER_ID,
        propertyId: input.propertyId,
        roomNumber: num,
        floor: input.floor.trim() || '1st Floor',
        totalBeds: Math.max(1, Math.min(10, Math.round(input.totalBeds))),
        occupiedBeds: 0,
        rentPerBed: input.rentPerBed,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        rooms: [...prev.rooms, room],
      }));
      return { ok: true };
    },
    [state.rooms]
  );

  const dataset: HomeDataset = useMemo(
    () => ({
      properties: state.properties,
      rooms: state.rooms,
      tenants: state.tenants,
      movedOutTenants: state.movedOutTenants,
      staff: state.staff,
      financialRecords: state.financialRecords,
    }),
    [
      state.financialRecords,
      state.movedOutTenants,
      state.properties,
      state.rooms,
      state.staff,
      state.tenants,
    ]
  );

  const value = useMemo<WorkspaceContextValue>(
    () => ({
      ...state,
      dataset,
      setSelectedPropertyId,
      addTenant,
      addBooking,
      updateBooking,
      acceptAndMoveInBooking,
      cancelBooking,
      addDue,
      recordCollection,
      addExpense,
      addRoom,
    }),
    [
      state,
      dataset,
      setSelectedPropertyId,
      addTenant,
      addBooking,
      updateBooking,
      acceptAndMoveInBooking,
      cancelBooking,
      addDue,
      recordCollection,
      addExpense,
      addRoom,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
