import { z } from 'zod';

import { uuidSchema } from './admin-queries';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;
const MULTILINE_CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DECIMAL_INR_RE = /^\d+(?:\.\d{1,2})?$/;

export function isValidIsoDateString(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) {
    return false;
  }
  const [yStr, mStr, dStr] = value.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export function parseRupeesToPaise(rawValue: string | number): number | null {
  const raw =
    typeof rawValue === 'number'
      ? Number.isFinite(rawValue)
        ? String(rawValue)
        : ''
      : rawValue;

  if (CONTROL_CHARS_RE.test(raw)) {
    return null;
  }

  const trimmed = raw.trim().replaceAll(',', '');
  if (!DECIMAL_INR_RE.test(trimmed)) {
    return null;
  }

  const [wholePart = '0', fractionPart = ''] = trimmed.split('.');
  const whole = Number.parseInt(wholePart, 10);
  const fraction = Number.parseInt(fractionPart.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(fraction)) {
    return null;
  }

  const paise = whole * 100 + fraction;
  if (!Number.isSafeInteger(paise) || paise <= 0 || paise > 1_000_000_000) {
    return null;
  }
  return paise;
}

function optionalBoundedText(label: string, maxLength: number) {
  return z
    .union([z.string(), z.null(), z.undefined()])
    .optional()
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
    .optional()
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

export const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoDateString, {
    message: 'Enter a valid calendar date in YYYY-MM-DD format.',
  });

export const optionalIsoDateSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .optional()
  .transform((value) => (typeof value === 'string' ? value.trim() : ''))
  .transform((value) => (value.length > 0 ? value : null))
  .refine((value) => value === null || isValidIsoDateString(value), {
    message: 'Enter a valid calendar date in YYYY-MM-DD format.',
  });

export const planCodeSchema = z
  .string()
  .trim()
  .regex(/^[a-z0-9_]{2,64}$/, 'Select a valid subscription plan code.');

export const rupeesAmountToPaiseSchema = z
  .union([z.string(), z.number()])
  .transform((value, ctx) => {
    const paise = parseRupeesToPaise(value);
    if (paise === null) {
      ctx.addIssue({
        code: 'custom',
        message:
          'Enter a valid positive INR amount (up to 2 decimal places, max ₹1,00,00,000).',
      });
      return z.NEVER;
    }
    return paise;
  });

export const paymentMethodSchema = z.enum([
  'upi',
  'bank_transfer',
  'razorpay',
  'stripe',
  'cash',
  'other',
]);

export const createSubscriptionSchema = z
  .object({
    businessId: uuidSchema,
    planCode: planCodeSchema,
    status: z.enum(['pending', 'trial', 'active']),
    startDate: optionalIsoDateSchema,
    endDate: optionalIsoDateSchema,
    trialDays: z
      .union([z.string(), z.number(), z.null(), z.undefined()])
      .optional()
      .transform((value) => {
        if (value === null || value === undefined || value === '') {
          return null;
        }
        return Number(value);
      })
      .refine(
        (value) =>
          value === null ||
          (Number.isInteger(value) && value >= 1 && value <= 365),
        {
          message: 'Trial duration must be a whole number between 1 and 365 days.',
        },
      ),
    isComplimentaryTrial: z.boolean().default(false),
    notes: optionalMultilineNotes('Administrative reason / notes', 1000),
    confirmed: z.literal(true, {
      message: 'Explicit confirmation is required before creating a subscription.',
    }),
  })
  .superRefine((value, ctx) => {
    if (value.startDate && value.endDate && value.endDate < value.startDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['endDate'],
        message: 'End date cannot be earlier than start date.',
      });
    }

    if (value.status === 'trial') {
      if (!value.isComplimentaryTrial) {
        ctx.addIssue({
          code: 'custom',
          path: ['isComplimentaryTrial'],
          message: 'Trial grants must be explicitly marked as a complimentary trial.',
        });
      }
      if (!value.notes || value.notes.length < 3) {
        ctx.addIssue({
          code: 'custom',
          path: ['notes'],
          message:
            'Provide an administrative reason (at least 3 characters) for granting a complimentary trial.',
        });
      }
    }

    if (value.status === 'active') {
      if (value.isComplimentaryTrial) {
        ctx.addIssue({
          code: 'custom',
          path: ['isComplimentaryTrial'],
          message: 'Active paid subscriptions cannot be flagged as complimentary trials.',
        });
      }
      if (!value.notes || value.notes.length < 3) {
        ctx.addIssue({
          code: 'custom',
          path: ['notes'],
          message:
            'Provide an audit note (at least 3 characters) when creating an active subscription directly.',
        });
      }
    }
  });

export const updateSubscriptionStatusSchema = z
  .object({
    subscriptionId: uuidSchema,
    newStatus: z.enum([
      'pending',
      'trial',
      'active',
      'expired',
      'suspended',
      'cancelled',
    ]),
    endDate: optionalIsoDateSchema,
    reason: optionalMultilineNotes('Administrative reason', 500),
    confirmed: z.literal(true, {
      message:
        'Explicit confirmation is required before updating subscription status.',
    }),
  })
  .superRefine((value, ctx) => {
    if (
      ['active', 'expired', 'suspended', 'cancelled'].includes(value.newStatus) &&
      (!value.reason || value.reason.length < 3)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: `Provide an audit reason (at least 3 characters) when changing status to ${value.newStatus}.`,
      });
    }
  });

export const recordSubscriptionPaymentSchema = z
  .object({
    subscriptionId: uuidSchema,
    amountPaise: rupeesAmountToPaiseSchema,
    paymentDate: isoDateSchema,
    paymentMethod: paymentMethodSchema,
    transactionReference: optionalBoundedText('Transaction reference', 140),
    provider: optionalBoundedText('Payment provider', 80),
    providerPaymentRef: optionalBoundedText('Provider payment reference', 140),
    verificationStatus: z.enum(['recorded', 'pending_verification']),
    notes: optionalMultilineNotes('Internal notes', 1000),
  })
  .superRefine((value, ctx) => {
    if (value.providerPaymentRef && !value.provider) {
      ctx.addIssue({
        code: 'custom',
        path: ['provider'],
        message:
          'Specify the payment provider when entering a provider payment reference.',
      });
    }
  });

export const verifySubscriptionPaymentSchema = z.object({
  paymentId: uuidSchema,
  activateSubscription: z.boolean().default(true),
  extendFromDate: optionalIsoDateSchema,
  notes: optionalMultilineNotes('Verification notes', 500),
  confirmed: z.literal(true, {
    message:
      'Confirm that funds have been independently verified in the BinRo account.',
  }),
});

export const rejectOrReversePaymentSchema = z.object({
  paymentId: uuidSchema,
  newStatus: z.enum(['rejected', 'reversed', 'refunded']),
  reason: z
    .string()
    .refine((value) => !MULTILINE_CONTROL_CHARS_RE.test(value), {
      message: 'Reason contains disallowed control characters.',
    })
    .transform((value) => value.trim())
    .refine((value) => value.length >= 3, {
      message: 'Provide an audit reason of at least 3 characters.',
    })
    .refine((value) => value.length <= 500, {
      message: 'Reason must be 500 characters or fewer.',
    }),
  confirmed: z.literal(true, {
    message: 'Explicit confirmation is required before modifying payment status.',
  }),
});

export type CreateSubscriptionInput = z.infer<typeof createSubscriptionSchema>;
export type UpdateSubscriptionStatusInput = z.infer<
  typeof updateSubscriptionStatusSchema
>;
export type RecordSubscriptionPaymentInput = z.infer<
  typeof recordSubscriptionPaymentSchema
>;
export type VerifySubscriptionPaymentInput = z.infer<
  typeof verifySubscriptionPaymentSchema
>;
export type RejectOrReversePaymentInput = z.infer<
  typeof rejectOrReversePaymentSchema
>;
