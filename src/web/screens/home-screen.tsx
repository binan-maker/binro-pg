import {
  Bell,
  Building2,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  DoorOpen,
  IndianRupee,
  MessageCircle,
  Plus,
  Receipt,
  Search,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { BINRO_WHATSAPP_SUPPORT_URL } from '@/constants/support';
import {
  computeFinanceMetrics,
  computeQuickSummary,
  formatINR,
} from '@/utils/finance';
import {
  searchHomeActions,
  searchHomeRecords,
  type HomeSearchActionId,
} from '@/utils/search';

import { Avatar } from '../components/avatar';
import { useWorkspace } from '../store';
import { ALL_PROPERTIES_ID } from '../types-ext';

type HomeScreenProps = {
  onOpenPropertyPicker: () => void;
  onNavigateTab: (tab: 'home' | 'finance' | 'complaints' | 'tenants' | 'property') => void;
  onOpenTenantsTab: (subTab: 'tenants' | 'booking') => void;
  onOpenAddTenant: () => void;
  onOpenNewBooking: () => void;
  onOpenTenantProfile: (tenantId: string) => void;
  onOpenFinanceModal: (kind: 'due' | 'collection' | 'expense') => void;
  onShowNotice: (msg: string) => void;
};

export function HomeScreen({
  onOpenPropertyPicker,
  onNavigateTab,
  onOpenTenantsTab,
  onOpenAddTenant,
  onOpenNewBooking,
  onOpenTenantProfile,
  onOpenFinanceModal,
  onShowNotice,
}: HomeScreenProps) {
  const { properties, dataset, financialRecords, selectedPropertyId, bookings } = useWorkspace();
  const [searchQuery, setSearchQuery] = useState('');

  const selectedPropertyName = useMemo(() => {
    if (selectedPropertyId === ALL_PROPERTIES_ID) return 'All Properties';
    return properties.find((p) => p.id === selectedPropertyId)?.name ?? 'All Properties';
  }, [properties, selectedPropertyId]);

  const metrics = useMemo(
    () => computeFinanceMetrics(financialRecords, selectedPropertyId),
    [financialRecords, selectedPropertyId]
  );

  const summary = useMemo(
    () => computeQuickSummary(dataset, selectedPropertyId),
    [dataset, selectedPropertyId]
  );

  const pendingBookingsCount = useMemo(
    () =>
      bookings.filter(
        (b) =>
          b.status === 'pending' &&
          !b.linkedTenantId &&
          (selectedPropertyId === ALL_PROPERTIES_ID || b.propertyId === selectedPropertyId)
      ).length,
    [bookings, selectedPropertyId]
  );

  const recordResults = useMemo(
    () => searchHomeRecords(searchQuery, selectedPropertyId, dataset),
    [dataset, searchQuery, selectedPropertyId]
  );
  const actionResults = useMemo(() => searchHomeActions(searchQuery), [searchQuery]);
  const isSearching = searchQuery.trim().length > 0;

  const tenantResults = useMemo(
    () => recordResults.filter((r) => r.kind === 'tenant'),
    [recordResults]
  );
  const roomResults = useMemo(
    () => recordResults.filter((r) => r.kind === 'room'),
    [recordResults]
  );
  const propertyResults = useMemo(
    () => recordResults.filter((r) => r.kind === 'property'),
    [recordResults]
  );

  const handleRunAction = (id: HomeSearchActionId) => {
    setSearchQuery('');
    switch (id) {
      case 'add-tenant':
        onOpenAddTenant();
        break;
      case 'new-booking':
        onOpenNewBooking();
        break;
      case 'record-payment':
        onOpenFinanceModal('collection');
        break;
      case 'add-due':
        onOpenFinanceModal('due');
        break;
      case 'add-expense':
        onOpenFinanceModal('expense');
        break;
      case 'view-dues':
      case 'view-collections':
      case 'view-expenses':
        onNavigateTab('finance');
        break;
      case 'view-tenants':
        onOpenTenantsTab('tenants');
        break;
      case 'move-in-history':
        onOpenTenantsTab('booking');
        break;
      case 'add-room':
      case 'property-details':
        onNavigateTab('property');
        break;
      default:
        onShowNotice('Available in the full mobile app.');
        break;
    }
  };

  return (
    <div className="px-4 pt-3 pb-28">
      {/* Top Bar */}
      <div className="mb-3.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar name="Owner" size={40} className="ring-2 ring-white shadow-xs" />
          <div className="min-w-0">
            <div className="truncate text-[14px] font-semibold text-[#2563EB]">
              Namaste <span aria-hidden="true">🙏</span>
            </div>
            <button
              type="button"
              onClick={onOpenPropertyPicker}
              className="flex cursor-pointer items-center gap-1 text-[13px] font-medium text-[#111827] hover:text-[#2563EB]">
              <span className="truncate">{selectedPropertyName}</span>
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#475569]" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <a
            href={BINRO_WHATSAPP_SUPPORT_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#CFE0FC] bg-white/90 px-3 text-[12.5px] font-semibold text-[#16A36A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:bg-white">
            <MessageCircle className="h-4 w-4 fill-[#25D366] text-[#25D366]" />
            <span>Support</span>
          </a>
          <button
            type="button"
            onClick={() => onOpenTenantsTab('booking')}
            aria-label="Pending booking notifications"
            className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-[#CFE0FC] bg-white/90 text-[#2563EB] transition hover:bg-white">
            <Bell className="h-[18px] w-[18px]" strokeWidth={2} />
            {pendingBookingsCount > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#E5484D] px-1 text-[10px] font-bold text-white">
                {pendingBookingsCount}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* Global Search Bar */}
      <div className="relative mb-4">
        <div className="flex h-12 items-center gap-2.5 rounded-2xl border border-[#75A7F5] bg-white px-3.5 shadow-[0_2px_8px_rgba(37,99,235,0.08)] focus-within:border-[#2563EB]">
          <Search className="h-[18px] w-[18px] shrink-0 text-[#475569]" strokeWidth={2.2} />
          <input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tenants, rooms, or actions"
            className="flex-1 bg-transparent text-[14.5px] text-[#111827] placeholder:text-[#64748B] focus:outline-none"
          />
          {isSearching ? (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-full bg-slate-200 text-slate-600 hover:bg-slate-300">
              <X className="h-3.5 w-3.5" strokeWidth={2.6} />
            </button>
          ) : null}
        </div>
      </div>

      {/* Search Results Overlay */}
      {isSearching ? (
        <div className="flex flex-col gap-3">
          {tenantResults.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
              <div className="px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Tenants
              </div>
              {tenantResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    onOpenTenantProfile(item.id);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-left transition hover:bg-[#F5F7FC]">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={item.title} size={40} />
                    <div className="min-w-0">
                      <div className="truncate text-[14.5px] font-semibold text-[#111827]">
                        {item.title}
                      </div>
                      <div className="truncate text-[12.5px] text-[#64748B]">{item.subtitle}</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>
              ))}
            </div>
          ) : null}

          {roomResults.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
              <div className="px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Rooms
              </div>
              {roomResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    onNavigateTab('property');
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-left transition hover:bg-[#F5F7FC]">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EAF2FF] text-[#2563EB]">
                      <DoorOpen className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[14.5px] font-semibold text-[#111827]">
                        {item.title}
                      </div>
                      <div className="truncate text-[12.5px] text-[#64748B]">{item.subtitle}</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>
              ))}
            </div>
          ) : null}

          {propertyResults.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
              <div className="px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Properties
              </div>
              {propertyResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    onNavigateTab('property');
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-left transition hover:bg-[#F5F7FC]">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF2F8] text-[#2563EB]">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[14.5px] font-semibold text-[#111827]">
                        {item.title}
                      </div>
                      <div className="truncate text-[12.5px] text-[#64748B]">{item.subtitle}</div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>
              ))}
            </div>
          ) : null}

          {actionResults.length > 0 ? (
            <div className="overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white">
              <div className="px-4 pt-3 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#64748B]">
                Quick Actions
              </div>
              {actionResults.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  onClick={() => handleRunAction(action.id)}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-left transition hover:bg-[#F5F7FC]">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        action.tone === 'due'
                          ? 'bg-[#FEF3C7] text-[#B45309]'
                          : 'bg-[#EEF2F8] text-[#1E293B]'
                      }`}>
                      <ActionIcon id={action.id} />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-[14.5px] font-semibold text-[#111827]">
                        {action.title}
                      </div>
                      <div className="truncate text-[12.5px] text-[#64748B]">
                        {action.description}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </button>
              ))}
            </div>
          ) : null}

          {recordResults.length === 0 && actionResults.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E7EB] bg-white px-4 py-8 text-center text-[14px] text-[#64748B]">
              No matching tenants, rooms, or actions found.
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {/* Finance Overview Card */}
          <div className="rounded-[18px] border border-[#BFC5CE] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-[12.5px] font-medium text-[#64748B]">This Month Due</div>
                <div className="text-[24px] font-bold tracking-tight text-[#111827] tabular-nums">
                  {formatINR(metrics.thisMonthDue)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('finance')}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full bg-[#EAF2FF] px-3 py-1.5 text-[12.5px] font-semibold text-[#2563EB]">
                <span>Finance</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => onNavigateTab('finance')}
                className="cursor-pointer rounded-xl bg-[#E8F7F0] p-3 text-left">
                <div className="text-[11.5px] font-medium text-[#0F7A4D]">Collections</div>
                <div className="mt-0.5 text-[16px] font-bold text-[#0F7A4D] tabular-nums">
                  {formatINR(metrics.thisMonthCollection)}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('finance')}
                className="cursor-pointer rounded-xl bg-[#FDECEC] p-3 text-left">
                <div className="text-[11.5px] font-medium text-[#C81E2C]">Expenses</div>
                <div className="mt-0.5 text-[16px] font-bold text-[#C81E2C] tabular-nums">
                  {formatINR(metrics.thisMonthExpenses)}
                </div>
              </button>
            </div>
          </div>

          {/* Quick Summary Grid */}
          <div className="grid grid-cols-4 gap-2">
            <SummaryTile
              label="Tenants"
              value={String(summary.tenantsCount)}
              onClick={() => onOpenTenantsTab('tenants')}
            />
            <SummaryTile
              label="Beds"
              value={String(summary.bedsCount)}
              onClick={() => onNavigateTab('property')}
            />
            <SummaryTile
              label="Bookings"
              value={String(pendingBookingsCount)}
              accent
              onClick={() => onOpenTenantsTab('booking')}
            />
            <SummaryTile
              label="Dues"
              value={String(summary.duesCount)}
              tone="due"
              onClick={() => onNavigateTab('finance')}
            />
          </div>

          {/* Quick Actions */}
          <div className="rounded-[18px] border border-[#E5E7EB] bg-white p-4">
            <h2 className="mb-3 text-[15px] font-semibold text-[#111827]">Quick Actions</h2>
            <div className="grid grid-cols-3 gap-2.5">
              <QuickActionButton
                label="Add Tenant"
                icon={<UserPlus className="h-5 w-5" />}
                onClick={onOpenAddTenant}
              />
              <QuickActionButton
                label="New Booking"
                icon={<CalendarPlus className="h-5 w-5" />}
                onClick={onOpenNewBooking}
              />
              <QuickActionButton
                label="Record Pay"
                icon={<IndianRupee className="h-5 w-5" />}
                onClick={() => onOpenFinanceModal('collection')}
              />
              <QuickActionButton
                label="Add Due"
                icon={<Receipt className="h-5 w-5" />}
                tone="due"
                onClick={() => onOpenFinanceModal('due')}
              />
              <QuickActionButton
                label="Add Expense"
                icon={<Wallet className="h-5 w-5" />}
                onClick={() => onOpenFinanceModal('expense')}
              />
              <QuickActionButton
                label="Rooms"
                icon={<DoorOpen className="h-5 w-5" />}
                onClick={() => onNavigateTab('property')}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryTile({
  label,
  value,
  accent,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  accent?: boolean;
  tone?: 'due';
  onClick: () => void;
}) {
  const numCls = tone === 'due' ? 'text-[#B45309]' : accent ? 'text-[#2563EB]' : 'text-[#111827]';
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer rounded-2xl border border-[#E5E7EB] bg-white px-2 py-3 text-center transition hover:border-[#CFE0FC]">
      <div className={`text-[18px] font-bold tabular-nums ${numCls}`}>{value}</div>
      <div className="mt-0.5 text-[11.5px] font-medium text-[#64748B]">{label}</div>
    </button>
  );
}

function QuickActionButton({
  label,
  icon,
  tone,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  tone?: 'due';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex cursor-pointer flex-col items-center gap-1.5 rounded-2xl border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-3 transition hover:border-[#CFE0FC] hover:bg-[#EAF2FF]/60">
      <div
        className={`flex h-9 w-9 items-center justify-center rounded-xl ${
          tone === 'due' ? 'bg-[#FEF3C7] text-[#B45309]' : 'bg-white text-[#2563EB] shadow-xs'
        }`}>
        {icon}
      </div>
      <span className="text-[11.5px] font-semibold text-[#111827]">{label}</span>
    </button>
  );
}

function ActionIcon({ id }: { id: HomeSearchActionId }) {
  switch (id) {
    case 'add-tenant':
    case 'view-tenants':
      return <UserPlus className="h-[18px] w-[18px]" />;
    case 'new-booking':
    case 'move-in-history':
      return <CalendarPlus className="h-[18px] w-[18px]" />;
    case 'record-payment':
    case 'view-collections':
      return <IndianRupee className="h-[18px] w-[18px]" />;
    case 'add-due':
    case 'view-dues':
      return <Receipt className="h-[18px] w-[18px]" />;
    case 'add-expense':
    case 'view-expenses':
      return <Wallet className="h-[18px] w-[18px]" />;
    case 'add-room':
      return <Plus className="h-[18px] w-[18px]" />;
    case 'property-details':
      return <Building2 className="h-[18px] w-[18px]" />;
    default:
      return <Users className="h-[18px] w-[18px]" />;
  }
}
