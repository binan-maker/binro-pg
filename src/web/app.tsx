import {
  Building2,
  Home,
  MessageSquareWarning,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import type { BookingRecord } from '@/types/bookings';
import { DUE_CATEGORY_OPTIONS, type DueCategory } from '@/types/home';
import { formatINR, formatShortDate, getTodayDateString } from '@/utils/finance';

import {
  AddTenantForm,
  type AddTenantFormMode,
} from './components/add-tenant-form';
import { Avatar } from './components/avatar';
import { PropertyPickerSheet } from './components/property-picker-sheet';
import { SheetModal } from './components/sheet-modal';
import { FinanceScreen } from './screens/finance-screen';
import { HomeScreen } from './screens/home-screen';
import { PropertyScreen } from './screens/property-screen';
import { TenantsScreen } from './screens/tenants-screen';
import { useWorkspace } from './store';
import { ALL_PROPERTIES_ID } from './types-ext';

type TabKey = 'home' | 'finance' | 'complaints' | 'tenants' | 'property';

type FormState = {
  mode: AddTenantFormMode;
  editBooking?: BookingRecord | null;
} | null;

export function App() {
  const {
    properties,
    tenants,
    selectedPropertyId,
    setSelectedPropertyId,
    addDue,
    recordCollection,
    addExpense,
  } = useWorkspace();

  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [tenantsSubTab, setTenantsSubTab] = useState<'tenants' | 'booking' | 'leads'>('booking');
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false);
  const [formState, setFormState] = useState<FormState>(null);
  const [selectedTenantId, setSelectedTenantId] = useState<string | null>(null);
  const [financeModal, setFinanceModal] = useState<'due' | 'collection' | 'expense' | null>(null);
  const [notice, setNotice] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  // Finance quick-entry modal state
  const [entryAmount, setEntryAmount] = useState('');
  const [entryDesc, setEntryDesc] = useState('');
  const [entryCategory, setEntryCategory] = useState<DueCategory>('Rent');
  const [entryPropertyId, setEntryPropertyId] = useState('');
  const [entryTenantId, setEntryTenantId] = useState('');

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const showNotice = (msg: string, tone: 'success' | 'error' = 'success') => {
    setNotice({ msg, tone });
  };

  const selectedTenant = useMemo(
    () => (selectedTenantId ? tenants.find((t) => t.id === selectedTenantId) ?? null : null),
    [selectedTenantId, tenants]
  );

  const openFinanceModal = (kind: 'due' | 'collection' | 'expense') => {
    const defaultProp =
      selectedPropertyId !== ALL_PROPERTIES_ID ? selectedPropertyId : properties[0]?.id ?? '';
    setEntryPropertyId(defaultProp);
    setEntryTenantId(tenants.find((t) => t.propertyId === defaultProp)?.id ?? tenants[0]?.id ?? '');
    setEntryAmount('');
    setEntryDesc('');
    setEntryCategory('Rent');
    setFinanceModal(kind);
  };

  const handleSaveFinanceEntry = () => {
    const amount = Number(entryAmount);
    if (!amount || amount <= 0) {
      showNotice('Enter an amount greater than 0.', 'error');
      return;
    }
    const propId = entryPropertyId || properties[0]?.id || '';
    if (financeModal === 'due') {
      const today = getTodayDateString();
      const res = addDue({
        propertyId: propId,
        tenantId: entryTenantId || tenants[0]?.id || '',
        category: entryCategory,
        amount,
        dueFrom: today,
        dueTo: today,
        description: entryDesc,
      });
      if (!res.ok) {
        showNotice(res.message, 'error');
        return;
      }
      showNotice('Due added.');
    } else if (financeModal === 'collection') {
      recordCollection({
        propertyId: propId,
        amount,
        description: entryDesc || 'Rent payment received',
        tenantId: entryTenantId || undefined,
      });
      showNotice('Payment recorded.');
    } else if (financeModal === 'expense') {
      addExpense({
        propertyId: propId,
        amount,
        description: entryDesc || 'Property expense',
      });
      showNotice('Expense added.');
    }
    setFinanceModal(null);
  };

  return (
    <div className="min-h-screen w-full bg-[#EEF2F8] sm:flex sm:justify-center">
      <div className="relative min-h-screen w-full max-w-[440px] binro-branded-bg shadow-[0_0_40px_rgba(15,23,42,0.08)]">
        {/* Toast Notice */}
        {notice ? (
          <div className="fixed left-1/2 top-4 z-[60] w-[calc(100%-32px)] max-w-[408px] -translate-x-1/2 animate-fade-in">
            <div
              className={`rounded-xl px-4 py-3 text-[13.5px] font-semibold shadow-lg ${
                notice.tone === 'error'
                  ? 'bg-[#C81E2C] text-white'
                  : 'bg-[#1E242B] text-white'
              }`}>
              {notice.msg}
            </div>
          </div>
        ) : null}

        {/* Active Screen */}
        {activeTab === 'home' ? (
          <HomeScreen
            onOpenPropertyPicker={() => setPropertyPickerOpen(true)}
            onNavigateTab={setActiveTab}
            onOpenTenantsTab={(sub) => {
              setTenantsSubTab(sub);
              setActiveTab('tenants');
            }}
            onOpenAddTenant={() => setFormState({ mode: 'tenant' })}
            onOpenNewBooking={() => setFormState({ mode: 'new_booking' })}
            onOpenTenantProfile={(id) => setSelectedTenantId(id)}
            onOpenFinanceModal={openFinanceModal}
            onShowNotice={(msg) => showNotice(msg, 'success')}
          />
        ) : null}

        {activeTab === 'tenants' ? (
          <TenantsScreen
            activeSubTab={tenantsSubTab}
            onChangeSubTab={setTenantsSubTab}
            onBack={() => setActiveTab('home')}
            onOpenPropertyPicker={() => setPropertyPickerOpen(true)}
            onOpenAddTenant={() => setFormState({ mode: 'tenant' })}
            onOpenNewBooking={() => setFormState({ mode: 'new_booking' })}
            onOpenEditBooking={(booking) =>
              setFormState({ mode: 'edit_booking', editBooking: booking })
            }
            onOpenTenantProfile={(id) => setSelectedTenantId(id)}
            onShowNotice={showNotice}
          />
        ) : null}

        {activeTab === 'finance' ? (
          <FinanceScreen
            onBack={() => setActiveTab('home')}
            onOpenPropertyPicker={() => setPropertyPickerOpen(true)}
            onOpenFinanceModal={openFinanceModal}
          />
        ) : null}

        {activeTab === 'complaints' ? (
          <div className="px-4 pt-6 pb-28">
            <h1 className="mb-4 text-[19px] font-semibold text-[#111827]">Complaints</h1>
            <div className="rounded-2xl border border-[#E5E7EB] bg-white px-6 py-12 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EAF2FF] text-[#2563EB]">
                <MessageSquareWarning className="h-6 w-6" />
              </div>
              <h2 className="text-[16px] font-semibold text-[#111827]">No open complaints</h2>
              <p className="mt-1 text-[13.5px] text-[#64748B]">
                Tenant maintenance and issue reports will appear here.
              </p>
            </div>
          </div>
        ) : null}

        {activeTab === 'property' ? (
          <PropertyScreen
            onBack={() => setActiveTab('home')}
            onOpenPropertyPicker={() => setPropertyPickerOpen(true)}
            onShowNotice={showNotice}
          />
        ) : null}

        {/* Floating Bottom Tab Bar matching BinRo native screenshots */}
        <nav
          aria-label="Primary"
          className="fixed bottom-3 left-1/2 z-40 flex h-[64px] w-[calc(100%-24px)] max-w-[416px] -translate-x-1/2 items-center justify-around rounded-[28px] border border-[#E5E7EB] bg-white/95 px-2 shadow-[0_8px_28px_rgba(15,23,42,0.10)] backdrop-blur-md">
          <NavButton
            label="Home"
            icon={<Home className="h-5 w-5" strokeWidth={activeTab === 'home' ? 2.3 : 1.9} />}
            active={activeTab === 'home'}
            onClick={() => setActiveTab('home')}
          />
          <NavButton
            label="Finance"
            icon={<Wallet className="h-5 w-5" strokeWidth={activeTab === 'finance' ? 2.3 : 1.9} />}
            active={activeTab === 'finance'}
            onClick={() => setActiveTab('finance')}
          />
          <NavButton
            label="Complaints"
            icon={
              <MessageSquareWarning
                className="h-5 w-5"
                strokeWidth={activeTab === 'complaints' ? 2.3 : 1.9}
              />
            }
            active={activeTab === 'complaints'}
            onClick={() => setActiveTab('complaints')}
          />
          <NavButton
            label="Tenants"
            icon={<Users className="h-5 w-5" strokeWidth={activeTab === 'tenants' ? 2.3 : 1.9} />}
            active={activeTab === 'tenants'}
            onClick={() => setActiveTab('tenants')}
          />
          <NavButton
            label="Property"
            icon={
              <Building2 className="h-5 w-5" strokeWidth={activeTab === 'property' ? 2.3 : 1.9} />
            }
            active={activeTab === 'property'}
            onClick={() => setActiveTab('property')}
          />
        </nav>

        {/* Property Picker Sheet */}
        <PropertyPickerSheet
          open={propertyPickerOpen}
          properties={properties}
          selectedPropertyId={selectedPropertyId}
          onSelect={setSelectedPropertyId}
          onClose={() => setPropertyPickerOpen(false)}
        />

        {/* Shared 3-Step Form: Add Tenant / New Booking / Edit Booking */}
        {formState ? (
          <AddTenantForm
            mode={formState.mode}
            initialPropertyId={selectedPropertyId}
            editBooking={formState.editBooking}
            onClose={() => setFormState(null)}
            onSaved={(msg) => {
              const mode = formState.mode;
              setFormState(null);
              if (mode === 'new_booking' || mode === 'edit_booking') {
                setTenantsSubTab('booking');
                setActiveTab('tenants');
              } else {
                setTenantsSubTab('tenants');
                setActiveTab('tenants');
              }
              showNotice(msg, 'success');
            }}
          />
        ) : null}

        {/* Tenant Profile Detail Sheet */}
        <SheetModal
          open={selectedTenant !== null}
          onClose={() => setSelectedTenantId(null)}
          ariaLabel="Tenant Details">
          <button
            type="button"
            onClick={() => setSelectedTenantId(null)}
            aria-label="Close tenant details"
            className="absolute right-5 top-6 flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#111827]">
            <X className="h-4 w-4" />
          </button>
          {selectedTenant ? (
            <div className="pt-2 pb-1">
              <div className="mb-4 flex flex-col items-center gap-1.5">
                <Avatar name={selectedTenant.name} size={70} className="ring-4 ring-white" />
                <h2 className="text-[18px] font-semibold text-[#111827]">{selectedTenant.name}</h2>
                <p className="text-[13px] text-[#475569]">
                  Room {selectedTenant.roomNumber} · {selectedTenant.bedLabel}
                </p>
              </div>
              <div className="rounded-2xl border border-[#E5E7EB] bg-white px-4 py-2">
                <DetailRow
                  label="Property"
                  value={properties.find((p) => p.id === selectedTenant.propertyId)?.name ?? 'Property'}
                />
                <DetailRow label="Phone" value={selectedTenant.phone ?? 'Not provided'} />
                <DetailRow
                  label="Joining Date"
                  value={selectedTenant.joiningDate ? formatShortDate(selectedTenant.joiningDate) : '—'}
                />
                <DetailRow
                  label="Monthly Rent"
                  value={selectedTenant.rentAmount ? formatINR(selectedTenant.rentAmount) : 'Not set'}
                />
                <DetailRow
                  label="Security Deposit"
                  value={
                    selectedTenant.securityDeposit
                      ? formatINR(selectedTenant.securityDeposit)
                      : 'Not set'
                  }
                />
              </div>
            </div>
          ) : null}
        </SheetModal>

        {/* Finance Quick Entry Sheet */}
        <SheetModal
          open={financeModal !== null}
          onClose={() => setFinanceModal(null)}
          ariaLabel="Record Finance Entry">
          <div className="flex items-center justify-between pb-3">
            <h2 className="text-[18px] font-semibold text-[#111827]">
              {financeModal === 'due'
                ? 'Add Due'
                : financeModal === 'collection'
                  ? 'Record Payment'
                  : 'Add Expense'}
            </h2>
            <button
              type="button"
              onClick={() => setFinanceModal(null)}
              className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#111827]">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-col gap-3 pb-2">
            {financeModal === 'due' ? (
              <label className="text-[13px] font-semibold text-[#111827]">
                Category
                <select
                  value={entryCategory}
                  onChange={(e) => setEntryCategory(e.target.value as DueCategory)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]">
                  {DUE_CATEGORY_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="text-[13px] font-semibold text-[#111827]">
              Property
              <select
                value={entryPropertyId}
                onChange={(e) => setEntryPropertyId(e.target.value)}
                className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]">
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            {financeModal !== 'expense' ? (
              <label className="text-[13px] font-semibold text-[#111827]">
                Tenant
                <select
                  value={entryTenantId}
                  onChange={(e) => setEntryTenantId(e.target.value)}
                  className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]">
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} (Room {t.roomNumber})
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="text-[13px] font-semibold text-[#111827]">
              Amount (₹)
              <input
                type="number"
                min={1}
                value={entryAmount}
                onChange={(e) => setEntryAmount(e.target.value)}
                placeholder="e.g. 5000"
                className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]"
              />
            </label>
            <label className="text-[13px] font-semibold text-[#111827]">
              Note (optional)
              <input
                value={entryDesc}
                onChange={(e) => setEntryDesc(e.target.value)}
                placeholder="Add description"
                className="mt-1 h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3 text-[14px]"
              />
            </label>
            <button
              type="button"
              onClick={handleSaveFinanceEntry}
              className="mt-2 h-12 w-full cursor-pointer rounded-xl bg-[#2563EB] text-[15px] font-semibold text-white">
              Save
            </button>
          </div>
        </SheetModal>
      </div>
    </div>
  );
}

function NavButton({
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
      className={`relative flex h-full flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition ${
        active ? 'text-[#2563EB]' : 'text-[#475569]'
      }`}>
      {icon}
      <span>{label}</span>
      {active ? (
        <span className="absolute bottom-0 h-[3px] w-7 rounded-t-full bg-[#2563EB]" />
      ) : null}
    </button>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 text-[14px]">
      <span className="font-medium text-[#111827]">{label}</span>
      <span className="font-medium text-[#475569] tabular-nums">{value}</span>
    </div>
  );
}
