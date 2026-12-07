import type { TenantStayAvailabilityStatus } from '@/features/tenants/types';

import type { StayPaymentsState } from './types';

export interface StayPaymentsLoadCursor {
  tenantId: string;
  stayId: string;
  focusNonce: number;
}

export function advanceFocusRecoveryOnFocus(
  wasBlurred: boolean,
  currentNonce: number
): {
  nextWasBlurred: boolean;
  nextNonce: number;
  didRecoverFocus: boolean;
} {
  if (!wasBlurred) {
    return {
      nextWasBlurred: false,
      nextNonce: currentNonce,
      didRecoverFocus: false,
    };
  }
  return {
    nextWasBlurred: false,
    nextNonce: currentNonce + 1,
    didRecoverFocus: true,
  };
}

export function evaluateStayPaymentsSync(params: {
  canViewPayments: boolean;
  stayStatus: TenantStayAvailabilityStatus;
  tenantId: string;
  selectedStayId: string | null;
  focusNonce: number;
  stayPaymentsLoadStatus: StayPaymentsState['loadStatus'];
  lastLoaded: StayPaymentsLoadCursor | null;
  prevLoadStatus: StayPaymentsState['loadStatus'];
}): {
  shouldLoad: boolean;
  reason: 'initial_or_selection' | 'focus_recovery' | 'cleared_rehydration' | null;
  nextLastLoaded: StayPaymentsLoadCursor | null;
  nextPrevLoadStatus: StayPaymentsState['loadStatus'];
} {
  const {
    canViewPayments,
    stayStatus,
    tenantId,
    selectedStayId,
    focusNonce,
    stayPaymentsLoadStatus,
    lastLoaded,
    prevLoadStatus,
  } = params;

  const nextPrevLoadStatus = stayPaymentsLoadStatus;

  if (!canViewPayments || stayStatus !== 'ready' || !selectedStayId) {
    return {
      shouldLoad: false,
      reason: null,
      nextLastLoaded: lastLoaded,
      nextPrevLoadStatus,
    };
  }

  const selectionChanged =
    !lastLoaded ||
    lastLoaded.tenantId !== tenantId ||
    lastLoaded.stayId !== selectedStayId;
  const focusChanged = focusNonce > 0 && lastLoaded?.focusNonce !== focusNonce;
  const clearedWhileMounted =
    prevLoadStatus !== 'idle' && stayPaymentsLoadStatus === 'idle';

  if (!selectionChanged && !focusChanged && !clearedWhileMounted) {
    return {
      shouldLoad: false,
      reason: null,
      nextLastLoaded: lastLoaded,
      nextPrevLoadStatus,
    };
  }

  const reason = clearedWhileMounted
    ? 'cleared_rehydration'
    : focusChanged && !selectionChanged
      ? 'focus_recovery'
      : 'initial_or_selection';

  return {
    shouldLoad: true,
    reason,
    nextLastLoaded: {
      tenantId,
      stayId: selectedStayId,
      focusNonce,
    },
    nextPrevLoadStatus,
  };
}
