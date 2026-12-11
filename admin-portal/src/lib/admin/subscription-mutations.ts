import 'server-only';

import { ZodError } from 'zod';

import {
  requirePlatformAdminForApi,
  type AdminApiAuthorizer,
} from '@/lib/admin/business-mutations-types';
import {
  AdminRpcDomainError,
  createSubscription,
  recordSubscriptionPayment,
  rejectOrReverseSubscriptionPayment,
  updateSubscriptionStatus,
  verifySubscriptionPayment,
} from '@/lib/admin/rpc';
import {
  createSubscriptionSchema,
  recordSubscriptionPaymentSchema,
  rejectOrReversePaymentSchema,
  updateSubscriptionStatusSchema,
  verifySubscriptionPaymentSchema,
  type CreateSubscriptionInput,
  type RecordSubscriptionPaymentInput,
  type RejectOrReversePaymentInput,
  type UpdateSubscriptionStatusInput,
  type VerifySubscriptionPaymentInput,
} from '@/lib/validation/subscription-actions';
import type {
  CreateSubscriptionResult,
  MutationActionResult,
  RecordSubscriptionPaymentResult,
  RejectOrReversePaymentResult,
  UpdateSubscriptionStatusResult,
  VerifiedPlatformAdmin,
  VerifySubscriptionPaymentResult,
} from '@/types/admin';

export interface SubscriptionMutationDeps {
  authorize?: AdminApiAuthorizer;
  createSubscription?: (
    admin: VerifiedPlatformAdmin,
    input: CreateSubscriptionInput,
  ) => Promise<CreateSubscriptionResult>;
  updateSubscriptionStatus?: (
    admin: VerifiedPlatformAdmin,
    input: UpdateSubscriptionStatusInput,
  ) => Promise<UpdateSubscriptionStatusResult>;
  recordPayment?: (
    admin: VerifiedPlatformAdmin,
    input: RecordSubscriptionPaymentInput,
  ) => Promise<RecordSubscriptionPaymentResult>;
  verifyPayment?: (
    admin: VerifiedPlatformAdmin,
    input: VerifySubscriptionPaymentInput,
  ) => Promise<VerifySubscriptionPaymentResult>;
  rejectOrReversePayment?: (
    admin: VerifiedPlatformAdmin,
    input: RejectOrReversePaymentInput,
  ) => Promise<RejectOrReversePaymentResult>;
}

function formatZodIssues(error: ZodError): {
  message: string;
  fieldErrors: Record<string, string>;
} {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0] ? String(issue.path[0]) : 'form';
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  return {
    message:
      error.issues[0]?.message ?? 'Please review the highlighted fields.',
    fieldErrors,
  };
}

function handleMutationError<T>(error: unknown): MutationActionResult<T> {
  if (error instanceof ZodError) {
    const formatted = formatZodIssues(error);
    return {
      ok: false,
      message: formatted.message,
      fieldErrors: formatted.fieldErrors,
    };
  }
  if (error instanceof AdminRpcDomainError) {
    return {
      ok: false,
      message: error.message,
    };
  }
  return {
    ok: false,
    message: 'Unable to complete the operation right now. Please try again.',
  };
}

export async function executeCreateSubscription(
  rawInput: Record<string, unknown>,
  deps: SubscriptionMutationDeps = {},
): Promise<MutationActionResult<CreateSubscriptionResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = createSubscriptionSchema.parse(rawInput);
    const run = deps.createSubscription ?? createSubscription;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message:
        result.status === 'trial'
          ? 'Complimentary trial subscription created.'
          : `Subscription created with status ${result.status}.`,
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeUpdateSubscriptionStatus(
  rawInput: Record<string, unknown>,
  deps: SubscriptionMutationDeps = {},
): Promise<MutationActionResult<UpdateSubscriptionStatusResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = updateSubscriptionStatusSchema.parse(rawInput);
    const run = deps.updateSubscriptionStatus ?? updateSubscriptionStatus;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message: `Subscription status updated from ${result.previous_status} to ${result.new_status}.`,
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeRecordSubscriptionPayment(
  rawInput: Record<string, unknown>,
  deps: SubscriptionMutationDeps = {},
): Promise<MutationActionResult<RecordSubscriptionPaymentResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = recordSubscriptionPaymentSchema.parse(rawInput);
    const run = deps.recordPayment ?? recordSubscriptionPayment;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message:
        'Payment reference recorded (awaiting manual verification before any subscription activation).',
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeVerifySubscriptionPayment(
  rawInput: Record<string, unknown>,
  deps: SubscriptionMutationDeps = {},
): Promise<MutationActionResult<VerifySubscriptionPaymentResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = verifySubscriptionPaymentSchema.parse(rawInput);
    const run = deps.verifyPayment ?? verifySubscriptionPayment;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message: `Payment verified. Subscription status is now ${result.subscription_status}.`,
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeRejectOrReversePayment(
  rawInput: Record<string, unknown>,
  deps: SubscriptionMutationDeps = {},
): Promise<MutationActionResult<RejectOrReversePaymentResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = rejectOrReversePaymentSchema.parse(rawInput);
    const run =
      deps.rejectOrReversePayment ?? rejectOrReverseSubscriptionPayment;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message:
        result.new_status === 'rejected'
          ? 'Payment marked as rejected.'
          : `Payment marked as ${result.new_status}. Note: subscription dates/status were not modified automatically.`,
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}
