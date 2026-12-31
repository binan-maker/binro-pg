import assert from 'node:assert/strict';
import test from 'node:test';

import {
  DEFAULT_BUSINESS_SCOPE_KEY,
  createEmptyProfileSettingsSnapshot,
  createEmptySupportTicketsSnapshot,
  filterTicketsByTab,
  generateOwnerDisplayId,
  sanitizeProfileSettingsSnapshot,
  sanitizeSupportTicketsSnapshot,
  validateBusinessProfileInput,
  validateEditProfileInput,
  validateSupportTicketInput,
} from '../src/lib/profile-settings-core.ts';
import { createSupportTicketRepository } from '../src/lib/support-ticket-core.ts';
import { generateLocalSupportReply } from '../src/lib/support-chatbot.ts';
import { searchFaqs, searchSupportContent } from '../src/lib/support-search.ts';
import type { PersistedSupportTicketsSnapshot } from '../src/types/profile-support.ts';

function createMemoryTicketAdapter() {
  const store = new Map<string, PersistedSupportTicketsSnapshot>();
  return {
    loadSnapshot(ownerId: string) {
      return store.get(ownerId) ?? null;
    },
    saveSnapshot(ownerId: string, snapshot: PersistedSupportTicketsSnapshot) {
      store.set(ownerId, JSON.parse(JSON.stringify(snapshot)) as PersistedSupportTicketsSnapshot);
      return true;
    },
  };
}

test('generateOwnerDisplayId derives safe short ID from real owner ID', () => {
  assert.equal(generateOwnerDisplayId('a1b2c3d4-e5f6-7890'), 'BR-A1B2C3');
  assert.equal(generateOwnerDisplayId(''), null);
  assert.equal(generateOwnerDisplayId('user@email.com'), null);
  assert.equal(generateOwnerDisplayId(null), null);
});

test('profile settings snapshot rejects mismatched owner IDs', () => {
  const snap = createEmptyProfileSettingsSnapshot('owner_alpha');
  snap.businessProfilesByProperty[DEFAULT_BUSINESS_SCOPE_KEY] = {
    ownerId: 'owner_alpha',
    propertyId: DEFAULT_BUSINESS_SCOPE_KEY,
    businessType: 'mens_pg',
    businessName: 'Alpha Residency',
    ownerName: 'Owner Alpha',
    updatedAt: snap.updatedAt,
  };

  assert.equal(sanitizeProfileSettingsSnapshot(snap, 'owner_beta'), null);
  const valid = sanitizeProfileSettingsSnapshot(snap, 'owner_alpha');
  assert.ok(valid);
  assert.equal(
    valid.businessProfilesByProperty[DEFAULT_BUSINESS_SCOPE_KEY]?.businessName,
    'Alpha Residency'
  );
});

test('support ticket snapshot rejects mismatched owner and strips non-owner messages', () => {
  const snap = createEmptySupportTicketsSnapshot('owner_1');
  const injected = {
    ...snap,
    tickets: [
      {
        id: 'tkt_1',
        ticketNumber: 'BR-2612-001',
        ownerId: 'owner_1',
        subject: 'Cannot edit room',
        category: 'property_rooms',
        priority: 'high',
        description: 'Room edit form does not open',
        status: 'submitted',
        attachments: [],
        messages: [
          {
            id: 'msg_1',
            senderRole: 'owner',
            body: 'Initial report',
            attachments: [],
            createdAt: snap.updatedAt,
          },
          {
            id: 'msg_fake_agent',
            senderRole: 'agent',
            body: 'Fake agent reply',
            attachments: [],
            createdAt: snap.updatedAt,
          },
        ],
        history: [],
        createdAt: snap.updatedAt,
        updatedAt: snap.updatedAt,
      },
      {
        id: 'tkt_other',
        ticketNumber: 'BR-2612-002',
        ownerId: 'owner_2',
        subject: 'Leaked ticket',
        category: 'bookings',
        priority: 'low',
        description: 'Should be stripped',
        status: 'submitted',
        attachments: [],
        messages: [],
        history: [],
        createdAt: snap.updatedAt,
        updatedAt: snap.updatedAt,
      },
    ],
  };

  assert.equal(sanitizeSupportTicketsSnapshot(injected, 'owner_2'), null);
  const clean = sanitizeSupportTicketsSnapshot(injected, 'owner_1');
  assert.ok(clean);
  assert.equal(clean.tickets.length, 1);
  assert.equal(clean.tickets[0].messages.length, 1);
  assert.equal(clean.tickets[0].messages[0].senderRole, 'owner');
});

test('support ticket repository enforces CRUD lifecycle, attachments, and owner isolation', () => {
  const repo = createSupportTicketRepository(createMemoryTicketAdapter());

  const created = repo.createTicket('owner_one', {
    subject: 'Deposit refund mismatch',
    category: 'payments_deposits',
    priority: 'urgent',
    description: 'Security deposit refund shows incorrect remaining balance.',
    attachments: [
      {
        id: 'att_1',
        name: 'receipt.png',
        uri: 'support-attachments/owner_one/att_1.png',
        mimeType: 'image/png',
        sizeBytes: 24576,
        width: 800,
        height: 600,
        addedAt: '2026-12-31T00:00:00.000Z',
      },
    ],
  });

  assert.ok(created);
  assert.equal(created.status, 'submitted');
  assert.equal(created.messages.length, 1);
  assert.equal(created.messages[0].senderRole, 'owner');
  assert.equal(created.attachments.length, 1);

  // Isolated from another owner.
  assert.equal(repo.listTickets('owner_two').length, 0);
  assert.equal(repo.getTicketById('owner_two', created.id), null);

  // Close & reopen lifecycle.
  const closed = repo.setTicketClosedState('owner_one', created.id, true);
  assert.equal(closed?.status, 'closed');
  assert.equal(filterTicketsByTab(repo.listTickets('owner_one'), 'resolved').length, 1);
  assert.equal(filterTicketsByTab(repo.listTickets('owner_one'), 'in_review').length, 0);

  // Adding a reply reopens a closed ticket.
  const replied = repo.addOwnerReply('owner_one', {
    ticketId: created.id,
    body: 'Attaching follow-up details.',
  });
  assert.ok(replied);
  assert.equal(replied.status, 'submitted');
  assert.equal(replied.messages.length, 2);
  assert.equal(filterTicketsByTab(repo.listTickets('owner_one'), 'in_review').length, 1);
});

test('form validations reject invalid inputs cleanly', () => {
  assert.equal(
    validateEditProfileInput({ fullName: '', contactPhone: '123', pincode: '12' }).valid,
    false
  );
  assert.equal(
    validateEditProfileInput({ fullName: 'Ravi Kumar', contactPhone: '9876543210', pincode: '560001' })
      .valid,
    true
  );

  assert.equal(
    validateBusinessProfileInput({ businessType: null, businessName: '', ownerName: '' }).valid,
    false
  );
  assert.equal(
    validateBusinessProfileInput({
      businessType: 'coliving_pg',
      businessName: 'Sunrise Living',
      ownerName: 'Ravi Kumar',
    }).valid,
    true
  );

  assert.equal(
    validateSupportTicketInput({ subject: 'Hi', description: 'Short' }).valid,
    false
  );
  assert.equal(
    validateSupportTicketInput({
      subject: 'Cannot cancel booking',
      description: 'When I tap cancel on booking B-104 it stays pending.',
    }).valid,
    true
  );
});

test('live search matches FAQs, help topics, and local ticket subjects', () => {
  const repo = createSupportTicketRepository(createMemoryTicketAdapter());
  const ticket = repo.createTicket('owner_search', {
    subject: 'Refund delay on room 204',
    category: 'payments_deposits',
    priority: 'medium',
    description: 'Tenant moved out yesterday and needs refund adjustment help.',
  });
  assert.ok(ticket);

  const combined = searchSupportContent({
    query: 'refund',
    tickets: repo.listTickets('owner_search'),
  });
  assert.ok(combined.faqs.length >= 1);
  assert.ok(combined.topics.length >= 1);
  assert.equal(combined.tickets.length, 1);
  assert.equal(combined.tickets[0].id, ticket.id);

  assert.equal(searchFaqs('xyznonexistenttoken999').length, 0);
});

test('local FAQ chatbot returns matches, contact guidance, and honest fallback', () => {
  const bookingReply = generateLocalSupportReply('Does an accepted booking reserve a bed?');
  assert.equal(bookingReply.usedFallback, false);
  assert.ok(bookingReply.matchedFaqIds.includes('faq-booking-reservation'));

  const contactReply = generateLocalSupportReply('Can I call or WhatsApp support?');
  assert.equal(contactReply.usedFallback, false);
  assert.ok(contactReply.text.includes('+91 95678 73283'));

  const unknownReply = generateLocalSupportReply('quantum teleportation invoice flux');
  assert.equal(unknownReply.usedFallback, true);
  assert.ok(unknownReply.text.includes('+91 95678 73283'));
});
