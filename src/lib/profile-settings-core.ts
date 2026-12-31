import { normalizeOwnerScopeId } from '@/lib/workspace-isolation';
import { createDefaultAppPreferences } from '@/lib/support-constants';
import type {
  AppPreferences,
  BusinessProfileRecord,
  BusinessTypeOption,
  DefaultCurrencyDisplay,
  GenderOption,
  LocalProfileOverrides,
  PersistedProfileSettingsSnapshot,
  PersistedSupportTicketsSnapshot,
  ProfessionOption,
  RentReminderLeadDays,
  SupportAttachment,
  SupportTicketCategory,
  SupportTicketFilterTab,
  SupportTicketHistoryEvent,
  SupportTicketMessage,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportTicketStatus,
} from '@/types/profile-support';

export const PROFILE_SETTINGS_STORAGE_VERSION = 1;
export const SUPPORT_TICKETS_STORAGE_VERSION = 1;
export const DEFAULT_BUSINESS_SCOPE_KEY = '__default__';

const VALID_GENDERS = new Set<GenderOption>(['male', 'female', 'non_binary', 'prefer_not_to_say']);
const VALID_PROFESSIONS = new Set<ProfessionOption>([
  'pg_owner',
  'hostel_operator',
  'property_manager',
  'real_estate_investor',
  'business_owner',
  'other',
]);
const VALID_BUSINESS_TYPES = new Set<BusinessTypeOption>([
  'mens_pg',
  'womens_pg',
  'coliving_pg',
  'student_hostel',
  'working_professionals_hostel',
  'service_apartment',
  'other',
]);
const VALID_LEAD_DAYS = new Set<RentReminderLeadDays>([1, 2, 3, 5, 7]);
const VALID_CURRENCIES = new Set<DefaultCurrencyDisplay>(['symbol', 'code']);
const VALID_CATEGORIES = new Set<SupportTicketCategory>([
  'account_login',
  'property_rooms',
  'tenants_move_in',
  'bookings',
  'payments_deposits',
  'app_bug',
  'data_privacy',
  'general_inquiry',
]);
const VALID_PRIORITIES = new Set<SupportTicketPriority>(['low', 'medium', 'high', 'urgent']);
const VALID_STATUSES = new Set<SupportTicketStatus>(['submitted', 'in_review', 'resolved', 'closed']);

export function getProfileSettingsFileName(ownerId: string): string {
  const safeId = normalizeOwnerScopeId(ownerId) ?? 'invalid';
  return `binro-profile-owner-${safeId}-v${PROFILE_SETTINGS_STORAGE_VERSION}.json`;
}

export function getSupportTicketsFileName(ownerId: string): string {
  const safeId = normalizeOwnerScopeId(ownerId) ?? 'invalid';
  return `binro-support-owner-${safeId}-v${SUPPORT_TICKETS_STORAGE_VERSION}.json`;
}

export function createEmptyProfileSettingsSnapshot(
  ownerId: string,
  nowISO = new Date().toISOString()
): PersistedProfileSettingsSnapshot {
  return {
    version: PROFILE_SETTINGS_STORAGE_VERSION,
    ownerId,
    updatedAt: nowISO,
    profileOverrides: null,
    businessProfilesByProperty: {},
    preferences: createDefaultAppPreferences(nowISO),
  };
}

export function createEmptySupportTicketsSnapshot(
  ownerId: string,
  nowISO = new Date().toISOString()
): PersistedSupportTicketsSnapshot {
  return {
    version: SUPPORT_TICKETS_STORAGE_VERSION,
    ownerId,
    updatedAt: nowISO,
    tickets: [],
  };
}

function asTrimmedString(value: unknown, maxLength = 500): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function asIsoString(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return fallback;
}

export function sanitizeAppPreferences(
  raw: unknown,
  fallbackNow = new Date().toISOString()
): AppPreferences {
  const defaults = createDefaultAppPreferences(fallbackNow);
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const lead = Number(obj.rentReminderLeadDays) as RentReminderLeadDays;
  const currency = obj.currencyDisplay as DefaultCurrencyDisplay;

  return {
    rentReminderAlerts:
      typeof obj.rentReminderAlerts === 'boolean'
        ? obj.rentReminderAlerts
        : defaults.rentReminderAlerts,
    rentReminderLeadDays: VALID_LEAD_DAYS.has(lead) ? lead : defaults.rentReminderLeadDays,
    bookingStatusAlerts:
      typeof obj.bookingStatusAlerts === 'boolean'
        ? obj.bookingStatusAlerts
        : defaults.bookingStatusAlerts,
    dueOverdueAlerts:
      typeof obj.dueOverdueAlerts === 'boolean'
        ? obj.dueOverdueAlerts
        : defaults.dueOverdueAlerts,
    compactCardDensity:
      typeof obj.compactCardDensity === 'boolean'
        ? obj.compactCardDensity
        : defaults.compactCardDensity,
    confirmBeforeDelete:
      typeof obj.confirmBeforeDelete === 'boolean'
        ? obj.confirmBeforeDelete
        : defaults.confirmBeforeDelete,
    showQuickActionsOnHome:
      typeof obj.showQuickActionsOnHome === 'boolean'
        ? obj.showQuickActionsOnHome
        : defaults.showQuickActionsOnHome,
    currencyDisplay: VALID_CURRENCIES.has(currency) ? currency : defaults.currencyDisplay,
    updatedAt: asIsoString(obj.updatedAt, fallbackNow),
  };
}

export function sanitizeLocalProfileOverrides(
  raw: unknown,
  expectedOwnerId: string
): LocalProfileOverrides | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rowOwner = normalizeOwnerScopeId(typeof obj.ownerId === 'string' ? obj.ownerId : null);
  if (rowOwner && rowOwner !== expectedOwnerId) {
    return null;
  }

  const gender = obj.gender as GenderOption;
  const profession = obj.profession as ProfessionOption;
  const avatarRaw = typeof obj.avatarRef === 'string' ? obj.avatarRef.trim() : '';

  return {
    ownerId: expectedOwnerId,
    avatarRef: avatarRaw.length > 0 ? avatarRaw : null,
    fullName: asTrimmedString(obj.fullName, 120),
    gender: VALID_GENDERS.has(gender) ? gender : null,
    profession: VALID_PROFESSIONS.has(profession) ? profession : null,
    contactPhone: asTrimmedString(obj.contactPhone, 20).replace(/[^0-9]/g, '').slice(0, 10),
    pincode: asTrimmedString(obj.pincode, 10).replace(/[^0-9]/g, '').slice(0, 6),
    stateCode: asTrimmedString(obj.stateCode, 10) || null,
    stateName: asTrimmedString(obj.stateName, 80) || null,
    updatedAt: asIsoString(obj.updatedAt, new Date().toISOString()),
  };
}

export function sanitizeBusinessProfileRecord(
  raw: unknown,
  expectedOwnerId: string,
  propertyId: string
): BusinessProfileRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rowOwner = normalizeOwnerScopeId(typeof obj.ownerId === 'string' ? obj.ownerId : null);
  if (rowOwner && rowOwner !== expectedOwnerId) {
    return null;
  }
  const businessType = obj.businessType as BusinessTypeOption;
  return {
    ownerId: expectedOwnerId,
    propertyId,
    businessType: VALID_BUSINESS_TYPES.has(businessType) ? businessType : null,
    businessName: asTrimmedString(obj.businessName, 120),
    ownerName: asTrimmedString(obj.ownerName, 120),
    updatedAt: asIsoString(obj.updatedAt, new Date().toISOString()),
  };
}

export function sanitizeProfileSettingsSnapshot(
  parsed: unknown,
  expectedOwnerId: string
): PersistedProfileSettingsSnapshot | null {
  const safeOwnerId = normalizeOwnerScopeId(expectedOwnerId);
  if (!safeOwnerId) return null;
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== PROFILE_SETTINGS_STORAGE_VERSION) return null;

  const declaredOwner = normalizeOwnerScopeId(
    typeof obj.ownerId === 'string' ? obj.ownerId : null
  );
  if (!declaredOwner || declaredOwner !== safeOwnerId) {
    return null;
  }

  const businessProfilesByProperty: Record<string, BusinessProfileRecord> = {};
  if (obj.businessProfilesByProperty && typeof obj.businessProfilesByProperty === 'object') {
    for (const [propKey, value] of Object.entries(
      obj.businessProfilesByProperty as Record<string, unknown>
    )) {
      const cleanedKey = propKey.trim();
      if (!cleanedKey) continue;
      const sanitized = sanitizeBusinessProfileRecord(value, safeOwnerId, cleanedKey);
      if (sanitized) {
        businessProfilesByProperty[cleanedKey] = sanitized;
      }
    }
  }

  const updatedAt = asIsoString(obj.updatedAt, new Date().toISOString());

  return {
    version: PROFILE_SETTINGS_STORAGE_VERSION,
    ownerId: safeOwnerId,
    updatedAt,
    profileOverrides: sanitizeLocalProfileOverrides(obj.profileOverrides, safeOwnerId),
    businessProfilesByProperty,
    preferences: sanitizeAppPreferences(obj.preferences, updatedAt),
  };
}

function sanitizeAttachment(raw: unknown): SupportAttachment | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = asTrimmedString(obj.id, 80);
  const name = asTrimmedString(obj.name, 160);
  const uri = asTrimmedString(obj.uri, 2000);
  if (!id || !uri) return null;

  return {
    id,
    name: name || 'attachment.jpg',
    uri,
    mimeType: asTrimmedString(obj.mimeType, 100) || 'image/jpeg',
    sizeBytes:
      typeof obj.sizeBytes === 'number' && Number.isFinite(obj.sizeBytes) && obj.sizeBytes >= 0
        ? obj.sizeBytes
        : null,
    width:
      typeof obj.width === 'number' && Number.isFinite(obj.width) && obj.width > 0
        ? obj.width
        : null,
    height:
      typeof obj.height === 'number' && Number.isFinite(obj.height) && obj.height > 0
        ? obj.height
        : null,
    addedAt: asIsoString(obj.addedAt, new Date().toISOString()),
  };
}

function sanitizeMessage(raw: unknown): SupportTicketMessage | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = asTrimmedString(obj.id, 80);
  const body = asTrimmedString(obj.body, 4000);
  if (!id) return null;
  if (obj.senderRole !== 'owner') {
    // Local mode never fabricates support-agent messages.
    return null;
  }
  const attachments = Array.isArray(obj.attachments)
    ? obj.attachments.map(sanitizeAttachment).filter((item): item is SupportAttachment => item !== null)
    : [];
  if (!body && attachments.length === 0) return null;

  return {
    id,
    senderRole: 'owner',
    body,
    attachments,
    createdAt: asIsoString(obj.createdAt, new Date().toISOString()),
  };
}

function sanitizeHistoryEvent(raw: unknown): SupportTicketHistoryEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = asTrimmedString(obj.id, 80);
  const summary = asTrimmedString(obj.summary, 300);
  if (!id || !summary) return null;
  const type = obj.type;
  if (type !== 'created' && type !== 'reply_added' && type !== 'status_changed') {
    return null;
  }
  return {
    id,
    type,
    summary,
    createdAt: asIsoString(obj.createdAt, new Date().toISOString()),
  };
}

export function sanitizeSupportTicket(
  raw: unknown,
  expectedOwnerId: string
): SupportTicketRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const id = asTrimmedString(obj.id, 80);
  const ticketNumber = asTrimmedString(obj.ticketNumber, 40);
  const subject = asTrimmedString(obj.subject, 160);
  const description = asTrimmedString(obj.description, 4000);
  const rowOwner = normalizeOwnerScopeId(typeof obj.ownerId === 'string' ? obj.ownerId : null);

  if (!id || !subject || !rowOwner || rowOwner !== expectedOwnerId) {
    return null;
  }

  const category = obj.category as SupportTicketCategory;
  const priority = obj.priority as SupportTicketPriority;
  const status = obj.status as SupportTicketStatus;
  const nowFallback = new Date().toISOString();
  const createdAt = asIsoString(obj.createdAt, nowFallback);
  const updatedAt = asIsoString(obj.updatedAt, createdAt);

  const attachments = Array.isArray(obj.attachments)
    ? obj.attachments.map(sanitizeAttachment).filter((item): item is SupportAttachment => item !== null)
    : [];
  const messages = Array.isArray(obj.messages)
    ? obj.messages.map(sanitizeMessage).filter((item): item is SupportTicketMessage => item !== null)
    : [];
  const history = Array.isArray(obj.history)
    ? obj.history
        .map(sanitizeHistoryEvent)
        .filter((item): item is SupportTicketHistoryEvent => item !== null)
    : [];

  return {
    id,
    ticketNumber: ticketNumber || `BR-${id.slice(0, 6).toUpperCase()}`,
    ownerId: expectedOwnerId,
    subject,
    category: VALID_CATEGORIES.has(category) ? category : 'general_inquiry',
    priority: VALID_PRIORITIES.has(priority) ? priority : 'medium',
    description,
    status: VALID_STATUSES.has(status) ? status : 'submitted',
    attachments,
    messages,
    history,
    createdAt,
    updatedAt,
  };
}

export function sanitizeSupportTicketsSnapshot(
  parsed: unknown,
  expectedOwnerId: string
): PersistedSupportTicketsSnapshot | null {
  const safeOwnerId = normalizeOwnerScopeId(expectedOwnerId);
  if (!safeOwnerId) return null;
  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== SUPPORT_TICKETS_STORAGE_VERSION) return null;
  const declaredOwner = normalizeOwnerScopeId(
    typeof obj.ownerId === 'string' ? obj.ownerId : null
  );
  if (!declaredOwner || declaredOwner !== safeOwnerId) return null;
  if (!Array.isArray(obj.tickets)) return null;

  const tickets = obj.tickets
    .map((item) => sanitizeSupportTicket(item, safeOwnerId))
    .filter((item): item is SupportTicketRecord => item !== null)
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  return {
    version: SUPPORT_TICKETS_STORAGE_VERSION,
    ownerId: safeOwnerId,
    updatedAt: asIsoString(obj.updatedAt, new Date().toISOString()),
    tickets,
  };
}

export function generateOwnerDisplayId(userId: string | null | undefined): string | null {
  const safe = normalizeOwnerScopeId(userId);
  if (!safe) return null;
  const compact = safe.replace(/[-_]/g, '').toUpperCase();
  if (!compact) return null;
  return `BR-${compact.slice(0, 6)}`;
}

export function generateTicketId(nowMs = Date.now(), randomSuffix?: string): string {
  const suffix = randomSuffix ?? Math.random().toString(36).slice(2, 8);
  return `tkt_${nowMs.toString(36)}_${suffix}`;
}

export function generateTicketNumber(existingCount: number, now = new Date()): string {
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const seq = String(Math.max(1, existingCount + 1)).padStart(3, '0');
  return `BR-${yy}${mm}-${seq}`;
}

export function filterTicketsByTab(
  tickets: readonly SupportTicketRecord[],
  tab: SupportTicketFilterTab
): readonly SupportTicketRecord[] {
  if (tab === 'overview') return tickets;
  if (tab === 'in_review') {
    return tickets.filter((t) => t.status === 'submitted' || t.status === 'in_review');
  }
  return tickets.filter((t) => t.status === 'resolved' || t.status === 'closed');
}

export function validateEditProfileInput(input: {
  fullName: string;
  contactPhone: string;
  pincode: string;
}): {
  valid: boolean;
  errors: { fullName?: string; contactPhone?: string; pincode?: string };
} {
  const errors: { fullName?: string; contactPhone?: string; pincode?: string } = {};
  const trimmedName = input.fullName.trim();
  if (!trimmedName) {
    errors.fullName = 'Full name is required.';
  } else if (trimmedName.length < 2) {
    errors.fullName = 'Enter at least 2 characters.';
  }

  const digitsPhone = input.contactPhone.replace(/[^0-9]/g, '');
  if (digitsPhone.length > 0 && digitsPhone.length !== 10) {
    errors.contactPhone = 'Enter a valid 10-digit mobile number.';
  }

  const digitsPin = input.pincode.replace(/[^0-9]/g, '');
  if (digitsPin.length > 0 && digitsPin.length !== 6) {
    errors.pincode = 'Enter a valid 6-digit Indian pincode.';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateBusinessProfileInput(input: {
  businessType: BusinessTypeOption | null;
  businessName: string;
  ownerName: string;
}): {
  valid: boolean;
  errors: { businessType?: string; businessName?: string; ownerName?: string };
} {
  const errors: { businessType?: string; businessName?: string; ownerName?: string } = {};
  if (!input.businessType) {
    errors.businessType = 'Select your business type.';
  }
  if (!input.businessName.trim()) {
    errors.businessName = 'Enter your business name.';
  }
  if (!input.ownerName.trim()) {
    errors.ownerName = 'Enter the owner name.';
  }
  return { valid: Object.keys(errors).length === 0, errors };
}

export function validateSupportTicketInput(input: {
  subject: string;
  description: string;
}): {
  valid: boolean;
  errors: { subject?: string; description?: string };
} {
  const errors: { subject?: string; description?: string } = {};
  if (!input.subject.trim()) {
    errors.subject = 'Please enter a ticket subject.';
  } else if (input.subject.trim().length < 4) {
    errors.subject = 'Subject should be at least 4 characters.';
  }

  if (!input.description.trim()) {
    errors.description = 'Please describe the issue or request.';
  } else if (input.description.trim().length < 10) {
    errors.description = 'Please include a bit more detail (at least 10 characters).';
  }

  return { valid: Object.keys(errors).length === 0, errors };
}
