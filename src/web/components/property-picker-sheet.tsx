import { Building2, Check, X } from 'lucide-react';

import { ALL_PROPERTIES_ID, type MockProperty } from '../types-ext';
import { SheetModal } from './sheet-modal';

export function PropertyPickerSheet({
  open,
  properties,
  selectedPropertyId,
  onSelect,
  onClose,
}: {
  open: boolean;
  properties: readonly MockProperty[];
  selectedPropertyId: string;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  return (
    <SheetModal open={open} onClose={onClose} ariaLabel="Select Property">
      <div className="flex items-center justify-between pb-3">
        <h2 className="text-[18px] font-semibold text-[#111827]">Select Property</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close property selector"
          className="flex h-[30px] w-[30px] cursor-pointer items-center justify-center rounded-full border-[1.5px] border-[#111827] text-[#111827]">
          <X className="h-4 w-4" strokeWidth={2.2} />
        </button>
      </div>

      <div className="flex flex-col gap-2 pb-2">
        <button
          type="button"
          onClick={() => {
            onSelect(ALL_PROPERTIES_ID);
            onClose();
          }}
          className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
            selectedPropertyId === ALL_PROPERTIES_ID
              ? 'border-[#2563EB] bg-[#EAF2FF]'
              : 'border-[#E5E7EB] bg-white hover:bg-slate-50'
          }`}>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white text-[#2563EB] border border-[#CFE0FC]">
              <Building2 className="h-4 w-4" />
            </div>
            <div>
              <div className="text-[14.5px] font-semibold text-[#111827]">All Properties</div>
              <div className="text-[12px] text-[#64748B]">{properties.length} properties</div>
            </div>
          </div>
          {selectedPropertyId === ALL_PROPERTIES_ID ? (
            <Check className="h-5 w-5 text-[#2563EB]" strokeWidth={2.4} />
          ) : null}
        </button>

        {properties.map((prop) => {
          const active = selectedPropertyId === prop.id;
          return (
            <button
              key={prop.id}
              type="button"
              onClick={() => {
                onSelect(prop.id);
                onClose();
              }}
              className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                active
                  ? 'border-[#2563EB] bg-[#EAF2FF]'
                  : 'border-[#E5E7EB] bg-white hover:bg-slate-50'
              }`}>
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2F8] text-[#2563EB]">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-[14.5px] font-semibold text-[#111827]">{prop.name}</div>
                  <div className="text-[12px] text-[#64748B]">
                    {[prop.type, prop.city].filter(Boolean).join(' · ') || 'Property'}
                  </div>
                </div>
              </div>
              {active ? <Check className="h-5 w-5 text-[#2563EB]" strokeWidth={2.4} /> : null}
            </button>
          );
        })}
      </div>
    </SheetModal>
  );
}
