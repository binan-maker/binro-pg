import 'server-only';

import { ZodError } from 'zod';

import { requirePlatformAdminForApi } from '@/lib/admin/auth';
import {
  AdminRpcDomainError,
  addPropertyToBusiness,
  cancelPendingOwnerRegistration,
  createBusinessWithOwner,
  markOwnerOnboardingSent,
  updateBusinessStatus,
} from '@/lib/admin/rpc';
import {
  addPropertyToBusinessSchema,
  cancelPendingOwnerSchema,
  createBusinessWithOwnerSchema,
  markOnboardingSentSchema,
  updateBusinessStatusSchema,
  type AddPropertyToBusinessInput,
  type CancelPendingOwnerInput,
  type CreateBusinessWithOwnerInput,
  type MarkOnboardingSentInput,
  type UpdateBusinessStatusInput,
} from '@/lib/validation/business-actions';
import type {
  AddPropertyToBusinessResult,
  CancelPendingOwnerResult,
  CreateBusinessWithOwnerResult,
  MarkOwnerOnboardingSentResult,
  MutationActionResult,
  UpdateBusinessStatusResult,
  VerifiedPlatformAdmin,
} from '@/types/admin';

export type { MutationActionResult };

export type AdminApiAuthorizer = () => Promise<
  | { ok: true; admin: VerifiedPlatformAdmin }
  | { ok: false; status: 401 | 403 | 503; error: string }
>;

export interface BusinessMutationDeps {
  authorize?: AdminApiAuthorizer;
  createBusiness?: (
    admin: VerifiedPlatformAdmin,
    input: CreateBusinessWithOwnerInput,
  ) => Promise<CreateBusinessWithOwnerResult>;
  markOnboardingSent?: (
    admin: VerifiedPlatformAdmin,
    input: MarkOnboardingSentInput,
  ) => Promise<MarkOwnerOnboardingSentResult>;
  cancelPendingOwner?: (
    admin: VerifiedPlatformAdmin,
    input: CancelPendingOwnerInput,
  ) => Promise<CancelPendingOwnerResult>;
  addProperty?: (
    admin: VerifiedPlatformAdmin,
    input: AddPropertyToBusinessInput,
  ) => Promise<AddPropertyToBusinessResult>;
  updateStatus?: (
    admin: VerifiedPlatformAdmin,
    input: UpdateBusinessStatusInput,
  ) => Promise<UpdateBusinessStatusResult>;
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

export async function executeCreateBusinessWithOwner(
  rawInput: Record<string, unknown>,
  deps: BusinessMutationDeps = {},
): Promise<MutationActionResult<CreateBusinessWithOwnerResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = createBusinessWithOwnerSchema.parse(rawInput);
    const run = deps.createBusiness ?? createBusinessWithOwner;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message:
        'Business, initial property, and pending owner onboarding record created.',
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeMarkOwnerOnboardingSent(
  rawInput: Record<string, unknown>,
  deps: BusinessMutationDeps = {},
): Promise<MutationActionResult<MarkOwnerOnboardingSentResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = markOnboardingSentSchema.parse(rawInput);
    const run = deps.markOnboardingSent ?? markOwnerOnboardingSent;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message: 'Onboarding outreach recorded as sent.',
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeCancelPendingOwner(
  rawInput: Record<string, unknown>,
  deps: BusinessMutationDeps = {},
): Promise<MutationActionResult<CancelPendingOwnerResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = cancelPendingOwnerSchema.parse(rawInput);
    const run = deps.cancelPendingOwner ?? cancelPendingOwnerRegistration;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message: 'Pending owner registration has been cancelled.',
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeAddPropertyToBusiness(
  rawInput: Record<string, unknown>,
  deps: BusinessMutationDeps = {},
): Promise<MutationActionResult<AddPropertyToBusinessResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = addPropertyToBusinessSchema.parse(rawInput);
    const run = deps.addProperty ?? addPropertyToBusiness;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message: 'Property added and linked to the business.',
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}

export async function executeUpdateBusinessStatus(
  rawInput: Record<string, unknown>,
  deps: BusinessMutationDeps = {},
): Promise<MutationActionResult<UpdateBusinessStatusResult>> {
  const authorize = deps.authorize ?? requirePlatformAdminForApi;
  const auth = await authorize();
  if (!auth.ok) {
    return { ok: false, message: auth.error };
  }

  try {
    const parsed = updateBusinessStatusSchema.parse(rawInput);
    const run = deps.updateStatus ?? updateBusinessStatus;
    const result = await run(auth.admin, parsed);
    return {
      ok: true,
      message: `Business status updated to ${result.new_status}.`,
      data: result,
    };
  } catch (error) {
    return handleMutationError(error);
  }
}
