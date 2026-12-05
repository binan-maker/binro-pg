import type { UserRole } from '@/types/common';

import { validateAndSortTerms } from './calculation';
import { compareIsoDates, minIsoDate, parseIsoDate } from './dates';
import {
  type BillingCycle,
  type RentAgreement,
  type RentAgreementStatus,
  type RentAgreementTerm,
  RentCalculationError,
  type RentPermissionSummary,
} from './types';

export function getRentPermissions(
  role: UserRole,
  agreement: RentAgreement | null,
): RentPermissionSummary {
  const isOwner = role === 'owner';

  if (!agreement) {
    return {
      role,
      canView: true,
      canCreateDraft: isOwner,
      canEditDraft: false,
      canAddTerm: false,
      canActivate: false,
      canEnd: false,
      canCancel: false,
    };
  }

  const isDraft = agreement.status === 'draft';
  const isActive = agreement.status === 'active';

  return {
    role,
    canView: true,
    canCreateDraft: isOwner,
    canEditDraft: isOwner && isDraft,
    canAddTerm: isOwner && (isDraft || isActive),
    canActivate: isOwner && isDraft,
    canEnd: isOwner && isActive,
    canCancel: isOwner && isDraft,
  };
}

export function assertOwnerRole(role: UserRole, actionDescription: string): void {
  if (role !== 'owner') {
    throw new RentCalculationError(
      'PERMISSION_DENIED',
      `Warden access is read-only for rent agreements; only an owner may ${actionDescription}.`,
    );
  }
}

export function createDraftRentAgreement(params: {
  role: UserRole;
  id: string;
  propertyId: string;
  tenantId: string;
  stayId: string;
  agreementNumber?: string;
  billingCycle: BillingCycle;
  startDate: string;
  endDate: string | null;
  dueDay: number;
  initialRentAmountPaise: number;
  stayCheckInDate: string;
  stayCheckOutDate?: string | null;
  notes?: string | null;
  termId?: string;
}): RentAgreement {
  assertOwnerRole(params.role, 'create a rent agreement');

  parseIsoDate(params.startDate, 'startDate');
  parseIsoDate(params.stayCheckInDate, 'stayCheckInDate');

  if (params.billingCycle !== 'monthly' && params.billingCycle !== 'daily') {
    throw new RentCalculationError(
      'INVALID_BILLING_CYCLE',
      'billingCycle must be either "monthly" or "daily".',
    );
  }

  if (!Number.isInteger(params.dueDay) || params.dueDay < 1 || params.dueDay > 31) {
    throw new RentCalculationError('INVALID_DUE_DAY', 'dueDay must be between 1 and 31.');
  }

  if (compareIsoDates(params.startDate, params.stayCheckInDate) < 0) {
    throw new RentCalculationError(
      'STAY_CONFLICT',
      'Agreement startDate cannot precede tenant stay check-in date.',
    );
  }

  if (params.endDate !== null) {
    parseIsoDate(params.endDate, 'endDate');
    if (compareIsoDates(params.endDate, params.startDate) < 0) {
      throw new RentCalculationError(
        'INVALID_AGREEMENT_RANGE',
        'Agreement endDate cannot precede startDate.',
      );
    }
  }

  if (params.stayCheckOutDate) {
    parseIsoDate(params.stayCheckOutDate, 'stayCheckOutDate');
    if (compareIsoDates(params.startDate, params.stayCheckOutDate) > 0) {
      throw new RentCalculationError(
        'STAY_CONFLICT',
        'Agreement startDate cannot exceed stay check-out date.',
      );
    }
    if (params.endDate !== null && compareIsoDates(params.endDate, params.stayCheckOutDate) > 0) {
      throw new RentCalculationError(
        'STAY_CONFLICT',
        'Agreement endDate cannot exceed stay check-out date.',
      );
    }
  }

  const initialTerm: RentAgreementTerm = {
    id: params.termId ?? `term-${params.id}-initial`,
    propertyId: params.propertyId,
    agreementId: params.id,
    effectiveFrom: params.startDate,
    rentAmountPaise: params.initialRentAmountPaise,
    notes: 'Initial agreed rent term',
  };

  const validatedTerms = validateAndSortTerms([initialTerm], params.startDate);
  const trimmedNumber = params.agreementNumber?.trim();

  return {
    id: params.id,
    propertyId: params.propertyId,
    tenantId: params.tenantId,
    stayId: params.stayId,
    agreementNumber:
      trimmedNumber && trimmedNumber.length > 0
        ? trimmedNumber
        : `AGR-${params.id.slice(0, 8).toUpperCase()}`,
    billingCycle: params.billingCycle,
    startDate: params.startDate,
    endDate: params.endDate,
    dueDay: params.dueDay,
    status: 'draft',
    notes: params.notes ?? null,
    terms: validatedTerms,
  };
}

export function addRentTermToAgreement(params: {
  role: UserRole;
  agreement: RentAgreement;
  term: RentAgreementTerm;
}): RentAgreement {
  assertOwnerRole(params.role, 'add a rent term');

  if (params.agreement.status === 'ended' || params.agreement.status === 'cancelled') {
    throw new RentCalculationError(
      'IMMUTABLE_AGREEMENT',
      'Cannot add rent terms to an ended or cancelled rent agreement.',
    );
  }

  parseIsoDate(params.term.effectiveFrom, 'term.effectiveFrom');

  if (compareIsoDates(params.term.effectiveFrom, params.agreement.startDate) < 0) {
    throw new RentCalculationError(
      'TERM_OUT_OF_BOUNDS',
      'Rent term effectiveFrom cannot precede agreement startDate.',
    );
  }

  if (
    params.agreement.endDate !== null &&
    compareIsoDates(params.term.effectiveFrom, params.agreement.endDate) > 0
  ) {
    throw new RentCalculationError(
      'TERM_OUT_OF_BOUNDS',
      'Rent term effectiveFrom cannot exceed agreement endDate.',
    );
  }

  const nextTerms = validateAndSortTerms(
    [...params.agreement.terms, params.term],
    params.agreement.startDate,
  );

  return {
    ...params.agreement,
    terms: nextTerms,
  };
}

export function transitionRentAgreementStatus(params: {
  role: UserRole;
  agreement: RentAgreement;
  nextStatus: RentAgreementStatus;
  endDate?: string | null;
  stayStatus?: 'active' | 'vacated' | 'transferred';
  stayCheckOutDate?: string | null;
}): RentAgreement {
  assertOwnerRole(params.role, `transition rent agreement to ${params.nextStatus}`);

  const { agreement, nextStatus } = params;
  const stayStatus = params.stayStatus ?? 'active';

  if (agreement.status === 'ended' || agreement.status === 'cancelled') {
    throw new RentCalculationError(
      'IMMUTABLE_AGREEMENT',
      'Closed rent agreements are immutable and cannot be modified.',
    );
  }

  if (agreement.status === 'active' && nextStatus !== 'active' && nextStatus !== 'ended') {
    throw new RentCalculationError(
      'INVALID_TRANSITION',
      'Active rent agreements may only remain active or transition to ended.',
    );
  }

  if (agreement.status === 'draft' && nextStatus === 'ended' && stayStatus === 'active') {
    throw new RentCalculationError(
      'INVALID_TRANSITION',
      'Draft agreement on an active stay must be activated before ending.',
    );
  }

  const nextEndDate = params.endDate !== undefined ? params.endDate : agreement.endDate;
  if (nextStatus === 'ended') {
    if (!nextEndDate) {
      throw new RentCalculationError(
        'INVALID_AGREEMENT_RANGE',
        'Ending a rent agreement requires a non-null endDate.',
      );
    }
    parseIsoDate(nextEndDate, 'endDate');
    if (compareIsoDates(nextEndDate, agreement.startDate) < 0) {
      throw new RentCalculationError(
        'INVALID_AGREEMENT_RANGE',
        'Agreement endDate cannot precede startDate.',
      );
    }
    if (params.stayCheckOutDate && compareIsoDates(nextEndDate, params.stayCheckOutDate) > 0) {
      throw new RentCalculationError(
        'STAY_CONFLICT',
        'Agreement endDate cannot exceed closed stay check-out date.',
      );
    }
  }

  if (nextStatus === 'active') {
    if (stayStatus !== 'active') {
      throw new RentCalculationError(
        'STAY_CONFLICT',
        'Active rent agreements require an active tenant stay.',
      );
    }
    const sortedTerms = validateAndSortTerms(agreement.terms, agreement.startDate);
    if (sortedTerms[0].effectiveFrom !== agreement.startDate) {
      throw new RentCalculationError(
        'UNCOVERED_START_DATE',
        'Rent agreement requires an initial term with effectiveFrom equal to startDate.',
      );
    }
  }

  return {
    ...agreement,
    status: nextStatus,
    endDate: nextEndDate,
  };
}

/**
 * Mirrors PostgreSQL trigger sync_rent_agreement_on_stay_close:
 * - Active agreement on the closed/transferred stay ends at min(endDate, checkOutDate)
 * - Draft agreement on that stay is cancelled
 * - Replacement stay after transfer gets ZERO cloned agreements
 */
export function applyStayCloseToAgreements(
  agreements: readonly RentAgreement[],
  stayId: string,
  checkOutDate: string,
): RentAgreement[] {
  parseIsoDate(checkOutDate, 'checkOutDate');

  return agreements.map((agreement) => {
    if (agreement.stayId !== stayId) {
      return agreement;
    }

    if (
      (agreement.status === 'active' || agreement.status === 'draft') &&
      compareIsoDates(agreement.startDate, checkOutDate) > 0
    ) {
      throw new RentCalculationError(
        'STAY_CONFLICT',
        'Cannot close or transfer stay before an attached rent agreement startDate.',
      );
    }

    if (agreement.status === 'active') {
      return {
        ...agreement,
        status: 'ended',
        endDate: agreement.endDate
          ? minIsoDate(agreement.endDate, checkOutDate)
          : checkOutDate,
      };
    }

    if (agreement.status === 'draft') {
      return {
        ...agreement,
        status: 'cancelled',
      };
    }

    return agreement;
  });
}
