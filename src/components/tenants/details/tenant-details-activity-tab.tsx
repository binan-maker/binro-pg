import {
  CalendarCheck2,
  CheckCircle2,
  ClipboardList,
  Receipt,
  UserPlus,
} from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { TenantActivityEvent, TenantActivityKind } from '@/types/tenants';

type TenantDetailsActivityTabProps = {
  events: readonly TenantActivityEvent[];
  tenantName: string;
};

function renderEventIcon(kind: TenantActivityKind) {
  switch (kind) {
    case 'tenant_added':
      return {
        bg: Colors.light.primaryMuted,
        icon: <UserPlus size={18} color={Colors.light.primary} strokeWidth={2} />,
      };
    case 'move_in':
      return {
        bg: Colors.light.primaryMuted,
        icon: <CalendarCheck2 size={18} color={Colors.light.primary} strokeWidth={2} />,
      };
    case 'due_added':
      return {
        bg: Colors.light.expenseMuted,
        icon: <Receipt size={18} color={Colors.light.expenseText} strokeWidth={2} />,
      };
    case 'payment_collected':
      return {
        bg: Colors.light.successMuted,
        icon: <CheckCircle2 size={18} color={Colors.light.successText} strokeWidth={2} />,
      };
  }
}

/**
 * Chronological Activity timeline derived strictly from actual recorded tenant
 * and financial records. Never fabricates historical activities.
 */
export function TenantDetailsActivityTab({
  events,
  tenantName,
}: TenantDetailsActivityTabProps) {
  if (events.length === 0) {
    return (
      <View style={styles.emptyCard}>
        <View style={styles.emptyIconWrap}>
          <ClipboardList size={24} color={Colors.light.primary} strokeWidth={1.9} />
        </View>
        <Text style={styles.emptyTitle}>No activity recorded yet</Text>
        <Text style={styles.emptyMessage}>
          Recorded events for {tenantName} such as dues, payments, and move-in dates will appear here in chronological order.
        </Text>
        <Text style={styles.emptyNote}>
          Full audit history (profile edits, room shifts, reminders, and document uploads) requires a dedicated activity log table in Supabase.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.list}>
        {events.map((event) => {
          const meta = renderEventIcon(event.kind);
          return (
            <View key={event.id} style={styles.card}>
              <View style={[styles.iconWrap, { backgroundColor: meta.bg }]}>{meta.icon}</View>
              <View style={styles.textWrap}>
                <View style={styles.topRow}>
                  <Text style={styles.title} numberOfLines={1}>
                    {event.title}
                  </Text>
                  {typeof event.amount === 'number' ? (
                    <Text
                      style={[
                        styles.amount,
                        event.kind === 'payment_collected'
                          ? styles.amountSuccess
                          : styles.amountDanger,
                      ]}>
                      {formatInrAmount(event.amount)}
                    </Text>
                  ) : null}
                </View>
                <Text style={styles.subtitle} numberOfLines={2}>
                  {event.subtitle}
                </Text>
                <Text style={styles.dateLabel}>{event.dateLabel}</Text>
              </View>
            </View>
          );
        })}
      </View>

      <Text style={styles.footerNote}>
        Showing events derived from current tenant and rentbook records. Full audit logging requires backend activity storage.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  list: {
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    marginTop: 2,
  },
  textWrap: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  amount: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    flexShrink: 0,
  },
  amountSuccess: {
    color: Colors.light.successText,
  },
  amountDanger: {
    color: Colors.light.expenseText,
  },
  subtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textSecondary,
  },
  dateLabel: {
    fontSize: 11.5,
    lineHeight: 16,
    color: Colors.light.textMuted,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
    gap: 10,
  },
  emptyIconWrap: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 300,
  },
  emptyNote: {
    fontSize: 12,
    lineHeight: 17.5,
    color: Colors.light.textMuted,
    textAlign: 'center',
    backgroundColor: Colors.light.background,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  footerNote: {
    fontSize: 12,
    lineHeight: 17,
    color: Colors.light.textMuted,
    textAlign: 'center',
    paddingHorizontal: Spacing.two,
  },
});
