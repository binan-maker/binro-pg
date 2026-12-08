import type { PaymentContextValue } from '@/features/payments/payment-context-core';
import type { StructureContextValue } from '@/features/structure/structure-context-core';

export interface FoundationOverviewMetrics {
  activeRoomsCount: number;
  activeBedsCount: number;
  occupiedTenantsCount: number;
  recordedRentPaise: number;
}

export function resolveFoundationOverviewMetrics(params: {
  activePropertyId: string | null;
  structure: Pick<
    StructureContextValue,
    'propertyId' | 'propertySummary'
  > | null;
  payments: Pick<PaymentContextValue, 'ledger'> | null;
}): FoundationOverviewMetrics {
  const { activePropertyId, structure, payments } = params;

  const isStructureCurrent =
    structure !== null &&
    activePropertyId !== null &&
    structure.propertyId === activePropertyId;

  const isPaymentsCurrent =
    payments !== null &&
    activePropertyId !== null &&
    payments.ledger.propertyId === activePropertyId &&
    payments.ledger.loadStatus !== 'idle';

  return {
    activeRoomsCount: isStructureCurrent
      ? structure.propertySummary.activeRooms
      : 0,
    activeBedsCount: isStructureCurrent
      ? structure.propertySummary.activeBeds
      : 0,
    occupiedTenantsCount: isStructureCurrent
      ? (structure.propertySummary.occupiedBeds ?? 0)
      : 0,
    recordedRentPaise: isPaymentsCurrent
      ? payments.ledger.summary.postedTotalPaise
      : 0,
  };
}
