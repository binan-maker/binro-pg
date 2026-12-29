import {
  ArrowUpRight,
  BanknoteArrowDown,
  BanknoteArrowUp,
  BedDouble,
  Bell,
  Building2,
  CalendarArrowDown,
  CalendarArrowUp,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ClockArrowDown,
  ClockArrowUp,
  Contact,
  CreditCard,
  DoorOpen,
  FilePlus2,
  FileText,
  Handshake,
  History,
  MailPlus,
  ReceiptIndianRupee,
  Search,
  User,
  UserPlus,
  UserRoundCog,
  UserRoundPlus,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import { BINRO_WHATSAPP_SUPPORT_URL } from '@/constants/support';
import type {
  FinanceFilter,
  FinanceMetrics,
  FinanceSection,
  SearchResultItem,
} from '@/types/home';
import {
  computeFinanceMetrics,
  computeQuickSummary,
  filterFinanceCardsByCategory,
  formatINR,
} from '@/utils/finance';
import { searchHomeRecords } from '@/utils/search';
import {
  BottomSheetModal,
  PropertySelectionSheet,
  WhatsAppLogo,
} from '@/web/components/ui';
import { useAppState, type ActionNotice } from '@/web/context/AppStateContext';

type FinanceMetricCardConfig = {
  key: keyof FinanceMetrics;
  label: string;
  line1: string;
  line2: string;
  section: FinanceSection;
  icon: LucideIcon;
};

const FINANCE_METRIC_CARDS: readonly FinanceMetricCardConfig[] = [
  { key: 'thisMonthDue', label: 'This Month Due', line1: 'This Month', line2: 'Due', section: 'due', icon: CalendarClock },
  { key: 'previousMonthDue', label: 'Previous Month Due', line1: 'Previous Month', line2: 'Due', section: 'due', icon: History },
  { key: 'totalDue', label: 'Total Due', line1: 'Total', line2: 'Due', section: 'due', icon: ReceiptIndianRupee },
  { key: 'todayCollection', label: "Today's Collection", line1: "Today's", line2: 'Collection', section: 'collection', icon: BanknoteArrowDown },
  { key: 'thisMonthCollection', label: 'This Month Collection', line1: 'This Month', line2: 'Collection', section: 'collection', icon: CalendarArrowDown },
  { key: 'previousMonthCollection', label: 'Previous Month Collection', line1: 'Previous Month', line2: 'Collection', section: 'collection', icon: ClockArrowDown },
  { key: 'totalCollection', label: 'Total Collection', line1: 'Total', line2: 'Collection', section: 'collection', icon: Wallet },
  { key: 'thisMonthExpenses', label: 'This Month Expenses', line1: 'This Month', line2: 'Expenses', section: 'expenses', icon: CalendarArrowUp },
  { key: 'previousMonthExpenses', label: 'Previous Month Expenses', line1: 'Previous Month', line2: 'Expenses', section: 'expenses', icon: ClockArrowUp },
  { key: 'totalExpenses', label: 'Total Expenses', line1: 'Total', line2: 'Expenses', section: 'expenses', icon: BanknoteArrowUp },
];

const FILTER_OPTIONS: readonly { id: FinanceFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'due', label: 'Due' },
  { id: 'collection', label: 'Collection' },
  { id: 'expenses', label: 'Expenses' },
];

type QuickActionId =
  | 'add-tenant'
  | 'record-payment'
  | 'add-dues'
  | 'add-staff'
  | 'view-dues'
  | 'add-expense'
  | 'agreements'
  | 'view-collection'
  | 'view-expenses'
  | 'settlement'
  | 'invite-staff'
  | 'contacts'
  | 'property-details';

const QUICK_ACTIONS: readonly {
  id: QuickActionId;
  label: string;
  icon: LucideIcon;
  tone: 'primary' | 'due' | 'expense';
}[] = [
  { id: 'add-tenant', label: 'Add Tenant', icon: UserPlus, tone: 'primary' },
  { id: 'record-payment', label: 'Record Payment', icon: CreditCard, tone: 'primary' },
  { id: 'add-dues', label: 'Add Dues', icon: FilePlus2, tone: 'due' },
  { id: 'add-staff', label: 'Add Staff', icon: UserRoundPlus, tone: 'primary' },
  { id: 'view-dues', label: 'View Dues', icon: ReceiptIndianRupee, tone: 'due' },
  { id: 'add-expense', label: 'Add Expense', icon: ArrowUpRight, tone: 'expense' },
  { id: 'agreements', label: 'Agreements', icon: FileText, tone: 'primary' },
  { id: 'view-collection', label: 'View Collection', icon: Wallet, tone: 'primary' },
  { id: 'view-expenses', label: 'View Expenses', icon: BanknoteArrowUp, tone: 'expense' },
  { id: 'settlement', label: 'Settlement', icon: Handshake, tone: 'primary' },
  { id: 'invite-staff', label: 'Invite Staff', icon: MailPlus, tone: 'primary' },
  { id: 'contacts', label: 'Contacts', icon: Contact, tone: 'primary' },
  { id: 'property-details', label: 'Property Details', icon: Building2, tone: 'primary' },
];

const PENDING_NOTICES: Partial<Record<QuickActionId, ActionNotice>> = {
  'add-staff': {
    title: 'Add Staff',
    message: 'The Add Staff screen route has not been created yet. It will be connected once staff management routes are added.',
  },
  agreements: {
    title: 'Agreements',
    message: 'The Agreements screen route has not been created yet.',
    note: 'Agreements functionality and workflow remain subject to product-scope confirmation (PLAN.md §3.7).',
  },
  settlement: {
    title: 'Settlement',
    message: 'The Settlement screen route has not been created yet. Its layout and workflow are awaiting specification.',
  },
  'invite-staff': {
    title: 'Invite Staff',
    message: 'The Staff Invitation screen route has not been created yet. It will be connected once staff management routes are added.',
  },
  contacts: {
    title: 'Contacts',
    message: 'The Contacts screen route has not been created yet. Its layout and workflow are awaiting specification.',
  },
  'property-details': {
    title: 'Property Details',
    message: 'View and manage rooms across your properties in the Property tab.',
  },
};

function sectionToneClasses(section: FinanceSection) {
  if (section === 'due') {
    return {
      iconWrap: 'bg-due-muted text-due',
      amount: 'text-due',
    };
  }
  if (section === 'expenses') {
    return {
      iconWrap: 'bg-expense-muted text-expense',
      amount: 'text-expense-text',
    };
  }
  return {
    iconWrap: 'bg-primary-muted text-primary',
    amount: 'text-primary',
  };
}

export function HomeScreen() {
  const {
    ownerName,
    isDemoMode,
    properties,
    rooms,
    tenants,
    staff,
    financialRecords,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
    setFinanceSection,
    navigate,
    setNotice,
  } = useAppState();

  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [financeFilter, setFinanceFilter] = useState<FinanceFilter>('all');
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [allActionsOpen, setAllActionsOpen] = useState(false);

  const hasProperties = properties.length > 0;
  const firstName = ownerName.trim().split(/\s+/)[0] || '';

  const activeDataset = useMemo(() => {
    const propIds = new Set(properties.map((p) => p.id));
    return {
      properties,
      rooms: rooms.filter((r) => propIds.has(r.propertyId)),
      tenants: tenants.filter((t) => propIds.has(t.propertyId)),
      staff: staff.filter((s) => propIds.has(s.propertyId)),
      financialRecords: financialRecords.filter((f) => propIds.has(f.propertyId)),
    };
  }, [properties, rooms, tenants, staff, financialRecords]);

  const metrics = useMemo(
    () => computeFinanceMetrics(activeDataset.financialRecords, selectedPropertyId),
    [activeDataset.financialRecords, selectedPropertyId]
  );

  const quickSummary = useMemo(
    () => computeQuickSummary(activeDataset, selectedPropertyId),
    [activeDataset, selectedPropertyId]
  );

  const searchResults = useMemo(
    () => searchHomeRecords(searchQuery, selectedPropertyId, activeDataset),
    [searchQuery, selectedPropertyId, activeDataset]
  );

  const visibleCards = filterFinanceCardsByCategory(FINANCE_METRIC_CARDS, financeFilter);

  const goFinance = (section: FinanceSection) => {
    setFinanceSection(section);
    navigate({ name: 'finance' });
  };

  const handleSelectSearchResult = (item: SearchResultItem) => {
    setSearchQuery('');
    if (item.kind === 'room') {
      navigate({ name: 'property-room-detail', roomId: item.id });
      return;
    }
    if (item.kind === 'property') {
      selectProperty(item.propertyId);
      return;
    }
    setNotice({
      title: item.title,
      message: `${item.subtitle}\n\nOpen the Tenants tab to view or contact this tenant.`,
    });
  };

  const handleQuickAction = (actionId: QuickActionId) => {
    if (actionId === 'add-tenant') {
      navigate({
        name: 'tenants-add',
        propertyId: selectedPropertyId !== 'all' ? selectedPropertyId : undefined,
      });
      return;
    }
    if (actionId === 'record-payment') {
      navigate({ name: 'finance-record-payment' });
      return;
    }
    if (actionId === 'add-dues') {
      navigate({ name: 'finance-add-due' });
      return;
    }
    if (actionId === 'add-expense') {
      navigate({ name: 'finance-add-expense' });
      return;
    }
    if (actionId === 'view-dues') {
      goFinance('due');
      return;
    }
    if (actionId === 'view-collection') {
      goFinance('collection');
      return;
    }
    if (actionId === 'view-expenses') {
      goFinance('expenses');
      return;
    }
    if (actionId === 'property-details') {
      navigate({ name: 'property' });
      return;
    }
    const pending = PENDING_NOTICES[actionId];
    if (pending) setNotice(pending);
  };

  return (
    <div className="min-h-full flex flex-col">
      {/* Top Band */}
      <div className="w-full bg-primary-muted border-b border-primary-border rounded-b-[24px] px-4 pb-3.5 pt-3">
        <div className="max-w-[800px] mx-auto space-y-2.5">
          {/* Header Row */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={() => navigate({ name: 'settings' })}
                aria-label="Open Settings"
                className="w-11 h-11 rounded-full bg-surface border border-primary-border flex items-center justify-center text-primary hover:bg-primary-muted/50 transition cursor-pointer shrink-0"
              >
                <User className="w-5 h-5" />
              </button>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => navigate({ name: 'settings' })}
                  className="text-left max-w-full truncate text-[16.5px] leading-snug text-ink-secondary cursor-pointer hover:opacity-80"
                >
                  {firstName ? (
                    <>
                      Welcome, <span className="font-semibold text-ink">{firstName}</span> 👋
                    </>
                  ) : (
                    <span>Welcome 👋</span>
                  )}
                </button>
                {hasProperties ? (
                  <button
                    type="button"
                    onClick={() => setPropertySheetOpen(true)}
                    className="flex items-center gap-1 text-[13px] font-semibold text-primary hover:underline cursor-pointer truncate max-w-full"
                  >
                    <span className="text-ink-muted font-normal">Property:</span>
                    <span className="truncate">{selectedPropertyLabel}</span>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={openAddPropertyModal}
                    aria-label="Add Property. Tap to add your first property."
                    className="flex items-center gap-1 text-[13px] font-medium text-ink-secondary hover:text-primary hover:underline cursor-pointer truncate max-w-full"
                  >
                    <span className="truncate">Add Property</span>
                    <ChevronDown className="w-3.5 h-3.5 shrink-0 text-ink-muted" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <a
                href={BINRO_WHATSAPP_SUPPORT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3 rounded-full bg-surface border border-primary-border flex items-center gap-1.5 text-[13.5px] font-medium text-primary hover:bg-white/80 transition"
              >
                <WhatsAppLogo size={16} />
                <span>Support</span>
              </a>
              <button
                type="button"
                onClick={() =>
                  setNotice({
                    title: 'Notifications',
                    message:
                      'The Notifications screen route has not been created yet. It will be connected in an upcoming phase.',
                  })
                }
                aria-label="Notifications"
                className="w-10 h-10 rounded-full bg-surface border border-primary-border flex items-center justify-center text-primary hover:bg-white/80 transition cursor-pointer shrink-0"
              >
                <Bell className="w-4.5 h-4.5" />
              </button>
            </div>
          </div>

          {/* Global Search Bar */}
          <div className="relative">
            <Search className="w-4.5 h-4.5 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Raghav or room 101..."
              aria-label="Global search for tenants, rooms, and properties"
              className="w-full min-h-[46px] pl-10 pr-9 py-2.5 rounded-[14px] bg-surface border border-primary-border text-[14.5px] text-ink placeholder:text-ink-muted focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-surface-alt flex items-center justify-center text-ink-secondary cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}

            {searchQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 bg-surface rounded-[14px] border border-line shadow-lg overflow-hidden max-h-[280px] overflow-y-auto">
                {searchResults.length === 0 ? (
                  <div className="p-4 text-center text-[13.5px] text-ink-secondary">
                    No matching tenants, rooms, or properties found.
                  </div>
                ) : (
                  searchResults.map((item) => {
                    const Icon =
                      item.kind === 'tenant'
                        ? User
                        : item.kind === 'room'
                          ? DoorOpen
                          : Building2;
                    return (
                      <button
                        key={`${item.kind}-${item.id}`}
                        type="button"
                        onClick={() => handleSelectSearchResult(item)}
                        className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left border-b border-line last:border-b-0 hover:bg-primary-muted/50 transition cursor-pointer"
                      >
                        <div className="w-8 h-8 rounded-[10px] bg-primary-muted text-primary flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[14px] font-semibold text-ink truncate">
                            {item.title}
                          </div>
                          <div className="text-[12px] text-ink-secondary truncate">
                            {item.subtitle}
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" />
                      </button>
                    );
                  })
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[800px] w-full mx-auto flex-1 px-4 pt-4 pb-8 flex flex-col gap-5">
            {/* Finance Overview */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[18.5px] font-semibold text-ink">Finance Overview</h2>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setFilterMenuOpen((v) => !v)}
                    className="flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-[10px] bg-primary-muted border border-primary-border text-[14px] font-medium text-primary hover:opacity-85 transition cursor-pointer"
                  >
                    <span>
                      {FILTER_OPTIONS.find((o) => o.id === financeFilter)?.label ?? 'All'}
                    </span>
                    <ChevronDown className="w-4 h-4" />
                  </button>

                  {filterMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setFilterMenuOpen(false)}
                      />
                      <div className="absolute right-0 top-[calc(100%+6px)] z-30 w-[160px] bg-surface rounded-[12px] border border-line shadow-lg overflow-hidden">
                        {FILTER_OPTIONS.map((opt) => {
                          const active = financeFilter === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setFinanceFilter(opt.id);
                                setFilterMenuOpen(false);
                              }}
                              className={`w-full flex items-center justify-between px-3.5 py-2.5 text-[14px] border-b border-line last:border-b-0 text-left cursor-pointer ${
                                active
                                  ? 'bg-primary-muted text-primary font-semibold'
                                  : 'bg-surface text-ink hover:bg-canvas'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {active && <Check className="w-4 h-4" />}
                            </button>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              </div>

              <div className="flex gap-2.5 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
                {visibleCards.map((card) => {
                  const Icon = card.icon;
                  const amount = metrics[card.key];
                  const tone = sectionToneClasses(card.section);
                  return (
                    <button
                      key={card.key}
                      type="button"
                      onClick={() => goFinance(card.section)}
                      className="w-[178px] shrink-0 bg-surface rounded-[14px] border border-line p-3.5 flex flex-col justify-between gap-3 text-left hover:border-primary-border hover:shadow-xs transition cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-[13.5px] leading-[18px] font-medium text-ink-secondary">
                          <div>{card.line1}</div>
                          <div>{card.line2}</div>
                        </div>
                        <div
                          className={`w-8.5 h-8.5 rounded-[10px] flex items-center justify-center shrink-0 ${tone.iconWrap}`}
                        >
                          <Icon className="w-4.5 h-4.5" />
                        </div>
                      </div>
                      <div className={`text-[20px] leading-tight font-semibold tabular-nums ${tone.amount}`}>
                        {formatINR(amount)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Quick Summary */}
            <section className="grid grid-cols-4 gap-2">
              {[
                {
                  key: 'tenants',
                  label: 'Tenants',
                  value: quickSummary.tenantsCount,
                  icon: Users,
                  warn: false,
                  onClick: () => navigate({ name: 'tenants' }),
                },
                {
                  key: 'beds',
                  label: 'Beds',
                  value: quickSummary.bedsCount,
                  icon: BedDouble,
                  warn: false,
                  onClick: () => navigate({ name: 'property' }),
                },
                {
                  key: 'staff',
                  label: 'Staff',
                  value: quickSummary.staffCount,
                  icon: UserRoundCog,
                  warn: false,
                  onClick: () =>
                    setNotice({
                      title: 'Staff Management',
                      message:
                        'The Staff Management screen route has not been created yet. It will be connected once staff routes are added.',
                    }),
                },
                {
                  key: 'dues',
                  label: 'Dues',
                  value: quickSummary.duesCount,
                  icon: CircleAlert,
                  warn: true,
                  onClick: () => goFinance('due'),
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={item.onClick}
                    className={`bg-surface rounded-[14px] border p-3 flex flex-col items-center justify-center gap-1 hover:shadow-xs transition cursor-pointer ${
                      item.warn ? 'border-due-border' : 'border-line'
                    }`}
                  >
                    <Icon
                      className={`w-4.5 h-4.5 ${item.warn ? 'text-due' : 'text-primary'}`}
                    />
                    <span
                      className={`text-[19px] leading-tight font-semibold tabular-nums ${
                        item.warn ? 'text-due' : 'text-ink'
                      }`}
                    >
                      {item.value}
                    </span>
                    <span className="text-[12.5px] font-medium text-ink-secondary truncate max-w-full">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </section>

            {/* Quick Actions */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[18.5px] font-semibold text-ink">Quick Actions</h2>
                <button
                  type="button"
                  onClick={() => setAllActionsOpen(true)}
                  className="flex items-center gap-0.5 text-[14px] font-medium text-primary hover:underline cursor-pointer"
                >
                  <span>View More</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1 -mx-4 px-4">
                {QUICK_ACTIONS.map((action) => {
                  const Icon = action.icon;
                  const boxClass =
                    action.tone === 'due'
                      ? 'bg-due-muted border-due-border text-due'
                      : action.tone === 'expense'
                        ? 'bg-expense-muted border-expense-border text-expense'
                        : 'bg-surface border-line text-primary';
                  return (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => handleQuickAction(action.id)}
                      className="w-[78px] shrink-0 flex flex-col items-center gap-1.5 text-center group cursor-pointer"
                    >
                      <div
                        className={`w-14 h-14 rounded-[16px] border flex items-center justify-center transition group-hover:scale-[1.03] ${boxClass}`}
                      >
                        <Icon className="w-5.5 h-5.5" />
                      </div>
                      <span className="text-[12.5px] leading-snug text-ink line-clamp-2">
                        {action.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

        {isDemoMode && (
          <p className="text-center text-[11.5px] text-ink-secondary pt-1">
            Sample data mode · All displayed figures and records are sample UI data stored locally in your browser.
          </p>
        )}
      </div>

      {/* All Quick Actions Sheet */}
      <BottomSheetModal
        open={allActionsOpen}
        title="All Quick Actions"
        onClose={() => setAllActionsOpen(false)}
      >
        <div className="p-4 grid grid-cols-3 sm:grid-cols-4 gap-x-2 gap-y-4">
          {QUICK_ACTIONS.map((action) => {
            const Icon = action.icon;
            const boxClass =
              action.tone === 'due'
                ? 'bg-due-muted border-due-border text-due'
                : action.tone === 'expense'
                  ? 'bg-expense-muted border-expense-border text-expense'
                  : 'bg-surface border-line text-primary';
            return (
              <button
                key={action.id}
                type="button"
                onClick={() => {
                  setAllActionsOpen(false);
                  handleQuickAction(action.id);
                }}
                className="flex flex-col items-center gap-1.5 text-center cursor-pointer"
              >
                <div
                  className={`w-14 h-14 rounded-[16px] border flex items-center justify-center ${boxClass}`}
                >
                  <Icon className="w-5.5 h-5.5" />
                </div>
                <span className="text-[12.5px] leading-snug text-ink">{action.label}</span>
              </button>
            );
          })}
        </div>
      </BottomSheetModal>

      {hasProperties && (
        <PropertySelectionSheet
          open={propertySheetOpen}
          properties={properties}
          selectedPropertyId={selectedPropertyId}
          onClose={() => setPropertySheetOpen(false)}
          onSelect={selectProperty}
          onAddNewProperty={openAddPropertyModal}
        />
      )}
    </div>
  );
}
