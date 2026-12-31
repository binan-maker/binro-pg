import type { TenantGender, TenantRentalType } from '@/types/home';

export type BookingStatus = 'pending' | 'accepted' | 'cancelled';

export type BookingHistoryEventType = 'created' | 'accepted' | 'cancelled' | 'moved_in';

export type BookingHistoryEvent = {
  id: string;
  type: BookingHistoryEventType;
  timestamp: string;
  actorName?: string;
  note?: string;
};

export type BookingRecord = {
  id: string;
  ownerId?: string;
  propertyId: string;
  roomId: string;
  roomNumber: string;
  bedLabel?: string;
  fullName: string;
  phoneCountryCode: string;
  phoneNumber: string;
  phone: string;
  email?: string;
  gender?: TenantGender;
  rentalType?: TenantRentalType;
  expectedRentAmount?: number;
  expectedDepositAmount?: number;
  bookingDate: string;
  expectedMoveInDate: string;
  actualMoveInDate: string | null;
  notes?: string;
  status: BookingStatus;
  linkedTenantId: string | null;
  createdAt: string;
  updatedAt: string;
  acceptedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  history: readonly BookingHistoryEvent[];
};

export type AddBookingInput = {
  propertyId: string;
  roomId: string;
  bedLabel?: string;
  fullName: string;
  phoneCountryCode?: string;
  phoneNumber: string;
  email?: string;
  gender?: TenantGender;
  rentalType?: TenantRentalType;
  expectedRentAmount?: string | number;
  expectedDepositAmount?: string | number;
  bookingDate?: string;
  expectedMoveInDate: string;
  notes?: string;
  actorName?: string;
};

export type BookingFormErrors = Partial<Record<keyof AddBookingInput, string>>;

export type BookingActionResult =
  | { ok: true; booking: BookingRecord }
  | { ok: false; message: string; errors?: BookingFormErrors };

export type BookingsSummaryData = {
  todayCount: number;
  yesterdayCount: number;
  last7DaysCount: number;
};

export type BookingStatusFilter = 'all' | BookingStatus | 'moved_in';
export type BookingSortBy =
  | 'latest_booking'
  | 'earliest_booking'
  | 'expected_move_in_asc'
  | 'expected_move_in_desc'
  | 'name_asc';

export type BookingDatePreset = 'all_time' | 'today' | 'yesterday' | 'last_7_days' | 'this_month';

export type BookingFilterState = {
  status: BookingStatusFilter;
  datePreset: BookingDatePreset;
  sortBy: BookingSortBy;
  propertyIds: string[];
  roomNumbers: string[];
};

export type MoveInHistoryStatus = 'moved_in' | 'accepted';

export type MoveInHistoryItem = {
  id: string;
  source: 'booking' | 'tenancy_history';
  bookingId: string | null;
  tenantId: string | null;
  isArchivedTenant: boolean;
  fullName: string;
  phone: string;
  propertyId: string;
  propertyName: string;
  roomId: string;
  roomNumber: string;
  bedLabel?: string;
  bookingDate: string | null;
  expectedMoveInDate: string | null;
  actualMoveInDate: string | null;
  rentAmount?: number;
  securityDeposit?: number;
  profession?: string;
  status: MoveInHistoryStatus;
  sortDate: string;
};

export type MoveInHistorySortBy = 'latest' | 'earliest' | 'name_asc';
export type MoveInHistoryDatePreset =
  | 'all_time'
  | 'today'
  | 'yesterday'
  | 'this_month'
  | 'last_month';
export type MoveInHistoryStatusFilter = 'all' | MoveInHistoryStatus;

export type MoveInHistoryFilterState = {
  status: MoveInHistoryStatusFilter;
  datePreset: MoveInHistoryDatePreset;
  sortBy: MoveInHistorySortBy;
  propertyIds: string[];
};
