import { Building2, Home, LogOut, User, UserCheck } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, Spacing, Typography } from '@/constants/theme';
import type { TenantStatusListItem } from '@/types/tenants';

type TenantStatusSectionProps = {
  title: string;
  badgeLabel: string;
  tone: 'moved_out' | 'ready_to_move_out';
  items: readonly TenantStatusListItem[];
  emptyTitle: string;
  emptyMessage: string;
  onPressItem: (item: TenantStatusListItem) => void;
  hideHeader?: boolean;
};

export function TenantStatusSection({
  title,
  badgeLabel,
  tone,
  items,
  emptyTitle,
  emptyMessage,
  onPressItem,
  hideHeader = false,
}: TenantStatusSectionProps) {
  const isReady = tone === 'ready_to_move_out';
  const accentColor = isReady ? Colors.light.due : Colors.light.textSecondary;
  const accentBg = isReady ? Colors.light.dueMuted : Colors.light.backgroundElement;
  const badgeBorderColor = isReady ? Colors.light.dueBorder : Colors.light.border;
  const EmptyIcon = isReady ? UserCheck : LogOut;

  return (
    <View style={styles.section}>
      {!hideHeader ? (
        <View style={styles.headerRow}>
          <View style={styles.headingGroup}>
            <View style={[styles.sectionIconWrap, { backgroundColor: accentBg }]}>
              <EmptyIcon size={15} color={accentColor} strokeWidth={2} />
            </View>
            <Text style={styles.heading} numberOfLines={1}>
              {title}
            </Text>
          </View>

          <View
            style={[
              styles.countBadge,
              { backgroundColor: accentBg, borderColor: badgeBorderColor },
            ]}>
            <Text style={[styles.countText, { color: accentColor }]}>{items.length}</Text>
          </View>
        </View>
      ) : null}

      {items.length > 0 ? (
        <View style={styles.listStack}>
          {items.map((item) => (
            <Pressable
              key={item.id}
              onPress={() => onPressItem(item)}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}, Room ${item.roomNumber}, ${item.bedLabel}, ${item.propertyName}, ${badgeLabel}`}
              style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}>
              <View style={[styles.avatar, { backgroundColor: accentBg }]}>
                <User size={21} color={accentColor} strokeWidth={2} />
              </View>

              <View style={styles.infoWrap}>
                <View style={styles.nameBadgeRow}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.name}
                  </Text>
                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: accentBg, borderColor: badgeBorderColor },
                    ]}>
                    <Text
                      style={[styles.statusText, { color: accentColor }]}
                      numberOfLines={1}>
                      {badgeLabel}
                    </Text>
                  </View>
                </View>

                <View style={styles.metaRow}>
                  <Home size={13} color={Colors.light.primary} strokeWidth={2} />
                  <Text style={styles.meta} numberOfLines={1}>
                    Room {item.roomNumber} · {item.bedLabel}
                  </Text>
                </View>

                <View style={styles.metaRow}>
                  <Building2 size={12} color={Colors.light.textMuted} strokeWidth={1.9} />
                  <Text style={styles.subMeta} numberOfLines={1}>
                    {item.propertyName}
                  </Text>
                </View>
              </View>
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={styles.emptyCard}>
          <View style={styles.emptyIconWrap}>
            <EmptyIcon size={22} color={Colors.light.textSecondary} strokeWidth={1.8} />
          </View>
          <Text style={styles.emptyTitle}>{emptyTitle}</Text>
          <Text style={styles.emptyMessage}>{emptyMessage}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: Spacing.two + 2,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  headingGroup: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionIconWrap: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  heading: {
    flex: 1,
    ...Typography.sectionHeading,
    color: Colors.light.text,
  },
  countBadge: {
    minWidth: 28,
    height: 24,
    paddingHorizontal: 8,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  countText: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  listStack: {
    gap: Spacing.two + 2,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  cardPressed: {
    backgroundColor: Colors.light.background,
    opacity: 0.9,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  infoWrap: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  nameBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  name: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  meta: {
    flexShrink: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  subMeta: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16.5,
    color: Colors.light.textMuted,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: StyleSheet.hairlineWidth,
    flexShrink: 0,
  },
  statusText: {
    fontSize: 11,
    lineHeight: 14.5,
    fontWeight: '600',
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  emptyIconWrap: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
});
