export type GenderOption =
  | 'male'
  | 'female'
  | 'non_binary'
  | 'prefer_not_to_say';

export type ProfessionOption =
  | 'pg_owner'
  | 'hostel_operator'
  | 'property_manager'
  | 'real_estate_investor'
  | 'business_owner'
  | 'other';

export type BusinessTypeOption =
  | 'mens_pg'
  | 'womens_pg'
  | 'coliving_pg'
  | 'student_hostel'
  | 'working_professionals_hostel'
  | 'service_apartment'
  | 'other';

export type SelectOption<T extends string = string> = {
  value: T;
  label: string;
  description?: string;
};

export type LocalProfileOverrides = {
  ownerId: string;
  avatarRef: string | null;
  fullName: string;
  gender: GenderOption | null;
  profession: ProfessionOption | null;
  contactPhone: string;
  pincode: string;
  stateCode: string | null;
  stateName: string | null;
  updatedAt: string;
};

export type BusinessProfileRecord = {
  ownerId: string;
  propertyId: string;
  businessType: BusinessTypeOption | null;
  businessName: string;
  ownerName: string;
  updatedAt: string;
};

export type RentReminderLeadDays = 1 | 2 | 3 | 5 | 7;
export type DefaultCurrencyDisplay = 'symbol' | 'code';

export type AppPreferences = {
  rentReminderAlerts: boolean;
  rentReminderLeadDays: RentReminderLeadDays;
  bookingStatusAlerts: boolean;
  dueOverdueAlerts: boolean;
  compactCardDensity: boolean;
  confirmBeforeDelete: boolean;
  showQuickActionsOnHome: boolean;
  currencyDisplay: DefaultCurrencyDisplay;
  updatedAt: string;
};

export type PersistedProfileSettingsSnapshot = {
  version: number;
  ownerId: string;
  updatedAt: string;
  profileOverrides: LocalProfileOverrides | null;
  businessProfilesByProperty: Record<string, BusinessProfileRecord>;
  preferences: AppPreferences;
};

export type SupportTicketCategory =
  | 'account_login'
  | 'property_rooms'
  | 'tenants_move_in'
  | 'bookings'
  | 'payments_deposits'
  | 'app_bug'
  | 'data_privacy'
  | 'general_inquiry';

export type SupportTicketPriority = 'low' | 'medium' | 'high' | 'urgent';

export type SupportTicketStatus = 'submitted' | 'in_review' | 'resolved' | 'closed';

export type SupportTicketFilterTab = 'overview' | 'in_review' | 'resolved';

export type SupportAttachment = {
  id: string;
  name: string;
  uri: string;
  mimeType: string;
  sizeBytes: number | null;
  width: number | null;
  height: number | null;
  addedAt: string;
};

export type SupportTicketMessage = {
  id: string;
  senderRole: 'owner';
  body: string;
  attachments: SupportAttachment[];
  createdAt: string;
};

export type SupportTicketHistoryEvent = {
  id: string;
  type: 'created' | 'reply_added' | 'status_changed';
  summary: string;
  createdAt: string;
};

export type SupportTicketRecord = {
  id: string;
  ticketNumber: string;
  ownerId: string;
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  description: string;
  status: SupportTicketStatus;
  attachments: SupportAttachment[];
  messages: SupportTicketMessage[];
  history: SupportTicketHistoryEvent[];
  createdAt: string;
  updatedAt: string;
};

export type PersistedSupportTicketsSnapshot = {
  version: number;
  ownerId: string;
  updatedAt: string;
  tickets: SupportTicketRecord[];
};

export type FaqCategory =
  | 'getting_started'
  | 'properties_rooms'
  | 'tenants_bookings'
  | 'finance_deposits'
  | 'account_profile'
  | 'support_data';

export type FaqItem = {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  keywords: readonly string[];
  relatedTopicId?: string;
};

export type HelpTopic = {
  id: string;
  category: FaqCategory;
  title: string;
  description: string;
  keywords: readonly string[];
};

export type SupportSearchResults = {
  faqs: readonly FaqItem[];
  topics: readonly HelpTopic[];
  tickets: readonly SupportTicketRecord[];
  totalCount: number;
};

export type ChatbotReply = {
  text: string;
  matchedFaqIds: string[];
  relatedTopicIds: string[];
  usedFallback: boolean;
  suggestedFollowUps: string[];
};

export type SupportChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
  matchedFaqs?: readonly FaqItem[];
  relatedTopics?: readonly HelpTopic[];
  showCreateTicketCta?: boolean;
  suggestedFollowUps?: readonly string[];
};
