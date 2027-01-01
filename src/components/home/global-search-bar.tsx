import { Image } from 'expo-image';
import {
  Bell,
  Briefcase,
  Building2,
  CalendarPlus,
  ChevronRight,
  CreditCard,
  DoorOpen,
  FilePlus2,
  HelpCircle,
  History,
  MailPlus,
  ReceiptIndianRupee,
  Search,
  Settings,
  UserCog,
  UserPlus,
  UserRoundCog,
  Users,
  Wallet,
  WalletCards,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { Colors, Radius, Spacing } from '@/constants/theme';
import { resolveTenantAvatarUri } from '@/lib/tenant-image-storage';
import type { SearchResultItem } from '@/types/home';
import type { HomeSearchActionId, HomeSearchActionItem } from '@/utils/search';

const ACTION_ICONS: Record<HomeSearchActionId, LucideIcon> = {
  'add-tenant': UserPlus,
  'record-payment': CreditCard,
  'add-due': FilePlus2,
  'add-expense': WalletCards,
  'view-dues': ReceiptIndianRupee,
  'view-collections': Wallet,
  'view-expenses': WalletCards,
  'view-tenants': Users,
  'add-room': DoorOpen,
  'property-details': Building2,
  'new-booking': CalendarPlus,
  'move-in-history': History,
  'manage-staff': UserCog,
  'invite-staff': MailPlus,
  notifications: Bell,
  settings: Settings,
  'edit-profile': UserRoundCog,
  'business-profile': Briefcase,
  'help-support': HelpCircle,
};

type GlobalSearchBarProps = {
  query: string;
  onChangeQuery: (value: string) => void;
};

export function GlobalSearchBar({ query, onChangeQuery }: GlobalSearchBarProps) {
  const inputRef = useRef<TextInput>(null);
  const [isFocused, setIsFocused] = useState(false);
  const hasQuery = query.length > 0;

  const handleClear = () => {
    onChangeQuery('');
    inputRef.current?.focus();
  };

  return (
    <Pressable
      onPress={() => inputRef.current?.focus()}
      accessible={false}
      style={[
        styles.inputContainer,
        isFocused ? styles.inputContainerFocused : styles.inputContainerIdle,
      ]}>
      <Search
        size={21}
        color={isFocused ? Colors.light.primary : Colors.light.textSecondary}
        strokeWidth={2}
      />
      <TextInput
        ref={inputRef}
        value={query}
        onChangeText={onChangeQuery}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        placeholder="Search tenants, rooms, or actions"
        placeholderTextColor={Colors.light.textMuted}
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="never"
        accessibilityLabel="Search tenants, rooms, properties, and actions"
        style={styles.input}
      />
      {hasQuery ? (
        <Pressable
          onPress={handleClear}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}>
          <X size={13} color={Colors.light.surface} strokeWidth={2.6} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}

type HomeSearchResultsProps = {
  query: string;
  records: readonly SearchResultItem[];
  actions: readonly HomeSearchActionItem[];
  onSelectRecord: (item: SearchResultItem) => void;
  onSelectAction: (item: HomeSearchActionItem) => void;
  onClearQuery: () => void;
};

function getInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : '?';
}

export function HomeSearchResults({
  query,
  records,
  actions,
  onSelectRecord,
  onSelectAction,
  onClearQuery,
}: HomeSearchResultsProps) {
  const tenants = records.filter((item) => item.kind === 'tenant');
  const rooms = records.filter((item) => item.kind === 'room');
  const properties = records.filter((item) => item.kind === 'property');
  const totalMatches = records.length + actions.length;

  if (totalMatches === 0) {
    return (
      <View style={styles.container}>
        <View style={[styles.sectionCard, styles.emptyCard]}>
          <View style={styles.emptyIconTile}>
            <Search size={22} color={Colors.light.primary} strokeWidth={1.9} />
          </View>
          <Text style={styles.emptyTitle}>No matching results</Text>
          <Text style={styles.emptySubtitle}>
            {`No tenants, rooms, properties, or actions matched “${query.trim()}”.`}
          </Text>
          <Pressable
            onPress={onClearQuery}
            accessibilityRole="button"
            accessibilityLabel="Clear search query"
            style={({ pressed }) => [styles.clearLinkButton, pressed && styles.pressed]}>
            <Text style={styles.clearLinkText}>Clear search</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {tenants.length > 0 ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Tenants</Text>
          {tenants.map((item, index) => {
            const isLast = index === tenants.length - 1;
            const avatarUri = resolveTenantAvatarUri(item.avatarUri);
            return (
              <Pressable
                key={`tenant-${item.id}`}
                onPress={() => onSelectRecord(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${item.subtitle}`}
                style={({ pressed }) => [
                  styles.resultRow,
                  !isLast && styles.rowDivider,
                  pressed && styles.rowPressed,
                ]}>
                {avatarUri ? (
                  <Image source={{ uri: avatarUri }} style={styles.tenantAvatarImage} />
                ) : (
                  <View style={styles.tenantAvatar}>
                    <Text style={styles.tenantAvatarText}>{getInitial(item.title)}</Text>
                  </View>
                )}
                <View style={styles.textWrap}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.rowSubtitle} numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                </View>
                <ChevronRight size={18} color={Colors.light.textDisabled} strokeWidth={2} />
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {actions.length > 0 ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Quick Actions</Text>
          {actions.map((action, index) => {
            const isLast = index === actions.length - 1;
            const IconComponent = ACTION_ICONS[action.id];
            const iconColor = action.tone === 'due' ? Colors.light.due : Colors.light.text;
            return (
              <Pressable
                key={`action-${action.id}`}
                onPress={() => onSelectAction(action)}
                accessibilityRole="button"
                accessibilityLabel={`${action.title}, ${action.description}`}
                style={({ pressed }) => [
                  styles.resultRow,
                  !isLast && styles.rowDivider,
                  pressed && styles.rowPressed,
                ]}>
                <View style={styles.iconTile}>
                  <IconComponent size={20} color={iconColor} strokeWidth={1.75} />
                </View>
                <View style={styles.textWrap}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {action.title}
                  </Text>
                  <Text style={styles.rowSubtitle} numberOfLines={1}>
                    {action.description}
                  </Text>
                </View>
                <ChevronRight size={18} color={Colors.light.textDisabled} strokeWidth={2} />
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {rooms.length > 0 ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Rooms</Text>
          {rooms.map((item, index) => {
            const isLast = index === rooms.length - 1;
            return (
              <Pressable
                key={`room-${item.id}`}
                onPress={() => onSelectRecord(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${item.subtitle}`}
                style={({ pressed }) => [
                  styles.resultRow,
                  !isLast && styles.rowDivider,
                  pressed && styles.rowPressed,
                ]}>
                <View style={styles.iconTile}>
                  <DoorOpen size={20} color={Colors.light.primary} strokeWidth={1.75} />
                </View>
                <View style={styles.textWrap}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.rowSubtitle} numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                </View>
                <ChevronRight size={18} color={Colors.light.textDisabled} strokeWidth={2} />
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {properties.length > 0 ? (
        <View style={styles.sectionCard}>
          <Text style={styles.sectionLabel}>Properties</Text>
          {properties.map((item, index) => {
            const isLast = index === properties.length - 1;
            return (
              <Pressable
                key={`property-${item.id}`}
                onPress={() => onSelectRecord(item)}
                accessibilityRole="button"
                accessibilityLabel={`${item.title}, ${item.subtitle}`}
                style={({ pressed }) => [
                  styles.resultRow,
                  !isLast && styles.rowDivider,
                  pressed && styles.rowPressed,
                ]}>
                <View style={styles.iconTile}>
                  <Building2 size={20} color={Colors.light.primary} strokeWidth={1.75} />
                </View>
                <View style={styles.textWrap}>
                  <Text style={styles.rowTitle} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text style={styles.rowSubtitle} numberOfLines={1}>
                    {item.subtitle}
                  </Text>
                </View>
                <ChevronRight size={18} color={Colors.light.textDisabled} strokeWidth={2} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const cardShadow = Platform.select({
  ios: {
    shadowColor: Colors.light.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
  },
  android: {
    elevation: 1,
  },
  web: {
    boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
  },
});

const styles = StyleSheet.create({
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    backgroundColor: Colors.light.surface,
    borderRadius: 15,
    borderWidth: 1,
    paddingHorizontal: 15,
    ...cardShadow,
  },
  inputContainerIdle: {
    borderColor: 'rgba(37, 99, 235, 0.35)',
  },
  inputContainerFocused: {
    borderColor: Colors.light.primary,
  },
  input: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.light.text,
    paddingVertical: 12,
  },
  clearButton: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.light.textDisabled,
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    paddingHorizontal: Spacing.three,
    gap: 14,
  },
  sectionCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
    ...cardShadow,
  },
  sectionLabel: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: '700',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
    color: Colors.light.textMuted,
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
    paddingBottom: 6,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: Spacing.three,
    paddingVertical: 13,
    backgroundColor: Colors.light.surface,
  },
  rowDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  rowPressed: {
    backgroundColor: Colors.light.background,
  },
  tenantAvatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tenantAvatarImage: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.light.backgroundElement,
  },
  tenantAvatarText: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.light.background,
    borderWidth: 1,
    borderColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  rowSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  emptyCard: {
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.five,
    alignItems: 'center',
  },
  emptyIconTile: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
    marginBottom: 4,
  },
  emptySubtitle: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  clearLinkButton: {
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: Radius.sm,
    backgroundColor: Colors.light.primaryMuted,
  },
  clearLinkText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
