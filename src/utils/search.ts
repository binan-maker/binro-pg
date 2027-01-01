import { formatPropertySubtitle } from '@/lib/property-form';
import {
  ALL_PROPERTIES_ID,
  type HomeDataset,
  type SearchResultItem,
  type StaffPermissionKey,
} from '@/types/home';
import { filterByProperty } from '@/utils/finance';

export type HomeSearchActionId =
  | 'add-tenant'
  | 'record-payment'
  | 'add-due'
  | 'add-expense'
  | 'view-dues'
  | 'view-collections'
  | 'view-expenses'
  | 'view-tenants'
  | 'add-room'
  | 'property-details'
  | 'new-booking'
  | 'move-in-history'
  | 'manage-staff'
  | 'invite-staff'
  | 'notifications'
  | 'settings'
  | 'edit-profile'
  | 'business-profile'
  | 'help-support';

export type HomeSearchActionItem = {
  id: HomeSearchActionId;
  title: string;
  description: string;
  keywords: readonly string[];
  permission?: StaffPermissionKey;
  tone?: 'default' | 'due';
};

/**
 * Strictly limited to real, implemented BinRo screens and actions.
 * Placeholder / "Coming Soon" routes (e.g. agreements, agreement-management,
 * due-payment-settings, rules-and-templates) are intentionally excluded.
 */
export const HOME_SEARCH_ACTIONS: readonly HomeSearchActionItem[] = [
  {
    id: 'add-tenant',
    title: 'Add Tenant',
    description: 'Add a new tenant to this property',
    keywords: ['tenant', 'new tenant', 'move in', 'onboard', 'register', 'person', 'resident'],
    permission: 'addTenants',
  },
  {
    id: 'record-payment',
    title: 'Record Payment',
    description: 'Record rent or other payment',
    keywords: ['payment', 'pay', 'rent', 'collect', 'receipt', 'cash', 'upi', 'online'],
    permission: 'recordPayments',
  },
  {
    id: 'add-due',
    title: 'Add Due',
    description: 'Create a rent, electricity, or other due',
    keywords: ['due', 'dues', 'bill', 'charge', 'electricity', 'water', 'maintenance', 'fine', 'rent'],
    permission: 'addDues',
    tone: 'due',
  },
  {
    id: 'add-expense',
    title: 'Add Expense',
    description: 'Log a new property expense',
    keywords: ['expense', 'cost', 'spend', 'spending', 'bill', 'maintenance', 'utility', 'vendor'],
    permission: 'addExpenses',
  },
  {
    id: 'view-dues',
    title: 'View Dues',
    description: 'View pending tenant dues',
    keywords: ['due', 'dues', 'pending', 'unpaid', 'balance', 'overdue', 'finance'],
    permission: 'viewFinance',
    tone: 'due',
  },
  {
    id: 'view-collections',
    title: 'Collections',
    description: 'View payment collections',
    keywords: ['collection', 'collections', 'collected', 'received', 'payments', 'income', 'finance'],
    permission: 'viewFinance',
  },
  {
    id: 'view-expenses',
    title: 'View Expenses',
    description: 'View all property expenses',
    keywords: ['expense', 'expenses', 'spending', 'costs', 'finance', 'ledger'],
    permission: 'viewFinance',
  },
  {
    id: 'view-tenants',
    title: 'Tenants',
    description: 'View and manage tenants',
    keywords: ['tenants', 'residents', 'active', 'notice', 'moved out', 'people', 'list'],
    permission: 'viewTenants',
  },
  {
    id: 'add-room',
    title: 'Add Room',
    description: 'Add a new room to your property',
    keywords: ['room', 'new room', 'beds', 'floor', 'ac', 'property'],
    permission: 'manageRooms',
  },
  {
    id: 'property-details',
    title: 'Property Details',
    description: 'View properties and rooms',
    keywords: ['property', 'properties', 'rooms', 'beds', 'building', 'pg', 'hostel', 'flat', 'house'],
    permission: 'viewProperties',
  },
  {
    id: 'new-booking',
    title: 'New Booking',
    description: 'Create an upcoming room booking',
    keywords: ['booking', 'book', 'reserve', 'reservation', 'upcoming', 'bed', 'room'],
    permission: 'addTenants',
  },
  {
    id: 'move-in-history',
    title: 'Move-In History',
    description: 'View bookings and move-in records',
    keywords: ['booking', 'bookings', 'history', 'move in', 'move-in', 'past', 'records'],
    permission: 'viewTenants',
  },
  {
    id: 'manage-staff',
    title: 'Manage Staff',
    description: 'View and manage staff members',
    keywords: ['staff', 'team', 'employees', 'manager', 'warden', 'caretaker', 'roles'],
    permission: 'viewStaff',
  },
  {
    id: 'invite-staff',
    title: 'Invite Staff',
    description: 'Invite a staff member by email',
    keywords: ['staff', 'invite', 'add staff', 'email', 'team', 'permission', 'role'],
    permission: 'inviteStaff',
  },
  {
    id: 'notifications',
    title: 'Notifications',
    description: 'View alerts and app updates',
    keywords: ['notification', 'notifications', 'alerts', 'updates', 'bell', 'messages'],
  },
  {
    id: 'settings',
    title: 'Settings',
    description: 'Manage account and app settings',
    keywords: ['settings', 'account', 'preferences', 'security', 'logout', 'sign out', 'app'],
    permission: 'viewSettings',
  },
  {
    id: 'edit-profile',
    title: 'Edit Profile',
    description: 'Update your personal profile',
    keywords: ['profile', 'name', 'photo', 'avatar', 'account', 'settings'],
    permission: 'viewSettings',
  },
  {
    id: 'business-profile',
    title: 'Business Profile',
    description: 'Update your business information',
    keywords: ['business', 'company', 'pg name', 'brand', 'address', 'settings'],
    permission: 'viewSettings',
  },
  {
    id: 'help-support',
    title: 'Help & Support',
    description: 'Browse FAQs or contact support',
    keywords: ['help', 'support', 'faq', 'faqs', 'ticket', 'contact', 'issue'],
  },
];

function tokenizeQuery(query: string): string[] {
  return query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
}

function matchesAllTokens(haystack: string, tokens: readonly string[]): boolean {
  for (const token of tokens) {
    if (!haystack.includes(token)) {
      return false;
    }
  }
  return true;
}

function getTitleRank(title: string, normalizedQuery: string): number {
  const lower = title.toLowerCase();
  if (lower.startsWith(normalizedQuery)) return 0;
  if (lower.includes(normalizedQuery)) return 1;
  return 2;
}

export function searchHomeActions(
  query: string,
  hasPermission?: (key: StaffPermissionKey) => boolean
): HomeSearchActionItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }
  const tokens = tokenizeQuery(normalized);

  const matched: { item: HomeSearchActionItem; rank: number; index: number }[] = [];

  for (let i = 0; i < HOME_SEARCH_ACTIONS.length; i += 1) {
    const item = HOME_SEARCH_ACTIONS[i];
    if (item.permission && hasPermission && !hasPermission(item.permission)) {
      continue;
    }
    const haystack = `${item.title} ${item.description} ${item.keywords.join(' ')}`.toLowerCase();
    if (!matchesAllTokens(haystack, tokens)) {
      continue;
    }
    matched.push({
      item,
      rank: getTitleRank(item.title, normalized),
      index: i,
    });
  }

  matched.sort((a, b) => a.rank - b.rank || a.index - b.index);
  return matched.map((entry) => entry.item);
}

export function searchHomeRecords(
  query: string,
  selectedPropertyId: string,
  dataset: HomeDataset
): SearchResultItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) {
    return [];
  }
  const tokens = tokenizeQuery(normalized);

  const propertyNames = new Map(dataset.properties.map((p) => [p.id, p.name]));
  const results: SearchResultItem[] = [];

  const scopedProperties =
    selectedPropertyId === ALL_PROPERTIES_ID
      ? dataset.properties
      : dataset.properties.filter((p) => p.id === selectedPropertyId);

  const tenantMatches: { item: SearchResultItem; rank: number }[] = [];
  for (const tenant of filterByProperty(dataset.tenants, selectedPropertyId)) {
    const propertyName = propertyNames.get(tenant.propertyId) ?? 'Property';
    const phone = (tenant.phoneNumber ?? tenant.phone ?? '').trim();
    const haystack =
      `${tenant.name} room ${tenant.roomNumber} ${tenant.bedLabel} ${phone} ${propertyName}`.toLowerCase();
    if (matchesAllTokens(haystack, tokens)) {
      const subtitleParts = [`Room ${tenant.roomNumber}`];
      if (phone) {
        subtitleParts.push(phone);
      } else if (tenant.bedLabel) {
        subtitleParts.push(tenant.bedLabel);
      }
      if (selectedPropertyId === ALL_PROPERTIES_ID) {
        subtitleParts.push(propertyName);
      }
      tenantMatches.push({
        item: {
          id: tenant.id,
          kind: 'tenant',
          title: tenant.name,
          subtitle: subtitleParts.join(' · '),
          propertyId: tenant.propertyId,
          avatarUri: tenant.avatarUri,
        },
        rank: getTitleRank(tenant.name, normalized),
      });
    }
  }
  tenantMatches.sort((a, b) => a.rank - b.rank || a.item.title.localeCompare(b.item.title));
  for (const match of tenantMatches) {
    results.push(match.item);
  }

  for (const room of filterByProperty(dataset.rooms, selectedPropertyId)) {
    const propertyName = propertyNames.get(room.propertyId) ?? 'Property';
    const haystack = `room ${room.roomNumber} ${room.floor} ${propertyName}`.toLowerCase();
    if (matchesAllTokens(haystack, tokens)) {
      results.push({
        id: room.id,
        kind: 'room',
        title: `Room ${room.roomNumber}`,
        subtitle: `${room.floor} · ${room.occupiedBeds}/${room.totalBeds} beds occupied · ${propertyName}`,
        propertyId: room.propertyId,
      });
    }
  }

  for (const property of scopedProperties) {
    const haystack = [
      property.name,
      property.type ?? '',
      property.ownerName ?? '',
      property.ownerPhone ?? '',
      property.country ?? '',
      property.state ?? '',
      property.city ?? '',
      property.area ?? '',
      property.pincode ?? '',
      property.fullAddress ?? '',
    ]
      .join(' ')
      .toLowerCase();
    if (matchesAllTokens(haystack, tokens)) {
      results.push({
        id: property.id,
        kind: 'property',
        title: property.name,
        subtitle: formatPropertySubtitle(property),
        propertyId: property.id,
      });
    }
  }

  return results;
}
