import {
  AlertCircle,
  Building2,
  CalendarCheck,
  CalendarClock,
  Check,
  Home,
  MessageCircle,
  Phone,
  Plus,
  SearchX,
  Trash2,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  getCitiesForState,
  getIndianStateByCode,
  getAllIndianStates,
} from '@/lib/locations';
import { formatInrAmount, formatPaiseAsRupeesString } from '@/lib/room-form';
import {
  AGREEMENT_PERIOD_PRESETS,
  EXTRA_DUE_CATEGORY_OPTIONS,
  LOCK_IN_PERIOD_PRESETS,
  MAX_TENANT_NAME_LENGTH,
  NOTICE_PERIOD_PRESETS,
  PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  TENANT_GENDER_OPTIONS,
  TENANT_PROFESSION_OPTIONS,
  TENANT_RENTAL_TYPE_OPTIONS,
  TENANT_STEPS,
  createEmptyTenantForm,
  formatTenantPhone,
  getAvailableRoomsForProperty,
  sanitizeDigits,
  validateTenantStep1,
  validateTenantStep2,
  validateTenantStep3,
  type TenantFormErrors,
  type TenantFormStep,
} from '@/lib/tenant-form';
import type {
  AddTenantInput,
  TenantDuration,
  TenantExtraDueCategory,
  TenantGender,
  TenantProfessionOption,
  TenantRentalType,
} from '@/types/home';
import type { TenantsSectionTab } from '@/types/tenants';
import { filterByProperty } from '@/utils/finance';
import {
  computeTenantsSummary,
  matchesTenantSearch,
} from '@/utils/tenants';
import {
  PropertyPillButton,
  PropertySelectionSheet,
  SearchBar,
  SectionTabs,
  SubScreenHeader,
  SuccessModal,
} from '@/web/components/ui';
import { useAppState } from '@/web/context/AppStateContext';

const SECTION_TABS: readonly { id: TenantsSectionTab; label: string; icon: LucideIcon }[] = [
  { id: 'tenants', label: 'Tenants', icon: Users },
  { id: 'next_booking', label: 'Next Booking', icon: CalendarCheck },
];

export function TenantsScreen() {
  const {
    isDemoMode,
    properties,
    rooms,
    tenants,
    staff,
    activeTenantStatuses,
    financialRecords,
    selectedPropertyId,
    selectedPropertyLabel,
    selectProperty,
    openAddPropertyModal,
    navigate,
    setNotice,
  } = useAppState();

  const [activeSection, setActiveSection] = useState<TenantsSectionTab>('tenants');
  const [searchQuery, setSearchQuery] = useState('');
  const [propertySheetOpen, setPropertySheetOpen] = useState(false);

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

  const summary = useMemo(
    () => computeTenantsSummary(activeDataset, activeTenantStatuses, selectedPropertyId),
    [activeDataset, activeTenantStatuses, selectedPropertyId]
  );

  const activeTenantsList = useMemo(() => {
    const propMap = new Map(properties.map((p) => [p.id, p.name]));
    const statusMap = new Map(activeTenantStatuses.map((s) => [s.tenantId, s.status]));
    const dueByTenant = new Map<string, number>();
    for (const r of activeDataset.financialRecords) {
      if (r.type === 'due' && r.tenantId) {
        dueByTenant.set(r.tenantId, (dueByTenant.get(r.tenantId) ?? 0) + r.amount);
      }
    }
    return filterByProperty(activeDataset.tenants, selectedPropertyId).map((tenant) => {
      const status = statusMap.get(tenant.id);
      const displayPhone =
        tenant.phone ||
        (tenant.phoneNumber
          ? formatTenantPhone(tenant.phoneCountryCode ?? '+91', tenant.phoneNumber)
          : undefined);
      return {
        tenant,
        propertyName: propMap.get(tenant.propertyId) ?? 'Property',
        displayPhone,
        pendingDueAmount: dueByTenant.get(tenant.id) ?? 0,
        statusLabel:
          status === 'notice'
            ? 'Under Notice'
            : status === 'ready_to_move_out'
              ? 'Ready to Move Out'
              : 'Active',
        isNotice: status === 'notice' || status === 'ready_to_move_out',
      };
    });
  }, [activeDataset, activeTenantStatuses, properties, selectedPropertyId]);

  const isSearching = searchQuery.trim().length > 0;
  const filteredActive = isSearching
    ? activeTenantsList.filter((item) => matchesTenantSearch(item.tenant, searchQuery))
    : activeTenantsList;
  const totalMatches = filteredActive.length;

  const waDigits = (phone?: string) => {
    if (!phone) return null;
    const d = phone.replace(/[^0-9]/g, '');
    if (d.length === 10) return `91${d}`;
    return d.length >= 11 ? d : null;
  };

  return (
    <div className="min-h-full flex flex-col relative">
      <div className="w-full bg-primary-muted border-b border-primary-border px-4">
        <div className="max-w-[800px] mx-auto space-y-2.5 pt-3">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-[20px] font-semibold text-ink">Tenants</h1>
            <PropertyPillButton
              label={selectedPropertyLabel}
              onClick={() => setPropertySheetOpen(true)}
            />
          </div>
          <SectionTabs
            tabs={SECTION_TABS}
            activeTab={activeSection}
            onChange={setActiveSection}
          />
        </div>
      </div>

      <div className="max-w-[800px] w-full mx-auto px-4 pt-3.5 pb-24 space-y-3.5">
        {activeSection === 'tenants' ? (
          <SearchBar
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder='Search "Ahmed" or "Room 101"'
          />
        ) : null}

        {properties.length === 0 ? (
          <div className="bg-surface rounded-[16px] border border-line px-6 py-10 text-center">
            <div className="w-12 h-12 mx-auto rounded-[14px] bg-primary-muted text-primary flex items-center justify-center mb-3">
              <Building2 className="w-6 h-6" />
            </div>
            <h2 className="text-[16px] font-semibold text-ink">No properties added yet</h2>
            <p className="mt-1 text-[13.5px] text-ink-secondary">
              Add a property first to view tenant counts, status lists, and upcoming bookings.
            </p>
          </div>
        ) : activeSection === 'tenants' ? (
          <>
            {/* Summary Row */}
            <div className="grid grid-cols-3 gap-2">
              {[
                { label: 'Total Tenants', value: summary.totalTenantsCount, tone: 'text-ink' },
                { label: 'Notice', value: summary.noticeCount, tone: 'text-due' },
                {
                  label: 'Pending Dues',
                  value: formatInrAmount(summary.pendingDuesAmount),
                  tone: 'text-expense-text',
                },
              ].map((s) => (
                <div
                  key={s.label}
                  className="bg-surface rounded-[14px] border border-line p-3 text-center"
                >
                  <div className={`text-[18px] font-semibold tabular-nums truncate ${s.tone}`}>
                    {s.value}
                  </div>
                  <div className="text-[12px] font-medium text-ink-secondary mt-0.5 truncate">
                    {s.label}
                  </div>
                </div>
              ))}
            </div>

            {isSearching && totalMatches === 0 ? (
              <div className="bg-surface rounded-[16px] border border-line p-8 text-center">
                <div className="w-12 h-12 mx-auto rounded-full bg-primary-muted text-primary flex items-center justify-center mb-3">
                  <SearchX className="w-5.5 h-5.5" />
                </div>
                <h3 className="text-[16px] font-semibold text-ink">No matching tenants</h3>
                <p className="mt-1 text-[13.5px] text-ink-secondary">
                  No tenants match &ldquo;{searchQuery.trim()}&rdquo; in {selectedPropertyLabel}.
                </p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="mt-3 px-4 py-2 rounded-[10px] bg-primary-muted border border-primary-border text-[13.5px] font-semibold text-primary cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            ) : (
              <>
                {/* Active Tenants */}
                {filteredActive.length > 0 ? (
                  <div className="space-y-2.5">
                    {filteredActive.map(
                      ({
                        tenant,
                        propertyName,
                        displayPhone,
                        pendingDueAmount,
                        statusLabel,
                        isNotice,
                      }) => {
                        const wa = waDigits(displayPhone);
                        return (
                          <div
                            key={tenant.id}
                            className="bg-surface rounded-[16px] border border-line p-3.5 space-y-3"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-full bg-primary-muted text-primary font-semibold flex items-center justify-center shrink-0">
                                {tenant.name.charAt(0).toUpperCase() || 'T'}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[15px] font-semibold text-ink truncate">
                                    {tenant.name}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-[8px] text-[11.5px] font-semibold shrink-0 ${
                                      isNotice
                                        ? 'bg-due-muted text-due'
                                        : 'bg-success-muted text-success-text'
                                    }`}
                                  >
                                    {statusLabel}
                                  </span>
                                </div>
                                <div className="flex items-center gap-1 text-[13px] text-ink-secondary mt-0.5 truncate">
                                  <Home className="w-3.5 h-3.5 text-primary shrink-0" />
                                  <span className="truncate">
                                    Room {tenant.roomNumber} · {tenant.bedLabel} · {propertyName}
                                  </span>
                                </div>
                                {(displayPhone || tenant.rentAmount !== undefined) && (
                                  <div className="text-[12px] text-ink-muted tabular-nums mt-0.5 truncate">
                                    {displayPhone ?? ''}
                                    {displayPhone && tenant.rentAmount !== undefined ? ' · ' : ''}
                                    {tenant.rentAmount !== undefined
                                      ? `${formatInrAmount(tenant.rentAmount)}/mo`
                                      : ''}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-line">
                              <div className="text-[13px] text-ink-secondary">
                                Pending Dues:{' '}
                                <span
                                  className={`font-semibold tabular-nums ${
                                    pendingDueAmount > 0 ? 'text-expense-text' : 'text-ink'
                                  }`}
                                >
                                  {formatInrAmount(pendingDueAmount)}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {displayPhone ? (
                                  <a
                                    href={`tel:${displayPhone.replace(/[^0-9+]/g, '')}`}
                                    aria-label={`Call ${tenant.name}`}
                                    className="w-8.5 h-8.5 rounded-full border border-line bg-canvas flex items-center justify-center text-primary hover:bg-primary-muted transition"
                                  >
                                    <Phone className="w-4 h-4" />
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setNotice({
                                        title: 'Phone Number Unavailable',
                                        message: 'No phone number is saved for this tenant.',
                                      })
                                    }
                                    className="w-8.5 h-8.5 rounded-full border border-line bg-canvas flex items-center justify-center text-ink-muted cursor-pointer"
                                  >
                                    <Phone className="w-4 h-4" />
                                  </button>
                                )}
                                {wa ? (
                                  <a
                                    href={`https://wa.me/${wa}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={`WhatsApp ${tenant.name}`}
                                    className="w-8.5 h-8.5 rounded-full border border-success-border bg-success-muted flex items-center justify-center text-success-text hover:opacity-85 transition"
                                  >
                                    <MessageCircle className="w-4 h-4" />
                                  </a>
                                ) : null}
                              </div>
                            </div>
                          </div>
                        );
                      }
                    )}
                  </div>
                ) : !isSearching ? (
                  <div className="bg-surface rounded-[16px] border border-line px-6 py-8 text-center">
                    <div className="w-12 h-12 mx-auto rounded-full bg-primary-muted text-primary flex items-center justify-center mb-3">
                      <Users className="w-5.5 h-5.5" />
                    </div>
                    <h3 className="text-[16px] font-semibold text-ink">No active tenants yet</h3>
                    <p className="mt-1 text-[13.5px] text-ink-secondary">
                      Tap Add Tenant to assign your first tenant to an available room.
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </>
        ) : (
          <div className="bg-surface rounded-[18px] border border-line px-6 py-10 text-center">
            <div className="w-13 h-13 mx-auto rounded-full bg-primary-muted text-primary flex items-center justify-center mb-3">
              <CalendarClock className="w-6 h-6" />
            </div>
            <h2 className="text-[17px] font-semibold text-ink">
              Next Booking — Specification Pending
            </h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-secondary">
              Booking fields, summary figures, and booking workflows have not yet been specified in PLAN.md.
            </p>
          </div>
        )}

        {isDemoMode && (
          <p className="text-center text-[11.5px] text-ink-secondary pt-1">
            Sample data mode · Records stored locally in your browser.
          </p>
        )}
      </div>

      {/* Floating Add Tenant button */}
      <button
        type="button"
        onClick={() =>
          navigate({
            name: 'tenants-add',
            propertyId: selectedPropertyId !== 'all' ? selectedPropertyId : undefined,
          })
        }
        className="fixed right-4 bottom-20 z-30 min-h-[50px] px-4.5 rounded-full bg-primary text-white text-[15px] font-semibold flex items-center gap-2 shadow-lg hover:bg-primary-accent transition cursor-pointer"
      >
        <UserPlus className="w-4.5 h-4.5" />
        <span>Add Tenant</span>
      </button>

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

function ErrorText({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1 flex items-center gap-1 text-[12.5px] text-expense-text">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

export function AddTenantScreen({
  initialPropertyId,
  initialRoomId,
}: {
  initialPropertyId?: string;
  initialRoomId?: string;
}) {
  const {
    properties,
    rooms,
    tenants,
    movedOutTenants,
    addTenant,
    openAddPropertyModal,
    goBack,
    navigate,
  } = useAppState();

  const [step, setStep] = useState<TenantFormStep>(1);
  const [form, setForm] = useState<AddTenantInput>(() => {
    const matchedRoom = initialRoomId
      ? rooms.find((r) => r.id === initialRoomId)
      : undefined;
    const rentPrefill = matchedRoom
      ? matchedRoom.rentPerBedPaise
        ? formatPaiseAsRupeesString(matchedRoom.rentPerBedPaise)
        : matchedRoom.rentPerBed
          ? String(matchedRoom.rentPerBed)
          : ''
      : '';
    return createEmptyTenantForm({
      propertyId:
        matchedRoom?.propertyId ||
        (initialPropertyId && properties.some((p) => p.id === initialPropertyId)
          ? initialPropertyId
          : properties[0]?.id ?? ''),
      roomId: matchedRoom?.id ?? '',
      rentAmount: rentPrefill,
    });
  });

  const [errors, setErrors] = useState<TenantFormErrors>({});
  const [successName, setSuccessName] = useState<string | null>(null);

  const states = useMemo(() => getAllIndianStates(), []);
  const selectedState = useMemo(() => getIndianStateByCode(form.stateCode), [form.stateCode]);
  const cities = useMemo(
    () => (form.stateCode ? getCitiesForState(form.stateCode) : []),
    [form.stateCode]
  );

  const availableRooms = useMemo(
    () =>
      form.propertyId
        ? getAvailableRoomsForProperty({
            propertyId: form.propertyId,
            rooms,
            tenants,
            movedOutTenants,
          })
        : [],
    [form.propertyId, rooms, tenants, movedOutTenants]
  );

  const updateField = <K extends keyof AddTenantInput>(key: K, value: AddTenantInput[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: undefined }));
  };

  const handleNext = () => {
    if (step === 1) {
      const res = validateTenantStep1(form);
      if (!res.valid) {
        setErrors(res.errors);
        return;
      }
      setErrors({});
      setStep(2);
    } else if (step === 2) {
      const res = validateTenantStep2(form, {
        properties,
        rooms,
        tenants,
        movedOutTenants,
      });
      if (!res.valid) {
        setErrors(res.errors);
        return;
      }
      setErrors({});
      setStep(3);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const res3 = validateTenantStep3(form);
    if (!res3.valid) {
      setErrors(res3.errors);
      return;
    }
    const result = addTenant(form);
    if (!result.ok) {
      if (result.errors) setErrors(result.errors);
      if (result.firstInvalidStep) setStep(result.firstInvalidStep);
      return;
    }
    setSuccessName(result.tenant.name);
  };

  const addExtraDueRow = () => {
    setForm((prev) => ({
      ...prev,
      extraDues: [
        ...prev.extraDues,
        {
          id: `due-${Date.now()}-${prev.extraDues.length}`,
          category: 'Maintenance' as TenantExtraDueCategory,
          customName: '',
          amount: '',
          description: '',
        },
      ],
    }));
  };

  const inputClass =
    'w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15';

  return (
    <div className="max-w-[800px] mx-auto px-4 pb-8">
      <SubScreenHeader
        title="Add Tenant"
        subtitle={`Step ${step} of 3 · ${TENANT_STEPS.find((s) => s.id === step)?.label ?? ''}`}
        onBack={() => (step > 1 ? setStep((s) => (s - 1) as TenantFormStep) : goBack({ name: 'tenants' }))}
      />

      {/* Stepper */}
      <div className="grid grid-cols-3 gap-2 pt-4 pb-2">
        {TENANT_STEPS.map((s) => {
          const active = s.id === step;
          const done = s.id < step;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => (s.id < step ? setStep(s.id) : undefined)}
              className={`rounded-[12px] border px-2.5 py-2 flex items-center gap-2 text-left cursor-pointer ${
                active
                  ? 'bg-primary-muted border-primary text-primary'
                  : done
                    ? 'bg-success-muted border-success-border text-success-text'
                    : 'bg-surface border-line text-ink-muted'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-full flex items-center justify-center text-[12px] font-semibold shrink-0 ${
                  active
                    ? 'bg-primary text-white'
                    : done
                      ? 'bg-success text-white'
                      : 'bg-surface-alt text-ink-secondary'
                }`}
              >
                {done ? <Check className="w-3.5 h-3.5" /> : s.id}
              </span>
              <span className="text-[12.5px] font-semibold truncate">{s.label}</span>
            </button>
          );
        })}
      </div>

      {properties.length === 0 ? (
        <div className="mt-4 bg-surface rounded-[16px] border border-line p-8 text-center">
          <p className="text-[16px] font-semibold text-ink">Add a property first</p>
          <p className="mt-1 text-[13.5px] text-ink-secondary">
            You need at least one property and room before adding a tenant.
          </p>
          <button
            type="button"
            onClick={openAddPropertyModal}
            className="mt-4 px-5 min-h-[44px] rounded-[12px] bg-primary text-white text-[14.5px] font-semibold cursor-pointer"
          >
            Add Property
          </button>
        </div>
      ) : (
        <form onSubmit={handleSave} className="pt-3 space-y-4">
          {step === 1 && (
            <>
              <div>
                <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                  Full Name <span className="text-expense-text">*</span>
                </label>
                <input
                  type="text"
                  maxLength={MAX_TENANT_NAME_LENGTH}
                  value={form.fullName}
                  onChange={(e) => updateField('fullName', e.target.value)}
                  placeholder="Enter tenant's full name"
                  className={inputClass}
                />
                <ErrorText message={errors.fullName} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Gender <span className="text-expense-text">*</span>
                  </label>
                  <select
                    value={form.gender}
                    onChange={(e) => updateField('gender', e.target.value as TenantGender | '')}
                    className={inputClass}
                  >
                    <option value="">Select gender</option>
                    {TENANT_GENDER_OPTIONS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                  <ErrorText message={errors.gender} />
                </div>

                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Profession <span className="text-expense-text">*</span>
                  </label>
                  <select
                    value={form.profession}
                    onChange={(e) =>
                      updateField('profession', e.target.value as TenantProfessionOption | '')
                    }
                    className={inputClass}
                  >
                    <option value="">Select profession</option>
                    {TENANT_PROFESSION_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                  <ErrorText message={errors.profession} />
                </div>
              </div>

              {form.profession === 'Other' && (
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Specify Profession <span className="text-expense-text">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.customProfession}
                    onChange={(e) => updateField('customProfession', e.target.value)}
                    placeholder="Enter profession"
                    className={inputClass}
                  />
                  <ErrorText message={errors.customProfession} />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Mobile Number (+91) <span className="text-expense-text">*</span>
                  </label>
                  <input
                    type="tel"
                    maxLength={PHONE_DIGIT_LENGTH}
                    value={form.phoneNumber}
                    onChange={(e) =>
                      updateField('phoneNumber', sanitizeDigits(e.target.value, PHONE_DIGIT_LENGTH))
                    }
                    placeholder="10-digit mobile number"
                    className={`${inputClass} tabular-nums`}
                  />
                  <ErrorText message={errors.phoneNumber} />
                </div>
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Email (Optional)
                  </label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="tenant@example.com"
                    className={inputClass}
                  />
                  <ErrorText message={errors.email} />
                </div>
              </div>

              <div>
                <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                  Permanent Address <span className="text-expense-text">*</span>
                </label>
                <textarea
                  rows={2}
                  value={form.permanentAddress}
                  onChange={(e) => updateField('permanentAddress', e.target.value)}
                  placeholder="House/Street, Landmark"
                  className="w-full px-3.5 py-2.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary resize-none"
                />
                <ErrorText message={errors.permanentAddress} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    PIN Code <span className="text-expense-text">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={PINCODE_DIGIT_LENGTH}
                    value={form.pincode}
                    onChange={(e) =>
                      updateField('pincode', sanitizeDigits(e.target.value, PINCODE_DIGIT_LENGTH))
                    }
                    placeholder="6-digit PIN"
                    className={`${inputClass} tabular-nums`}
                  />
                  <ErrorText message={errors.pincode} />
                </div>
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Area / Locality <span className="text-expense-text">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.area}
                    onChange={(e) => updateField('area', e.target.value)}
                    placeholder="Area or locality"
                    className={inputClass}
                  />
                  <ErrorText message={errors.area} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    State <span className="text-expense-text">*</span>
                  </label>
                  <select
                    value={form.stateCode}
                    onChange={(e) => {
                      setForm((prev) => ({
                        ...prev,
                        stateCode: e.target.value,
                        city: '',
                        isCustomCity: false,
                      }));
                      setErrors((p) => ({ ...p, stateCode: undefined, city: undefined }));
                    }}
                    className={inputClass}
                  >
                    <option value="">Select state</option>
                    {states.map((st) => (
                      <option key={st.code} value={st.code}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                  <ErrorText message={errors.stateCode} />
                </div>
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    City <span className="text-expense-text">*</span>
                  </label>
                  {!form.isCustomCity ? (
                    <select
                      value={form.city}
                      disabled={!selectedState}
                      onChange={(e) => {
                        if (e.target.value === '__OTHER__') {
                          setForm((prev) => ({ ...prev, isCustomCity: true, city: '' }));
                        } else {
                          updateField('city', e.target.value);
                        }
                      }}
                      className={`${inputClass} disabled:bg-surface-alt`}
                    >
                      <option value="">{selectedState ? 'Select city' : 'Select state'}</option>
                      {cities.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                      {selectedState && <option value="__OTHER__">Other</option>}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={form.city}
                      onChange={(e) => updateField('city', e.target.value)}
                      placeholder="City name"
                      className={inputClass}
                    />
                  )}
                  <ErrorText message={errors.city} />
                </div>
              </div>

              <button
                type="button"
                onClick={handleNext}
                className="w-full min-h-[50px] rounded-[14px] bg-primary text-white text-[15.5px] font-semibold hover:bg-primary-accent transition cursor-pointer"
              >
                Continue to Room & Rent
              </button>
            </>
          )}

          {step === 2 && (
            <>
              <div>
                <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                  Property <span className="text-expense-text">*</span>
                </label>
                <select
                  value={form.propertyId}
                  onChange={(e) => {
                    setForm((prev) => ({ ...prev, propertyId: e.target.value, roomId: '' }));
                    setErrors((p) => ({ ...p, propertyId: undefined, roomId: undefined }));
                  }}
                  className={inputClass}
                >
                  <option value="">Select property</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <ErrorText message={errors.propertyId} />
              </div>

              <div>
                <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                  Room (with available beds) <span className="text-expense-text">*</span>
                </label>
                <select
                  value={form.roomId}
                  onChange={(e) => {
                    const room = rooms.find((r) => r.id === e.target.value);
                    setForm((prev) => ({
                      ...prev,
                      roomId: e.target.value,
                      rentAmount:
                        prev.rentAmount ||
                        (room?.rentPerBed ? String(room.rentPerBed) : ''),
                    }));
                    setErrors((p) => ({ ...p, roomId: undefined }));
                  }}
                  className={inputClass}
                >
                  <option value="">
                    {availableRooms.length > 0 ? 'Select available room' : 'No rooms with free beds'}
                  </option>
                  {availableRooms.map((opt) => (
                    <option key={opt.room.id} value={opt.room.id}>
                      Room {opt.room.roomNumber} ({opt.room.floor}) — {opt.freeBeds} free{' '}
                      {opt.freeBeds === 1 ? 'bed' : 'beds'}
                    </option>
                  ))}
                </select>
                <ErrorText message={errors.roomId} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Joining Date <span className="text-expense-text">*</span>
                  </label>
                  <input
                    type="date"
                    value={form.joiningDate}
                    onChange={(e) => updateField('joiningDate', e.target.value)}
                    className={inputClass}
                  />
                  <ErrorText message={errors.joiningDate} />
                </div>
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Rental Type <span className="text-expense-text">*</span>
                  </label>
                  <select
                    value={form.rentalType}
                    onChange={(e) =>
                      updateField('rentalType', e.target.value as TenantRentalType | '')
                    }
                    className={inputClass}
                  >
                    <option value="">Select type</option>
                    {TENANT_RENTAL_TYPE_OPTIONS.map((rt) => (
                      <option key={rt} value={rt}>
                        {rt}
                      </option>
                    ))}
                  </select>
                  <ErrorText message={errors.rentalType} />
                </div>
              </div>

              <DurationSelect
                label="Lock-In Period"
                required
                presets={LOCK_IN_PERIOD_PRESETS}
                value={form.lockInPeriod}
                onChange={(v) => updateField('lockInPeriod', v)}
                error={errors.lockInPeriod}
              />

              <DurationSelect
                label="Notice Period"
                required
                presets={NOTICE_PERIOD_PRESETS}
                value={form.noticePeriod}
                onChange={(v) => updateField('noticePeriod', v)}
                error={errors.noticePeriod}
              />

              <DurationSelect
                label="Agreement Period (Optional)"
                presets={AGREEMENT_PERIOD_PRESETS}
                value={form.agreementPeriod}
                onChange={(v) => updateField('agreementPeriod', v)}
              />

              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="flex-1 min-h-[50px] rounded-[14px] border border-line bg-surface text-ink-secondary font-semibold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={handleNext}
                  className="flex-[2] min-h-[50px] rounded-[14px] bg-primary text-white text-[15.5px] font-semibold hover:bg-primary-accent transition cursor-pointer"
                >
                  Continue to Money
                </button>
              </div>
            </>
          )}

          {step === 3 && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Rent Amount (₹) <span className="text-expense-text">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.rentAmount}
                    onChange={(e) => updateField('rentAmount', e.target.value)}
                    placeholder="e.g. 8500"
                    className={`${inputClass} tabular-nums`}
                  />
                  <ErrorText message={errors.rentAmount} />
                </div>
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Security Deposit (₹) <span className="text-expense-text">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={form.securityDeposit}
                    onChange={(e) => updateField('securityDeposit', e.target.value)}
                    placeholder="e.g. 15000"
                    className={`${inputClass} tabular-nums`}
                  />
                  <ErrorText message={errors.securityDeposit} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                    Billing Cycle <span className="text-expense-text">*</span>
                  </label>
                  <select
                    value={form.rentBillingCycleType}
                    onChange={(e) => {
                      const val = e.target.value as 'day_of_month' | 'month_end' | '';
                      setForm((prev) => ({
                        ...prev,
                        rentBillingCycleType: val,
                        rentBillingCycleDay: val === 'day_of_month' ? 1 : null,
                      }));
                      setErrors((p) => ({ ...p, rentBillingCycle: undefined }));
                    }}
                    className={inputClass}
                  >
                    <option value="">Select cycle</option>
                    <option value="day_of_month">Fixed day of month</option>
                    <option value="month_end">Last day of month</option>
                  </select>
                  <ErrorText message={errors.rentBillingCycle} />
                </div>
                {form.rentBillingCycleType === 'day_of_month' && (
                  <div>
                    <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                      Billing Day (1–28)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="28"
                      value={form.rentBillingCycleDay ?? 1}
                      onChange={(e) =>
                        updateField(
                          'rentBillingCycleDay',
                          Math.min(28, Math.max(1, Number(e.target.value) || 1))
                        )
                      }
                      className={`${inputClass} tabular-nums`}
                    />
                  </div>
                )}
              </div>

              {/* Extra Dues */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center justify-between">
                  <label className="text-[13.5px] font-semibold text-ink">
                    Extra Dues (Optional)
                  </label>
                  <button
                    type="button"
                    onClick={addExtraDueRow}
                    className="flex items-center gap-1 text-[13px] font-semibold text-primary cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Due
                  </button>
                </div>
                {form.extraDues.map((due, idx) => (
                  <div
                    key={due.id}
                    className="bg-surface rounded-[14px] border border-line p-3 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <select
                        value={due.category}
                        onChange={(e) => {
                          const val = e.target.value as TenantExtraDueCategory;
                          setForm((prev) => ({
                            ...prev,
                            extraDues: prev.extraDues.map((d, i) =>
                              i === idx ? { ...d, category: val } : d
                            ),
                          }));
                        }}
                        className="flex-1 min-h-[42px] px-2.5 rounded-[10px] border border-line bg-canvas text-[13.5px]"
                      >
                        {EXTRA_DUE_CATEGORY_OPTIONS.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min="0"
                        value={due.amount}
                        onChange={(e) => {
                          const val = e.target.value;
                          setForm((prev) => ({
                            ...prev,
                            extraDues: prev.extraDues.map((d, i) =>
                              i === idx ? { ...d, amount: val } : d
                            ),
                          }));
                        }}
                        placeholder="₹ Amount"
                        className="w-28 min-h-[42px] px-2.5 rounded-[10px] border border-line bg-canvas text-[13.5px] tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setForm((prev) => ({
                            ...prev,
                            extraDues: prev.extraDues.filter((_, i) => i !== idx),
                          }))
                        }
                        className="w-9 h-9 rounded-[10px] bg-expense-muted text-expense flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
                <ErrorText message={errors.extraDues} />
              </div>

              <div className="flex gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="flex-1 min-h-[50px] rounded-[14px] border border-line bg-surface text-ink-secondary font-semibold cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  className="flex-[2] min-h-[50px] rounded-[14px] bg-primary text-white text-[15.5px] font-semibold hover:bg-primary-accent transition cursor-pointer"
                >
                  Save Tenant
                </button>
              </div>
            </>
          )}
        </form>
      )}

      <SuccessModal
        open={successName !== null}
        title="Tenant Added"
        message={`${successName ?? 'Tenant'} has been assigned to the selected room.`}
        buttonLabel="View Tenants"
        onConfirm={() => {
          setSuccessName(null);
          navigate({ name: 'tenants' });
        }}
      />
    </div>
  );
}

function DurationSelect({
  label,
  required,
  presets,
  value,
  onChange,
  error,
}: {
  label: string;
  required?: boolean;
  presets: readonly TenantDuration[];
  value: TenantDuration | null;
  onChange: (next: TenantDuration | null) => void;
  error?: string;
}) {
  return (
    <div>
      <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
        {label} {required && <span className="text-expense-text">*</span>}
      </label>
      <select
        value={value?.label ?? ''}
        onChange={(e) => {
          const match = presets.find((p) => p.label === e.target.value) ?? null;
          onChange(match);
        }}
        className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary"
      >
        <option value="">Select duration</option>
        {presets.map((p) => (
          <option key={p.label} value={p.label}>
            {p.label}
          </option>
        ))}
      </select>
      <ErrorText message={error} />
    </div>
  );
}
