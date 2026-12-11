'use server';

import { revalidatePath } from 'next/cache';

import {
  executeCreateSubscription,
  executeRecordSubscriptionPayment,
  executeRejectOrReversePayment,
  executeUpdateSubscriptionStatus,
  executeVerifySubscriptionPayment,
} from '@/lib/admin/subscription-mutations';
import type {
  CreateSubscriptionResult,
  MutationActionResult,
  RecordSubscriptionPaymentResult,
  RejectOrReversePaymentResult,
  UpdateSubscriptionStatusResult,
  VerifySubscriptionPaymentResult,
} from '@/types/admin';

function revalidateSubscriptionPaths(params: {
  businessId?: string | null;
  subscriptionId?: string | null;
}) {
  revalidatePath('/dashboard');
  revalidatePath('/subscription-plans');
  revalidatePath('/subscriptions');
  revalidatePath('/payments');
  revalidatePath('/businesses');
  if (params.businessId) {
    revalidatePath(`/businesses/${params.businessId}`);
  }
  if (params.subscriptionId) {
    revalidatePath(`/subscriptions/${params.subscriptionId}`);
  }
}

export async function createSubscriptionAction(
  _prevState: MutationActionResult<CreateSubscriptionResult> | null,
  formData: FormData,
): Promise<MutationActionResult<CreateSubscriptionResult>> {
  const result = await executeCreateSubscription({
    businessId: formData.get('businessId'),
    planCode: formData.get('planCode'),
    status: formData.get('status'),
    startDate: formData.get('startDate'),
    endDate: formData.get('endDate'),
    trialDays: formData.get('trialDays'),
    isComplimentaryTrial:
      formData.get('isComplimentaryTrial') === 'on' ||
      formData.get('isComplimentaryTrial') === 'true',
    notes: formData.get('notes'),
    confirmed:
      formData.get('confirmed') === 'on' ||
      formData.get('confirmed') === 'true',
  });

  if (result.ok) {
    revalidateSubscriptionPaths({
      businessId: result.data?.business_id,
      subscriptionId: result.data?.subscription_id,
    });
  }

  return result;
}

export async function updateSubscriptionStatusAction(input: {
  subscriptionId: string;
  newStatus: string;
  endDate: string | null;
  reason: string;
  confirmed: boolean;
  businessId?: string | null;
}): Promise<MutationActionResult<UpdateSubscriptionStatusResult>> {
  const result = await executeUpdateSubscriptionStatus({
    subscriptionId: input.subscriptionId,
    newStatus: input.newStatus,
    endDate: input.endDate,
    reason: input.reason,
    confirmed: input.confirmed,
  });

  if (result.ok) {
    revalidateSubscriptionPaths({
      businessId: result.data?.business_id ?? input.businessId,
      subscriptionId: result.data?.subscription_id ?? input.subscriptionId,
    });
  }

  return result;
}

export async function recordSubscriptionPaymentAction(
  _prevState: MutationActionResult<RecordSubscriptionPaymentResult> | null,
  formData: FormData,
): Promise<MutationActionResult<RecordSubscriptionPaymentResult>> {
  const result = await executeRecordSubscriptionPayment({
    subscriptionId: formData.get('subscriptionId'),
    amountPaise: formData.get('amountRupees'),
    paymentDate: formData.get('paymentDate'),
    paymentMethod: formData.get('paymentMethod'),
    transactionReference: formData.get('transactionReference'),
    provider: formData.get('provider'),
    providerPaymentRef: formData.get('providerPaymentRef'),
    verificationStatus: formData.get('verificationStatus'),
    notes: formData.get('notes'),
  });

  if (result.ok) {
    revalidateSubscriptionPaths({
      businessId: result.data?.business_id,
      subscriptionId: result.data?.subscription_id,
    });
  }

  return result;
}

export async function verifySubscriptionPaymentAction(input: {
  paymentId: string;
  activateSubscription: boolean;
  extendFromDate: string | null;
  notes: string | null;
  confirmed: boolean;
  businessId?: string | null;
}): Promise<MutationActionResult<VerifySubscriptionPaymentResult>> {
  const result = await executeVerifySubscriptionPayment({
    paymentId: input.paymentId,
    activateSubscription: input.activateSubscription,
    extendFromDate: input.extendFromDate,
    notes: input.notes,
    confirmed: input.confirmed,
  });

  if (result.ok) {
    revalidateSubscriptionPaths({
      businessId: input.businessId,
      subscriptionId: result.data?.subscription_id,
    });
  }

  return result;
}

export async function rejectOrReversePaymentAction(input: {
  paymentId: string;
  newStatus: 'rejected' | 'reversed' | 'refunded';
  reason: string;
  confirmed: boolean;
  businessId?: string | null;
  subscriptionId?: string | null;
}): Promise<MutationActionResult<RejectOrReversePaymentResult>> {
  const result = await executeRejectOrReversePayment({
    paymentId: input.paymentId,
    newStatus: input.newStatus,
    reason: input.reason,
    confirmed: input.confirmed,
  });

  if (result.ok) {
    revalidateSubscriptionPaths({
      businessId: input.businessId,
      subscriptionId: input.subscriptionId,
    });
  }

  return result;
}
