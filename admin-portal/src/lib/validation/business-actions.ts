import { z } from 'zod';

import { uuidSchema } from './admin-queries';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const MULTILINE_CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function normalizeIndianPhoneStrict(rawPhone: string): string | null {
  if (CONTROL_CHARS_RE.test(rawPhone)) {
    return null;
  }
  if (/[^0-9+\s\u00A0-]/.test(rawPhone)) {
    return null;
  }

  const compact = rawPhone.replace(/[\s\u00A0-]+/g, '');

  if (/^\+91[6-9]\d{9}$/.test(compact)) {
    return compact;
  }
  if (/^91[6-9]\d{9}$/.test(compact)) {
    return `+${compact}`;
  }
  if (/^[6-9]\d{9}$/.test(compact)) {
    return `+91${compact}`;
  }

  return null;
}

function requiredBoundedText(label: string, maxLength: number) {
  return z
    .string()
    .refine((value) => !CONTROL_CHARS_RE.test(value), {
      message: `${label} contains disallowed control characters.`,
    })
    .transform((value) => value.trim())
    .refine((value) => value.length >= 1, {
      message: `${label} is required.`,
    })
    .refine((value) => value.length <= maxLength, {
      message: `${label} must be ${maxLength} characters or fewer.`,
    });
}

function optionalBoundedText(label: string, maxLength: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((value) => (typeof value === 'string' ? value : ''))
    .refine((value) => !CONTROL_CHARS_RE.test(value), {
      message: `${label} contains disallowed control characters.`,
    })
    .transform((value) => {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((value) => value === null || value.length <= maxLength, {
      message: `${label} must be ${maxLength} characters or fewer.`,
    });
}

function optionalMultilineNotes(label: string, maxLength: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .transform((value) => (typeof value === 'string' ? value : ''))
    .refine((value) => !MULTILINE_CONTROL_CHARS_RE.test(value), {
      message: `${label} contains disallowed control characters.`,
    })
    .transform((value) => {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((value) => value === null || value.length <= maxLength, {
      message: `${label} must be ${maxLength} characters or fewer.`,
    });
}

export const indianPinCodeSchema = z
  .string()
  .transform((value) => value.trim())
  .refine((value) => /^[1-9][0-9]{5}$/.test(value), {
    message: 'Enter a valid 6-digit Indian PIN code (cannot start with 0).',
  });

export const indianOwnerPhoneSchema = z
  .string()
  .refine((value) => !CONTROL_CHARS_RE.test(value), {
    message: 'Mobile number contains invalid characters.',
  })
  .transform((value) => value.trim())
  .transform((value, ctx) => {
    const normalized = normalizeIndianPhoneStrict(value);
    if (!normalized) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Enter a valid 10-digit Indian mobile number (+91 starting with 6–9).',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const createBusinessWithOwnerSchema = z.object({
  businessName: requiredBoundedText('Business name', 140),
  legalName: optionalBoundedText('Legal name', 200),
  propertyName: requiredBoundedText('Initial property name', 120),
  addressLine: requiredBoundedText('Property address', 240),
  locality: optionalBoundedText('Locality', 120),
  city: requiredBoundedText('City', 120),
  state: requiredBoundedText('State', 120),
  postalCode: indianPinCodeSchema,
  pendingOwnerPhone: indianOwnerPhoneSchema,
  pendingOwnerName: optionalBoundedText('Pending owner name', 120),
  notes: optionalMultilineNotes('Internal notes', 1000),
  authorizedContactEntry: z.literal(true, {
    message:
      'Confirm that you are authorized to record the owner’s contact and onboarding details.',
  }),
});

export const onboardingChannelSchema = z.enum([
  'manual',
  'sms_link',
  'whatsapp_link',
  'email',
  'in_person',
]);

export const markOnboardingSentSchema = z.object({
  registrationId: uuidSchema,
  channel: onboardingChannelSchema,
});

export const cancelPendingOwnerSchema = z.object({
  registrationId: uuidSchema,
  reason: optionalMultilineNotes('Cancellation reason', 500),
  confirmed: z.literal(true, {
    message: 'Explicit cancellation confirmation is required.',
  }),
});

export const addPropertyToBusinessSchema = z.object({
  businessId: uuidSchema,
  propertyName: requiredBoundedText('Property name', 120),
  addressLine: requiredBoundedText('Property address', 240),
  locality: optionalBoundedText('Locality', 120),
  city: requiredBoundedText('City', 120),
  state: requiredBoundedText('State', 120),
  postalCode: indianPinCodeSchema,
});

export const updateBusinessStatusSchema = z
  .object({
    businessId: uuidSchema,
    newStatus: z.enum(['active', 'suspended', 'archived']),
    reason: optionalMultilineNotes('Status change reason', 500),
    confirmed: z.literal(true, {
      message: 'Explicit confirmation is required before updating business status.',
    }),
  })
  .superRefine((value, ctx) => {
    if (
      (value.newStatus === 'suspended' || value.newStatus === 'archived') &&
      (!value.reason || value.reason.length < 3)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: `Provide a short reason (at least 3 characters) when marking a business ${value.newStatus}.`,
      });
    }
  });

export type CreateBusinessWithOwnerInput = z.infer<
  typeof createBusinessWithOwnerSchema
>;
export type MarkOnboardingSentInput = z.infer<typeof markOnboardingSentSchema>;
export type CancelPendingOwnerInput = z.infer<typeof cancelPendingOwnerSchema>;
export type AddPropertyToBusinessInput = z.infer<
  typeof addPropertyToBusinessSchema
>;
export type UpdateBusinessStatusInput = z.infer<
  typeof updateBusinessStatusSchema
>;
