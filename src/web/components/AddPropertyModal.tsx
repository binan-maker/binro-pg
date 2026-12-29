import { AlertCircle } from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  SUPPORTED_COUNTRY,
  getCitiesForState,
  getIndianStateByCode,
  getAllIndianStates,
} from '@/lib/locations';
import {
  MAX_AREA_LENGTH,
  MAX_CITY_NAME_LENGTH,
  MAX_FULL_ADDRESS_LENGTH,
  MAX_OWNER_NAME_LENGTH,
  MAX_PROPERTY_NAME_LENGTH,
  OWNER_PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  PROPERTY_TYPE_OPTIONS,
  filterOwnerPhoneInput,
  filterPincodeInput,
  validatePropertyForm,
  type PropertyFormFieldErrors,
} from '@/lib/property-form';
import type { PropertyType } from '@/types/home';
import { useAppState } from '@/web/context/AppStateContext';
import { BottomSheetModal } from '@/web/components/ui';

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p className="mt-1 flex items-center gap-1.5 text-[12.5px] text-expense-text" role="alert">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}

export function AddPropertyModalHost() {
  const { isAddPropertyModalOpen, closeAddPropertyModal, addProperty } = useAppState();
  if (!isAddPropertyModalOpen) return null;
  return (
    <AddPropertyModalBody
      onClose={closeAddPropertyModal}
      onSubmitProperty={addProperty}
    />
  );
}

function AddPropertyModalBody({
  onClose,
  onSubmitProperty,
}: {
  onClose: () => void;
  onSubmitProperty: (input: Parameters<ReturnType<typeof useAppState>['addProperty']>[0]) => void;
}) {
  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [propertyType, setPropertyType] = useState<PropertyType>('PG');
  const [stateCode, setStateCode] = useState('');
  const [city, setCity] = useState('');
  const [isCustomCity, setIsCustomCity] = useState(false);
  const [manualCity, setManualCity] = useState('');
  const [area, setArea] = useState('');
  const [pincode, setPincode] = useState('');
  const [fullAddress, setFullAddress] = useState('');
  const [errors, setErrors] = useState<PropertyFormFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const states = useMemo(() => getAllIndianStates(), []);
  const selectedState = useMemo(() => getIndianStateByCode(stateCode), [stateCode]);
  const cities = useMemo(
    () => (stateCode ? getCitiesForState(stateCode) : []),
    [stateCode]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const effectiveCity = isCustomCity ? manualCity : city;
    const validation = validatePropertyForm({
      name,
      ownerName,
      ownerPhone,
      type: propertyType,
      country: SUPPORTED_COUNTRY.name,
      countryCode: SUPPORTED_COUNTRY.code,
      state: selectedState?.name ?? '',
      stateCode,
      city: effectiveCity,
      isCustomCity,
      area,
      pincode,
      fullAddress,
    });
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }
    try {
      onSubmitProperty({
        name,
        ownerName,
        ownerPhone,
        type: propertyType,
        country: SUPPORTED_COUNTRY.name,
        countryCode: SUPPORTED_COUNTRY.code,
        state: selectedState?.name ?? '',
        stateCode,
        city: effectiveCity,
        isCustomCity,
        area,
        pincode,
        fullAddress,
      });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to save property.');
    }
  };

  return (
    <BottomSheetModal open title="Add New Property" onClose={onClose} maxWidthClass="max-w-[560px]">
      <form onSubmit={handleSubmit} className="p-4 space-y-4">
        {/* Property Name */}
        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Property Name <span className="text-expense-text">*</span>
          </label>
          <input
            type="text"
            value={name}
            maxLength={MAX_PROPERTY_NAME_LENGTH}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((p) => ({ ...p, name: undefined }));
            }}
            placeholder="e.g. BinRo Residency"
            className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
          <FieldError message={errors.name} />
        </div>

        {/* Property Type */}
        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Property Type <span className="text-expense-text">*</span>
          </label>
          <div className="grid grid-cols-3 gap-2">
            {PROPERTY_TYPE_OPTIONS.map((opt) => {
              const active = propertyType === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  onClick={() => {
                    setPropertyType(opt);
                    setErrors((p) => ({ ...p, type: undefined }));
                  }}
                  className={`min-h-[42px] rounded-[12px] border text-[14px] font-medium transition cursor-pointer ${
                    active
                      ? 'bg-primary-muted border-primary text-primary font-semibold'
                      : 'bg-surface border-line text-ink-secondary hover:bg-canvas'
                  }`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
          <FieldError message={errors.type} />
        </div>

        {/* Owner Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Owner Name
            </label>
            <input
              type="text"
              value={ownerName}
              maxLength={MAX_OWNER_NAME_LENGTH}
              onChange={(e) => {
                setOwnerName(e.target.value);
                setErrors((p) => ({ ...p, ownerName: undefined }));
              }}
              placeholder="Optional"
              className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            <FieldError message={errors.ownerName} />
          </div>
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Owner Phone
            </label>
            <input
              type="tel"
              value={ownerPhone}
              maxLength={OWNER_PHONE_DIGIT_LENGTH}
              onChange={(e) => {
                setOwnerPhone(filterOwnerPhoneInput(e.target.value).digits);
                setErrors((p) => ({ ...p, ownerPhone: undefined }));
              }}
              placeholder="10-digit mobile"
              className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink tabular-nums focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            <FieldError message={errors.ownerPhone} />
          </div>
        </div>

        {/* State & City */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              State <span className="text-expense-text">*</span>
            </label>
            <select
              value={stateCode}
              onChange={(e) => {
                setStateCode(e.target.value);
                setCity('');
                setIsCustomCity(false);
                setManualCity('');
                setErrors((p) => ({ ...p, state: undefined, city: undefined }));
              }}
              className="w-full min-h-[46px] px-3 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            >
              <option value="">Select state</option>
              {states.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name}
                </option>
              ))}
            </select>
            <FieldError message={errors.state} />
          </div>

          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              City <span className="text-expense-text">*</span>
            </label>
            {!isCustomCity ? (
              <select
                value={city}
                disabled={!stateCode}
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__OTHER__') {
                    setIsCustomCity(true);
                    setCity('');
                  } else {
                    setCity(val);
                  }
                  setErrors((p) => ({ ...p, city: undefined }));
                }}
                className="w-full min-h-[46px] px-3 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink disabled:bg-surface-alt disabled:text-ink-muted focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
              >
                <option value="">{stateCode ? 'Select city' : 'Select state first'}</option>
                {cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                {stateCode && <option value="__OTHER__">Other (enter manually)</option>}
              </select>
            ) : (
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={manualCity}
                  maxLength={MAX_CITY_NAME_LENGTH}
                  onChange={(e) => {
                    setManualCity(e.target.value);
                    setErrors((p) => ({ ...p, city: undefined }));
                  }}
                  placeholder="Enter city name"
                  className="flex-1 min-w-0 min-h-[46px] px-3 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
                />
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomCity(false);
                    setManualCity('');
                  }}
                  className="px-2.5 rounded-[12px] border border-line bg-surface-alt text-[12.5px] font-medium text-ink-secondary cursor-pointer"
                >
                  List
                </button>
              </div>
            )}
            <FieldError message={errors.city} />
          </div>
        </div>

        {/* PIN Code & Area */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              PIN Code <span className="text-expense-text">*</span>
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={pincode}
              maxLength={PINCODE_DIGIT_LENGTH}
              onChange={(e) => {
                setPincode(filterPincodeInput(e.target.value).digits);
                setErrors((p) => ({ ...p, pincode: undefined }));
              }}
              placeholder="6-digit PIN code"
              className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink tabular-nums focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            <FieldError message={errors.pincode} />
          </div>
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
              Area / Locality
            </label>
            <input
              type="text"
              value={area}
              maxLength={MAX_AREA_LENGTH}
              onChange={(e) => {
                setArea(e.target.value);
                setErrors((p) => ({ ...p, area: undefined }));
              }}
              placeholder="Optional"
              className="w-full min-h-[46px] px-3.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
            />
            <FieldError message={errors.area} />
          </div>
        </div>

        {/* Full Address */}
        <div>
          <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
            Full Address
          </label>
          <textarea
            value={fullAddress}
            maxLength={MAX_FULL_ADDRESS_LENGTH}
            rows={2}
            onChange={(e) => {
              setFullAddress(e.target.value);
              setErrors((p) => ({ ...p, fullAddress: undefined }));
            }}
            placeholder="Street, building, landmark (optional)"
            className="w-full px-3.5 py-2.5 rounded-[12px] bg-surface border border-line text-[14.5px] text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/15 resize-none"
          />
          <FieldError message={errors.fullAddress} />
        </div>

        {submitError && (
          <p className="text-[13px] text-expense-text bg-expense-muted border border-expense-border rounded-[10px] px-3 py-2">
            {submitError}
          </p>
        )}

        <div className="pt-2 flex gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 min-h-[48px] rounded-[14px] border border-line bg-surface text-ink-secondary text-[15px] font-semibold hover:bg-canvas transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="flex-[1.5] min-h-[48px] rounded-[14px] bg-primary text-white text-[15px] font-semibold hover:bg-primary-accent transition cursor-pointer"
          >
            Save Property
          </button>
        </div>
      </form>
    </BottomSheetModal>
  );
}
