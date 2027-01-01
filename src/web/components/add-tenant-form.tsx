import { ArrowLeft, Check } from 'lucide-react';
import { useMemo, useState } from 'react';

import { getRoomBedOccupancySnapshot } from '@/lib/bookings';
import type { AddBookingInput, BookingRecord } from '@/types/bookings';
import { getTodayDateString } from '@/utils/finance';

import { useWorkspace } from '../store';
import type { AddTenantInput, TenantGender, TenantRentalType } from '../types-ext';

export type AddTenantFormMode = 'tenant' | 'new_booking' | 'edit_booking';

type AddTenantFormProps = {
  mode: AddTenantFormMode;
  initialPropertyId?: string;
  editBooking?: BookingRecord | null;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const STEPS = ['Basic Info', 'Room & Rent', 'Money'] as const;
const GENDERS: readonly TenantGender[] = ['Male', 'Female', 'Other'];
const PROFESSIONS = ['Student', 'Working Professional', 'Business Owner', 'Freelancer', 'Other'] as const;
const RENTAL_TYPES: readonly TenantRentalType[] = ['Monthly', 'Weekly', 'Daily', 'Fixed Term'];

/**
 * Reuses the complete 3-step Add Tenant form across all three workflows:
 * - Normal Add Tenant ("Add Tenant" -> creates tenant)
 * - New Booking ("New Booking" -> "Save Booking" -> creates pending booking)
 * - Edit Booking ("Edit Booking" -> "Save Changes" -> updates booking in place)
 */
export function AddTenantForm({
  mode,
  initialPropertyId,
  editBooking,
  onClose,
  onSaved,
}: AddTenantFormProps) {
  const {
    properties,
    rooms,
    tenants,
    movedOutTenants,
    bookings,
    addTenant,
    addBooking,
    updateBooking,
  } = useWorkspace();

  const isBooking = mode === 'new_booking' || mode === 'edit_booking';
  const isEditing = mode === 'edit_booking' && Boolean(editBooking);
  const defaultPropertyId =
    editBooking?.propertyId ??
    (initialPropertyId && initialPropertyId !== 'all' ? initialPropertyId : properties[0]?.id ?? '');

  const [step, setStep] = useState(0);
  const [formError, setFormError] = useState<string | null>(null);

  // Step 1: Basic Info
  const [fullName, setFullName] = useState(editBooking?.fullName ?? '');
  const [gender, setGender] = useState<TenantGender | ''>(editBooking?.gender ?? 'Male');
  const [profession, setProfession] = useState<AddTenantInput['profession']>('Working Professional');
  const [customProfession, setCustomProfession] = useState('');
  const [phoneCountryCode] = useState(editBooking?.phoneCountryCode ?? '+91');
  const [phoneNumber, setPhoneNumber] = useState(editBooking?.phoneNumber ?? '');
  const [email, setEmail] = useState(editBooking?.email ?? '');
  const [permanentAddress, setPermanentAddress] = useState('');
  const [pincode, setPincode] = useState('');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');

  // Step 2: Room & Rent
  const [propertyId, setPropertyId] = useState(defaultPropertyId);
  const [roomId, setRoomId] = useState(editBooking?.roomId ?? '');
  const [joiningDate, setJoiningDate] = useState(
    editBooking?.expectedMoveInDate ?? getTodayDateString()
  );
  const [rentalType, setRentalType] = useState<TenantRentalType | ''>(
    editBooking?.rentalType ?? 'Monthly'
  );

  // Step 3: Money
  const [rentAmount, setRentAmount] = useState(
    editBooking?.expectedRentAmount !== undefined ? String(editBooking.expectedRentAmount) : ''
  );
  const [securityDeposit, setSecurityDeposit] = useState(
    editBooking?.expectedDepositAmount !== undefined ? String(editBooking.expectedDepositAmount) : ''
  );

  const availableRooms = useMemo(
    () => rooms.filter((r) => r.propertyId === propertyId),
    [rooms, propertyId]
  );

  const roomSnapshots = useMemo(() => {
    const map = new Map<string, ReturnType<typeof getRoomBedOccupancySnapshot>>();
    for (const room of availableRooms) {
      map.set(
        room.id,
        getRoomBedOccupancySnapshot({
          room,
          activeTenants: tenants,
          movedOutTenants,
          bookings,
          excludeBookingId: editBooking?.id,
        })
      );
    }
    return map;
  }, [availableRooms, bookings, editBooking?.id, movedOutTenants, tenants]);

  const title = isEditing ? 'Edit Booking' : isBooking ? 'New Booking' : 'Add Tenant';
  const submitLabel = isEditing ? 'Save Changes' : isBooking ? 'Save Booking' : 'Add Tenant';

  const validateStep = (idx: number): string | null => {
    if (idx === 0) {
      if (fullName.trim().length < 2) return 'Enter full name (at least 2 characters).';
      if (phoneNumber.replace(/\D/g, '').length !== 10) return 'Enter a valid 10-digit mobile number.';
      if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        return 'Enter a valid email address or leave it blank.';
      }
      return null;
    }
    if (idx === 1) {
      if (!propertyId) return 'Select a property.';
      if (!roomId) return 'Select a room.';
      const snap = roomSnapshots.get(roomId);
      if (snap && snap.freeBeds <= 0) {
        return 'Selected room has no free beds available.';
      }
      if (!joiningDate) return 'Select a valid joining date.';
      return null;
    }
    if (idx === 2) {
      if (rentAmount.trim() && (Number(rentAmount) < 0 || Number.isNaN(Number(rentAmount)))) {
        return 'Enter a valid rent amount.';
      }
      if (securityDeposit.trim() && (Number(securityDeposit) < 0 || Number.isNaN(Number(securityDeposit)))) {
        return 'Enter a valid security deposit.';
      }
    }
    return null;
  };

  const handleNext = () => {
    const err = validateStep(step);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);
    setStep((s) => Math.min(2, s + 1));
  };

  const handleSubmit = () => {
    for (let i = 0; i < 3; i += 1) {
      const err = validateStep(i);
      if (err) {
        setStep(i);
        setFormError(err);
        return;
      }
    }
    setFormError(null);

    if (isBooking) {
      const bookingInput: AddBookingInput = {
        propertyId,
        roomId,
        fullName: fullName.trim(),
        phoneCountryCode,
        phoneNumber: phoneNumber.replace(/\D/g, '').slice(0, 10),
        email: email.trim() || undefined,
        gender: gender || undefined,
        rentalType: rentalType || undefined,
        expectedRentAmount: rentAmount.trim() ? Number(rentAmount) : undefined,
        expectedDepositAmount: securityDeposit.trim() ? Number(securityDeposit) : undefined,
        bookingDate: editBooking?.bookingDate ?? getTodayDateString(),
        expectedMoveInDate: joiningDate,
      };
      const result = isEditing && editBooking
        ? updateBooking(editBooking.id, bookingInput)
        : addBooking(bookingInput);

      if (!result.ok) {
        setFormError(result.message);
        if (result.errors?.fullName || result.errors?.phoneNumber || result.errors?.email) {
          setStep(0);
        } else if (result.errors?.propertyId || result.errors?.roomId || result.errors?.expectedMoveInDate) {
          setStep(1);
        }
        return;
      }
      onSaved(
        isEditing
          ? `${result.booking.fullName}’s booking updated.`
          : `Booking saved for ${result.booking.fullName}.`
      );
      return;
    }

    const tenantInput: AddTenantInput = {
      fullName: fullName.trim(),
      gender,
      profession,
      customProfession,
      phoneCountryCode,
      phoneNumber: phoneNumber.replace(/\D/g, '').slice(0, 10),
      email: email.trim(),
      permanentAddress: permanentAddress.trim(),
      pincode: pincode.trim(),
      stateCode: '',
      city: city.trim(),
      isCustomCity: Boolean(city.trim()),
      area: area.trim(),
      propertyId,
      roomId,
      joiningDate,
      lockInPeriod: null,
      noticePeriod: null,
      agreementPeriod: null,
      rentalType,
      rentAmount: rentAmount.trim(),
      securityDeposit: securityDeposit.trim(),
      rentBillingCycleType: 'day_of_month',
      rentBillingCycleDay: 1,
      extraDues: [],
    };
    const res = addTenant(tenantInput);
    if (!res.ok) {
      setFormError(res.message);
      setStep(1);
      return;
    }
    onSaved(`${res.tenant.name} added to Room ${res.tenant.roomNumber}.`);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-slate-900/25">
      <div className="flex h-full w-full max-w-[440px] flex-col binro-branded-bg shadow-2xl">
        {/* Header */}
        <div className="flex h-14 shrink-0 items-center justify-between px-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Go back"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#111827] hover:bg-white/60">
            <ArrowLeft className="h-5 w-5" strokeWidth={2.2} />
          </button>
          <h1 className="text-[17px] font-bold text-[#111827]">{title}</h1>
          <div className="w-9" />
        </div>

        {/* Stepper */}
        <div className="flex items-center gap-2 px-4 pb-3">
          {STEPS.map((label, idx) => {
            const active = idx === step;
            const done = idx < step;
            return (
              <button
                key={label}
                type="button"
                onClick={() => idx <= step && setStep(idx)}
                className="flex flex-1 cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-2 text-left transition bg-white"
                style={{
                  borderColor: active ? '#2563EB' : done ? '#B8E6CF' : '#E5E7EB',
                  backgroundColor: active ? '#EAF2FF' : done ? '#E8F7F0' : '#FFFFFF',
                }}>
                <span
                  className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold"
                  style={{
                    backgroundColor: active ? '#2563EB' : done ? '#16A36A' : '#EEF2F8',
                    color: active || done ? '#FFFFFF' : '#64748B',
                  }}>
                  {done ? <Check className="h-3 w-3" strokeWidth={3} /> : idx + 1}
                </span>
                <span className="truncate text-[11.5px] font-semibold text-[#111827]">
                  {label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 pb-6">
          {formError ? (
            <div className="mb-3 rounded-xl border border-[#F8B8BC] bg-[#FDECEC] px-3.5 py-2.5 text-[13px] font-medium text-[#C81E2C]">
              {formError}
            </div>
          ) : null}

          <div className="rounded-2xl border border-[#E5E7EB] bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            {step === 0 ? (
              <div className="flex flex-col gap-3.5">
                <Field label="Full Name *">
                  <input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Abhinav Sharma"
                    className={inputCls}
                  />
                </Field>
                <Field label="Mobile Number *">
                  <div className="flex gap-2">
                    <div className="flex h-11 items-center rounded-xl border border-[#CBD5E1] bg-[#F5F7FC] px-3 text-[14px] font-semibold text-[#475569]">
                      {phoneCountryCode}
                    </div>
                    <input
                      value={phoneNumber}
                      onChange={(e) => setPhoneNumber(e.target.value.replace(/\D/g, '').slice(0, 10))}
                      inputMode="numeric"
                      placeholder="10-digit number"
                      className={`${inputCls} flex-1`}
                    />
                  </div>
                </Field>
                <Field label="Gender">
                  <div className="flex gap-2">
                    {GENDERS.map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setGender(g)}
                        className={`flex-1 h-10 cursor-pointer rounded-xl border text-[13.5px] font-semibold transition ${
                          gender === g
                            ? 'border-[#2563EB] bg-[#EAF2FF] text-[#2563EB]'
                            : 'border-[#E5E7EB] bg-white text-[#475569]'
                        }`}>
                        {g}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Email (optional)">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="guest@example.com"
                    className={inputCls}
                  />
                </Field>
                <Field label="Profession">
                  <select
                    value={profession}
                    onChange={(e) => setProfession(e.target.value as AddTenantInput['profession'])}
                    className={inputCls}>
                    {PROFESSIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </Field>
                {profession === 'Other' ? (
                  <Field label="Custom Profession">
                    <input
                      value={customProfession}
                      onChange={(e) => setCustomProfession(e.target.value)}
                      placeholder="Enter profession"
                      className={inputCls}
                    />
                  </Field>
                ) : null}
                <Field label="Permanent Address (optional)">
                  <input
                    value={permanentAddress}
                    onChange={(e) => setPermanentAddress(e.target.value)}
                    placeholder="Street, house number"
                    className={inputCls}
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2.5">
                  <Field label="City">
                    <input
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Bengaluru"
                      className={inputCls}
                    />
                  </Field>
                  <Field label="Pincode">
                    <input
                      value={pincode}
                      onChange={(e) => setPincode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      inputMode="numeric"
                      placeholder="560001"
                      className={inputCls}
                    />
                  </Field>
                </div>
                <Field label="Area / Locality">
                  <input
                    value={area}
                    onChange={(e) => setArea(e.target.value)}
                    placeholder="Optional"
                    className={inputCls}
                  />
                </Field>
              </div>
            ) : null}

            {step === 1 ? (
              <div className="flex flex-col gap-3.5">
                <Field label="Property *">
                  <select
                    value={propertyId}
                    onChange={(e) => {
                      setPropertyId(e.target.value);
                      setRoomId('');
                    }}
                    className={inputCls}>
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Select Room *">
                  <div className="grid grid-cols-2 gap-2">
                    {availableRooms.map((room) => {
                      const snap = roomSnapshots.get(room.id);
                      const free = snap?.freeBeds ?? room.totalBeds - room.occupiedBeds;
                      const isFull = free <= 0;
                      const selected = roomId === room.id;
                      return (
                        <button
                          key={room.id}
                          type="button"
                          disabled={isFull}
                          onClick={() => setRoomId(room.id)}
                          className={`flex cursor-pointer flex-col rounded-xl border p-3 text-left transition ${
                            selected
                              ? 'border-[#2563EB] bg-[#EAF2FF]'
                              : isFull
                                ? 'cursor-not-allowed border-[#E5E7EB] bg-slate-50 opacity-55'
                                : 'border-[#E5E7EB] bg-white hover:border-[#CFE0FC]'
                          }`}>
                          <span className="text-[14px] font-semibold text-[#111827]">
                            Room {room.roomNumber}
                          </span>
                          <span className="text-[12px] text-[#64748B]">
                            {room.floor} · {free}/{room.totalBeds} free
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </Field>
                <Field label={isBooking ? 'Expected Joining Date *' : 'Joining Date *'}>
                  <input
                    type="date"
                    value={joiningDate}
                    onChange={(e) => setJoiningDate(e.target.value)}
                    className={inputCls}
                  />
                </Field>
                <Field label="Rental Type">
                  <div className="grid grid-cols-2 gap-2">
                    {RENTAL_TYPES.map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => setRentalType(type)}
                        className={`h-10 cursor-pointer rounded-xl border text-[13.5px] font-semibold transition ${
                          rentalType === type
                            ? 'border-[#2563EB] bg-[#EAF2FF] text-[#2563EB]'
                            : 'border-[#E5E7EB] bg-white text-[#475569]'
                        }`}>
                        {type}
                      </button>
                    ))}
                  </div>
                </Field>
              </div>
            ) : null}

            {step === 2 ? (
              <div className="flex flex-col gap-3.5">
                <Field label="Rent Amount (₹)">
                  <input
                    type="number"
                    min={0}
                    value={rentAmount}
                    onChange={(e) => setRentAmount(e.target.value)}
                    placeholder="e.g. 8500"
                    className={inputCls}
                  />
                </Field>
                <Field label="Security Deposit (₹)">
                  <input
                    type="number"
                    min={0}
                    value={securityDeposit}
                    onChange={(e) => setSecurityDeposit(e.target.value)}
                    placeholder="e.g. 15000"
                    className={inputCls}
                  />
                </Field>
                {isBooking ? (
                  <p className="rounded-xl bg-[#EAF2FF] px-3.5 py-2.5 text-[12.5px] leading-4 text-[#1E40AF]">
                    Saving as a booking keeps the guest in the Booking tab until you accept and move them in.
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Footer */}
        <div className="flex shrink-0 items-center gap-3 border-t border-[#E5E7EB] bg-white px-4 py-3">
          {step > 0 ? (
            <button
              type="button"
              onClick={() => {
                setFormError(null);
                setStep((s) => s - 1);
              }}
              className="h-12 flex-1 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white text-[14.5px] font-semibold text-[#475569]">
              Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="h-12 flex-1 cursor-pointer rounded-xl border border-[#CBD5E1] bg-white text-[14.5px] font-semibold text-[#475569]">
              Cancel
            </button>
          )}
          {step < 2 ? (
            <button
              type="button"
              onClick={handleNext}
              className="h-12 flex-[1.5] cursor-pointer rounded-xl bg-[#2563EB] text-[14.5px] font-semibold text-white transition hover:bg-[#1D4ED8]">
              Continue
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSubmit}
              className="h-12 flex-[1.5] cursor-pointer rounded-xl bg-[#2563EB] text-[14.5px] font-semibold text-white transition hover:bg-[#1D4ED8]">
              {submitLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const inputCls =
  'h-11 w-full rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-[14.5px] text-[#111827] placeholder:text-[#94A3B8] focus:border-[#2563EB] focus:outline-none';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-[13px] font-semibold text-[#111827]">{label}</label>
      {children}
    </div>
  );
}
