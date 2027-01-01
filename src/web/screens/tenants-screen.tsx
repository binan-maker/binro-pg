import {
  ArrowLeft,
  ArrowRight,
  CalendarCheck2,
  ChevronDown,
  Filter,
  Home,
  Phone,
  Search,
  SlidersHorizontal,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  createDefaultBookingFilters,
  filterAndSortBookings,
} from '@/lib/bookings';
import type { BookingRecord, BookingStatusFilter } from '@/types/bookings';
import {
  computeDaysBetweenISO,
  formatINR,
  formatShortDate,
  getTodayDateString,
} from '@/utils/finance';

import { Avatar } from '../components/avatar';
import { BookingReviewSheet } from '../components/booking-review-sheet';
import { CancelBookingSheet } from '../components/cancel-booking-sheet';
import { SheetModal } from '../components/sheet-modal';
import { useWorkspace } from '../store';
import { ALL_PROPERTIES_ID } from '../types-ext';

type TenantsScreenProps = {
  activeSubTab: 'tenants' | 'booking' | 'leads';
  onChangeSubTab: (tab: 'tenants' | 'booking' | 'leads') => void;
  onBack: () => void;
  onOpenPropertyPicker: () => void;
  onOpenAddTenant: () => void;
  onOpenNewBooking: () => void;
  onOpenEditBooking: (booking: BookingRecord) => void;
  onOpenTenantProfile: (tenantId: string) => void;
  onShowNotice: (msg: string, tone?: 'success' | 'error') => void;
};

export function TenantsScreen({
  activeSubTab,
  onChangeSubTab,
  onBack,
  onOpenPropertyPicker,
  onOpenAddTenant,
  onOpenNewBooking,
  onOpenEditBooking,
  onOpenTenantProfile,
  onShowNotice,
}: TenantsScreenProps) {
  const {
    properties,
    tenants,
    movedOutTenants,
    activeStatuses,
    bookings,
    selectedPropertyId,
    acceptAndMoveInBooking,
    cancelBooking,
  } = useWorkspace();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<BookingStatusFilter>('all');
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [historySheetOpen, setHistorySheetOpen] = useState(false);
  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [cancelBookingId, setCancelBookingId] = useState<string | null>(null);

  const selectedPropertyName = useMemo(() => {
    if (selectedPropertyId === ALL_PROPERTIES_ID) return 'All Properties';
    return properties.find((p) => p.id === selectedPropertyId)?.name ?? 'All Properties';
  }, [properties, selectedPropertyId]);

  const propertyMap = useMemo(
    () => new Map(properties.map((p) => [p.id, p.name])),
    [properties]
  );

  const todayISO = getTodayDateString();

  const scopedBookings = useMemo(
    () =>
      bookings.filter(
        (b) => selectedPropertyId === ALL_PROPERTIES_ID || b.propertyId === selectedPropertyId
      ),
    [bookings, selectedPropertyId]
  );

  const filteredBookings = useMemo(
    () =>
      filterAndSortBookings({
        bookings,
        selectedPropertyId,
        searchQuery,
        filters: {
          ...createDefaultBookingFilters(),
          status: statusFilter,
        },
        todayISO,
      }),
    [bookings, searchQuery, selectedPropertyId, statusFilter, todayISO]
  );

  const moveInMetrics = useMemo(() => {
    let within7 = 0;
    let within30 = 0;
    for (const b of scopedBookings) {
      if (b.status === 'cancelled' || b.linkedTenantId) continue;
      const days = computeDaysBetweenISO(todayISO, b.expectedMoveInDate);
      if (days >= 0 && days <= 7) within7 += 1;
      if (days >= 0 && days <= 30) within30 += 1;
    }
    return { within7, within30, total: scopedBookings.length };
  }, [scopedBookings, todayISO]);

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenants.filter((t) => {
      if (selectedPropertyId !== ALL_PROPERTIES_ID && t.propertyId !== selectedPropertyId) {
        return false;
      }
      if (!q) return true;
      return `${t.name} room ${t.roomNumber} ${t.phone ?? ''}`.toLowerCase().includes(q);
    });
  }, [searchQuery, selectedPropertyId, tenants]);

  const noticeIds = useMemo(
    () => new Set(activeStatuses.filter((s) => s.status === 'notice').map((s) => s.tenantId)),
    [activeStatuses]
  );

  const reviewBooking = useMemo(
    () => (reviewBookingId ? bookings.find((b) => b.id === reviewBookingId) ?? null : null),
    [bookings, reviewBookingId]
  );
  const cancelTarget = useMemo(
    () => (cancelBookingId ? bookings.find((b) => b.id === cancelBookingId) ?? null : null),
    [bookings, cancelBookingId]
  );

  const handleAccept = (booking: BookingRecord) => {
    const res = acceptAndMoveInBooking(booking.id);
    if (!res.ok) {
      onShowNotice(res.message, 'error');
      return;
    }
    setReviewBookingId(null);
    onShowNotice(`${res.tenant.name} moved into Room ${res.tenant.roomNumber} (${res.tenant.bedLabel}).`, 'success');
  };

  const handleRequestCancel = (booking: BookingRecord) => {
    setReviewBookingId(null);
    // Defer opening the next modal slightly to avoid overlapping sheets.
    window.setTimeout(() => {
      setCancelBookingId(booking.id);
    }, 60);
  };

  const handleConfirmCancel = (reason: string | undefined) => {
    if (!cancelTarget) return;
    const res = cancelBooking(cancelTarget.id, reason);
    setCancelBookingId(null);
    if (!res.ok) {
      onShowNotice(res.message, 'error');
      return;
    }
    onShowNotice(`${cancelTarget.fullName}’s booking cancelled.`, 'success');
  };

  return (
    <div className="px-4 pt-3 pb-28">
      {/* Header */}
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#111827] hover:bg-white/60">
            <ArrowLeft className="h-5 w-5" strokeWidth={2.2} />
          </button>
          <h1 className="text-[19px] font-semibold text-[#111827]">Tenants</h1>
        </div>
        <button
          type="button"
          onClick={onOpenPropertyPicker}
          className="inline-flex h-9 max-w-[180px] cursor-pointer items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white/80 px-3.5 text-[13px] font-medium text-[#111827] hover:bg-white">
          <span className="truncate">{selectedPropertyName}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-[#475569]" strokeWidth={2} />
        </button>
      </div>

      {/* Top Tabs */}
      <div className="mb-4 grid grid-cols-3 border-b border-[#E5E7EB]">
        <TopTab
          label="Tenants"
          active={activeSubTab === 'tenants'}
          icon={<Users className="h-[18px] w-[18px]" strokeWidth={1.9} />}
          onClick={() => onChangeSubTab('tenants')}
        />
        <TopTab
          label="Booking"
          active={activeSubTab === 'booking'}
          icon={<CalendarCheck2 className="h-[18px] w-[18px]" strokeWidth={1.9} />}
          onClick={() => onChangeSubTab('booking')}
        />
        <TopTab
          label="Leads"
          active={activeSubTab === 'leads'}
          icon={<Filter className="h-[18px] w-[18px]" strokeWidth={1.9} />}
          onClick={() => onChangeSubTab('leads')}
        />
      </div>

      {/* Search + Filter */}
      {activeSubTab !== 'leads' ? (
        <div className="mb-3.5 flex items-center gap-2.5">
          <div className="flex h-11 flex-1 items-center gap-2 rounded-xl border border-[#BFC5CE] bg-white px-3.5 focus-within:border-[#2563EB]">
            <Search className="h-[18px] w-[18px] shrink-0 text-[#475569]" strokeWidth={2} />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder='Search "Raghav" or "Room 101"'
              className="flex-1 bg-transparent text-[14px] text-[#111827] placeholder:text-[#64748B] focus:outline-none"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="cursor-pointer text-[#64748B]">
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
          {activeSubTab === 'booking' ? (
            <button
              type="button"
              onClick={() => setFilterSheetOpen(true)}
              aria-label="Filter bookings"
              className={`relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border transition ${
                statusFilter !== 'all'
                  ? 'border-[#2563EB] bg-[#EAF2FF] text-[#2563EB]'
                  : 'border-[#BFC5CE] bg-white text-[#111827]'
              }`}>
              <SlidersHorizontal className="h-[18px] w-[18px]" strokeWidth={2} />
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Booking Sub-Tab */}
      {activeSubTab === 'booking' ? (
        <div>
          {/* Horizontal metric strip */}
          <div className="no-scrollbar mb-3.5 flex gap-2.5 overflow-x-auto pb-0.5">
            <MetricPill label="Move in within 7 days" value={moveInMetrics.within7} tone="due" />
            <MetricPill label="Move in within 30 days" value={moveInMetrics.within30} tone="due" />
            <MetricPill label="Total Booking" value={moveInMetrics.total} tone="primary" />
          </div>

          {/* Booking History banner */}
          <button
            type="button"
            onClick={() => setHistorySheetOpen(true)}
            className="mb-4 flex w-full cursor-pointer items-center justify-between rounded-xl border border-[#F3D28B] bg-[#FEF3C7]/70 px-3.5 py-2.5 text-left transition hover:bg-[#FEF3C7]">
            <div className="flex items-center gap-2 text-[14px] font-semibold text-[#B45309]">
              <Zap className="h-4 w-4 fill-current" />
              <span>Booking History</span>
            </div>
            <span className="flex h-6 w-6 items-center justify-center rounded-full border border-[#B45309]/50 text-[#B45309]">
              <ArrowRight className="h-3.5 w-3.5" strokeWidth={2.2} />
            </span>
          </button>

          {/* Booking Cards */}
          <div className="flex flex-col gap-3">
            {filteredBookings.map((booking) => {
              const isMovedIn = Boolean(booking.linkedTenantId);
              const badge = isMovedIn
                ? { label: 'Moved In', cls: 'bg-[#E8F7F0] text-[#0F7A4D] border-[#B8E6CF]' }
                : booking.status === 'accepted'
                  ? { label: 'Accepted', cls: 'bg-[#EAF2FF] text-[#2563EB] border-[#CFE0FC]' }
                  : booking.status === 'cancelled'
                    ? { label: 'Cancelled', cls: 'bg-[#FDECEC] text-[#C81E2C] border-[#F8B8BC]' }
                    : { label: 'Waiting', cls: 'bg-[#FEF3C7] text-[#B45309] border-[#F3D28B]' };

              return (
                <div
                  key={booking.id}
                  className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                  <div className="flex items-center gap-3 pb-3 border-b border-slate-100">
                    <Avatar name={booking.fullName} size={52} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="truncate text-[15.5px] font-semibold text-[#111827]">
                          {booking.fullName}
                        </div>
                        <span
                          className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[#475569]">
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3.5 w-3.5 text-[#2563EB]" />
                          {booking.phone}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Home className="h-3.5 w-3.5 text-[#2563EB]" />
                          Room {booking.roomNumber}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3">
                    <div className="grid grid-cols-2 gap-3 text-[12px]">
                      <div>
                        <div className="text-[#64748B]">Booking Date :</div>
                        <div className="font-medium text-[#111827]">
                          {formatShortDate(booking.bookingDate)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[#64748B]">Joining Date :</div>
                        <div className="font-medium text-[#111827]">
                          {formatShortDate(booking.expectedMoveInDate)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReviewBookingId(booking.id)}
                      className="min-h-[38px] min-w-[96px] cursor-pointer rounded-xl border border-[#2563EB] bg-white px-4 text-[13.5px] font-semibold text-[#2563EB] transition hover:bg-[#EAF2FF] active:scale-[0.98]">
                      Review
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="mt-4 text-center text-[12.5px] text-[#64748B]">
            Showing all {filteredBookings.length} items
          </div>

          {/* Floating New Booking Button */}
          <button
            type="button"
            onClick={onOpenNewBooking}
            className="fixed bottom-[86px] right-4 z-30 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#2563EB] px-5 py-3 text-[14.5px] font-semibold text-white shadow-[0_6px_18px_rgba(37,99,235,0.35)] transition hover:bg-[#1D4ED8] active:scale-95 sm:right-[calc(50%-204px)]">
            <CalendarCheck2 className="h-[18px] w-[18px]" strokeWidth={2.2} />
            <span>New Booking</span>
          </button>
        </div>
      ) : null}

      {/* Tenants Sub-Tab */}
      {activeSubTab === 'tenants' ? (
        <div>
          <div className="mb-3 grid grid-cols-3 gap-2">
            <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5">
              <div className="text-[18px] font-bold text-[#111827] tabular-nums">
                {filteredTenants.length}
              </div>
              <div className="text-[11.5px] text-[#64748B]">Active</div>
            </div>
            <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5">
              <div className="text-[18px] font-bold text-[#B45309] tabular-nums">
                {filteredTenants.filter((t) => noticeIds.has(t.id)).length}
              </div>
              <div className="text-[11.5px] text-[#64748B]">Notice</div>
            </div>
            <div className="rounded-xl border border-[#E5E7EB] bg-white px-3 py-2.5">
              <div className="text-[18px] font-bold text-[#64748B] tabular-nums">
                {movedOutTenants.filter(
                  (m) => selectedPropertyId === ALL_PROPERTIES_ID || m.propertyId === selectedPropertyId
                ).length}
              </div>
              <div className="text-[11.5px] text-[#64748B]">Moved Out</div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            {filteredTenants.map((tenant) => (
              <button
                key={tenant.id}
                type="button"
                onClick={() => onOpenTenantProfile(tenant.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-3.5 text-left transition hover:border-[#CFE0FC]">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={tenant.name} size={46} />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[15px] font-semibold text-[#111827]">
                        {tenant.name}
                      </span>
                      {noticeIds.has(tenant.id) ? (
                        <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10.5px] font-semibold text-[#B45309]">
                          Notice
                        </span>
                      ) : null}
                    </div>
                    <div className="truncate text-[12.5px] text-[#64748B]">
                      Room {tenant.roomNumber} · {tenant.bedLabel} ·{' '}
                      {propertyMap.get(tenant.propertyId) ?? 'Property'}
                    </div>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-[13.5px] font-semibold text-[#111827] tabular-nums">
                    {tenant.rentAmount ? formatINR(tenant.rentAmount) : '—'}
                  </div>
                  <div className="text-[11px] text-[#64748B]">/ month</div>
                </div>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenAddTenant}
            className="fixed bottom-[86px] right-4 z-30 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#2563EB] px-5 py-3 text-[14.5px] font-semibold text-white shadow-[0_6px_18px_rgba(37,99,235,0.35)] transition hover:bg-[#1D4ED8] active:scale-95 sm:right-[calc(50%-204px)]">
            <UserPlus className="h-[18px] w-[18px]" strokeWidth={2.2} />
            <span>Add Tenant</span>
          </button>
        </div>
      ) : null}

      {/* Leads Sub-Tab */}
      {activeSubTab === 'leads' ? (
        <div className="rounded-2xl border border-[#E5E7EB] bg-white px-6 py-12 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EAF2FF] text-[#2563EB]">
            <Filter className="h-6 w-6" />
          </div>
          <h2 className="text-[16px] font-semibold text-[#111827]">No leads yet</h2>
          <p className="mt-1 text-[13.5px] text-[#64748B]">
            Use the Booking tab to manage upcoming room reservations.
          </p>
        </div>
      ) : null}

      {/* Inline Review Bottom Sheet */}
      <BookingReviewSheet
        open={reviewBooking !== null}
        booking={reviewBooking}
        propertyName={
          reviewBooking ? propertyMap.get(reviewBooking.propertyId) ?? 'Property' : 'Property'
        }
        onClose={() => setReviewBookingId(null)}
        onAccept={handleAccept}
        onRequestCancel={handleRequestCancel}
        onEdit={(b) => {
          setReviewBookingId(null);
          onOpenEditBooking(b);
        }}
        onViewTenant={(tenantId) => {
          setReviewBookingId(null);
          onOpenTenantProfile(tenantId);
        }}
      />

      {/* Universal Cancel Booking Bottom Sheet */}
      <CancelBookingSheet
        open={cancelTarget !== null}
        booking={cancelTarget}
        onKeep={() => setCancelBookingId(null)}
        onConfirmCancel={handleConfirmCancel}
      />

      {/* Booking Filter Sheet */}
      <SheetModal
        open={filterSheetOpen}
        onClose={() => setFilterSheetOpen(false)}
        ariaLabel="Filter Bookings"
        transitionStyle="fade">
        <div className="flex items-center justify-between pb-3">
          <h2 className="text-[18px] font-semibold text-[#111827]">Filter Bookings</h2>
          <button
            type="button"
            onClick={() => setFilterSheetOpen(false)}
            className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#111827]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-col gap-2 pb-2">
          {(
            [
              ['all', 'All Bookings'],
              ['pending', 'Waiting'],
              ['accepted', 'Accepted'],
              ['moved_in', 'Moved In'],
              ['cancelled', 'Cancelled'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setStatusFilter(key);
                setFilterSheetOpen(false);
              }}
              className={`w-full cursor-pointer rounded-xl border px-4 py-3 text-left text-[14.5px] font-semibold transition ${
                statusFilter === key
                  ? 'border-[#2563EB] bg-[#EAF2FF] text-[#2563EB]'
                  : 'border-[#E5E7EB] bg-white text-[#111827]'
              }`}>
              {label}
            </button>
          ))}
        </div>
      </SheetModal>

      {/* Booking History Sheet */}
      <SheetModal
        open={historySheetOpen}
        onClose={() => setHistorySheetOpen(false)}
        ariaLabel="Booking History">
        <div className="flex items-center justify-between pb-3">
          <h2 className="text-[18px] font-semibold text-[#111827]">Booking History</h2>
          <button
            type="button"
            onClick={() => setHistorySheetOpen(false)}
            className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#111827]">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex flex-col gap-2.5 pb-2">
          {scopedBookings.length === 0 ? (
            <p className="rounded-xl bg-white p-6 text-center text-[13.5px] text-[#64748B]">
              No booking history records yet.
            </p>
          ) : (
            scopedBookings.map((b) => (
              <div key={b.id} className="rounded-xl border border-[#E5E7EB] bg-white p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[14.5px] font-semibold text-[#111827]">{b.fullName}</span>
                  <span className="text-[12px] font-semibold text-[#475569] capitalize">
                    {b.linkedTenantId ? 'Moved In' : b.status}
                  </span>
                </div>
                <div className="mt-0.5 text-[12px] text-[#64748B]">
                  Room {b.roomNumber} · {formatShortDate(b.bookingDate)}
                </div>
                {b.cancelReason ? (
                  <div className="mt-1 text-[12px] text-[#C81E2C]">Reason: {b.cancelReason}</div>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {b.history.map((ev) => (
                    <span
                      key={ev.id}
                      className="rounded-md bg-[#F5F7FC] px-2 py-0.5 text-[11px] font-medium text-[#475569]">
                      {ev.type.replace('_', ' ')} · {ev.timestamp.slice(0, 10)}
                    </span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </SheetModal>
    </div>
  );
}

function TopTab({
  label,
  icon,
  active,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative flex cursor-pointer flex-col items-center gap-1 pb-2.5 text-[12.5px] font-semibold transition ${
        active ? 'text-[#2563EB]' : 'text-[#475569]'
      }`}>
      {icon}
      <span>{label}</span>
      {active ? (
        <span className="absolute bottom-0 left-3 right-3 h-[2.5px] rounded-full bg-[#2563EB]" />
      ) : null}
    </button>
  );
}

function MetricPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: 'due' | 'primary';
}) {
  return (
    <div className="min-w-[146px] shrink-0 rounded-xl border border-[#E5E7EB] bg-white px-3.5 py-2.5">
      <div
        className={`text-[17px] font-bold tabular-nums ${
          tone === 'due' ? 'text-[#B45309]' : 'text-[#2563EB]'
        }`}>
        {value}
      </div>
      <div className="text-[11.5px] font-medium text-[#475569]">{label}</div>
    </div>
  );
}
