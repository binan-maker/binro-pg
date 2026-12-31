import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Building2,
  Check,
  Search,
  X,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  computePropertyAccessDiff,
  formatAccessDiffCaption,
  getStaffAssignedPropertyIds,
} from '@/lib/staff';

export default function StaffPropertyAccessScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ staffId?: string }>();
  const staffId = typeof params.staffId === 'string' ? params.staffId.trim() : '';

  const { properties, staff, updateStaffPropertyAccess } = usePropertySelection();

  const member = useMemo(
    () => (staffId ? staff.find((item) => item.id === staffId) ?? null : null),
    [staffId, staff]
  );

  const availablePropertyIds = useMemo(
    () => properties.map((property) => property.id),
    [properties]
  );

  const initialAssignedIds = useMemo(() => {
    if (!member) return [];
    return getStaffAssignedPropertyIds(member, availablePropertyIds);
  }, [member, availablePropertyIds]);

  const initialSet = useMemo(() => new Set(initialAssignedIds), [initialAssignedIds]);

  const [draftIds, setDraftIds] = useState<string[]>(() => [...initialAssignedIds]);
  const [searchQuery, setSearchQuery] = useState('');

  const draftSet = useMemo(() => new Set(draftIds), [draftIds]);

  const filteredProperties = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return properties;
    return properties.filter((property) => property.name.toLowerCase().includes(query));
  }, [properties, searchQuery]);

  const allSelected =
    properties.length > 0 && properties.every((property) => draftSet.has(property.id));

  const diff = useMemo(
    () => computePropertyAccessDiff(initialAssignedIds, draftIds),
    [initialAssignedIds, draftIds]
  );

  const diffCaption = formatAccessDiffCaption(diff.toAdd, diff.toRemove);

  const toggleProperty = (propertyId: string) => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      if (next.has(propertyId)) {
        next.delete(propertyId);
      } else {
        next.add(propertyId);
      }
      return Array.from(next);
    });
  };

  const handleToggleSelectAll = () => {
    if (allSelected) {
      setDraftIds([]);
      return;
    }
    setDraftIds([...availablePropertyIds]);
  };

  const handleSave = () => {
    if (!member || !diff.hasChanges) return;
    const grantsAll =
      properties.length > 0 && draftIds.length === properties.length;
    updateStaffPropertyAccess(member.id, {
      allPropertiesAccess: grantsAll,
      assignedPropertyIds: draftIds,
    });
    router.back();
  };

  if (!member) {
    return (
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="staffAccessEmptyBgGrad" />
        <View style={styles.header}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>
            <Text style={styles.headerTitle}>Property Access</Text>
          </View>
        </View>
        <View style={styles.emptyWrap}>
          <Text style={styles.emptyTitle}>Staff member not found</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="staffAccessBgGrad" />
      {/* Header matching image_70281c47.png & image_08349840.png */}
      <View style={styles.header}>
        <View style={styles.headerInner}>
          <Pressable
            onPress={() => router.back()}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Go back"
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
            <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
          </Pressable>
          <View style={styles.headerTextWrap}>
            <Text style={styles.headerTitle}>Property Access</Text>
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {`Choose which property ${member.name} get access`}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.body}>
        <View style={styles.topControls}>
          <View style={styles.inner}>
            {/* Search properties */}
            <View style={styles.searchBox}>
              <Search size={18} color="#94A3B8" strokeWidth={2} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search properties"
                placeholderTextColor="#94A3B8"
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Search properties"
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

            {/* Count + Select All row */}
            <View style={styles.summaryRow}>
              <Text style={styles.countText}>
                {`${draftIds.length} of ${properties.length} selected`}
              </Text>

              <Pressable
                onPress={handleToggleSelectAll}
                disabled={properties.length === 0}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: allSelected }}
                style={({ pressed }) => [styles.selectAllBtn, pressed && styles.pressed]}>
                <Text style={styles.selectAllText}>Select All</Text>
                <View style={[styles.checkbox, allSelected && styles.checkboxChecked]}>
                  {allSelected ? (
                    <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                  ) : null}
                </View>
              </Pressable>
            </View>
          </View>
        </View>

        <ScrollView
          style={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.scrollContent}>
          <View style={styles.inner}>
            {filteredProperties.length > 0 ? (
              <View style={styles.cardList}>
                {filteredProperties.map((property) => {
                  const selected = draftSet.has(property.id);
                  const hadAccess = initialSet.has(property.id);
                  let statusText = 'No access';
                  let statusIsAccent = false;
                  let statusIsDanger = false;

                  if (selected && !hadAccess) {
                    statusText = 'Will get access';
                    statusIsAccent = true;
                  } else if (selected && hadAccess) {
                    statusText = 'Has access';
                    statusIsAccent = true;
                  } else if (!selected && hadAccess) {
                    statusText = 'Will lose access';
                    statusIsDanger = true;
                  }

                  return (
                    <Pressable
                      key={property.id}
                      onPress={() => toggleProperty(property.id)}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                      accessibilityLabel={`${property.name}, ${statusText}`}
                      style={({ pressed }) => [
                        styles.propertyCard,
                        selected && styles.propertyCardSelected,
                        pressed && styles.pressed,
                      ]}>
                      <View style={styles.propertyIconCircle}>
                        <Building2
                          size={20}
                          color={Colors.light.primary}
                          strokeWidth={1.8}
                        />
                      </View>

                      <View style={styles.propertyTextWrap}>
                        <Text style={styles.propertyName} numberOfLines={1}>
                          {property.name}
                        </Text>
                        <Text
                          style={[
                            styles.propertyStatus,
                            statusIsAccent && styles.propertyStatusAccent,
                            statusIsDanger && styles.propertyStatusDanger,
                          ]}
                          numberOfLines={1}>
                          {statusText}
                        </Text>
                      </View>

                      <View
                        style={[
                          styles.checkbox,
                          selected && styles.checkboxChecked,
                        ]}>
                        {selected ? (
                          <Check size={14} color={Colors.light.surface} strokeWidth={3} />
                        ) : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No properties found</Text>
                <Text style={styles.emptySubtitle}>
                  {searchQuery.trim()
                    ? 'Try a different property name.'
                    : 'Add a property first to assign staff access.'}
                </Text>
              </View>
            )}
          </View>
        </ScrollView>
      </View>

      {/* Pinned Footer matching image_70281c47.png & image_08349840.png */}
      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom, Spacing.three) },
        ]}>
        <View style={styles.footerInner}>
          {diffCaption ? (
            <Text style={styles.diffCaption}>{diffCaption}</Text>
          ) : null}
          <Pressable
            onPress={handleSave}
            disabled={!diff.hasChanges}
            accessibilityRole="button"
            accessibilityLabel="Save Access"
            style={({ pressed }) => [
              styles.saveBtn,
              !diff.hasChanges && styles.saveBtnDisabled,
              pressed && diff.hasChanges && styles.pressed,
            ]}>
            <Text style={styles.saveBtnText}>Save Access</Text>
          </Pressable>
        </View>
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
    color: '#64748B',
    marginTop: 1,
  },
  body: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  topControls: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: 10,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    marginBottom: 16,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  countText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  selectAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  selectAllText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: 4,
    paddingBottom: Spacing.four,
  },
  cardList: {
    gap: 12,
  },
  propertyCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 14,
  },
  propertyCardSelected: {
    borderColor: '#93C5FD',
    backgroundColor: '#F4F8FF',
  },
  propertyIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#EAF2FF',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  propertyTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  propertyName: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.text,
  },
  propertyStatus: {
    fontSize: 13,
    lineHeight: 18,
    color: '#64748B',
  },
  propertyStatusAccent: {
    color: Colors.light.primary,
    fontWeight: '500',
  },
  propertyStatusDanger: {
    color: '#DC2626',
    fontWeight: '500',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  checkboxChecked: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: Spacing.four,
    alignItems: 'center',
    gap: 6,
    marginTop: Spacing.two,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  emptySubtitle: {
    fontSize: 13.5,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  footer: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.three,
    paddingTop: 10,
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 8,
  },
  diffCaption: {
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '500',
    color: '#64748B',
  },
  saveBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnDisabled: {
    backgroundColor: '#A3BCEE',
  },
  saveBtnText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
