import { z } from 'zod';

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export const uuidSchema = z.uuid('Invalid UUID identifier.');

export type RawQueryParamValue = string | string[] | null | undefined;

const nullToUndefined = (value: unknown) =>
  value === null ? undefined : value;

export function normalizeOptionalQueryParam(
  value: RawQueryParamValue,
): string | undefined {
  const single = Array.isArray(value) ? value[0] : value;
  if (typeof single !== 'string') {
    return undefined;
  }
  const trimmed = single.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export const searchTextSchema = z
  .string()
  .trim()
  .max(120, 'Search query must be 120 characters or fewer.')
  .refine((value) => !CONTROL_CHARS_RE.test(value), {
    message: 'Search query contains disallowed characters.',
  })
  .optional()
  .nullable()
  .transform((value) => (value && value.length > 0 ? value : null));

export const paginationSchema = z.object({
  limit: z.preprocess(
    nullToUndefined,
    z.coerce.number().int().min(1).max(200).default(50),
  ),
  offset: z.preprocess(
    nullToUndefined,
    z.coerce.number().int().min(0).max(100000).default(0),
  ),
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

export const tenantFilterSchema = z.object({
  businessId: uuidSchema.optional().nullable().transform((value) => value ?? null),
  propertyId: uuidSchema.optional().nullable().transform((value) => value ?? null),
  status: z
    .enum(['active', 'archived'])
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  occupancy: z
    .enum(['all', 'occupied', 'unassigned'])
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  search: searchTextSchema,
  page: z.preprocess(
    nullToUndefined,
    z.coerce.number().int().min(1).max(10000).default(1),
  ),
  limit: z.preprocess(
    nullToUndefined,
    z.coerce
      .number()
      .int()
      .refine((value) => value === 25 || value === 50 || value === 100, {
        message: 'Limit must be 25, 50, or 100.',
      })
      .default(25),
  ),
});

export const propertyInventoryQuerySchema = z.object({
  propertyId: uuidSchema,
  includeInactive: z.preprocess(nullToUndefined, z.boolean().default(true)),
});

export type TenantFilterValues = z.infer<typeof tenantFilterSchema>;

export interface ParsedTenantDirectoryQuery {
  filters: TenantFilterValues;
  includeInactiveBeds: boolean;
  invalidBusinessId: boolean;
  invalidPropertyId: boolean;
}

function readRawParam(
  input: URLSearchParams | Record<string, RawQueryParamValue>,
  key: string,
): RawQueryParamValue {
  if (input instanceof URLSearchParams) {
    return input.get(key);
  }
  return input[key];
}

export function parseTenantDirectorySearchParams(
  input: URLSearchParams | Record<string, RawQueryParamValue>,
): ParsedTenantDirectoryQuery {
  const rawSearch = normalizeOptionalQueryParam(readRawParam(input, 'search'));
  const rawBusinessId = normalizeOptionalQueryParam(
    readRawParam(input, 'businessId'),
  );
  const rawPropertyId = normalizeOptionalQueryParam(
    readRawParam(input, 'propertyId'),
  );
  const rawStatus = normalizeOptionalQueryParam(readRawParam(input, 'status'));
  const rawOccupancy = normalizeOptionalQueryParam(
    readRawParam(input, 'occupancy'),
  );
  const rawPage = normalizeOptionalQueryParam(readRawParam(input, 'page'));
  const rawLimit = normalizeOptionalQueryParam(readRawParam(input, 'limit'));
  const rawIncludeInactive = normalizeOptionalQueryParam(
    readRawParam(input, 'includeInactive'),
  );

  const validBusinessId =
    rawBusinessId !== undefined ? uuidSchema.safeParse(rawBusinessId) : null;
  const invalidBusinessId = Boolean(
    rawBusinessId !== undefined && validBusinessId && !validBusinessId.success,
  );

  const validPropertyId =
    rawPropertyId !== undefined ? uuidSchema.safeParse(rawPropertyId) : null;
  const invalidPropertyId = Boolean(
    rawPropertyId !== undefined && validPropertyId && !validPropertyId.success,
  );

  const parsedLimitNum =
    rawLimit !== undefined && /^\d+$/.test(rawLimit)
      ? Number.parseInt(rawLimit, 10)
      : undefined;
  const normalizedLimit =
    parsedLimitNum !== undefined && [25, 50, 100].includes(parsedLimitNum)
      ? parsedLimitNum
      : undefined;

  const parsedPageNum =
    rawPage !== undefined && /^\d+$/.test(rawPage)
      ? Number.parseInt(rawPage, 10)
      : undefined;
  const normalizedPage =
    parsedPageNum !== undefined &&
    Number.isFinite(parsedPageNum) &&
    parsedPageNum >= 1 &&
    parsedPageNum <= 10000
      ? parsedPageNum
      : undefined;

  const includeInactiveBeds = rawIncludeInactive !== 'false';

  const parsedFilters = tenantFilterSchema.safeParse({
    businessId:
      validBusinessId && validBusinessId.success
        ? validBusinessId.data
        : undefined,
    propertyId:
      validPropertyId && validPropertyId.success
        ? validPropertyId.data
        : undefined,
    status: rawStatus,
    occupancy: rawOccupancy,
    search: rawSearch,
    page: normalizedPage,
    limit: normalizedLimit,
  });

  const filters: TenantFilterValues = parsedFilters.success
    ? parsedFilters.data
    : {
        businessId: null,
        propertyId: null,
        status: null,
        occupancy: null,
        search: null,
        page: 1,
        limit: 25,
      };

  return {
    filters,
    includeInactiveBeds,
    invalidBusinessId,
    invalidPropertyId,
  };
}

