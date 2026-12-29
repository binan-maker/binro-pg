import {
  AlertCircle,
  Banknote,
  Building2,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  Camera,
  ChevronDown,
  ChevronRight,
  ChevronsRight,
  Clock,
  CreditCard,
  FilePlus2,
  IndianRupee,
  Info,
  Percent,
  PlusCircle,
  Receipt,
  RotateCcw,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  DUE_CATEGORY_OPTIONS,
  type DueCategory,
  type FinanceTab,
  type PaymentThroughOption,
  type PendingDueTenantItem,
} from '@/types/home';
import {
  buildPendingDueTenants,
  computeFinanceMetrics,
  filterByProperty,
  filterPendingDueTenants,
  formatINR,
  formatShortDate,
  getTodayDateString,
  isValidDateString,
} from '@/utils/finance';
import {
  PropertyPillButton,
  PropertySelectionSheet,
  RadioDot,
  SearchBar,
  SectionTabs,
  SelectionSheet,
  SubScreenHeader,
  SuccessModal,
  type SelectionOption,
} from '@/web/components/ui';
import { useAppState } from '@/web/context/AppStateContext';

type SummaryCardItem = {
  id: string;
  label: string;
  value: string;
  icon: LucideIcon;
  tone: 'due' | 'primary' | 'expense' | 'neutral';
  helper?: string;
};

function FinanceSummaryGrid({ items }: { items: readonly SummaryCardItem[] }) {
  return (
    <div className="grid grid-cols-2 gap-2.5">
      {items.map((item) => {
        const Icon = item.icon;
        const iconStyle =
          item.tone === 'due'
            ? 'bg-due-muted text-due'
            : item.tone === 'expense'
              ? 'bg-expense-muted text-expense'
              : item.tone === 'neutral'
                ? 'bg-surface-alt text-ink-secondary'
                : 'bg-primary-muted text-primary';
        const valueStyle =
          item.tone === 'due'
            ? 'text-due'
            : item.tone === 'expense'
              ? 'text-expense-text'
              : item.tone === 'neutral'
                ? 'text-ink-secondary'
                : 'text-primary';
        return (
          <div
            key={item.id}
            className="bg-surface rounded-[14px] border border-line p-3.5 flex flex-col justify-between gap-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <span className="text-[13px] leading-snug font-medium text-ink-secondary">
                {item.label}
              </span>
              <span className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 ${iconStyle}`}>
                <Icon className="w-4 h-4" />
              </span>
            </div>
            <div>
              <div className={`text-[19px] font-semibold tabular-nums ${valueStyle}`}>
                {item.value}
              </div>
              {item.helper && (
                <div className="text-[11px] text-ink-muted mt-0.5">{item.helper}</div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

const FINANCE_TABS: readonly { id: FinanceTab; label: string; icon: LucideIcon }[] = [
  { id: 'due', label: 'Dues', icon: CalendarClock },
  { id: 'collection', label: 'Collection', icon: Banknote },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'refunds', label: 'Refunds', icon: RotateCcw },
];

export function FinanceScreen() {
  const {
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
    activeFinanceTab,
    setActiveFinanceTab,
    navigate,
    setNotice,
  } = useAppState();

  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [duesSearch, setDuesSearch] = useState('');

  const activeDataset = useMemo(() => {
    const propertyIds = new Set(properties.map((p) => p.id));
    return {
      properties,
      rooms: rooms.filter((r) => propertyIds.has(r.propertyId)),
      tenants: tenants.filter((t) => propertyIds.has(t.propertyId)),
      staff: staff.filter((s) => propertyIds.has(s.propertyId)),
      financialRecords: financialRecords.filter((f) => propertyIds.has(f.propertyId)),
    };
  }, [properties, rooms, tenants, staff, financialRecords]);

  const metrics = useMemo(
    () => computeFinanceMetrics(activeDataset.financialRecords, selectedPropertyId),
    [activeDataset.financialRecords, selectedPropertyId]
  );

  const pendingDues = useMemo(
    () => buildPendingDueTenants(activeDataset, selectedPropertyId),
    [activeDataset, selectedPropertyId]
  );

  const filteredPendingDues = useMemo(
    () => filterPendingDueTenants(pendingDues, duesSearch),
    [pendingDues, duesSearch]
  );

  const duesItems: readonly SummaryCardItem[] = [
    { id: 'total-due', label: 'Total Due', value: formatINR(metrics.totalDue), icon: AlertCircle, tone: 'due' },
    { id: 'this-month-due', label: 'This Month Due', value: formatINR(metrics.thisMonthDue), icon: CalendarClock, tone: 'due' },
    { id: 'prev-month-due', label: 'Previous Month Due', value: formatINR(metrics.previousMonthDue), icon: Clock, tone: 'due' },
    { id: 'on-time', label: 'On-Time Payment (%)', value: 'N/A', icon: Percent, tone: 'neutral', helper: 'Requires payment due-date logs' },
  ];

  const collectionItems: readonly SummaryCardItem[] = [
    { id: 'today-col', label: "Today's Collection", value: formatINR(metrics.todayCollection), icon: Banknote, tone: 'primary' },
    { id: 'month-col', label: 'This Month Collection', value: formatINR(metrics.thisMonthCollection), icon: CalendarCheck, tone: 'primary' },
    { id: 'prev-col', label: 'Previous Month Collection', value: formatINR(metrics.previousMonthCollection), icon: Wallet, tone: 'primary' },
    { id: 'total-col', label: 'Total Collection', value: formatINR(metrics.totalCollection), icon: IndianRupee, tone: 'primary' },
  ];

  const expensesItems: readonly SummaryCardItem[] = [
    { id: 'month-exp', label: 'This Month Expenses', value: formatINR(metrics.thisMonthExpenses), icon: Receipt, tone: 'expense' },
    { id: 'prev-exp', label: 'Previous Month Expenses', value: formatINR(metrics.previousMonthExpenses), icon: TrendingDown, tone: 'expense' },
    { id: 'total-exp', label: 'Total Expenses', value: formatINR(metrics.totalExpenses), icon: TrendingUp, tone: 'expense' },
  ];

  const handlePressPendingTenant = (item: PendingDueTenantItem) => {
    setNotice({
      title: item.tenantName,
      message: `Room ${item.roomNumber} · ${item.bedLabel} · ${item.propertyName}\nOutstanding due: ${formatINR(item.totalAmount)}${
        item.categories.length ? `\nCategories: ${item.categories.join(', ')}` : ''
      }${item.latestDueTo ? `\nLatest due date: ${formatShortDate(item.latestDueTo)}` : ''}`,
    });
  };

  return (
    <div className="min-h-full flex flex-col">
      <div className="w-full bg-primary-muted border-b border-primary-border px-4">
        <div className="max-w-[800px] mx-auto space-y-2.5 pt-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[20px] font-semibold text-ink">Finance</h1>
            <PropertyPillButton
              label={selectedPropertyLabel}
              onClick={() => setPropertySheetOpen(true)}
            />
          </div>
          <SectionTabs
            tabs={FINANCE_TABS}
            activeTab={activeFinanceTab}
            onChange={setActiveFinanceTab}
          />
        </div>
      </div>

      <div className="max-w-[800px] w-full mx-auto px-4 pt-3.5 pb-8 space-y-3.5">
        {properties.length === 0 ? (
          <div className="bg-surface rounded-[16px] border border-line px-6 py-10 text-center">
            <div className="w-12 h-12 mx-auto rounded-[14px] bg-primary-muted text-primary flex items-center justify-center mb-3">
              <Building2 className="w-6 h-6" />
            </div>
            <h2 className="text-[16px] font-semibold text-ink">No properties added yet</h2>
            <p className="mt-1 text-[13.5px] text-ink-secondary">
              Add a property first to view dues, collections, expenses, and refunds.
            </p>
          </div>
        ) : activeFinanceTab === 'due' ? (
          <>
            <SearchBar
              value={duesSearch}
              onChange={setDuesSearch}
              placeholder="Search tenant, room, or due category..."
            />
            <FinanceSummaryGrid items={duesItems} />
            <button
              type="button"
              onClick={() => navigate({ name: 'finance-add-due' })}
              className="w-full min-h-[56px] px-3.5 py-2.5 rounded-[16px] bg-surface border border-line flex items-center gap-3 hover:border-primary-border transition cursor-pointer"
            >
              <span className="w-9.5 h-9.5 rounded-[11px] bg-due-muted text-due flex items-center justify-center shrink-0">
                <FilePlus2 className="w-5 h-5" />
              </span>
              <span className="flex-1 text-left text-[15px] font-semibold text-ink">
                Add New Due
              </span>
              <ChevronsRight className="w-5 h-5 text-ink-secondary shrink-0" />
            </button>

            <section className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between">
                <h2 className="text-[16px] font-semibold text-ink">Tenants with Pending Dues</h2>
                <span className="text-[12.5px] font-medium text-ink-muted">
                  {filteredPendingDues.length} {filteredPendingDues.length === 1 ? 'tenant' : 'tenants'}
                </span>
              </div>

              {filteredPendingDues.length === 0 ? (
                <div className="bg-surface rounded-[14px] border border-line p-6 text-center text-[13.5px] text-ink-secondary">
                  {duesSearch.trim()
                    ? 'No pending dues match your search.'
                    : 'No pending dues for the selected property.'}
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredPendingDues.map((item) => (
                    <button
                      key={item.tenantId}
                      type="button"
                      onClick={() => handlePressPendingTenant(item)}
                      className="w-full bg-surface rounded-[14px] border border-line p-3.5 flex items-center gap-3 text-left hover:border-due-border transition cursor-pointer"
                    >
                      <div className="w-10 h-10 rounded-full bg-due-muted text-due font-semibold flex items-center justify-center shrink-0">
                        {item.tenantName.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[14.5px] font-semibold text-ink truncate">
                          {item.tenantName}
                        </div>
                        <div className="text-[12.5px] text-ink-secondary truncate">
                          Room {item.roomNumber} · {item.bedLabel} · {item.propertyName}
                        </div>
                        {item.categories.length > 0 && (
                          <div className="text-[11.5px] text-ink-muted truncate mt-0.5">
                            {item.categories.join(', ')} ({item.dueCount}{' '}
                            {item.dueCount === 1 ? 'entry' : 'entries'})
                          </div>
                        )}
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-[15px] font-semibold text-due tabular-nums">
                          {formatINR(item.totalAmount)}
                        </div>
                        <ChevronRight className="w-4 h-4 text-ink-muted ml-auto mt-0.5" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        ) : activeFinanceTab === 'collection' ? (
          <>
            <FinanceSummaryGrid items={collectionItems} />
            <button
              type="button"
              onClick={() => navigate({ name: 'finance-record-payment' })}
              className="w-full min-h-[56px] px-3.5 py-2.5 rounded-[16px] bg-surface border border-line flex items-center gap-3 hover:border-primary-border transition cursor-pointer"
            >
              <span className="w-9.5 h-9.5 rounded-[11px] bg-primary-muted text-primary flex items-center justify-center shrink-0">
                <CreditCard className="w-5 h-5" />
              </span>
              <span className="flex-1 text-left text-[15px] font-semibold text-ink">
                Record Payment
              </span>
              <ChevronsRight className="w-5 h-5 text-ink-secondary shrink-0" />
            </button>
          </>
        ) : activeFinanceTab === 'expenses' ? (
          <>
            <FinanceSummaryGrid items={expensesItems} />
            <button
              type="button"
              onClick={() => navigate({ name: 'finance-add-expense' })}
              className="w-full min-h-[56px] px-3.5 py-2.5 rounded-[16px] bg-surface border border-line flex items-center gap-3 hover:border-expense-border transition cursor-pointer"
            >
              <span className="w-9.5 h-9.5 rounded-[11px] bg-expense-muted text-expense flex items-center justify-center shrink-0">
                <Wallet className="w-5 h-5" />
              </span>
              <span className="flex-1 text-left text-[15px] font-semibold text-ink">
                Add New Expense
              </span>
              <ChevronsRight className="w-5 h-5 text-ink-secondary shrink-0" />
            </button>
          </>
        ) : (
          <div className="bg-surface rounded-[18px] border border-line px-6 py-10 text-center">
            <div className="w-13 h-13 mx-auto rounded-[16px] bg-primary-muted text-primary flex items-center justify-center mb-3">
              <RotateCcw className="w-6 h-6" />
            </div>
            <h2 className="text-[17px] font-semibold text-ink">Refunds — Specification Pending</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-secondary">
              Refund summary metrics, refund creation forms, and refund workflows have not yet been specified in PLAN.md. No placeholder figures or unapproved actions are shown here.
            </p>
          </div>
        )}

        {isDemoMode && (
          <p className="text-center text-[11.5px] text-ink-secondary pt-1">
            Sample data mode · Changes are stored locally in your browser.
          </p>
        )}
      </div>

      <PropertySelectionSheet
        open={propertySheetOpen}
        properties={properties}
        selectedPropertyId={selectedPropertyId}
        onClose={() => setPropertySheetOpen(false)}
        onSelect={selectProperty}
        onAddNewProperty={openAddPropertyModal}
      />
    </div>
  );
}

const DUE_CATEGORY_SELECTION_OPTIONS: readonly SelectionOption[] = DUE_CATEGORY_OPTIONS.map(
  (c) => ({ value: c, label: c })
);

export function AddDueScreen() {
  const {
    properties,
    tenants,
    selectedPropertyId,
    selectedPropertyLabel,
    addMockDue,
    setActiveFinanceTab,
    goBack,
    navigate,
  } = useAppState();

  const [category, setCategory] = useState<DueCategory | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState('');
  const [dueFrom, setDueFrom] = useState(getTodayDateString());
  const [dueTo, setDueTo] = useState(getTodayDateString());
  const [description, setDescription] = useState('');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [tenantOpen, setTenantOpen] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [successInfo, setSuccessInfo] = useState<{ tenantName: string; amount: number } | null>(
    null
  );

  const propertyMap = useMemo(() => new Map(properties.map((p) => [p.id, p.name])), [properties]);
  const scopedTenants = useMemo(
    () => filterByProperty(tenants, selectedPropertyId),
    [tenants, selectedPropertyId]
  );

  const tenantOptions: readonly SelectionOption[] = useMemo(
    () =>
      scopedTenants.map((t) => ({
        value: t.id,
        label: `${t.name} — Room ${t.roomNumber}`,
        subtitle: `${t.bedLabel} · ${propertyMap.get(t.propertyId) ?? 'Property'}`,
      })),
    [scopedTenants, propertyMap]
  );

  const selectedTenant = scopedTenants.find((t) => t.id === tenantId) ?? null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!category) next.category = 'Please select a due category.';
    if (!selectedTenant) next.tenantId = 'Please select a tenant and room.';
    const parsedAmount = Number(amountText.replace(/,/g, '').trim());
    if (!amountText.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      next.amount = 'Enter a valid amount greater than 0.';
    }
    if (!isValidDateString(dueFrom)) next.dueFrom = 'Enter a valid Due From date.';
    if (!isValidDateString(dueTo)) next.dueTo = 'Enter a valid Due To date.';
    else if (isValidDateString(dueFrom) && dueTo < dueFrom) {
      next.dueTo = 'Due To cannot be earlier than Due From.';
    }
    setErrors(next);
    if (Object.keys(next).length > 0 || !category || !selectedTenant) return;

    addMockDue({
      category,
      tenantId: selectedTenant.id,
      propertyId: selectedTenant.propertyId,
      amount: parsedAmount,
      dueFrom,
      dueTo,
      description,
    });
    setSuccessInfo({ tenantName: selectedTenant.name, amount: parsedAmount });
  };

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title="Add New Due"
        subtitle={`Scope: ${selectedPropertyLabel}`}
        onBack={() => goBack({ name: 'finance' })}
      />

      <form onSubmit={handleSubmit} className="pt-4 space-y-4">
        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Due Category <span className="text-expense-text">*</span>
          </label>
          <button
            type="button"
            onClick={() => setCategoryOpen(true)}
            className="w-full min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line flex items-center justify-between text-[15px] cursor-pointer"
          >
            <span className={category ? 'text-ink' : 'text-ink-muted'}>
              {category ?? 'Select due category'}
            </span>
            <ChevronDown className="w-4.5 h-4.5 text-ink-secondary" />
          </button>
          {errors.category && <p className="mt-1 text-[12.5px] text-expense-text">{errors.category}</p>}
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Tenant / Room <span className="text-expense-text">*</span>
          </label>
          <button
            type="button"
            onClick={() => setTenantOpen(true)}
            className="w-full min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line flex items-center justify-between text-[15px] cursor-pointer"
          >
            <span className={`truncate ${selectedTenant ? 'text-ink' : 'text-ink-muted'}`}>
              {selectedTenant
                ? `${selectedTenant.name} — Room ${selectedTenant.roomNumber}`
                : 'Select tenant / room'}
            </span>
            <ChevronRight className="w-4.5 h-4.5 text-ink-secondary shrink-0" />
          </button>
          {errors.tenantId && <p className="mt-1 text-[12.5px] text-expense-text">{errors.tenantId}</p>}
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Due Amount <span className="text-expense-text">*</span>
          </label>
          <div className="flex items-center min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/15">
            <span className="text-[16px] font-semibold text-ink-secondary mr-2">₹</span>
            <input
              type="number"
              min="1"
              step="1"
              value={amountText}
              onChange={(e) => {
                setAmountText(e.target.value);
                setErrors((p) => ({ ...p, amount: '' }));
              }}
              placeholder="Enter amount"
              className="flex-1 bg-transparent text-[15px] text-ink tabular-nums focus:outline-none"
            />
          </div>
          {errors.amount && <p className="mt-1 text-[12.5px] text-expense-text">{errors.amount}</p>}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Due From <span className="text-expense-text">*</span>
            </label>
            <input
              type="date"
              value={dueFrom}
              onChange={(e) => {
                setDueFrom(e.target.value);
                setErrors((p) => ({ ...p, dueFrom: '' }));
              }}
              className="w-full min-h-[50px] px-3 rounded-[14px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary"
            />
            {errors.dueFrom && <p className="mt-1 text-[12.5px] text-expense-text">{errors.dueFrom}</p>}
          </div>
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Due To <span className="text-expense-text">*</span>
            </label>
            <input
              type="date"
              value={dueTo}
              onChange={(e) => {
                setDueTo(e.target.value);
                setErrors((p) => ({ ...p, dueTo: '' }));
              }}
              className="w-full min-h-[50px] px-3 rounded-[14px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary"
            />
            {errors.dueTo && <p className="mt-1 text-[12.5px] text-expense-text">{errors.dueTo}</p>}
          </div>
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Description (Optional)
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add optional notes about this due"
            className="w-full px-3.5 py-3 rounded-[14px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary resize-none"
          />
        </div>

        <button
          type="submit"
          className="w-full min-h-[50px] rounded-[14px] bg-primary text-white text-[15.5px] font-semibold flex items-center justify-center gap-2 hover:bg-primary-accent transition cursor-pointer"
        >
          <CalendarPlus className="w-4.5 h-4.5" />
          Add Dues
        </button>
      </form>

      <SelectionSheet
        open={categoryOpen}
        title="Select Due Category"
        options={DUE_CATEGORY_SELECTION_OPTIONS}
        selectedValue={category}
        onSelect={(val) => {
          setCategory(val as DueCategory);
          setErrors((p) => ({ ...p, category: '' }));
        }}
        onClose={() => setCategoryOpen(false)}
      />

      <SelectionSheet
        open={tenantOpen}
        title="Select Tenant / Room"
        options={tenantOptions}
        selectedValue={tenantId}
        onSelect={(val) => {
          setTenantId(val);
          setErrors((p) => ({ ...p, tenantId: '' }));
        }}
        onClose={() => setTenantOpen(false)}
        emptyTitle="No tenants available"
        emptyMessage="No tenants exist under the currently selected property."
      />

      <SuccessModal
        open={successInfo !== null}
        title="Due Added"
        message={
          successInfo
            ? `Added ${formatINR(successInfo.amount)} due for ${successInfo.tenantName} to the Dues list.`
            : ''
        }
        buttonLabel="Back to Dues"
        onConfirm={() => {
          setSuccessInfo(null);
          setActiveFinanceTab('due');
          navigate({ name: 'finance' });
        }}
      />
    </div>
  );
}

export function RecordPaymentScreen() {
  const { properties, tenants, selectedPropertyId, selectedPropertyLabel, goBack } = useAppState();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);

  const propertyMap = useMemo(() => new Map(properties.map((p) => [p.id, p.name])), [properties]);
  const scopedTenants = useMemo(
    () => filterByProperty(tenants, selectedPropertyId),
    [tenants, selectedPropertyId]
  );

  const filteredTenants = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return scopedTenants;
    return scopedTenants.filter((t) =>
      `${t.name} room ${t.roomNumber} ${t.bedLabel} ${propertyMap.get(t.propertyId) ?? ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [scopedTenants, searchQuery, propertyMap]);

  const selectedTenant = scopedTenants.find((t) => t.id === selectedTenantId) ?? null;

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title="Record Payment"
        subtitle={`Scope: ${selectedPropertyLabel}`}
        onBack={() => goBack({ name: 'finance' })}
      />

      <div className="pt-4 space-y-5">
        <SearchBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search tenant or room number..."
        />

        <section className="space-y-2.5">
          <h2 className="text-[16px] font-semibold text-ink">Select Tenant</h2>
          {filteredTenants.length === 0 ? (
            <div className="bg-surface rounded-[16px] border border-line p-6 text-center">
              <div className="w-11 h-11 mx-auto rounded-[14px] bg-primary-muted text-primary flex items-center justify-center mb-2">
                <Users className="w-5.5 h-5.5" />
              </div>
              <p className="text-[15px] font-semibold text-ink">No tenants found</p>
              <p className="text-[13px] text-ink-secondary mt-1">
                No tenants match under the selected property.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredTenants.map((tenant) => {
                const selected = tenant.id === selectedTenantId;
                const propertyName = propertyMap.get(tenant.propertyId) ?? 'Property';
                return (
                  <button
                    key={tenant.id}
                    type="button"
                    onClick={() => setSelectedTenantId(tenant.id)}
                    className={`w-full flex items-center gap-3 p-3.5 rounded-[16px] border text-left transition cursor-pointer ${
                      selected
                        ? 'bg-primary-muted border-primary'
                        : 'bg-surface border-line hover:bg-canvas'
                    }`}
                  >
                    <div
                      className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                        selected ? 'bg-primary text-white' : 'bg-primary-muted text-primary'
                      }`}
                    >
                      <User className="w-5 h-5" />
                    </div>
                    <div className="flex-1 min-w-0">
                      <div
                        className={`text-[15px] font-semibold truncate ${
                          selected ? 'text-primary' : 'text-ink'
                        }`}
                      >
                        {tenant.name}
                      </div>
                      <div className="text-[12.5px] text-ink-secondary truncate">
                        Room {tenant.roomNumber} · {tenant.bedLabel} · {propertyName}
                      </div>
                    </div>
                    <RadioDot checked={selected} />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="space-y-2.5">
          <h2 className="text-[16px] font-semibold text-ink">Payment Details</h2>
          <div className="bg-surface rounded-[16px] border border-line p-4 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-[12px] bg-primary-muted text-primary flex items-center justify-center shrink-0">
                <Info className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-ink">
                  {selectedTenant ? selectedTenant.name : 'No tenant selected'}
                </div>
                <div className="text-[12.5px] text-ink-secondary truncate">
                  {selectedTenant
                    ? `Room ${selectedTenant.roomNumber} · ${selectedTenant.bedLabel} · ${propertyMap.get(selectedTenant.propertyId) ?? 'Property'}`
                    : 'Select a tenant from the list above to continue.'}
                </div>
              </div>
            </div>
            <div className="bg-canvas rounded-[12px] border border-line p-3 text-[12.5px] leading-relaxed text-ink-secondary">
              <div className="font-semibold text-primary mb-0.5">
                Payment fields awaiting product specification
              </div>
              Payment amount inputs, payment methods, transaction reference fields, and date rules are not yet defined in PLAN.md §4.3.
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

const PAYMENT_OPTIONS: readonly PaymentThroughOption[] = ['Online', 'Cash'];

export function AddExpenseScreen() {
  const { selectedPropertyLabel, goBack, setNotice } = useAppState();
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [paymentThrough, setPaymentThrough] = useState<PaymentThroughOption | null>(null);
  const [transactionId, setTransactionId] = useState('');
  const [paidOn, setPaidOn] = useState(getTodayDateString());
  const [paidBy, setPaidBy] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [description, setDescription] = useState('');
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setReceiptUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: Record<string, string> = {
      category: 'Expense categories are awaiting approval and must be configured first.',
    };
    const parsedAmount = Number(amountText.replace(/,/g, '').trim());
    if (!amountText.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      next.amount = 'Enter a valid amount greater than 0.';
    }
    if (!paymentThrough) next.paymentThrough = 'Please select Online or Cash.';
    if (!isValidDateString(paidOn)) next.paidOn = 'Enter a valid Paid On date.';
    if (!paidBy.trim()) next.paidBy = 'Please enter who paid this expense.';
    if (!paidTo.trim()) next.paidTo = 'Please enter who received this payment.';
    setErrors(next);
    setNotice({
      title: 'Expense Category Required',
      message:
        'The approved expense category list has not been defined yet in PLAN.md §4.4. This form cannot submit until the official categories are configured.',
    });
  };

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title="Add New Expense"
        subtitle={`Scope: ${selectedPropertyLabel}`}
        onBack={() => goBack({ name: 'finance' })}
      />

      <form onSubmit={handleSubmit} className="pt-4 space-y-4">
        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Expense Category <span className="text-expense-text">*</span>
          </label>
          <button
            type="button"
            onClick={() => setCategorySheetOpen(true)}
            className="w-full min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line flex items-center justify-between text-[15px] text-ink-muted cursor-pointer"
          >
            <span>Categories awaiting approval</span>
            <ChevronDown className="w-4.5 h-4.5 text-ink-secondary" />
          </button>
          {errors.category && <p className="mt-1 text-[12.5px] text-expense-text">{errors.category}</p>}
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Amount <span className="text-expense-text">*</span>
          </label>
          <div className="flex items-center min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line focus-within:border-primary">
            <span className="text-[16px] font-semibold text-ink-secondary mr-2">₹</span>
            <input
              type="number"
              min="1"
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              placeholder="Enter amount"
              className="flex-1 bg-transparent text-[15px] text-ink tabular-nums focus:outline-none"
            />
          </div>
          {errors.amount && <p className="mt-1 text-[12.5px] text-expense-text">{errors.amount}</p>}
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Payment Through <span className="text-expense-text">*</span>
          </label>
          <div className="grid grid-cols-2 gap-3">
            {PAYMENT_OPTIONS.map((opt) => {
              const selected = paymentThrough === opt;
              const Icon = opt === 'Online' ? CreditCard : Banknote;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setPaymentThrough(opt)}
                  className={`min-h-[50px] rounded-[14px] border flex items-center justify-center gap-2 text-[15px] transition cursor-pointer ${
                    selected
                      ? 'bg-primary-muted border-primary text-primary font-semibold'
                      : 'bg-surface border-line text-ink-secondary'
                  }`}
                >
                  <Icon className="w-4.5 h-4.5" />
                  {opt}
                </button>
              );
            })}
          </div>
          {errors.paymentThrough && (
            <p className="mt-1 text-[12.5px] text-expense-text">{errors.paymentThrough}</p>
          )}
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Transaction ID (Optional)
          </label>
          <input
            type="text"
            value={transactionId}
            onChange={(e) => setTransactionId(e.target.value)}
            placeholder="Enter UTR / Reference Number"
            className="w-full min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line text-[15px] text-ink focus:outline-none focus:border-primary"
          />
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Paid On <span className="text-expense-text">*</span>
          </label>
          <input
            type="date"
            value={paidOn}
            onChange={(e) => setPaidOn(e.target.value)}
            className="w-full min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line text-[15px] text-ink focus:outline-none focus:border-primary"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Paid By <span className="text-expense-text">*</span>
            </label>
            <input
              type="text"
              value={paidBy}
              onChange={(e) => setPaidBy(e.target.value)}
              placeholder="Enter name"
              className="w-full min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line text-[15px] text-ink focus:outline-none focus:border-primary"
            />
            {errors.paidBy && <p className="mt-1 text-[12.5px] text-expense-text">{errors.paidBy}</p>}
          </div>
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Paid To <span className="text-expense-text">*</span>
            </label>
            <input
              type="text"
              value={paidTo}
              onChange={(e) => setPaidTo(e.target.value)}
              placeholder="Payee or vendor name"
              className="w-full min-h-[50px] px-3.5 rounded-[14px] bg-surface border border-line text-[15px] text-ink focus:outline-none focus:border-primary"
            />
            {errors.paidTo && <p className="mt-1 text-[12.5px] text-expense-text">{errors.paidTo}</p>}
          </div>
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Description (Optional)
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Add optional expense notes"
            className="w-full px-3.5 py-3 rounded-[14px] bg-surface border border-line text-[15px] text-ink focus:outline-none focus:border-primary resize-none"
          />
        </div>

        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Bill / Receipt Upload (Optional)
          </label>
          {receiptUrl ? (
            <div className="bg-surface rounded-[16px] border border-line overflow-hidden">
              <img src={receiptUrl} alt="Uploaded receipt" className="w-full h-44 object-cover" />
              <button
                type="button"
                onClick={() => setReceiptUrl(null)}
                className="w-full py-3 flex items-center justify-center gap-1.5 text-[13.5px] font-semibold text-expense-text border-t border-line cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                Remove Receipt
              </button>
            </div>
          ) : (
            <label className="flex flex-col items-center justify-center gap-1.5 py-5 px-4 rounded-[16px] border border-dashed border-primary bg-primary-muted text-primary cursor-pointer hover:bg-primary-muted/80 transition">
              <span className="w-10 h-10 rounded-full bg-surface flex items-center justify-center">
                <Camera className="w-5 h-5" />
              </span>
              <span className="text-[14px] font-semibold">Upload Receipt Image</span>
              <span className="text-[12px] text-ink-secondary">PNG, JPG from device</span>
              <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
            </label>
          )}
        </div>

        <button
          type="submit"
          className="w-full min-h-[50px] rounded-[14px] bg-primary text-white text-[15.5px] font-semibold flex items-center justify-center gap-2 hover:bg-primary-accent transition cursor-pointer"
        >
          <PlusCircle className="w-4.5 h-4.5" />
          Add Expense
        </button>
      </form>

      <SelectionSheet
        open={categorySheetOpen}
        title="Expense Category"
        options={[]}
        selectedValue={null}
        onSelect={() => {}}
        onClose={() => setCategorySheetOpen(false)}
        emptyTitle="Categories awaiting approval"
        emptyMessage="The approved expense category list has not yet been finalized in PLAN.md §4.4. Once approved, categories will appear here for selection."
      />
    </div>
  );
}
