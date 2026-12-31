import {
  createEmptySupportTicketsSnapshot,
  generateTicketId,
  generateTicketNumber,
  sanitizeSupportTicketsSnapshot,
} from '@/lib/profile-settings-core';
import { normalizeOwnerScopeId } from '@/lib/workspace-isolation';
import type {
  PersistedSupportTicketsSnapshot,
  SupportAttachment,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketRecord,
} from '@/types/profile-support';

export type CreateSupportTicketInput = {
  subject: string;
  category: SupportTicketCategory;
  priority: SupportTicketPriority;
  description: string;
  attachments?: readonly SupportAttachment[];
};

export type AddSupportTicketReplyInput = {
  ticketId: string;
  body: string;
  attachments?: readonly SupportAttachment[];
};

export type SupportTicketStorageAdapter = {
  loadSnapshot: (ownerId: string) => PersistedSupportTicketsSnapshot | null;
  saveSnapshot: (ownerId: string, snapshot: PersistedSupportTicketsSnapshot) => boolean;
};

/**
 * Clean, platform-independent repository interface so a future Supabase support backend
 * can replace the local adapter without redesigning any Support UI screens.
 */
export interface SupportTicketRepository {
  listTickets(ownerId: string): SupportTicketRecord[];
  getTicketById(ownerId: string, ticketId: string): SupportTicketRecord | null;
  createTicket(ownerId: string, input: CreateSupportTicketInput): SupportTicketRecord | null;
  addOwnerReply(ownerId: string, input: AddSupportTicketReplyInput): SupportTicketRecord | null;
  setTicketClosedState(
    ownerId: string,
    ticketId: string,
    closed: boolean
  ): SupportTicketRecord | null;
}

export function createSupportTicketRepository(
  adapter: SupportTicketStorageAdapter
): SupportTicketRepository {
  function readClean(ownerId: string): {
    safeOwnerId: string;
    snapshot: PersistedSupportTicketsSnapshot;
  } | null {
    const safeOwnerId = normalizeOwnerScopeId(ownerId);
    if (!safeOwnerId) return null;
    const raw = adapter.loadSnapshot(safeOwnerId);
    const snapshot =
      (raw ? sanitizeSupportTicketsSnapshot(raw, safeOwnerId) : null) ??
      createEmptySupportTicketsSnapshot(safeOwnerId);
    return { safeOwnerId, snapshot };
  }

  return {
    listTickets(ownerId) {
      const ctx = readClean(ownerId);
      if (!ctx) return [];
      return [...ctx.snapshot.tickets].sort(
        (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)
      );
    },

    getTicketById(ownerId, ticketId) {
      const ctx = readClean(ownerId);
      if (!ctx) return null;
      return ctx.snapshot.tickets.find((ticket) => ticket.id === ticketId) ?? null;
    },

    createTicket(ownerId, input) {
      const ctx = readClean(ownerId);
      if (!ctx) return null;

      const subject = input.subject.trim();
      const description = input.description.trim();
      if (!subject || !description) return null;

      const now = new Date();
      const nowISO = now.toISOString();
      const ticketId = generateTicketId(now.getTime());
      const ticketNumber = generateTicketNumber(ctx.snapshot.tickets.length, now);
      const attachments = input.attachments ? [...input.attachments] : [];

      const record: SupportTicketRecord = {
        id: ticketId,
        ticketNumber,
        ownerId: ctx.safeOwnerId,
        subject,
        category: input.category,
        priority: input.priority,
        description,
        // Local mode always starts as 'submitted' — never fabricates agent review/replies.
        status: 'submitted',
        attachments,
        messages: [
          {
            id: `msg_${now.getTime().toString(36)}_init`,
            senderRole: 'owner',
            body: description,
            attachments,
            createdAt: nowISO,
          },
        ],
        history: [
          {
            id: `hist_${now.getTime().toString(36)}_created`,
            type: 'created',
            summary: `Ticket ${ticketNumber} submitted locally`,
            createdAt: nowISO,
          },
        ],
        createdAt: nowISO,
        updatedAt: nowISO,
      };

      const nextSnapshot: PersistedSupportTicketsSnapshot = {
        ...ctx.snapshot,
        updatedAt: nowISO,
        tickets: [record, ...ctx.snapshot.tickets],
      };

      return adapter.saveSnapshot(ctx.safeOwnerId, nextSnapshot) ? record : null;
    },

    addOwnerReply(ownerId, input) {
      const ctx = readClean(ownerId);
      if (!ctx) return null;

      const body = input.body.trim();
      const attachments = input.attachments ? [...input.attachments] : [];
      if (!body && attachments.length === 0) return null;

      const idx = ctx.snapshot.tickets.findIndex((t) => t.id === input.ticketId);
      if (idx < 0) return null;

      const target = ctx.snapshot.tickets[idx];
      const nowMs = Date.now();
      const nowISO = new Date(nowMs).toISOString();
      const rand = Math.random().toString(36).slice(2, 6);

      const updatedTicket: SupportTicketRecord = {
        ...target,
        // Re-open closed ticket when owner adds a follow-up message.
        status: target.status === 'closed' ? 'submitted' : target.status,
        messages: [
          ...target.messages,
          {
            id: `msg_${nowMs.toString(36)}_${rand}`,
            senderRole: 'owner',
            body,
            attachments,
            createdAt: nowISO,
          },
        ],
        history: [
          ...target.history,
          {
            id: `hist_${nowMs.toString(36)}_${rand}`,
            type: 'reply_added',
            summary:
              target.status === 'closed'
                ? 'Follow-up added and ticket reopened'
                : 'Follow-up message added by you',
            createdAt: nowISO,
          },
        ],
        updatedAt: nowISO,
      };

      const nextTickets = [...ctx.snapshot.tickets];
      nextTickets[idx] = updatedTicket;
      nextTickets.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

      const nextSnapshot: PersistedSupportTicketsSnapshot = {
        ...ctx.snapshot,
        updatedAt: nowISO,
        tickets: nextTickets,
      };

      return adapter.saveSnapshot(ctx.safeOwnerId, nextSnapshot) ? updatedTicket : null;
    },

    setTicketClosedState(ownerId, ticketId, closed) {
      const ctx = readClean(ownerId);
      if (!ctx) return null;

      const idx = ctx.snapshot.tickets.findIndex((t) => t.id === ticketId);
      if (idx < 0) return null;

      const target = ctx.snapshot.tickets[idx];
      const nextStatus = closed ? 'closed' : 'submitted';
      if (target.status === nextStatus) return target;

      const nowMs = Date.now();
      const nowISO = new Date(nowMs).toISOString();
      const updatedTicket: SupportTicketRecord = {
        ...target,
        status: nextStatus,
        history: [
          ...target.history,
          {
            id: `hist_${nowMs.toString(36)}_status`,
            type: 'status_changed',
            summary: closed ? 'Ticket closed by you' : 'Ticket reopened by you',
            createdAt: nowISO,
          },
        ],
        updatedAt: nowISO,
      };

      const nextTickets = [...ctx.snapshot.tickets];
      nextTickets[idx] = updatedTicket;
      nextTickets.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

      const nextSnapshot: PersistedSupportTicketsSnapshot = {
        ...ctx.snapshot,
        updatedAt: nowISO,
        tickets: nextTickets,
      };

      return adapter.saveSnapshot(ctx.safeOwnerId, nextSnapshot) ? updatedTicket : null;
    },
  };
}
