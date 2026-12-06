import { PlannedCapabilityItem } from '@/types/common';

export const ROOMS_PLANNED_CAPABILITIES: PlannedCapabilityItem[] = [
  {
    id: 'buildings-floors',
    title: 'Buildings & Floors',
    description: 'Organise multi-building or multi-floor PG properties in one clear hierarchy.',
  },
  {
    id: 'rooms-beds',
    title: 'Rooms & Bed Inventory',
    description: 'Define room numbers, sharing capacity, and individual beds.',
  },
  {
    id: 'occupancy-status',
    title: 'Availability Tracking',
    description: 'Quickly see vacant, occupied, and reserved beds during walk-in enquiries.',
  },
];

export const TENANTS_PLANNED_CAPABILITIES: PlannedCapabilityItem[] = [
  {
    id: 'tenant-directory',
    title: 'Tenant Profiles & Contact Info',
    description: 'Maintain resident names, phone numbers, emergency contacts, and check-in dates.',
  },
  {
    id: 'bed-allocation',
    title: 'Room & Bed Allocation',
    description: 'Assign tenants to specific beds and record room transfers cleanly.',
  },
  {
    id: 'agreement-type',
    title: 'Monthly or Daily Rent Terms',
    description: 'Configure monthly or daily rent plans and security deposit records per tenant.',
  },
  {
    id: 'vacating-flow',
    title: 'Move-out & Vacating Records',
    description: 'Close active stays, free beds, and keep historical stay records intact.',
  },
];

export const PAYMENTS_PLANNED_CAPABILITIES: PlannedCapabilityItem[] = [
  {
    id: 'rent-ledger',
    title: 'Monthly & Daily Rent Dues',
    description: 'Track scheduled rent cycles alongside advance payments and outstanding dues.',
  },
  {
    id: 'partial-payments',
    title: 'Full & Partial Collections',
    description: 'Record multiple partial payments against a single rent period without confusion.',
  },
  {
    id: 'deposits',
    title: 'Security Deposit Tracking',
    description: 'Keep security deposits separate from monthly rent receipts.',
  },
  {
    id: 'correction-audit',
    title: 'Correction & Audit History',
    description: 'Track owner reversals, replacement entries, and period recalculations while preserving immutable financial records.',
  },
];

export const REPORTS_PLANNED_CAPABILITIES: PlannedCapabilityItem[] = [
  {
    id: 'monthly-register',
    title: 'Monthly Collection Register',
    description: 'Replace manual paper registers with clear date-wise and tenant-wise summaries.',
  },
  {
    id: 'dues-summary',
    title: 'Pending Rent & Occupancy Summary',
    description: 'Monitor vacant beds and overdue rent balances across buildings.',
  },
  {
    id: 'audit-log',
    title: 'Financial Audit & Activity Log',
    description: 'Inspect payment edits, reversals, and owner approvals in chronological order.',
    ownerOnly: true,
  },
];

export const STAFF_PLANNED_CAPABILITIES: PlannedCapabilityItem[] = [
  {
    id: 'warden-invites',
    title: 'Warden Invitations',
    description: 'Invite trusted wardens by phone number to help manage daily operations.',
    ownerOnly: true,
  },
  {
    id: 'property-permissions',
    title: 'Property-Specific Access',
    description: 'Assign wardens to specific properties with clearly scoped operational permissions.',
    ownerOnly: true,
  },
  {
    id: 'financial-visibility',
    title: 'Financial Visibility Separation',
    description: 'Keep rent agreement updates, payments, and deposit adjustments owner-only while giving wardens read-only visibility.',
    ownerOnly: true,
  },
];
