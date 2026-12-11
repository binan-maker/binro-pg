import { z } from 'zod';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export const uuidSchema = z.uuid('Invalid UUID identifier.');

export const searchTextSchema = z
  .string()
  .trim()
  .max(120, 'Search query must be 120 characters or fewer.')
  .refine((value) => !CONTROL_CHARS_RE.test(value), {
    message: 'Search query contains disallowed characters.',
  })
  .optional()
  .transform((value) => (value && value.length > 0 ? value : null));

export const paginationSchema = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});

export const businessFilterSchema = paginationSchema.extend({
  search: searchTextSchema,
  status: z
    .enum(['pending_owner', 'active', 'suspended', 'archived'])
    .optional()
    .nullable()
    .transform((value) => value ?? null),
});

export const pendingRegistrationFilterSchema = paginationSchema.extend({
  search: searchTextSchema,
  status: z
    .enum([
      'pending_verification',
      'onboarding_sent',
      'verified',
      'accepted',
      'rejected',
      'cancelled',
    ])
    .optional()
    .nullable()
    .transform((value) => value ?? null),
});

export const subscriptionFilterSchema = paginationSchema.extend({
  businessId: uuidSchema.optional().nullable().transform((value) => value ?? null),
  status: z
    .enum(['pending', 'trial', 'active', 'expired', 'suspended', 'cancelled'])
    .optional()
    .nullable()
    .transform((value) => value ?? null),
});

export const subscriptionPaymentFilterSchema = paginationSchema.extend({
  verificationStatus: z
    .enum([
      'recorded',
      'pending_verification',
      'verified',
      'rejected',
      'reversed',
      'refunded',
    ])
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  businessId: uuidSchema.optional().nullable().transform((value) => value ?? null),
  subscriptionId: uuidSchema.optional().nullable().transform((value) => value ?? null),
});

export const auditLogFilterSchema = paginationSchema.extend({
  businessId: uuidSchema.optional().nullable().transform((value) => value ?? null),
  propertyId: uuidSchema.optional().nullable().transform((value) => value ?? null),
});
