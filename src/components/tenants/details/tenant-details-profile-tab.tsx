import { Image } from 'expo-image';
import {
  BedDouble,
  CalendarRange,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileSearch,
  Home,
  IndianRupee,
  LogOut,
  Pencil,
  Phone,
  RefreshCw,
  Share2,
  Trash2,
} from 'lucide-react-native';
import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import { Colors, Spacing } from '@/constants/theme';
import { formatInrAmount } from '@/lib/room-form';
import type { MockTenant } from '@/types/home';
import type { TenantRentCycleEditStatus } from '@/types/tenants';
import { formatShortDate } from '@/utils/finance';
import {
  computeEstimatedMoveOutDate,
  formatStayDuration,
  getTenantBillingCycleSummary,
  getTenantDisplayPhone,
  getTenantInitials,
  isTenantOnboardingComplete,
} from '@/utils/tenant-details';

type TenantDetailsProfileTabProps = {
  tenant: MockTenant;
  propertyName: string;
  rentCycleLock: TenantRentCycleEditStatus;
  onRemindOnboarding: () => void;
  onEditProfile: () => void;
  onCall: () => void;
  onWhatsApp: () => void;
  onEditRentalDetails: () => void;
  onEditRentCycle: () => void;
  onPreviewAgreement: () => void;
  onShiftRooms: () => void;
  onRefundDeposit: () => void;
  onCheckOut: () => void;
  onDeleteTenant: () => void;
};

type ActionRowProps = {
  icon: ReactNode;
  title: string;
  subtitle?: string;
  disabled?: boolean;
  onPress: () => void;
};

function ProfileActionRow({ icon, title, subtitle, disabled = false, onPress }: ActionRowProps) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.actionCard,
        disabled && styles.actionCardDisabled,
        pressed && !disabled && styles.pressed,
      ]}>
      <View style={[styles.actionIconWrap, disabled && styles.actionIconDisabled]}>{icon}</View>
      <View style={styles.actionTextWrap}>
        <Text
          style={[styles.actionTitle, disabled && styles.actionTitleDisabled]}
          numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.actionSubtitle} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <View style={[styles.chevronCircle, disabled && styles.chevronCircleDisabled]}>
        <ChevronRight
          size={15}
          color={disabled ? Colors.light.textDisabled : Colors.light.text}
          strokeWidth={2.2}
        />
      </View>
    </Pressable>
  );
}

export function TenantDetailsProfileTab({
  tenant,
  propertyName,
  rentCycleLock,
  onRemindOnboarding,
  onEditProfile,
  onCall,
  onWhatsApp,
  onEditRentalDetails,
  onEditRentCycle,
  onPreviewAgreement,
  onShiftRooms,
  onRefundDeposit,
  onCheckOut,
  onDeleteTenant,
}: TenantDetailsProfileTabProps) {
  const [expanded, setExpanded] = useState(false);

  const displayPhone = getTenantDisplayPhone(tenant);
  const initials = getTenantInitials(tenant.name);
  const onboardingComplete = isTenantOnboardingComplete(tenant);

  const rentalRows = useMemo(() => {
    const moveOutIso = computeEstimatedMoveOutDate(tenant.joiningDate, tenant.agreementPeriod);
    return [
      { label: 'Property', value: propertyName || '—' },
      { label: 'Room Number', value: tenant.roomNumber || '—' },
      { label: 'Stay Duration', value: formatStayDuration(tenant.joiningDate) },
      {
        label: 'Rent Amount',
        value:
          typeof tenant.rentAmount === 'number' && tenant.rentAmount > 0
            ? formatInrAmount(tenant.rentAmount)
            : '—',
      },
      {
        label: 'Security Deposit',
        value:
          typeof tenant.securityDeposit === 'number' && tenant.securityDeposit >= 0
            ? formatInrAmount(tenant.securityDeposit)
            : '—',
      },
      { label: 'Lock in Period', value: tenant.lockInPeriod?.label ?? '—' },
      { label: 'Rental Type', value: tenant.rentalType ?? '—' },
      {
        label: 'Move in Date',
        value: tenant.joiningDate ? formatShortDate(tenant.joiningDate) : '—',
      },
      {
        label: 'Move out Date',
        value: moveOutIso ? formatShortDate(moveOutIso) : '—',
      },
    ];
  }, [propertyName, tenant]);

  const visibleRows = expanded ? rentalRows : rentalRows.slice(0, 4);
  const rentCycleSubtitle = rentCycleLock.locked
    ? rentCycleLock.reason
    : getTenantBillingCycleSummary(tenant) !== 'Not set'
      ? `Current cycle: ${getTenantBillingCycleSummary(tenant)}`
      : undefined;

  return (
    <View style={styles.container}>
      {/* Onboarding Status Banner */}
      {!onboardingComplete ? (
        <View style={styles.onboardingBanner}>
          <Text style={styles.onboardingLabel} numberOfLines={1}>
            Onboarding Pending
          </Text>
          <Pressable
            onPress={onRemindOnboarding}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Send onboarding reminder to ${tenant.name}`}
            style={({ pressed }) => [styles.remindButton, pressed && styles.pressed]}>
            <Share2 size={17} color={ONBOARDING_ACCENT} strokeWidth={2} />
            <Text style={styles.remindText}>Remind</Text>
          </Pressable>
        </View>
      ) : null}

      {/* Tenant Profile Card */}
      <View style={styles.profileCard}>
        <View style={styles.profileTopRow}>
          {tenant.avatarUri ? (
            <Image
              source={{ uri: tenant.avatarUri }}
              contentFit="cover"
              style={styles.avatarImage}
              accessibilityLabel={`${tenant.name} profile photo`}
            />
          ) : (
            <View style={styles.avatarFallback}>
              <Text style={styles.avatarInitials}>{initials}</Text>
            </View>
          )}

          <View style={styles.profileInfo}>
            <View style={styles.nameAndEditRow}>
              <Text style={styles.tenantName} numberOfLines={2}>
                {tenant.name}
              </Text>
              <Pressable
                onPress={onEditProfile}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${tenant.name} profile`}
                style={({ pressed }) => [styles.editPill, pressed && styles.pressed]}>
                <Pencil size={13} color={Colors.light.primary} strokeWidth={2.2} />
                <Text style={styles.editPillText}>Edit</Text>
              </Pressable>
            </View>

            <View style={styles.metaLineWrap}>
              {displayPhone ? (
                <View style={styles.metaChip}>
                  <Phone size={13.5} color={Colors.light.primary} strokeWidth={2} />
                  <Text style={styles.metaText} numberOfLines={1}>
                    {displayPhone}
                  </Text>
                </View>
              ) : (
                <View style={styles.metaChip}>
                  <Phone size={13.5} color={Colors.light.textMuted} strokeWidth={2} />
                  <Text style={styles.metaMutedText}>No phone added</Text>
                </View>
              )}

              <View style={styles.metaChip}>
                <Home size={13.5} color={Colors.light.primary} strokeWidth={2} />
                <Text style={styles.metaText} numberOfLines={1}>
                  Room {tenant.roomNumber}
                </Text>
              </View>
            </View>
          </View>
        </View>

        <View style={styles.profileDivider} />

        <View style={styles.contactButtonsRow}>
          <Pressable
            onPress={onCall}
            accessibilityRole="button"
            accessibilityLabel={`Call ${tenant.name}`}
            style={({ pressed }) => [styles.contactButton, pressed && styles.pressed]}>
            <View style={styles.callIconBadge}>
              <Phone size={13} color={Colors.light.surface} strokeWidth={2.2} />
            </View>
            <Text style={styles.contactButtonText}>Call</Text>
          </Pressable>

          <Pressable
            onPress={onWhatsApp}
            accessibilityRole="button"
            accessibilityLabel={`Message ${tenant.name} on WhatsApp`}
            style={({ pressed }) => [styles.contactButton, pressed && styles.pressed]}>
            <WhatsAppLogo size={22} />
            <Text style={styles.contactButtonText}>WhatsApp</Text>
          </Pressable>
        </View>
      </View>

      {/* Rental Details Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Rental Details</Text>

        <View style={styles.detailsCard}>
          {visibleRows.map((row) => (
            <View key={row.label} style={styles.detailRow}>
              <Text style={styles.detailLabel}>{row.label}</Text>
              <Text style={styles.detailValue} numberOfLines={1}>
                {row.value}
              </Text>
            </View>
          ))}

          <Pressable
            onPress={() => setExpanded((prev) => !prev)}
            accessibilityRole="button"
            accessibilityLabel={expanded ? 'Show fewer rental details' : 'Show more rental details'}
            style={({ pressed }) => [styles.toggleButton, pressed && styles.pressed]}>
            <Text style={styles.toggleButtonText}>{expanded ? 'Show Less' : 'Show More'}</Text>
            {expanded ? (
              <ChevronUp size={16} color={Colors.light.text} strokeWidth={2} />
            ) : (
              <ChevronDown size={16} color={Colors.light.text} strokeWidth={2} />
            )}
          </Pressable>
        </View>
      </View>

      {/* Action Cards */}
      <View style={styles.actionsList}>
        <ProfileActionRow
          icon={<CalendarRange size={21} color={Colors.light.text} strokeWidth={1.8} />}
          title="Edit Rental Details"
          onPress={onEditRentalDetails}
        />

        <ProfileActionRow
          icon={
            <RefreshCw
              size={21}
              color={rentCycleLock.locked ? Colors.light.textDisabled : Colors.light.text}
              strokeWidth={1.8}
            />
          }
          title="Edit Rent Cycle"
          subtitle={rentCycleSubtitle}
          disabled={rentCycleLock.locked}
          onPress={onEditRentCycle}
        />

        <ProfileActionRow
          icon={<FileSearch size={21} color={Colors.light.text} strokeWidth={1.8} />}
          title="Preview Agreement"
          onPress={onPreviewAgreement}
        />

        <ProfileActionRow
          icon={<BedDouble size={21} color={Colors.light.text} strokeWidth={1.8} />}
          title="Shift Rooms"
          onPress={onShiftRooms}
        />

        <ProfileActionRow
          icon={<IndianRupee size={21} color={Colors.light.text} strokeWidth={1.8} />}
          title="Refund Deposit"
          onPress={onRefundDeposit}
        />

        <ProfileActionRow
          icon={<LogOut size={21} color={Colors.light.text} strokeWidth={1.8} />}
          title="Check Out"
          onPress={onCheckOut}
        />

        <ProfileActionRow
          icon={<Trash2 size={21} color={Colors.light.text} strokeWidth={1.8} />}
          title="Delete Tenant"
          onPress={onDeleteTenant}
        />
      </View>
    </View>
  );
}

const ONBOARDING_BG = '#FFF4E8';
const ONBOARDING_ACCENT = '#D97706';

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  onboardingBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    backgroundColor: ONBOARDING_BG,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  onboardingLabel: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  remindButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 2,
    paddingHorizontal: 4,
  },
  remindText: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '500',
    color: ONBOARDING_ACCENT,
  },
  profileCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  profileTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    paddingHorizontal: 16,
    paddingTop: 18,
    paddingBottom: 16,
  },
  avatarImage: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.light.backgroundElement,
    flexShrink: 0,
  },
  avatarFallback: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarInitials: {
    fontSize: 20,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  profileInfo: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  nameAndEditRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  tenantName: {
    flex: 1,
    minWidth: 0,
    fontSize: 16.5,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
    paddingTop: 2,
  },
  editPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: '#F3F7FF',
    flexShrink: 0,
  },
  editPillText: {
    fontSize: 13,
    lineHeight: 16,
    fontWeight: '500',
    color: Colors.light.primary,
  },
  metaLineWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 14,
    rowGap: 6,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  metaMutedText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textMuted,
  },
  profileDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
  },
  contactButtonsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  contactButton: {
    minWidth: 118,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  callIconBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactButtonText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  section: {
    gap: 10,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 15.5,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.text,
  },
  detailsCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 18,
    paddingVertical: 18,
    gap: 16,
  },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
  },
  detailLabel: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.text,
  },
  detailValue: {
    flexShrink: 1,
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
    textAlign: 'right',
    fontVariant: ['tabular-nums'],
  },
  toggleButton: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minWidth: 140,
    minHeight: 40,
    paddingHorizontal: 20,
    paddingVertical: 8,
    marginTop: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  toggleButtonText: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  actionsList: {
    gap: 10,
    marginTop: 2,
  },
  actionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 16,
    paddingVertical: 14,
    minHeight: 58,
  },
  actionCardDisabled: {
    backgroundColor: '#FAFBFD',
    borderColor: Colors.light.border,
  },
  actionIconWrap: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  actionIconDisabled: {
    opacity: 0.75,
  },
  actionTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  actionTitle: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  actionTitleDisabled: {
    color: Colors.light.textDisabled,
  },
  actionSubtitle: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textMuted,
  },
  chevronCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.text,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  chevronCircleDisabled: {
    borderColor: Colors.light.borderStrong,
  },
  pressed: {
    opacity: 0.72,
  },
});
