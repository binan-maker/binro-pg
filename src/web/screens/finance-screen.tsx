import { ArrowLeft, ChevronDown, Plus } from 'lucide-react';
import { useMemo, useState } from 'react';

import {
  buildPendingDueTenants,
  computeFinanceMetrics,
  formatINR,
} from '@/utils/finance';

import { Avatar } from '../components/avatar';
import { useWorkspace } from '../store';
import { ALL_PROPERTIES_ID } from '../types-ext';

type FinanceScreenProps = {
  onBack: () => void;
  onOpenPropertyPicker: () => void;
  onOpenFinanceModal: (kind: 'due' | 'collection' | 'expense') => void;
};

export function FinanceScreen({
  onBack,
  onOpenPropertyPicker,
  onOpenFinanceModal,
}: FinanceScreenProps) {
  const { properties, dataset, financialRecords, selectedPropertyId } = useWorkspace();
  const [tab, setTab] = useState<'due' | 'collection' | 'expenses'>('due');

  const selectedPropertyName = useMemo(() => {
    if (selectedPropertyId === ALL_PROPERTIES_ID) return 'All Properties';
    return properties.find((p) => p.id === selectedPropertyId)?.name ?? 'All Properties';
  }, [properties, selectedPropertyId]);

  const metrics = useMemo(
    () => computeFinanceMetrics(financialRecords, selectedPropertyId),
    [financialRecords, selectedPropertyId]
  );

  const pendingTenants = useMemo(
    () => buildPendingDueTenants(dataset, selectedPropertyId),
    [dataset, selectedPropertyId]
  );

  const scopedCollections = useMemo(
    () =>
      financialRecords.filter(
        (r) =>
          r.type === 'collection' &&
          (selectedPropertyId === ALL_PROPERTIES_ID || r.propertyId === selectedPropertyId)
      ),
    [financialRecords, selectedPropertyId]
  );

  const scopedExpenses = useMemo(
    () =>
      financialRecords.filter(
        (r) =>
          r.type === 'expense' &&
          (selectedPropertyId === ALL_PROPERTIES_ID || r.propertyId === selectedPropertyId)
      ),
    [financialRecords, selectedPropertyId]
  );

  return (
    <div className="px-4 pt-3 pb-28">
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Home"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full text-[#111827] hover:bg-white/60">
            <ArrowLeft className="h-5 w-5" strokeWidth={2.2} />
          </button>
          <h1 className="text-[19px] font-semibold text-[#111827]">Finance</h1>
        </div>
        <button
          type="button"
          onClick={onOpenPropertyPicker}
          className="inline-flex h-9 max-w-[180px] cursor-pointer items-center gap-1.5 rounded-full border border-[#CBD5E1] bg-white/80 px-3.5 text-[13px] font-medium text-[#111827]">
          <span className="truncate">{selectedPropertyName}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-[#475569]" />
        </button>
      </div>

      {/* Summary Cards */}
      <div className="mb-4 grid grid-cols-3 gap-2">
        <div className="rounded-2xl border border-[#F3D28B] bg-[#FEF3C7]/60 p-3">
          <div className="text-[11px] font-semibold text-[#B45309]">Total Due</div>
          <div className="mt-1 text-[14.5px] font-bold text-[#111827] tabular-nums">
            {formatINR(metrics.totalDue)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#B8E6CF] bg-[#E8F7F0]/70 p-3">
          <div className="text-[11px] font-semibold text-[#0F7A4D]">Collected</div>
          <div className="mt-1 text-[14.5px] font-bold text-[#111827] tabular-nums">
            {formatINR(metrics.totalCollection)}
          </div>
        </div>
        <div className="rounded-2xl border border-[#F8B8BC] bg-[#FDECEC]/70 p-3">
          <div className="text-[11px] font-semibold text-[#C81E2C]">Expenses</div>
          <div className="mt-1 text-[14.5px] font-bold text-[#111827] tabular-nums">
            {formatINR(metrics.totalExpenses)}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="mb-4 flex gap-1.5 rounded-xl bg-[#EEF2F8] p-1">
        {(
          [
            ['due', 'Dues'],
            ['collection', 'Collections'],
            ['expenses', 'Expenses'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`flex-1 cursor-pointer rounded-lg py-2 text-[13px] font-semibold transition ${
              tab === key ? 'bg-white text-[#2563EB] shadow-xs' : 'text-[#475569]'
            }`}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'due' ? (
        <div className="flex flex-col gap-2.5">
          {pendingTenants.length === 0 ? (
            <div className="rounded-2xl border border-[#E5E7EB] bg-white p-8 text-center text-[14px] text-[#64748B]">
              No pending dues for this selection.
            </div>
          ) : (
            pendingTenants.map((item) => (
              <div
                key={item.tenantId}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-3.5">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={item.tenantName} size={42} />
                  <div className="min-w-0">
                    <div className="truncate text-[14.5px] font-semibold text-[#111827]">
                      {item.tenantName}
                    </div>
                    <div className="truncate text-[12px] text-[#64748B]">
                      Room {item.roomNumber} · {item.categories.join(', ')}
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[14.5px] font-bold text-[#B45309] tabular-nums">
                    {formatINR(item.totalAmount)}
                  </div>
                  <div className="text-[11px] text-[#64748B]">{item.dueCount} due(s)</div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : null}

      {tab === 'collection' ? (
        <div className="flex flex-col gap-2.5">
          {scopedCollections.map((rec) => (
            <div
              key={rec.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-3.5">
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold text-[#111827]">
                  {rec.description}
                </div>
                <div className="text-[12px] text-[#64748B] capitalize">
                  {rec.period.replace('_', ' ')}
                </div>
              </div>
              <div className="shrink-0 text-[14.5px] font-bold text-[#0F7A4D] tabular-nums">
                +{formatINR(rec.amount)}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {tab === 'expenses' ? (
        <div className="flex flex-col gap-2.5">
          {scopedExpenses.map((rec) => (
            <div
              key={rec.id}
              className="flex items-center justify-between gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-3.5">
              <div className="min-w-0">
                <div className="truncate text-[14px] font-semibold text-[#111827]">
                  {rec.description}
                </div>
                <div className="text-[12px] text-[#64748B] capitalize">
                  {rec.period.replace('_', ' ')}
                </div>
              </div>
              <div className="shrink-0 text-[14.5px] font-bold text-[#C81E2C] tabular-nums">
                -{formatINR(rec.amount)}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => onOpenFinanceModal(tab === 'expenses' ? 'expense' : tab)}
        className="fixed bottom-[86px] right-4 z-30 inline-flex cursor-pointer items-center gap-2 rounded-full bg-[#2563EB] px-5 py-3 text-[14.5px] font-semibold text-white shadow-[0_6px_18px_rgba(37,99,235,0.35)] transition hover:bg-[#1D4ED8] sm:right-[calc(50%-204px)]">
        <Plus className="h-[18px] w-[18px]" strokeWidth={2.4} />
        <span>
          {tab === 'due' ? 'Add Due' : tab === 'collection' ? 'Record Payment' : 'Add Expense'}
        </span>
      </button>
    </div>
  );
}
