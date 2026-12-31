import {
  loadOwnerSupportTicketsSnapshot,
  saveOwnerSupportTicketsSnapshot,
} from '@/lib/profile-settings-storage';
import {
  createSupportTicketRepository,
  type AddSupportTicketReplyInput,
  type CreateSupportTicketInput,
  type SupportTicketRepository,
  type SupportTicketStorageAdapter,
} from '@/lib/support-ticket-core';

export {
  createSupportTicketRepository,
  type AddSupportTicketReplyInput,
  type CreateSupportTicketInput,
  type SupportTicketRepository,
  type SupportTicketStorageAdapter,
};

const defaultLocalAdapter: SupportTicketStorageAdapter = {
  loadSnapshot: loadOwnerSupportTicketsSnapshot,
  saveSnapshot: saveOwnerSupportTicketsSnapshot,
};

export const localSupportTicketRepository = createSupportTicketRepository(defaultLocalAdapter);
