import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  Phone,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import {
  SimulateStaffSignInModal,
  StaffFilterSheet,
  type StaffStatusFilter,
} from '@/components/staff/staff-sheets';
import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  formatStaffWorksInLabel,
  getEffectiveInvitationStatus,
  getStaffRoleLabel,
  getStaffStatusDisplay,
  hasValidPhone,
  normalizeStaffStatus,
  normalizeStaffType,
  staffMatchesPropertyScope,
} from '@/lib/staff';
import { ALL_PROPERTIES_ID, type MockStaffMember, type StaffStatus, type StaffType } from '@/types/home';
import { sanitizePhoneForDial, sanitizePhoneForWhatsApp } from '@/utils/tenant-details';

const HEADER_BLUE_START = '#CFE2FF';

export default function ManageStaffScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ propertyId?: string; tab?: string }>();

  const {
    properties,
    staff,
    staffInvitations,
    staffMemberships,
    customStaffRoles,
    selectedPropertyId: globalSelectedPropertyId,
    selectProperty,
    openAddPropertyModal,
    startStaffSimulation,
  } = usePropertySelection();

  const initialPropertyParam =
    typeof params.propertyId === 'string' && params.propertyId.trim()
      ? params.propertyId.trim()
      : '';
  const initialTab: StaffType = params.tab === 'service' ? 'service' : 'admin';

  const [propertyScope, setPropertyScope] = useState<string>(
    () => initialPropertyParam || globalSelectedPropertyId || ALL_PROPERTIES_ID
  );
  const [activeTab, setActiveTab] = useState<StaffType>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StaffStatusFilter>('all');
  const [roleFilter, setRoleFilter] = useState('');
  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const [simulateModalOpen, setSimulateModalOpen] = useState(false);
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const effectivePropertyScope = useMemo(() => {
    if (propertyScope === ALL_PROPERTIES_ID) return ALL_PROPERTIES_ID;
    return properties.some((p) => p.id === propertyScope)
      ? propertyScope
      : ALL_PROPERTIES_ID;
  }, [propertyScope, properties]);

  const propertyDropdownLabel = useMemo(() => {
    if (properties.length === 0) return 'No Properties';
    if (effectivePropertyScope === ALL_PROPERTIES_ID) return 'All Properties';
    return (
      properties.find((p) => p.id === effectivePropertyScope)?.name ?? 'All Properties'
    );
  }, [properties, effectivePropertyScope]);

  const availablePropertyIds = useMemo(
    () => properties.map((property) => property.id),
    [properties]
  );

  const invitationById = useMemo(() => {
    const map = new Map<string, (typeof staffInvitations)[number]>();
    for (const inv of staffInvitations) {
      map.set(inv.id, inv);
    }
    return map;
  }, [staffInvitations]);

  const resolveEffectiveStatus = useCallback(
    (member: MockStaffMember): StaffStatus => {
      const baseStatus = normalizeStaffStatus(member);
      if (baseStatus === 'pending_invitation' && member.invitationId) {
        const inv = invitationById.get(member.invitationId);
        if (inv && getEffectiveInvitationStatus(inv) === 'expired') {
          return 'expired';
        }
      }
      return baseStatus;
    },
    [invitationById]
  );

  const filteredStaff = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return staff.filter((member) => {
      if (normalizeStaffType(member) !== activeTab) return false;
      if (!staffMatchesPropertyScope(member, effectivePropertyScope, availablePropertyIds)) {
        return false;
      }
      if (statusFilter !== 'all' && resolveEffectiveStatus(member) !== statusFilter) {
        return false;
      }
      if (roleFilter && getStaffRoleLabel(member) !== roleFilter && member.role !== roleFilter) {
        return false;
      }
      if (query) {
        const email = (member.email ?? '').toLowerCase();
        const phone = (member.phone ?? '').toLowerCase();
        const wa = (member.whatsappNumber ?? '').toLowerCase();
        const roleLabel = getStaffRoleLabel(member).toLowerCase();
        const name = member.name.toLowerCase();
        return (
          name.includes(query) ||
          email.includes(query) ||
          phone.includes(query) ||
          wa.includes(query) ||
          roleLabel.includes(query)
        );
      }
      return true;
    });
  }, [
    staff,
    activeTab,
    effectivePropertyScope,
    availablePropertyIds,
    statusFilter,
    roleFilter,
    searchQuery,
    resolveEffectiveStatus,
  ]);

  const hasActiveFilter = statusFilter !== 'all' || Boolean(roleFilter);

  const handleSelectProperty = useCallback(
    (nextPropertyId: string) => {
      setPropertyScope(nextPropertyId);
      selectProperty(nextPropertyId);
    },
    [selectProperty]
  );

  const handleChangeTab = (nextTab: StaffType) => {
    setActiveTab(nextTab);
    setRoleFilter('');
  };

  const handleCall = useCallback(async (member: MockStaffMember) => {
    const dialNumber = sanitizePhoneForDial(member.phone);
    if (!dialNumber) {
      setNotice({
        title: 'Phone Number Unavailable',
        message: `Add a valid mobile number for ${member.name} to make a call.`,
      });
      return;
    }
    try {
      await Linking.openURL(`tel:${dialNumber}`);
    } catch {
      setNotice({
        title: 'Cannot Place Call',
        message: 'Your device could not open the phone dialer.',
      });
    }
  }, []);

  const handleWhatsApp = useCallback(async (member: MockStaffMember) => {
    const waNumber = sanitizePhoneForWhatsApp(member.whatsappNumber || member.phone);
    if (!waNumber) {
      setNotice({
        title: 'WhatsApp Number Unavailable',
        message: `Add a valid WhatsApp or mobile number for ${member.name} to start a chat.`,
      });
      return;
    }
    try {
      await Linking.openURL(`https://wa.me/${waNumber}`);
    } catch {
      setNotice({
        title: 'Cannot Open WhatsApp',
        message: 'Make sure WhatsApp is installed on this device and try again.',
      });
    }
  }, []);

  const handleOpenAddStaff = () => {
    const paramsToPass: Record<string, string> = { staffType: activeTab };
    if (effectivePropertyScope !== ALL_PROPERTIES_ID) {
      paramsToPass.propertyId = effectivePropertyScope;
    }
    router.push({ pathname: '/staff/add-staff', params: paramsToPass });
  };

  const handleOpenStaffDetails = (member: MockStaffMember) => {
    router.push({ pathname: '/staff/[staffId]', params: { staffId: member.id } });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      {insets.top > 0 ? (
        <View
          pointerEvents="none"
          style={[
            styles.safeAreaTint,
            { height: insets.top, backgroundColor: HEADER_BLUE_START },
          ]}
        />
      ) : null}

      {/* Soft blue gradient header + tabs matching image_660b4ddd.png */}
      <View style={styles.heroHeaderWrap}>
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Svg width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="manageStaffGrad" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={HEADER_BLUE_START} stopOpacity={1} />
                <Stop offset="0.58" stopColor="#E6F0FF" stopOpacity={0.95} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={1} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#manageStaffGrad)" />
          </Svg>
        </View>

        <View style={styles.headerInner}>
          <View style={styles.topRow}>
            <View style={styles.titleRow}>
              <Pressable
                onPress={() => router.back()}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Go back"
                style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
                <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
              </Pressable>
              <Text style={styles.headerTitle} numberOfLines={1}>
                Manage Staff
              </Text>
            </View>

            <Pressable
              onPress={() => setPropertySheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel={`Filter by property: ${propertyDropdownLabel}`}
              style={({ pressed }) => [styles.propertyPill, pressed && styles.pressed]}>
              <Text style={styles.propertyPillText} numberOfLines={1}>
                {propertyDropdownLabel}
              </Text>
              <ChevronDown size={16} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
          </View>

          {/* Admin Staff | Service Staff Tabs */}
          <View style={styles.tabBar}>
            <Pressable
              onPress={() => handleChangeTab('admin')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'admin' }}
              style={({ pressed }) => [styles.tabItem, pressed && styles.pressed]}>
              <ShieldCheck
                size={21}
                color={activeTab === 'admin' ? Colors.light.primary : '#64748B'}
                fill={activeTab === 'admin' ? Colors.light.primary : 'transparent'}
                strokeWidth={activeTab === 'admin' ? 1.8 : 1.75}
              />
              <Text
                style={[
                  styles.tabLabel,
                  activeTab === 'admin' && styles.tabLabelActive,
                ]}>
                Admin Staff
              </Text>
              <View
                style={[
                  styles.tabIndicator,
                  activeTab === 'admin' && styles.tabIndicatorActive,
                ]}
              />
            </Pressable>

            <Pressable
              onPress={() => handleChangeTab('service')}
              accessibilityRole="tab"
              accessibilityState={{ selected: activeTab === 'service' }}
              style={({ pressed }) => [styles.tabItem, pressed && styles.pressed]}>
              <Wrench
                size={21}
                color={activeTab === 'service' ? Colors.light.primary : '#64748B'}
                strokeWidth={activeTab === 'service' ? 2.1 : 1.8}
              />
              <Text
                style={[
                  styles.tabLabel,
                  activeTab === 'service' && styles.tabLabelActive,
                ]}>
                Service Staff
              </Text>
              <View
                style={[
                  styles.tabIndicator,
                  activeTab === 'service' && styles.tabIndicatorActive,
                ]}
              />
            </Pressable>
          </View>
        </View>
      </View>

      {/* Main Content */}
      <ScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: Math.max(insets.bottom, Spacing.four) + 84 },
        ]}>
        <View style={styles.contentInner}>
          {/* Search Bar + Filter Button */}
          <View style={styles.searchRow}>
            <View style={styles.searchBox}>
              <Search size={19} color="#94A3B8" strokeWidth={1.9} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search name, email, phone or role"
                placeholderTextColor="#94A3B8"
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Search name, email, phone or role"
                style={styles.searchInput}
              />
              {searchQuery.length > 0 ? (
                <Pressable
                  onPress={() => setSearchQuery('')}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear search">
                  <X size={16} color={Colors.light.textMuted} strokeWidth={2} />
                </Pressable>
              ) : null}
            </View>

            <Pressable
              onPress={() => setFilterSheetOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Filter staff"
              style={({ pressed }) => [
                styles.filterBtn,
                hasActiveFilter && styles.filterBtnActive,
                pressed && styles.pressed,
              ]}>
              <SlidersHorizontal
                size={20}
                color={hasActiveFilter ? Colors.light.primary : Colors.light.text}
                strokeWidth={1.9}
              />
            </Pressable>
          </View>

          {/* Staff Cards List */}
          {filteredStaff.length > 0 ? (
            <>
              <View style={styles.listWrap}>
                {filteredStaff.map((member) => {
                  const roleLabel = getStaffRoleLabel(member);
                  const worksInLabel = formatStaffWorksInLabel(member, properties);
                  const effectiveStatus = resolveEffectiveStatus(member);
                  const statusBadge = getStaffStatusDisplay(effectiveStatus);
                  const isDimmed =
                    effectiveStatus === 'inactive' ||
                    effectiveStatus === 'removed' ||
                    effectiveStatus === 'declined' ||
                    effectiveStatus === 'revoked' ||
                    effectiveStatus === 'expired';
                  const showWhatsApp = hasValidPhone(
                    member.whatsappNumber || member.phone
                  );
                  const showCall = hasValidPhone(member.phone);
                  const showEmailNeeded =
                    Boolean(member.requiresEmailSetup) &&
                    !(member.email && member.email.trim());

                  return (
                    <Pressable
                      key={member.id}
                      onPress={() => handleOpenStaffDetails(member)}
                      accessibilityRole="button"
                      accessibilityLabel={`${member.name}, ${roleLabel}, ${worksInLabel}, ${statusBadge.label}`}
                      style={({ pressed }) => [
                        styles.staffCard,
                        isDimmed && styles.staffCardInactive,
                        pressed && styles.pressed,
                      ]}>
                      <TenantAvatar
                        name={member.name}
                        avatarUri={member.avatarUri}
                        size={52}
                      />

                      <View style={styles.staffInfo}>
                        <View style={styles.staffNameRow}>
                          <Text style={styles.staffName} numberOfLines={1}>
                            {member.name}
                          </Text>
                          {effectiveStatus !== 'active' ? (
                            <View
                              style={[
                                styles.statusTag,
                                { backgroundColor: statusBadge.bg },
                              ]}>
                              <Text
                                style={[
                                  styles.statusTagText,
                                  { color: statusBadge.text },
                                ]}>
                                {statusBadge.label}
                              </Text>
                            </View>
                          ) : null}
                          {showEmailNeeded ? (
                            <View style={styles.emailNeededTag}>
                              <Text style={styles.emailNeededTagText}>Email Needed</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={styles.staffRole} numberOfLines={1}>
                          {roleLabel}
                        </Text>
                        <View style={styles.worksInRow}>
                          <Building2 size={14} color="#64748B" strokeWidth={1.7} />
                          <Text style={styles.worksInText} numberOfLines={1}>
                            {worksInLabel}
                          </Text>
                        </View>
                      </View>

                      {showWhatsApp || showCall ? (
                        <View style={styles.quickContactRow}>
                          {showWhatsApp ? (
                            <Pressable
                              onPress={(event) => {
                                event.stopPropagation();
                                void handleWhatsApp(member);
                              }}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={`WhatsApp ${member.name}`}
                              style={({ pressed }) => [
                                styles.waCircleBtn,
                                pressed && styles.pressed,
                              ]}>
                              <WhatsAppLogo
                                size={20}
                                variant="official"
                                bubbleColor="#16A34A"
                              />
                            </Pressable>
                          ) : null}

                          {showCall ? (
                            <Pressable
                              onPress={(event) => {
                                event.stopPropagation();
                                void handleCall(member);
                              }}
                              hitSlop={6}
                              accessibilityRole="button"
                              accessibilityLabel={`Call ${member.name}`}
                              style={({ pressed }) => [
                                styles.callCircleBtn,
                                pressed && styles.pressed,
                              ]}>
                              <Phone
                                size={18}
                                color={Colors.light.primary}
                                strokeWidth={1.9}
                              />
                            </Pressable>
                          ) : null}
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>

              <Text style={styles.footerCount}>
                {`Showing all ${filteredStaff.length} ${filteredStaff.length === 1 ? 'item' : 'items'}`}
              </Text>
            </>
          ) : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrap}>
                {activeTab === 'admin' ? (
                  <ShieldCheck size={28} color={Colors.light.primary} strokeWidth={1.7} />
                ) : (
                  <Wrench size={26} color={Colors.light.primary} strokeWidth={1.7} />
                )}
              </View>
              <Text style={styles.emptyTitle}>
                {searchQuery.trim() || hasActiveFilter
                  ? 'No matching staff found'
                  : activeTab === 'admin'
                    ? 'No admin staff yet'
                    : 'No service staff yet'}
              </Text>
              <Text style={styles.emptyMessage}>
                {searchQuery.trim() || hasActiveFilter
                  ? 'Try adjusting your search or filter settings.'
                  : activeTab === 'admin'
                    ? 'Add managers, accountants, or wardens to help run your PG.'
                    : 'Add cleaners, security guards, electricians, or other daily staff.'}
              </Text>
            </View>
          )}
        </View>
      </ScrollView>

      {/* Floating Add Staff Button matching image_660b4ddd.png */}
      <Pressable
        onPress={handleOpenAddStaff}
        accessibilityRole="button"
        accessibilityLabel="Add Staff"
        style={({ pressed }) => [
          styles.fab,
          { bottom: Math.max(insets.bottom, Spacing.three) + 12 },
          pressed && styles.fabPressed,
        ]}>
        <UserPlus size={20} color={Colors.light.surface} strokeWidth={2} />
        <Text style={styles.fabText}>Add Staff</Text>
      </Pressable>

      <PropertySelectionSheet
        visible={propertySheetOpen}
        properties={properties}
        selectedPropertyId={effectivePropertyScope}
        onClose={() => setPropertySheetOpen(false)}
        onSelect={handleSelectProperty}
        onAddNewProperty={openAddPropertyModal}
      />

      <StaffFilterSheet
        visible={filterSheetOpen}
        staffType={activeTab}
        customRoles={customStaffRoles}
        statusFilter={statusFilter}
        roleFilter={roleFilter}
        onApply={({ status, role }) => {
          setStatusFilter(status);
          setRoleFilter(role);
        }}
        onOpenSimulateSignIn={() => setSimulateModalOpen(true)}
        onClose={() => setFilterSheetOpen(false)}
      />

      <SimulateStaffSignInModal
        visible={simulateModalOpen}
        invitations={staffInvitations}
        memberships={staffMemberships}
        onSelectInvitation={(invitation, email) => {
          router.push({
            pathname: '/staff/invitation',
            params: { invitationId: invitation.id, email },
          });
        }}
        onSelectMembership={(membership) => {
          if (startStaffSimulation(membership.id)) {
            router.replace('/(tabs)');
          }
        }}
        onClose={() => setSimulateModalOpen(false)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  safeAreaTint: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 0,
  },
  heroHeaderWrap: {
    paddingHorizontal: Spacing.three,
    paddingTop: 10,
    overflow: 'hidden',
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 16,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
    minWidth: 0,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  headerTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
    flexShrink: 1,
  },
  propertyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '48%',
    minHeight: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: '#64748B',
    backgroundColor: 'rgba(255,255,255,0.45)',
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  propertyPillText: {
    fontSize: 13.5,
    fontWeight: '500',
    color: Colors.light.text,
    flexShrink: 1,
  },
  tabBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingTop: 6,
  },
  tabLabel: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: '#64748B',
    marginBottom: 8,
  },
  tabLabelActive: {
    color: Colors.light.primary,
  },
  tabIndicator: {
    height: 3,
    width: '48%',
    borderRadius: 2,
    backgroundColor: 'transparent',
  },
  tabIndicatorActive: {
    backgroundColor: Colors.light.primary,
  },
  scroll: {
    flex: 1,
    backgroundColor: Colors.light.surface,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: 14,
  },
  contentInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  searchBox: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  filterBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  filterBtnActive: {
    borderColor: Colors.light.primary,
    backgroundColor: '#EAF2FF',
  },
  listWrap: {
    gap: 12,
  },
  staffCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  staffCardInactive: {
    opacity: 0.72,
  },
  staffInfo: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  staffNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  staffName: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
    flexShrink: 1,
  },
  statusTag: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  statusTagText: {
    fontSize: 10.5,
    fontWeight: '700',
  },
  emailNeededTag: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#FEF3C7',
  },
  emailNeededTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#B45309',
  },
  staffRole: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '500',
    color: '#475569',
  },
  worksInRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 1,
  },
  worksInText: {
    fontSize: 13,
    lineHeight: 17,
    color: '#64748B',
    flexShrink: 1,
  },
  quickContactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 0,
  },
  waCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EBFBF0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  callCircleBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerCount: {
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 18,
    color: '#94A3B8',
    marginTop: 22,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: Spacing.four,
    alignItems: 'center',
    gap: 8,
    marginTop: 18,
  },
  emptyIconWrap: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  fab: {
    position: 'absolute',
    right: Spacing.three,
    minHeight: 50,
    borderRadius: 25,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    paddingHorizontal: 22,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 12,
    elevation: 6,
  },
  fabPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  fabText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
