import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  Search,
  Users,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BackHandler,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { TenantAvatar } from '@/components/tenants/tenant-avatar';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  filterTenantsForSelectedRoomProperty,
  getScopedRoomsForSelection,
  setPendingAddDueTenantSelection,
} from '@/lib/add-due-selection';
import { ALL_PROPERTIES_ID, type MockRoom, type MockTenant } from '@/types/home';
import { getActiveTenantsForRoom } from '@/utils/rooms';

type SelectionStage = 'room' | 'tenant';

function formatRoomTitle(room: Pick<MockRoom, 'roomNumber' | 'floor'>): string {
  const floor = room.floor?.trim();
  return floor ? `Room ${room.roomNumber} (${floor})` : `Room ${room.roomNumber}`;
}

export default function SelectAddDueTenantScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    propertyId?: string;
    selectedTenantId?: string;
    selectedRoomId?: string;
  }>();

  const {
    properties,
    rooms,
    tenants,
    movedOutTenants,
    selectedPropertyId: globalSelectedPropertyId,
  } = usePropertySelection();

  const paramPropertyId =
    typeof params.propertyId === 'string' ? params.propertyId.trim() : '';
  const currentSelectedTenantId =
    typeof params.selectedTenantId === 'string' ? params.selectedTenantId.trim() : '';
  const currentSelectedRoomId =
    typeof params.selectedRoomId === 'string' ? params.selectedRoomId.trim() : '';

  const effectivePropertyScope = paramPropertyId || globalSelectedPropertyId || ALL_PROPERTIES_ID;
  const showPropertyLabel = effectivePropertyScope === ALL_PROPERTIES_ID;

  const [stage, setStage] = useState<SelectionStage>('room');
  const [chosenRoomId, setChosenRoomId] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  const propertyNameMap = useMemo(
    () => new Map(properties.map((property) => [property.id, property.name])),
    [properties]
  );

  const activePropertyLabel = useMemo(() => {
    if (effectivePropertyScope === ALL_PROPERTIES_ID) return 'All Properties';
    return propertyNameMap.get(effectivePropertyScope) ?? '';
  }, [effectivePropertyScope, propertyNameMap]);

  // Stage 1: Rooms strictly scoped to the selected property
  const scopedRooms = useMemo(
    () => getScopedRoomsForSelection(rooms, effectivePropertyScope),
    [rooms, effectivePropertyScope]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const roomEntries = useMemo(() => {
    return scopedRooms
      .map((room) => {
        const rawRoomTenants = getActiveTenantsForRoom(
          room,
          tenants,
          movedOutTenants,
          undefined,
          rooms
        );
        const roomTenants = filterTenantsForSelectedRoomProperty(rawRoomTenants, room);
        const propertyName = propertyNameMap.get(room.propertyId) ?? '';
        const hasCurrentTenant =
          Boolean(currentSelectedTenantId) &&
          (room.id === currentSelectedRoomId ||
            roomTenants.some((tenant) => tenant.id === currentSelectedTenantId));
        return {
          room,
          tenants: roomTenants,
          propertyName,
          hasCurrentTenant,
        };
      })
      .filter(({ room, propertyName }) => {
        if (!normalizedQuery) return true;
        const searchable = `room ${room.roomNumber} ${room.floor} ${propertyName}`.toLowerCase();
        return searchable.includes(normalizedQuery);
      });
  }, [
    scopedRooms,
    tenants,
    movedOutTenants,
    rooms,
    propertyNameMap,
    currentSelectedTenantId,
    currentSelectedRoomId,
    normalizedQuery,
  ]);

  // Stage 2: Chosen room and its strictly scoped tenants
  const chosenRoom = useMemo(
    () => scopedRooms.find((room) => room.id === chosenRoomId) ?? null,
    [scopedRooms, chosenRoomId]
  );

  const chosenRoomTenants = useMemo(() => {
    if (!chosenRoom) return [];
    const rawRoomTenants = getActiveTenantsForRoom(
      chosenRoom,
      tenants,
      movedOutTenants,
      undefined,
      rooms
    );
    return filterTenantsForSelectedRoomProperty(rawRoomTenants, chosenRoom);
  }, [chosenRoom, tenants, movedOutTenants, rooms]);

  const filteredRoomTenants = useMemo(() => {
    if (!normalizedQuery) return chosenRoomTenants;
    return chosenRoomTenants.filter((tenant) => {
      const searchable = `${tenant.name} room ${tenant.roomNumber} ${tenant.bedLabel ?? ''}`.toLowerCase();
      return searchable.includes(normalizedQuery);
    });
  }, [chosenRoomTenants, normalizedQuery]);

  const handleBackToRooms = useCallback(() => {
    setStage('room');
    setSearchQuery('');
  }, []);

  const handleHeaderBack = useCallback(() => {
    if (stage === 'tenant') {
      handleBackToRooms();
      return;
    }
    router.back();
  }, [stage, handleBackToRooms, router]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stage === 'tenant') {
        handleBackToRooms();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [stage, handleBackToRooms]);

  const handleSelectRoom = (room: MockRoom) => {
    setChosenRoomId(room.id);
    setSearchQuery('');
    setStage('tenant');
  };

  const handleSelectTenant = (tenant: MockTenant) => {
    if (!chosenRoom) return;
    // Double-check property integrity before returning selection
    if (tenant.propertyId !== chosenRoom.propertyId) return;

    setPendingAddDueTenantSelection({
      tenantId: tenant.id,
      roomId: chosenRoom.id,
      propertyId: tenant.propertyId,
    });
    router.back();
  };

  const isTenantStage = stage === 'tenant' && chosenRoom !== null;
  const headerTitle = isTenantStage ? 'Select Tenant' : 'Select Room';
  const headerSubtitle = isTenantStage
    ? formatRoomTitle(chosenRoom)
    : activePropertyLabel;

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="selectTenantBgGrad" />
      {/* Standard full-screen stack header */}
      <View style={styles.header}>
        <View style={styles.headerInner}>
          <Pressable
            onPress={handleHeaderBack}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={isTenantStage ? 'Back to Select Room' : 'Back to Add Dues'}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle} numberOfLines={1}>
              {headerTitle}
            </Text>
            {headerSubtitle ? (
              <Text style={styles.headerSubtitle} numberOfLines={1}>
                {headerSubtitle}
              </Text>
            ) : null}
          </View>
        </View>
      </View>

      <View style={styles.body}>
        {/* Top stage context & search */}
        <View style={styles.controlsWrap}>
          <View style={styles.inner}>
            {/* Step indicator strip */}
            <View style={styles.stepStrip}>
              <View style={[styles.stepPill, !isTenantStage && styles.stepPillActive]}>
                <Text
                  style={[
                    styles.stepPillText,
                    !isTenantStage && styles.stepPillTextActive,
                  ]}>
                  1. Room
                </Text>
              </View>
              <ChevronRight size={15} color={Colors.light.textDisabled} strokeWidth={2} />
              <View style={[styles.stepPill, isTenantStage && styles.stepPillActive]}>
                <Text
                  style={[
                    styles.stepPillText,
                    isTenantStage && styles.stepPillTextActive,
                  ]}>
                  2. Tenant
                </Text>
              </View>
            </View>

            {/* Selected room banner on Stage 2 */}
            {isTenantStage ? (
              <View style={styles.selectedRoomBanner}>
                <View style={styles.bannerIconTile}>
                  <Building2 size={18} color={Colors.light.primary} strokeWidth={2} />
                </View>
                <View style={styles.bannerTextWrap}>
                  <Text style={styles.bannerTitle} numberOfLines={1}>
                    {formatRoomTitle(chosenRoom)}
                  </Text>
                  <Text style={styles.bannerSubtitle} numberOfLines={1}>
                    {`${chosenRoomTenants.length} ${chosenRoomTenants.length === 1 ? 'Tenant' : 'Tenants'}`}
                    {showPropertyLabel && propertyNameMap.get(chosenRoom.propertyId)
                      ? ` · ${propertyNameMap.get(chosenRoom.propertyId)}`
                      : ''}
                  </Text>
                </View>
                <Pressable
                  onPress={handleBackToRooms}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Change selected room"
                  style={({ pressed }) => [styles.changeRoomBtn, pressed && styles.pressed]}>
                  <Text style={styles.changeRoomText}>Change</Text>
                </Pressable>
              </View>
            ) : null}

            {/* Search bar */}
            {!isTenantStage || chosenRoomTenants.length > 1 ? (
              <View style={styles.searchBox}>
                <Search size={18} color={Colors.light.textDisabled} strokeWidth={2} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder={
                    isTenantStage
                      ? 'Search tenant in this room'
                      : 'Search by room number or floor'
                  }
                  placeholderTextColor={Colors.light.textDisabled}
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel={
                    isTenantStage
                      ? 'Search tenant in this room'
                      : 'Search by room number or floor'
                  }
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
            ) : null}
          </View>
        </View>

        {/* Scrollable content */}
        <ScrollView
          style={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.listContent,
            { paddingBottom: Math.max(insets.bottom, Spacing.four) },
          ]}>
          <View style={styles.inner}>
            {!isTenantStage ? (
              roomEntries.length > 0 ? (
                <View style={styles.cardList}>
                  {roomEntries.map(
                    ({ room, tenants: roomTenants, propertyName, hasCurrentTenant }) => {
                      const count = roomTenants.length;
                      const roomTitle = formatRoomTitle(room);
                      const tenantLabel =
                        count === 0
                          ? 'No tenants'
                          : `${count} ${count === 1 ? 'Tenant' : 'Tenants'}`;
                      const bedInfo =
                        room.totalBeds > 0 ? `${count}/${room.totalBeds} Beds` : '';
                      const parts = [tenantLabel];
                      if (bedInfo) parts.push(bedInfo);
                      if (room.isAC) parts.push('AC');
                      if (showPropertyLabel && propertyName) parts.push(propertyName);
                      const subtitle = parts.join(' · ');

                      return (
                        <Pressable
                          key={room.id}
                          onPress={() => handleSelectRoom(room)}
                          accessibilityRole="button"
                          accessibilityLabel={`${roomTitle}, ${subtitle}`}
                          style={({ pressed }) => [
                            styles.card,
                            hasCurrentTenant && styles.cardSelected,
                            pressed && styles.pressed,
                          ]}>
                          <View
                            style={[
                              styles.roomIconTile,
                              count === 0 && styles.roomIconTileEmpty,
                            ]}>
                            <Building2
                              size={21}
                              color={count === 0 ? Colors.light.textMuted : Colors.light.text}
                              strokeWidth={1.85}
                            />
                          </View>

                          <View style={styles.cardText}>
                            <View style={styles.titleRow}>
                              <Text style={styles.cardTitle} numberOfLines={1}>
                                {roomTitle}
                              </Text>
                              {hasCurrentTenant ? (
                                <View style={styles.currentBadge}>
                                  <Text style={styles.currentBadgeText}>Selected</Text>
                                </View>
                              ) : null}
                            </View>
                            <Text style={styles.cardSubtitle} numberOfLines={1}>
                              {subtitle}
                            </Text>
                          </View>

                          <ChevronRight
                            size={20}
                            color={Colors.light.textMuted}
                            strokeWidth={2}
                          />
                        </Pressable>
                      );
                    }
                  )}
                </View>
              ) : (
                <View style={styles.emptyState}>
                  <View style={styles.emptyIconCircle}>
                    <Building2 size={24} color={Colors.light.textMuted} strokeWidth={1.8} />
                  </View>
                  <Text style={styles.emptyTitle}>No rooms found</Text>
                  <Text style={styles.emptyMessage}>
                    {normalizedQuery
                      ? 'Try searching with a different room number or floor.'
                      : 'Add a room to this property first before assigning a due.'}
                  </Text>
                </View>
              )
            ) : chosenRoomTenants.length === 0 ? (
              <View style={styles.emptyState}>
                <View style={styles.emptyIconCircle}>
                  <Users size={24} color={Colors.light.textMuted} strokeWidth={1.8} />
                </View>
                <Text style={styles.emptyTitle}>No tenants in this room</Text>
                <Text style={styles.emptyMessage}>
                  {`${formatRoomTitle(chosenRoom)} currently has no active tenants. Choose another room to assign this due.`}
                </Text>
                <Pressable
                  onPress={handleBackToRooms}
                  accessibilityRole="button"
                  accessibilityLabel="Choose Another Room"
                  style={({ pressed }) => [styles.emptyActionBtn, pressed && styles.pressed]}>
                  <Text style={styles.emptyActionText}>Choose Another Room</Text>
                </Pressable>
              </View>
            ) : filteredRoomTenants.length > 0 ? (
              <View style={styles.cardList}>
                {filteredRoomTenants.map((tenant) => {
                  const isSelected = tenant.id === currentSelectedTenantId;
                  const propertyName = propertyNameMap.get(tenant.propertyId) ?? '';
                  const details = [`Room ${chosenRoom.roomNumber}`];
                  if (chosenRoom.floor?.trim()) details.push(chosenRoom.floor.trim());
                  if (tenant.bedLabel?.trim()) details.push(`Bed ${tenant.bedLabel.trim()}`);
                  if (showPropertyLabel && propertyName) details.push(propertyName);
                  const subtitle = details.join(' · ');

                  return (
                    <Pressable
                      key={tenant.id}
                      onPress={() => handleSelectTenant(tenant)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: isSelected }}
                      accessibilityLabel={`${tenant.name}, ${subtitle}`}
                      style={({ pressed }) => [
                        styles.card,
                        isSelected && styles.cardSelected,
                        pressed && styles.pressed,
                      ]}>
                      <TenantAvatar
                        name={tenant.name}
                        avatarUri={tenant.avatarUri}
                        size={46}
                      />

                      <View style={styles.cardText}>
                        <Text style={styles.cardTitle} numberOfLines={1}>
                          {tenant.name}
                        </Text>
                        <Text style={styles.cardSubtitle} numberOfLines={1}>
                          {subtitle}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.radioCircle,
                          isSelected && styles.radioCircleSelected,
                        ]}>
                        {isSelected ? (
                          <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyState}>
                <View style={styles.emptyIconCircle}>
                  <Users size={24} color={Colors.light.textMuted} strokeWidth={1.8} />
                </View>
                <Text style={styles.emptyTitle}>No matching tenants</Text>
                <Text style={styles.emptyMessage}>
                  Try searching with a different name within this room.
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  header: {
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  headerTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  headerTitle: {
    fontSize: 19,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
  },
  headerSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
    marginTop: 1,
  },
  body: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  controlsWrap: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: 12,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  stepStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  stepPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  stepPillActive: {
    backgroundColor: '#DCEAFF',
    borderColor: '#C2D9FA',
  },
  stepPillText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  stepPillTextActive: {
    color: Colors.light.primary,
  },
  selectedRoomBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#D6E4FB',
    paddingHorizontal: 12,
    paddingVertical: 11,
    marginBottom: 12,
  },
  bannerIconTile: {
    width: 36,
    height: 36,
    borderRadius: 9,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  bannerTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 1,
  },
  bannerTitle: {
    fontSize: 14.5,
    lineHeight: 19,
    fontWeight: '700',
    color: Colors.light.text,
  },
  bannerSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textSecondary,
  },
  changeRoomBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#EAF2FF',
  },
  changeRoomText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingHorizontal: 14,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  scroll: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: 2,
  },
  cardList: {
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
  },
  cardSelected: {
    borderColor: Colors.light.primaryBorder,
    backgroundColor: '#F8FBFF',
  },
  roomIconTile: {
    width: 44,
    height: 44,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  roomIconTileEmpty: {
    backgroundColor: Colors.light.backgroundElement,
  },
  cardText: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  cardTitle: {
    flexShrink: 1,
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
  },
  currentBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: '#EAF2FF',
  },
  currentBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  cardSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.textMuted,
  },
  radioCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioCircleSelected: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  emptyState: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: Spacing.four,
    alignItems: 'center',
    gap: 8,
    marginTop: Spacing.two,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptyMessage: {
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  emptyActionBtn: {
    marginTop: 6,
    minHeight: 42,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyActionText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  pressed: {
    opacity: 0.72,
  },
});
