import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  Bell,
  CalendarClock,
  CircleAlert,
  LogOut,
  Wallet,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import { readOwnerJsonFile, writeOwnerJsonFile } from '@/lib/profile-settings-storage';
import { formatInrAmount } from '@/lib/room-form';
import { normalizeOwnerScopeId } from '@/lib/workspace-isolation';
import { formatShortDate, getTodayDateString } from '@/utils/finance';

type NotificationCategory = 'pending_booking' | 'upcoming_move_in' | 'pending_due' | 'notice';

type NotificationDateInfo = {
  groupKey: string;
  groupLabel: string;
  timeLabel: string;
  sortTimestamp: number;
};

type WorkspaceNotificationItem = {
  id: string;
  category: NotificationCategory;
  title: string;
  description: string;
  groupKey: string;
  groupLabel: string;
  timeLabel: string;
  sortTimestamp: number;
  route:
    | { pathname: '/bookings/[bookingId]'; params: { bookingId: string } }
    | { pathname: '/tenants/[tenantId]'; params: { tenantId: string } }
    | { pathname: '/(tabs)/finance' };
};

type NotificationSection = {
  key: string;
  label: string;
  sortKey: number;
  items: WorkspaceNotificationItem[];
};

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function getReadStateFileName(ownerId: string): string {
  return `binro-notifications-read-${ownerId}.json`;
}

function loadReadNotificationIds(ownerId: string | null | undefined): string[] {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId) return [];
  const raw = readOwnerJsonFile(getReadStateFileName(safeOwnerId));
  if (!raw || typeof raw !== 'object') return [];
  const record = raw as { ownerId?: unknown; readIds?: unknown };
  if (record.ownerId !== safeOwnerId || !Array.isArray(record.readIds)) return [];
  return record.readIds.filter((item): item is string => typeof item === 'string');
}

function saveReadNotificationIds(ownerId: string | null | undefined, readIds: readonly string[]) {
  const safeOwnerId = normalizeOwnerScopeId(ownerId);
  if (!safeOwnerId) return;
  const deduped = Array.from(new Set(readIds)).slice(-500);
  writeOwnerJsonFile(getReadStateFileName(safeOwnerId), {
    ownerId: safeOwnerId,
    readIds: deduped,
    updatedAt: new Date().toISOString(),
  });
}

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getOffsetDateKey(baseDateKey: string, offsetDays: number): string {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  date.setDate(date.getDate() + offsetDays);
  return toLocalDateKey(date);
}

function formatGroupDateLabel(dateKey: string, todayKey: string, yesterdayKey: string): string {
  if (dateKey === todayKey) return 'Today';
  if (dateKey === yesterdayKey) return 'Yesterday';
  if (!DATE_ONLY_REGEX.test(dateKey)) return 'Active alerts';

  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(date.getTime())) return 'Active alerts';
  return date.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function resolveNotificationDateInfo(
  rawDate: string | null | undefined,
  todayKey: string,
  yesterdayKey: string
): NotificationDateInfo {
  const trimmed = rawDate?.trim();
  if (!trimmed) {
    return {
      groupKey: 'active',
      groupLabel: 'Active alerts',
      timeLabel: '',
      sortTimestamp: 0,
    };
  }

  if (DATE_ONLY_REGEX.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const localDate = new Date(y, (m || 1) - 1, d || 1);
    if (Number.isNaN(localDate.getTime())) {
      return {
        groupKey: 'active',
        groupLabel: 'Active alerts',
        timeLabel: '',
        sortTimestamp: 0,
      };
    }
    return {
      groupKey: trimmed,
      groupLabel: formatGroupDateLabel(trimmed, todayKey, yesterdayKey),
      timeLabel: '',
      sortTimestamp: localDate.getTime(),
    };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return {
      groupKey: 'active',
      groupLabel: 'Active alerts',
      timeLabel: '',
      sortTimestamp: 0,
    };
  }

  const dateKey = toLocalDateKey(parsed);
  const hasTimeComponent = trimmed.includes('T');
  const timeLabel = hasTimeComponent
    ? parsed.toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      })
    : '';

  return {
    groupKey: dateKey,
    groupLabel: formatGroupDateLabel(dateKey, todayKey, yesterdayKey),
    timeLabel,
    sortTimestamp: parsed.getTime(),
  };
}

function getLatestDateCandidate(candidates: readonly (string | undefined | null)[]): string | null {
  let bestRaw: string | null = null;
  let bestTime = -1;
  for (const candidate of candidates) {
    const trimmed = candidate?.trim();
    if (!trimmed) continue;
    const ms = DATE_ONLY_REGEX.test(trimmed)
      ? new Date(`${trimmed}T00:00:00`).getTime()
      : new Date(trimmed).getTime();
    if (Number.isNaN(ms)) continue;
    if (ms > bestTime) {
      bestTime = ms;
      bestRaw = trimmed;
    }
  }
  return bestRaw;
}

export default function NotificationsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const ownerId = user?.id ?? null;

  const {
    properties,
    tenants,
    movedOutTenants,
    activeTenantStatuses,
    financialRecords,
    bookings,
    selectedPropertyId,
    setFinanceSection,
  } = usePropertySelection();

  const [readIds, setReadIds] = useState<string[]>(() => loadReadNotificationIds(ownerId));

  useEffect(() => {
    setReadIds(loadReadNotificationIds(ownerId));
  }, [ownerId]);

  const readIdSet = useMemo(() => new Set(readIds), [readIds]);

  const notifications = useMemo<WorkspaceNotificationItem[]>(() => {
    const todayISO = getTodayDateString();
    const yesterdayISO = getOffsetDateKey(todayISO, -1);
    const propertyMap = new Map(properties.map((p) => [p.id, p.name]));
    const activeTenantMap = new Map(tenants.map((t) => [t.id, t]));
    const tenantMap = new Map<string, { name: string; roomNumber: string }>();
    for (const archived of movedOutTenants) {
      tenantMap.set(archived.id, archived);
    }
    for (const active of tenants) {
      tenantMap.set(active.id, active);
    }

    const items: WorkspaceNotificationItem[] = [];

    // Pending & accepted un-moved-in bookings from real workspace records.
    for (const booking of bookings) {
      if (selectedPropertyId !== 'all' && booking.propertyId !== selectedPropertyId) {
        continue;
      }
      const propLabel = propertyMap.get(booking.propertyId) ?? 'Property';
      const roomPart = `Room ${booking.roomNumber}${booking.bedLabel ? ` (${booking.bedLabel})` : ''}`;

      if (booking.status === 'pending') {
        const dateInfo = resolveNotificationDateInfo(
          booking.createdAt || booking.bookingDate || booking.expectedMoveInDate,
          todayISO,
          yesterdayISO
        );
        items.push({
          id: `booking-pending-${booking.id}`,
          category: 'pending_booking',
          title: 'Booking awaiting review',
          description: `${booking.fullName}, ${propLabel}, ${roomPart} · Expected ${formatShortDate(booking.expectedMoveInDate)}`,
          ...dateInfo,
          route: { pathname: '/bookings/[bookingId]', params: { bookingId: booking.id } },
        });
      } else if (booking.status === 'accepted' && !booking.linkedTenantId) {
        const dateInfo = resolveNotificationDateInfo(
          booking.acceptedAt || booking.updatedAt || booking.expectedMoveInDate,
          todayISO,
          yesterdayISO
        );
        const moveInStatus =
          booking.expectedMoveInDate < todayISO
            ? `Move-in date passed (${formatShortDate(booking.expectedMoveInDate)})`
            : `Expected ${formatShortDate(booking.expectedMoveInDate)}`;
        items.push({
          id: `booking-accepted-${booking.id}`,
          category: 'upcoming_move_in',
          title: 'Ready for move-in',
          description: `${booking.fullName}, ${propLabel}, ${roomPart} · ${moveInStatus}`,
          ...dateInfo,
          route: { pathname: '/bookings/[bookingId]', params: { bookingId: booking.id } },
        });
      }
    }

    // Notice / ready-to-move-out tenants from real status records.
    for (const status of activeTenantStatuses) {
      if (status.status !== 'notice' && status.status !== 'ready_to_move_out') continue;
      const tenant = activeTenantMap.get(status.tenantId);
      if (!tenant) continue;
      if (selectedPropertyId !== 'all' && tenant.propertyId !== selectedPropertyId) continue;
      const propLabel = propertyMap.get(tenant.propertyId) ?? 'Property';
      const dateInfo = resolveNotificationDateInfo(
        tenant.moveOutDate || null,
        todayISO,
        yesterdayISO
      );
      const moveOutText = tenant.moveOutDate
        ? ` · Move-out ${formatShortDate(tenant.moveOutDate)}`
        : '';

      items.push({
        id: `tenant-status-${status.tenantId}`,
        category: 'notice',
        title: status.status === 'ready_to_move_out' ? 'Ready to move out' : 'Tenant under notice',
        description: `${tenant.name}, ${propLabel}, Room ${tenant.roomNumber}${moveOutText}`,
        ...dateInfo,
        route: { pathname: '/tenants/[tenantId]', params: { tenantId: tenant.id } },
      });
    }

    // Unpaid dues from real financial records.
    const unpaidDues = financialRecords.filter((record) => {
      if (record.type !== 'due') return false;
      if (record.paymentStatus === 'paid') return false;
      if (selectedPropertyId !== 'all' && record.propertyId !== selectedPropertyId) return false;
      return record.amount > 0;
    });

    const duesByTenant = new Map<
      string,
      { total: number; count: number; propertyId: string; latestDate: string | null }
    >();
    for (const due of unpaidDues) {
      const key = due.tenantId ?? `unassigned-${due.id}`;
      const existing = duesByTenant.get(key) ?? {
        total: 0,
        count: 0,
        propertyId: due.propertyId,
        latestDate: null,
      };
      existing.total += due.amount;
      existing.count += 1;
      existing.latestDate = getLatestDateCandidate([
        existing.latestDate,
        due.recordedAt,
        due.createdAt,
        due.dueTo,
        due.dueFrom,
      ]);
      duesByTenant.set(key, existing);
    }

    for (const [key, summary] of duesByTenant.entries()) {
      const tenant = tenantMap.get(key);
      const propLabel = propertyMap.get(summary.propertyId) ?? 'Property';
      const label = tenant ? tenant.name : 'Unassigned due';
      const dateInfo = resolveNotificationDateInfo(summary.latestDate, todayISO, yesterdayISO);
      const dueCountText = `${summary.count} unpaid ${summary.count === 1 ? 'due' : 'dues'}`;
      items.push({
        id: `due-${key}`,
        category: 'pending_due',
        title: 'Pending dues',
        description: `${formatInrAmount(summary.total)} from ${label}, ${propLabel}${tenant ? `, Room ${tenant.roomNumber}` : ''} (${dueCountText})`,
        ...dateInfo,
        route: { pathname: '/(tabs)/finance' },
      });
    }

    items.sort((a, b) => b.sortTimestamp - a.sortTimestamp);
    return items;
  }, [
    properties,
    tenants,
    movedOutTenants,
    activeTenantStatuses,
    financialRecords,
    bookings,
    selectedPropertyId,
  ]);

  const sections = useMemo<NotificationSection[]>(() => {
    const map = new Map<string, NotificationSection>();
    for (const item of notifications) {
      const existing = map.get(item.groupKey);
      if (existing) {
        existing.items.push(item);
        if (item.sortTimestamp > existing.sortKey) {
          existing.sortKey = item.sortTimestamp;
        }
      } else {
        map.set(item.groupKey, {
          key: item.groupKey,
          label: item.groupLabel,
          sortKey: item.sortTimestamp,
          items: [item],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.key === 'active' && b.key !== 'active') return 1;
      if (b.key === 'active' && a.key !== 'active') return -1;
      return b.sortKey - a.sortKey;
    });
  }, [notifications]);

  const unreadCount = useMemo(
    () => notifications.reduce((count, item) => (readIdSet.has(item.id) ? count : count + 1), 0),
    [notifications, readIdSet]
  );

  const persistReadIds = useCallback(
    (nextIds: string[]) => {
      setReadIds(nextIds);
      saveReadNotificationIds(ownerId, nextIds);
    },
    [ownerId]
  );

  const handleMarkAllRead = useCallback(() => {
    if (notifications.length === 0 || unreadCount === 0) return;
    const merged = Array.from(new Set([...readIds, ...notifications.map((item) => item.id)]));
    persistReadIds(merged);
  }, [notifications, unreadCount, readIds, persistReadIds]);

  const handleOpenItem = (item: WorkspaceNotificationItem) => {
    if (!readIdSet.has(item.id)) {
      persistReadIds([...readIds, item.id]);
    }
    if (item.route.pathname === '/(tabs)/finance') {
      setFinanceSection('due');
      router.navigate('/(tabs)/finance');
      return;
    }
    router.push(item.route);
  };

  const renderIcon = (category: NotificationCategory) => {
    if (category === 'pending_booking') {
      return (
        <View style={[styles.iconBadge, styles.iconWarning]}>
          <CalendarClock size={20} color={Colors.light.due} strokeWidth={2} />
        </View>
      );
    }
    if (category === 'upcoming_move_in') {
      return (
        <View style={[styles.iconBadge, styles.iconPrimary]}>
          <CircleAlert size={20} color={Colors.light.primary} strokeWidth={2} />
        </View>
      );
    }
    if (category === 'notice') {
      return (
        <View style={[styles.iconBadge, styles.iconWarning]}>
          <LogOut size={20} color={Colors.light.due} strokeWidth={2} />
        </View>
      );
    }
    return (
      <View style={[styles.iconBadge, styles.iconDanger]}>
        <Wallet size={20} color={Colors.light.expense} strokeWidth={2} />
      </View>
    );
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="notificationsBgGrad" fadeHeight={240} />

      <View style={styles.headerOuter}>
        <View style={styles.headerInner}>
          <View style={styles.headerLeft}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={23} color={Colors.light.text} strokeWidth={2.1} />
            </Pressable>
            <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
              Notifications
            </Text>
          </View>

          {notifications.length > 0 ? (
            <Pressable
              onPress={handleMarkAllRead}
              disabled={unreadCount === 0}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Mark all notifications as read"
              style={({ pressed }) => [
                styles.markAllBtn,
                unreadCount === 0 && styles.markAllBtnDisabled,
                pressed && unreadCount > 0 && styles.pressed,
              ]}>
              <Text
                style={[
                  styles.markAllText,
                  unreadCount === 0 && styles.markAllTextDisabled,
                ]}>
                Mark all read
              </Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, 24) + 16 },
          notifications.length === 0 && styles.emptyScrollContent,
        ]}
        showsVerticalScrollIndicator={false}>
        <View style={styles.bodyInner}>
          {notifications.length === 0 ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconCircle}>
                <Bell size={28} color={Colors.light.primary} strokeWidth={2} />
              </View>
              <Text style={styles.emptyTitle}>No notifications right now</Text>
              <Text style={styles.emptySubtitle}>
                Alerts for pending dues, booking reviews, upcoming move-ins, and tenant notices will appear here automatically.
              </Text>
            </View>
          ) : (
            sections.map((section) => (
              <View key={section.key} style={styles.sectionBlock}>
                <Text style={styles.sectionHeader}>{section.label}</Text>
                <View style={styles.sectionCards}>
                  {section.items.map((item) => {
                    const isUnread = !readIdSet.has(item.id);
                    return (
                      <Pressable
                        key={item.id}
                        onPress={() => handleOpenItem(item)}
                        accessibilityRole="button"
                        accessibilityLabel={`${item.title}. ${item.description}${isUnread ? '. Unread' : ''}`}
                        style={({ pressed }) => [
                          styles.card,
                          isUnread ? styles.cardUnread : styles.cardRead,
                          pressed && styles.cardPressed,
                        ]}>
                        {renderIcon(item.category)}

                        <View style={styles.cardBody}>
                          <View style={styles.cardTopRow}>
                            <Text style={styles.cardTitle}>{item.title}</Text>
                            {item.timeLabel || isUnread ? (
                              <View style={styles.metaCluster}>
                                {item.timeLabel ? (
                                  <Text style={styles.timeText}>{item.timeLabel}</Text>
                                ) : null}
                                {isUnread ? <View style={styles.unreadDot} /> : null}
                              </View>
                            ) : null}
                          </View>

                          <Text style={styles.cardDescription}>{item.description}</Text>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  headerOuter: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: 10,
    paddingBottom: 14,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headerTitle: {
    flex: 1,
    fontSize: 20,
    lineHeight: 26,
    fontWeight: '600',
    color: Colors.light.text,
    letterSpacing: -0.2,
  },
  markAllBtn: {
    paddingVertical: 6,
    paddingLeft: 8,
    flexShrink: 0,
  },
  markAllBtnDisabled: {
    opacity: 0.45,
  },
  markAllText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  markAllTextDisabled: {
    color: Colors.light.textMuted,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: 6,
  },
  emptyScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  bodyInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 18,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeader: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.textSecondary,
    paddingHorizontal: 2,
  },
  sectionCards: {
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardUnread: {
    borderWidth: 1.25,
    borderColor: '#7EA9F4',
  },
  cardRead: {
    borderWidth: 1,
    borderColor: '#E5E7EB',
  },
  cardPressed: {
    opacity: 0.84,
    backgroundColor: '#F8FAFC',
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  iconPrimary: {
    backgroundColor: Colors.light.primaryMuted,
  },
  iconWarning: {
    backgroundColor: Colors.light.dueMuted,
  },
  iconDanger: {
    backgroundColor: Colors.light.expenseMuted,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  metaCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexShrink: 0,
    paddingTop: 2,
  },
  timeText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.textMuted,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.light.primary,
  },
  cardDescription: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '400',
    color: Colors.light.textSecondary,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: 32,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13.5,
    fontWeight: '400',
    color: Colors.light.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  pressed: {
    opacity: 0.72,
  },
});
