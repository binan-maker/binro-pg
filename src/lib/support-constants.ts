import type {
  AppPreferences,
  BusinessTypeOption,
  DefaultCurrencyDisplay,
  FaqCategory,
  FaqItem,
  GenderOption,
  HelpTopic,
  ProfessionOption,
  RentReminderLeadDays,
  SelectOption,
  SupportTicketCategory,
  SupportTicketFilterTab,
  SupportTicketPriority,
  SupportTicketStatus,
} from '@/types/profile-support';

export const BINRO_BRAND_NAME = 'BinRo PG';
export const BINRO_SUPPORT_TEAM_NAME = 'BinRo PG';
export const BINRO_SUPPORT_PHONE_DISPLAY = '+91 95678 73283';
export const BINRO_SUPPORT_PHONE_E164 = '+919567873283';
export const BINRO_SUPPORT_TEL_URL = `tel:${BINRO_SUPPORT_PHONE_E164}`;
export const BINRO_SUPPORT_WHATSAPP_URL = 'https://wa.me/919567873283';
export const BINRO_SUPPORT_HOURS = 'Mon–Sat | 10:00 AM – 6:00 PM';
export const BINRO_SUPPORT_EMAIL = 'ahmedsameerbinan2@gmail.com';
export const BINRO_SUPPORT_MAILTO_URL = `mailto:${BINRO_SUPPORT_EMAIL}?subject=${encodeURIComponent('BinRo PG Support Request')}`;

export const GENDER_OPTIONS: readonly SelectOption<GenderOption>[] = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

export const PROFESSION_OPTIONS: readonly SelectOption<ProfessionOption>[] = [
  { value: 'pg_owner', label: 'PG Owner' },
  { value: 'hostel_operator', label: 'Hostel Operator' },
  { value: 'property_manager', label: 'Property Manager' },
  { value: 'real_estate_investor', label: 'Real Estate Investor' },
  { value: 'business_owner', label: 'Business Owner' },
  { value: 'other', label: 'Other' },
];

export const BUSINESS_TYPE_OPTIONS: readonly SelectOption<BusinessTypeOption>[] = [
  { value: 'mens_pg', label: "Men's PG", description: 'Paying guest accommodation for men' },
  { value: 'womens_pg', label: "Women's PG", description: 'Paying guest accommodation for women' },
  { value: 'coliving_pg', label: 'Co-living PG', description: 'Shared residences for all residents' },
  { value: 'student_hostel', label: 'Student Hostel', description: 'Focused on college and coaching residents' },
  {
    value: 'working_professionals_hostel',
    label: 'Working Professionals Hostel',
    description: 'Long-stay rooms for office professionals',
  },
  { value: 'service_apartment', label: 'Service Apartment', description: 'Furnished suites with monthly billing' },
  { value: 'other', label: 'Other', description: 'Custom residential accommodation setup' },
];

export const REMINDER_LEAD_DAYS_OPTIONS: readonly SelectOption<`${RentReminderLeadDays}`>[] = [
  { value: '1', label: '1 day before due date' },
  { value: '2', label: '2 days before due date' },
  { value: '3', label: '3 days before due date' },
  { value: '5', label: '5 days before due date' },
  { value: '7', label: '7 days before due date' },
];

export const CURRENCY_DISPLAY_OPTIONS: readonly SelectOption<DefaultCurrencyDisplay>[] = [
  { value: 'symbol', label: 'Symbol (₹)', description: 'Show amounts as ₹12,000' },
  { value: 'code', label: 'Code (INR)', description: 'Show amounts as INR 12,000' },
];

export function createDefaultAppPreferences(nowISO = new Date().toISOString()): AppPreferences {
  return {
    rentReminderAlerts: true,
    rentReminderLeadDays: 3,
    bookingStatusAlerts: true,
    dueOverdueAlerts: true,
    compactCardDensity: false,
    confirmBeforeDelete: true,
    showQuickActionsOnHome: true,
    currencyDisplay: 'symbol',
    updatedAt: nowISO,
  };
}

export const TICKET_CATEGORIES: readonly SelectOption<SupportTicketCategory>[] = [
  { value: 'account_login', label: 'Account & Sign In', description: 'Google sign-in, profile, or access issues' },
  { value: 'property_rooms', label: 'Properties & Rooms', description: 'Adding properties, floors, rooms, or beds' },
  { value: 'tenants_move_in', label: 'Tenants & Move-In', description: 'Tenant records, room transfers, or checkout' },
  { value: 'bookings', label: 'Bookings', description: 'Reservations, bed holds, or cancellations' },
  { value: 'payments_deposits', label: 'Payments & Deposits', description: 'Dues, collections, expenses, or refunds' },
  { value: 'app_bug', label: 'App Issue / Bug', description: 'Unexpected error, crash, or display problem' },
  { value: 'data_privacy', label: 'Account & Data Removal', description: 'Data privacy or account deletion requests' },
  { value: 'general_inquiry', label: 'General Inquiry', description: 'Feedback or general BinRo PG questions' },
];

export const TICKET_PRIORITIES: readonly SelectOption<SupportTicketPriority>[] = [
  { value: 'low', label: 'Low', description: 'Minor question or suggestion' },
  { value: 'medium', label: 'Medium', description: 'Normal workflow issue' },
  { value: 'high', label: 'High', description: 'Impacts daily operations' },
  { value: 'urgent', label: 'Urgent', description: 'Blocking critical access or records' },
];

export const TICKET_FILTER_TABS: readonly { value: SupportTicketFilterTab; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'in_review', label: 'In Review' },
  { value: 'resolved', label: 'Resolved' },
];

export const TICKET_STATUS_META: Record<
  SupportTicketStatus,
  { label: string; bg: string; text: string; border: string }
> = {
  submitted: {
    label: 'Submitted',
    bg: '#EAF2FF',
    text: '#2563EB',
    border: '#CFE0FC',
  },
  in_review: {
    label: 'In Review',
    bg: '#FEF3C7',
    text: '#B45309',
    border: '#F3D28B',
  },
  resolved: {
    label: 'Resolved',
    bg: '#E8F7F0',
    text: '#0F7A4D',
    border: '#B8E6CF',
  },
  closed: {
    label: 'Closed',
    bg: '#F1F5F9',
    text: '#475569',
    border: '#CBD5E1',
  },
};

export const TICKET_PRIORITY_META: Record<
  SupportTicketPriority,
  { label: string; bg: string; text: string; border: string }
> = {
  low: { label: 'Low', bg: '#F1F5F9', text: '#475569', border: '#CBD5E1' },
  medium: { label: 'Medium', bg: '#EAF2FF', text: '#2563EB', border: '#CFE0FC' },
  high: { label: 'High', bg: '#FEF3C7', text: '#B45309', border: '#F3D28B' },
  urgent: { label: 'Urgent', bg: '#FDECEC', text: '#C81E2C', border: '#F8B8BC' },
};

export const FAQ_CATEGORIES: readonly SelectOption<FaqCategory | 'all'>[] = [
  { value: 'all', label: 'All' },
  { value: 'getting_started', label: 'Getting Started' },
  { value: 'properties_rooms', label: 'Properties' },
  { value: 'tenants_bookings', label: 'Tenants & Bookings' },
  { value: 'finance_deposits', label: 'Finance & Deposits' },
  { value: 'account_profile', label: 'Profile & Account' },
  { value: 'support_data', label: 'Data & Support' },
];

export const BINRO_HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: 'topic-properties',
    category: 'properties_rooms',
    title: 'Managing Properties, Floors & Beds',
    description: 'Create properties, configure rooms and sharing capacity, and track vacant beds.',
    keywords: ['property', 'room', 'bed', 'floor', 'sharing', 'vacancy', 'amenity'],
  },
  {
    id: 'topic-tenants',
    category: 'tenants_bookings',
    title: 'Tenant Move-In, Transfers & Checkout',
    description: 'Add residents, transfer between rooms, review move-in history, and process move-outs.',
    keywords: ['tenant', 'resident', 'move-in', 'transfer', 'checkout', 'archived', 'moved out'],
  },
  {
    id: 'topic-bookings',
    category: 'tenants_bookings',
    title: 'Bookings & Bed Reservations',
    description: 'Reserve beds for incoming residents, cancel bookings safely, and convert to move-in.',
    keywords: ['booking', 'reserve', 'hold', 'cancel', 'bed reservation'],
  },
  {
    id: 'topic-finance',
    category: 'finance_deposits',
    title: 'Rent Dues, Collections & Deposits',
    description: 'Record payments, adjust dues against security deposits, and track post-checkout refunds.',
    keywords: ['rent', 'dues', 'payment', 'collection', 'deposit', 'refund', 'expense', 'ledger'],
  },
  {
    id: 'topic-account',
    category: 'account_profile',
    title: 'Profile, Workspace & Sign-In Security',
    description: 'Edit your personal profile, business details per property, preferences, and account access.',
    keywords: ['profile', 'business', 'email', 'phone', 'google', 'logout', 'preferences'],
  },
  {
    id: 'topic-support',
    category: 'support_data',
    title: 'Support Tickets & Data Removal',
    description: 'Raise support tickets with screenshots, reach support directly, or request data removal.',
    keywords: ['ticket', 'support', 'whatsapp', 'call', 'delete account', 'data removal', 'privacy'],
  },
];

export const BINRO_FAQS: readonly FaqItem[] = [
  {
    id: 'faq-add-property',
    category: 'properties_rooms',
    question: 'How do I add a new PG property in BinRo PG?',
    answer:
      'Open the Property tab or tap the Property Selector on the Home screen and choose Add New Property. Enter the property name, location details, floors, and amenities, then save to begin adding rooms and beds.',
    keywords: ['add property', 'new property', 'create property', 'pg', 'location'],
    relatedTopicId: 'topic-properties',
  },
  {
    id: 'faq-add-rooms',
    category: 'properties_rooms',
    question: 'How do rooms and bed sharing work?',
    answer:
      'Each property contains floors and rooms with a defined bed count (for example Single, Double, or Triple sharing). BinRo PG automatically marks beds as occupied when an active tenant or accepted booking holds them.',
    keywords: ['room', 'bed', 'sharing', 'vacant', 'occupied', 'floor', 'capacity'],
    relatedTopicId: 'topic-properties',
  },
  {
    id: 'faq-add-tenant',
    category: 'tenants_bookings',
    question: 'How do I add a tenant or move them into a room?',
    answer:
      'Go to the Tenants tab and tap Add Tenant. Choose the property, room, and available bed, fill in the tenant profile and monthly rent details, and save. Reserved beds from accepted bookings are automatically protected from double allocation.',
    keywords: ['add tenant', 'move in', 'new tenant', 'assign bed', 'rent'],
    relatedTopicId: 'topic-tenants',
  },
  {
    id: 'faq-booking-reservation',
    category: 'tenants_bookings',
    question: 'Does an accepted booking hold the selected bed?',
    answer:
      'Yes. When a booking is accepted and not yet moved in, its selected bed is reserved so neither another booking nor a direct tenant creation or room transfer can allocate the same bed. Cancelling the booking releases the hold while keeping the history.',
    keywords: ['booking', 'accept', 'reserve', 'hold', 'cancel', 'double booking', 'bed'],
    relatedTopicId: 'topic-bookings',
  },
  {
    id: 'faq-room-transfer',
    category: 'tenants_bookings',
    question: 'Can I transfer a tenant to a different room?',
    answer:
      'Yes. Open the tenant details page and select the room transfer option. BinRo PG lets you move the tenant to another vacant, unreserved bed while keeping their tenancy and financial records intact.',
    keywords: ['transfer', 'change room', 'shift room', 'move room', 'tenant'],
    relatedTopicId: 'topic-tenants',
  },
  {
    id: 'faq-moved-out',
    category: 'tenants_bookings',
    question: 'Where can I see checked-out or moved-out tenants?',
    answer:
      'Open the Tenants tab and tap the Moved Out Tenants banner. You can search, filter by date or property, inspect archived move-in history, and complete pending deposit adjustments or refunds.',
    keywords: ['moved out', 'checked out', 'archived', 'history', 'former tenant'],
    relatedTopicId: 'topic-tenants',
  },
  {
    id: 'faq-record-payment',
    category: 'finance_deposits',
    question: 'How do I record a rent payment or expense?',
    answer:
      'Open the Finance tab (or use Quick Actions on the Home screen) to add a payment or expense. Choose the property, category, amount, date, and optional receipt photo. Your dashboard totals update immediately.',
    keywords: ['payment', 'rent', 'collection', 'expense', 'finance', 'receipt'],
    relatedTopicId: 'topic-finance',
  },
  {
    id: 'faq-deposit-refund',
    category: 'finance_deposits',
    question: 'How do security deposit adjustments and refunds work after checkout?',
    answer:
      'BinRo PG lets you adjust security deposits against unpaid dues and record refunds for both active and moved-out/archived tenants directly from the Deposit Book and tenant records, keeping the financial ledger balanced.',
    keywords: ['deposit', 'security deposit', 'refund', 'adjust', 'dues', 'checkout', 'archived'],
    relatedTopicId: 'topic-finance',
  },
  {
    id: 'faq-pending-dues',
    category: 'finance_deposits',
    question: 'How are Pending Dues calculated on the Tenants and Finance pages?',
    answer:
      'Pending Dues are calculated directly from your real recorded rent/charge items minus recorded collections and deposit adjustments in the active owner workspace.',
    keywords: ['pending dues', 'balance', 'unpaid', 'calculate', 'finance', 'summary'],
    relatedTopicId: 'topic-finance',
  },
  {
    id: 'faq-edit-profile',
    category: 'account_profile',
    question: 'How do I update my profile photo, name, or location?',
    answer:
      'Open Profile from the Home header avatar, then tap Edit. You can change or remove your photo, update your full name, gender, profession, personal contact number, pincode, and state, and save your changes.',
    keywords: ['edit profile', 'photo', 'avatar', 'name', 'state', 'pincode', 'gender', 'profession'],
    relatedTopicId: 'topic-account',
  },
  {
    id: 'faq-business-profile',
    category: 'account_profile',
    question: 'How does Business Profile work for multiple properties?',
    answer:
      'Open Profile > Business Profile and use the property selector in the header to switch between properties. Each property stores its own Business Type, Business Name, and Owner Name locally in your owner workspace.',
    keywords: ['business profile', 'business type', 'business name', 'owner name', 'property'],
    relatedTopicId: 'topic-account',
  },
  {
    id: 'faq-google-email',
    category: 'account_profile',
    question: 'Why is my login email read-only in Edit Profile?',
    answer:
      'Your sign-in email comes from your verified Google account to keep authentication secure. Editing your BinRo PG profile updates your display details locally without affecting your Google sign-in credentials.',
    keywords: ['email', 'google', 'read only', 'login', 'change email', 'auth'],
    relatedTopicId: 'topic-account',
  },
  {
    id: 'faq-data-isolation',
    category: 'support_data',
    question: 'Are my PG records separated from other owners on the same device?',
    answer:
      'Yes. BinRo PG isolates properties, rooms, tenants, bookings, finance records, profile settings, and support tickets by authenticated owner ID so different accounts never mix data.',
    keywords: ['isolation', 'owner', 'privacy', 'separate account', 'workspace', 'multi account'],
    relatedTopicId: 'topic-support',
  },
  {
    id: 'faq-local-storage',
    category: 'support_data',
    question: 'Where are my profile settings and support tickets currently saved?',
    answer:
      'Your profile settings, business profiles, preferences, and support tickets are kept in your account workspace and stay available whenever you reopen BinRo PG.',
    keywords: ['local', 'storage', 'saved', 'sync', 'cloud', 'offline', 'restart', 'tickets'],
    relatedTopicId: 'topic-support',
  },
  {
    id: 'faq-raise-ticket',
    category: 'support_data',
    question: 'How do I raise a support ticket or attach a screenshot?',
    answer:
      'Go to Profile > General Settings > Help & Support (or tap Open Help from the Profile support card) and press Raise a Ticket. Add a subject, category, priority, description, and optional screenshots from your gallery or camera, then submit.',
    keywords: ['raise ticket', 'create ticket', 'support ticket', 'screenshot', 'attachment', 'proof'],
    relatedTopicId: 'topic-support',
  },
  {
    id: 'faq-contact-support',
    category: 'support_data',
    question: 'How can I get in touch for help?',
    answer:
      `You can call or message on WhatsApp at ${BINRO_SUPPORT_PHONE_DISPLAY} (${BINRO_SUPPORT_HOURS}), email ${BINRO_SUPPORT_EMAIL}, or raise a ticket inside Help & Support for detailed tracking.`,
    keywords: ['contact', 'call', 'whatsapp', 'phone', 'email', 'support number', 'hours', 'help'],
    relatedTopicId: 'topic-support',
  },
  {
    id: 'faq-account-removal',
    category: 'support_data',
    question: 'How do I request account and data removal?',
    answer:
      `Open Profile > Security & Activity > Account & Data Removal to review what data is deleted. You can submit a deletion request by creating a support ticket under "Account & Data Removal", emailing ${BINRO_SUPPORT_EMAIL}, or calling ${BINRO_SUPPORT_PHONE_DISPLAY}.`,
    keywords: ['delete account', 'remove data', 'account removal', 'privacy', 'gdpr'],
    relatedTopicId: 'topic-support',
  },
  {
    id: 'faq-getting-started',
    category: 'getting_started',
    question: 'What are the first steps to set up my PG in BinRo PG?',
    answer:
      'Start by updating your Business Profile for your property, then add your property floors and rooms on the Property tab. Once rooms and beds are ready, add active tenants or bookings and record rent dues in Finance.',
    keywords: ['start', 'setup', 'first steps', 'onboarding', 'new user', 'guide'],
    relatedTopicId: 'topic-properties',
  },
];

export const SUGGESTED_CHATBOT_QUESTIONS: readonly string[] = [
  'How do I add a new PG property?',
  'How do booking bed reservations work?',
  'How do deposit refunds work after checkout?',
  'How do I raise a support ticket?',
  'How do I request account deletion?',
];

export function getOptionLabel<T extends string>(
  options: readonly SelectOption<T>[],
  value: T | null | undefined,
  fallback = 'Not set'
): string {
  if (!value) return fallback;
  return options.find((opt) => opt.value === value)?.label ?? fallback;
}
