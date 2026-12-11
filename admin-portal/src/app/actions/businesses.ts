'use server';

import { revalidatePath } from 'next/cache';

import {
  executeAddPropertyToBusiness,
  executeCancelPendingOwner,
  executeCreateBusinessWithOwner,
  executeMarkOwnerOnboardingSent,
  executeUpdateBusinessStatus,
  type MutationActionResult,
} from '@/lib/admin/business-mutations';
import type {
  AddPropertyToBusinessResult,
  CancelPendingOwnerResult,
  CreateBusinessWithOwnerResult,
  MarkOwnerOnboardingSentResult,
  UpdateBusinessStatusResult,
} from '@/types/admin';

function revalidatePortalPaths(businessId?: string | null) {
  revalidatePath('/dashboard');
  revalidatePath('/businesses');
  revalidatePath('/pending-owners');
  if (businessId) {
    revalidatePath(`/businesses/${businessId}`);
  }
}

export async function createBusinessWithOwnerAction(
  _prevState: MutationActionResult<CreateBusinessWithOwnerResult> | null,
  formData: FormData,
): Promise<MutationActionResult<CreateBusinessWithOwnerResult>> {
  const result = await executeCreateBusinessWithOwner({
    businessName: formData.get('businessName'),
    legalName: formData.get('legalName'),
    propertyName: formData.get('propertyName'),
    addressLine: formData.get('addressLine'),
    locality: formData.get('locality'),
    city: formData.get('city'),
    state: formData.get('state'),
    postalCode: formData.get('postalCode'),
    pendingOwnerPhone: formData.get('pendingOwnerPhone'),
    pendingOwnerName: formData.get('pendingOwnerName'),
    notes: formData.get('notes'),
    authorizedContactEntry:
      formData.get('authorizedContactEntry') === 'on' ||
      formData.get('authorizedContactEntry') === 'true',
  });

  if (result.ok) {
    revalidatePortalPaths(result.data?.business_id);
  }

  return result;
}

export async function markOwnerOnboardingSentAction(input: {
  registrationId: string;
  channel: string;
  businessId?: string;
}): Promise<MutationActionResult<MarkOwnerOnboardingSentResult>> {
  const result = await executeMarkOwnerOnboardingSent({
    registrationId: input.registrationId,
    channel: input.channel,
  });

  if (result.ok) {
    revalidatePortalPaths(result.data?.business_id ?? input.businessId);
  }

  return result;
}

export async function cancelPendingOwnerAction(input: {
  registrationId: string;
  reason: string;
  confirmed: boolean;
  businessId?: string;
}): Promise<MutationActionResult<CancelPendingOwnerResult>> {
  const result = await executeCancelPendingOwner({
    registrationId: input.registrationId,
    reason: input.reason,
    confirmed: input.confirmed,
  });

  if (result.ok) {
    revalidatePortalPaths(result.data?.business_id ?? input.businessId);
  }

  return result;
}

export async function addPropertyToBusinessAction(
  _prevState: MutationActionResult<AddPropertyToBusinessResult> | null,
  formData: FormData,
): Promise<MutationActionResult<AddPropertyToBusinessResult>> {
  const result = await executeAddPropertyToBusiness({
    businessId: formData.get('businessId'),
    propertyName: formData.get('propertyName'),
    addressLine: formData.get('addressLine'),
    locality: formData.get('locality'),
    city: formData.get('city'),
    state: formData.get('state'),
    postalCode: formData.get('postalCode'),
  });

  if (result.ok) {
    revalidatePortalPaths(result.data?.business_id);
  }

  return result;
}

export async function updateBusinessStatusAction(input: {
  businessId: string;
  newStatus: string;
  reason: string;
  confirmed: boolean;
}): Promise<MutationActionResult<UpdateBusinessStatusResult>> {
  const result = await executeUpdateBusinessStatus({
    businessId: input.businessId,
    newStatus: input.newStatus,
    reason: input.reason,
    confirmed: input.confirmed,
  });

  if (result.ok) {
    revalidatePortalPaths(result.data?.business_id ?? input.businessId);
  }

  return result;
}
