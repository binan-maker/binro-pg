import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  ArrowLeft,
  Calendar,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
} from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  DueDatePickerModal,
  SelectDueCategorySheet,
  formatDueDateDisplay,
  getAddDueCategoryOption,
  type AddDueCategoryId,
  type AddDueCategoryOption,
} from '@/components/finance/add-dues-sheets';
import { SuccessModal } from '@/components/finance/success-modal';
import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  KeyboardAwareTextInput,
} from '@/components/ui/keyboard-aware-form';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  clearPendingAddDueTenantSelection,
  consumePendingAddDueTenantSelection,
  isTenantSelectionInPropertyScope,
  type AddDueTenantSelection,
} from '@/lib/add-due-selection';
import {
  ALL_PROPERTIES_ID,
  type DueCategory,
  type MockFinancialRecord,
  type MockTenant,
} from '@/types/home';
import { formatINR, isValidDateString } from '@/utils/finance';

const MAX_DESCRIPTION_LENGTH = 500;
const MAX_CUSTOM_NAME_LENGTH = 80;

type FormErrors = {
  category?: string;
  customName?: string;
  tenants?: string;
  amount?: string;
  dueFrom?: string;
  dueTo?: string;
};

type ActiveDateField = 'from' | 'to' | null;

function sanitizeDecimalAmount(raw: string): string {
  const cleaned = raw.replace(/[^0-9.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('').slice(0, 2)}`;
}

function rupeesToPaise(amount: number): number {
  return Math.round(amount * 100);
}

function getRecordPaise(record: MockFinancialRecord): number {
  if (
    typeof record.amountPaise === 'number' &&
    Number.isFinite(record.amountPaise) &&
    Number.isSafeInteger(record.amountPaise)
  ) {
    return record.amountPaise;
  }
  return Math.round(record.amount * 100);
}

function normalizeDescription(value: string | undefined): string {
  return (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function formatSelectedTenantsLabel(selectedTenants: readonly MockTenant[]): string {
  if (selectedTenants.length === 0) return '';
  if (selectedTenants.length === 1) return selectedTenants[0].name;
  if (selectedTenants.length === 2) {
    return `${selectedTenants[0].name}, ${selectedTenants[1].name}`;
  }
  return `${selectedTenants[0].name} + ${selectedTenants.length - 1} more`;
}

function isDuplicateDue(
  records: readonly MockFinancialRecord[],
  candidate: {
    tenantId: string;
    propertyId: string;
    category: DueCategory;
    dueFrom: string;
    dueTo: string;
    amountPaise: number;
    description: string;
  }
): boolean {
  const candidateDesc = normalizeDescription(candidate.description);
  return records.some(
    (record) =>
      record.type === 'due' &&
      record.tenantId === candidate.tenantId &&
      record.propertyId === candidate.propertyId &&
      record.category === candidate.category &&
      record.dueFrom === candidate.dueFrom &&
      record.dueTo === candidate.dueTo &&
      getRecordPaise(record) === candidate.amountPaise &&
      normalizeDescription(record.description) === candidateDesc
  );
}

export default function AddDuesScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    tenantId?: string;
    propertyId?: string;
    roomId?: string;
    returnTo?: string;
  }>();

  const initialTenantId =
    typeof params.tenantId === 'string' ? params.tenantId.trim() : '';
  const initialPropertyId =
    typeof params.propertyId === 'string' ? params.propertyId.trim() : '';
  const initialRoomId =
    typeof params.roomId === 'string' ? params.roomId.trim() : '';
  const returnToTenant = params.returnTo === 'tenant' && Boolean(initialTenantId);

  const {
    tenants,
    financialRecords,
    selectedPropertyId,
    addMockDue,
    setActiveFinanceTab,
  } = usePropertySelection();

  const initialTenant = useMemo(
    () => (initialTenantId ? tenants.find((t) => t.id === initialTenantId) ?? null : null),
    [initialTenantId, tenants]
  );

  // Determine the active property scope cleanly from route params or global selector
  const effectivePropertyScope = useMemo(() => {
    if (initialTenant) return initialTenant.propertyId;
    if (initialPropertyId && initialPropertyId !== ALL_PROPERTIES_ID) {
      return initialPropertyId;
    }
    if (selectedPropertyId && selectedPropertyId !== ALL_PROPERTIES_ID) {
      return selectedPropertyId;
    }
    return ALL_PROPERTIES_ID;
  }, [initialTenant, initialPropertyId, selectedPropertyId]);

  const [categoryId, setCategoryId] = useState<AddDueCategoryId | null>(null);
  const [customDueName, setCustomDueName] = useState('');
  const [selectedTenantSelection, setSelectedTenantSelection] =
    useState<AddDueTenantSelection | null>(() => {
      if (!initialTenantId) return null;
      const matched = tenants.find((t) => t.id === initialTenantId);
      return {
        tenantId: initialTenantId,
        roomId: matched?.roomId ?? initialRoomId,
        propertyId: matched?.propertyId ?? initialPropertyId,
      };
    });
  const [amountText, setAmountText] = useState('');
  const [dueFrom, setDueFrom] = useState('');
  const [dueTo, setDueTo] = useState('');
  const [description, setDescription] = useState('');

  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [activeDateField, setActiveDateField] = useState<ActiveDateField>(null);
  const [errors, setErrors] = useState<FormErrors>({});
  const [notice, setNotice] = useState<ActionNotice | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successInfo, setSuccessInfo] = useState<{
    title: string;
    message: string;
  } | null>(null);

  const submittingRef = useRef(false);

  // Clear any leftover handoff selection if the user leaves Add Dues completely
  useEffect(() => {
    return () => {
      clearPendingAddDueTenantSelection();
    };
  }, []);

  // Receive the confirmed tenant from the full-screen Select Room -> Select Tenant page
  useFocusEffect(
    useCallback(() => {
      const pending = consumePendingAddDueTenantSelection();
      if (!pending) return;

      const matchedTenant = tenants.find((t) => t.id === pending.tenantId);
      if (!matchedTenant) return;
      if (matchedTenant.propertyId !== pending.propertyId) return;
      if (!isTenantSelectionInPropertyScope(pending, effectivePropertyScope)) return;

      setSelectedTenantSelection({
        tenantId: matchedTenant.id,
        roomId: pending.roomId || matchedTenant.roomId || '',
        propertyId: matchedTenant.propertyId,
      });
      setErrors((prev) => ({ ...prev, tenants: undefined }));
    }, [tenants, effectivePropertyScope])
  );

  const selectedCategory: AddDueCategoryOption | null = useMemo(
    () => getAddDueCategoryOption(categoryId),
    [categoryId]
  );

  const selectedTenants = useMemo(() => {
    if (!selectedTenantSelection) return [];
    const matched = tenants.find((t) => t.id === selectedTenantSelection.tenantId);
    if (!matched) return [];
    if (
      selectedTenantSelection.propertyId &&
      matched.propertyId !== selectedTenantSelection.propertyId
    ) {
      return [];
    }
    return [matched];
  }, [tenants, selectedTenantSelection]);

  const tenantsDisplayText = useMemo(
    () => formatSelectedTenantsLabel(selectedTenants),
    [selectedTenants]
  );

  const parsedAmount = useMemo(() => {
    const cleaned = amountText.replace(/,/g, '').trim();
    if (!cleaned) return NaN;
    return Number(cleaned);
  }, [amountText]);

  const isFormReady = useMemo(() => {
    if (!selectedCategory) return false;
    if (selectedCategory.id === 'other' && !customDueName.trim()) return false;
    if (selectedTenants.length === 0) return false;
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) return false;
    if (!isValidDateString(dueFrom) || !isValidDateString(dueTo)) return false;
    if (dueTo < dueFrom) return false;
    return true;
  }, [selectedCategory, customDueName, selectedTenants.length, parsedAmount, dueFrom, dueTo]);

  const handleSelectCategory = (option: AddDueCategoryOption) => {
    setCategoryId(option.id);
    if (option.id !== 'other') {
      setCustomDueName('');
    }
    setErrors((prev) => ({
      ...prev,
      category: undefined,
      customName: undefined,
    }));
  };

  const handleOpenTenantSelector = () => {
    router.push({
      pathname: '/finance/select-tenant',
      params: {
        propertyId: effectivePropertyScope,
        selectedTenantId: selectedTenantSelection?.tenantId ?? '',
        selectedRoomId: selectedTenantSelection?.roomId ?? '',
      },
    });
  };

  const handleConfirmDate = (isoDate: string) => {
    if (activeDateField === 'from') {
      setDueFrom(isoDate);
      setErrors((prev) => ({
        ...prev,
        dueFrom: undefined,
        dueTo: dueTo && isoDate > dueTo ? undefined : prev.dueTo,
      }));
      // Keep Dues To valid if previously chosen earlier than the new Dues From
      if (dueTo && dueTo < isoDate) {
        setDueTo('');
      }
    } else if (activeDateField === 'to') {
      setDueTo(isoDate);
      setErrors((prev) => ({ ...prev, dueTo: undefined }));
    }
    setActiveDateField(null);
  };

  const handleSubmit = () => {
    if (submittingRef.current || isSubmitting) return;

    const nextErrors: FormErrors = {};
    if (!selectedCategory) {
      nextErrors.category = 'Select a due category.';
    } else if (selectedCategory.id === 'other' && !customDueName.trim()) {
      nextErrors.customName = 'Enter a custom due name.';
    }
    if (selectedTenants.length === 0) {
      nextErrors.tenants = 'Select at least one tenant or room.';
    }
    if (!amountText.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = 'Enter a valid due amount greater than ₹0.';
    }
    if (!isValidDateString(dueFrom)) {
      nextErrors.dueFrom = 'Select a start date.';
    }
    if (!isValidDateString(dueTo)) {
      nextErrors.dueTo = 'Select an end date.';
    } else if (isValidDateString(dueFrom) && dueTo < dueFrom) {
      nextErrors.dueTo = 'End date cannot be before start date.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !selectedCategory) {
      return;
    }

    const amountPaise = rupeesToPaise(parsedAmount);
    const trimmedNotes = description.trim();
    const trimmedCustomName = customDueName.trim();
    const finalDescription =
      selectedCategory.id === 'other'
        ? trimmedNotes
          ? `${trimmedCustomName} · ${trimmedNotes}`
          : trimmedCustomName
        : trimmedNotes || `${selectedCategory.label} due`;

    submittingRef.current = true;
    setIsSubmitting(true);

    const seenKeys = new Set<string>();
    const createdTenants: MockTenant[] = [];
    const skippedTenants: MockTenant[] = [];

    for (const tenant of selectedTenants) {
      const dedupeKey = `${tenant.id}::${tenant.propertyId}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const duplicate = isDuplicateDue(financialRecords, {
        tenantId: tenant.id,
        propertyId: tenant.propertyId,
        category: selectedCategory.recordCategory,
        dueFrom,
        dueTo,
        amountPaise,
        description: finalDescription,
      });

      if (duplicate) {
        skippedTenants.push(tenant);
        continue;
      }

      addMockDue({
        category: selectedCategory.recordCategory,
        tenantId: tenant.id,
        propertyId: tenant.propertyId,
        amount: amountPaise / 100,
        dueFrom,
        dueTo,
        description: finalDescription,
      });
      createdTenants.push(tenant);
    }

    if (createdTenants.length === 0) {
      submittingRef.current = false;
      setIsSubmitting(false);
      setNotice({
        title: 'Duplicate Due Detected',
        message:
          skippedTenants.length === 1
            ? `An identical ${selectedCategory.id === 'other' ? trimmedCustomName : selectedCategory.label} due of ${formatINR(parsedAmount)} for this period already exists for ${skippedTenants[0].name}.`
            : `Identical dues for this category, amount, and period already exist for all ${skippedTenants.length} selected tenants.`,
      });
      return;
    }

    const displayName =
      selectedCategory.id === 'other' ? trimmedCustomName : selectedCategory.label;
    const baseMessage =
      createdTenants.length === 1
        ? `${displayName} due of ${formatINR(parsedAmount)} has been added for ${createdTenants[0].name}.`
        : `${displayName} due of ${formatINR(parsedAmount)} has been added for ${createdTenants.length} tenants.`;
    const skippedNote =
      skippedTenants.length > 0
        ? ` ${skippedTenants.length} duplicate ${skippedTenants.length === 1 ? 'record was' : 'records were'} skipped.`
        : '';

    setSuccessInfo({
      title: createdTenants.length === 1 ? 'Due Added' : 'Dues Added',
      message: `${baseMessage}${skippedNote}`,
    });
  };

  const handleFinishSuccess = () => {
    setSuccessInfo(null);
    submittingRef.current = false;
    setIsSubmitting(false);
    if (returnToTenant && initialTenantId) {
      router.back();
      return;
    }
    setActiveFinanceTab('due');
    router.replace({ pathname: '/(tabs)/finance', params: { section: 'due' } });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="addDueBgGrad" />
      {/* Clean Header matching Screenshot 1 & 3 */}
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
          <Text style={styles.headerTitle}>Add Dues</Text>
        </View>
      </View>

      <KeyboardAwareForm bottomSafeAreaInset={0}>
        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}>
          <View style={styles.formInner}>
            {/* 1. Due Category * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Due Category <Text style={styles.required}>*</Text>
              </Text>
              <Pressable
                onPress={() => setCategorySheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Select Due Category"
                style={({ pressed }) => [
                  styles.inputCard,
                  Boolean(errors.category) && styles.inputCardError,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.inputCardText,
                    !selectedCategory && styles.placeholderText,
                  ]}
                  numberOfLines={1}>
                  {selectedCategory ? selectedCategory.label : 'Select due category'}
                </Text>
                <ChevronDown size={20} color={Colors.light.textMuted} strokeWidth={2} />
              </Pressable>
              {errors.category ? <Text style={styles.errorText}>{errors.category}</Text> : null}
            </View>

            {/* 2. Custom Due Name * (Only shown when Other is selected — Screenshot 3) */}
            {selectedCategory?.id === 'other' ? (
              <View style={styles.field}>
                <Text style={styles.label}>
                  Custom Due Name <Text style={styles.required}>*</Text>
                </Text>
                <KeyboardAwareTextInput
                  value={customDueName}
                  onChangeText={(text) => {
                    setCustomDueName(text);
                    if (errors.customName) {
                      setErrors((prev) => ({ ...prev, customName: undefined }));
                    }
                  }}
                  placeholder="e.g. Gas Bill, Cable TV..."
                  placeholderTextColor={Colors.light.textDisabled}
                  maxLength={MAX_CUSTOM_NAME_LENGTH}
                  accessibilityLabel="Custom Due Name"
                  style={[
                    styles.textInputCard,
                    Boolean(errors.customName) && styles.inputCardError,
                  ]}
                />
                {errors.customName ? (
                  <Text style={styles.errorText}>{errors.customName}</Text>
                ) : null}
              </View>
            ) : null}

            {/* 3. Select Tenants * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Select Tenants <Text style={styles.required}>*</Text>
              </Text>
              <Pressable
                onPress={handleOpenTenantSelector}
                accessibilityRole="button"
                accessibilityLabel="Select Tenants"
                style={({ pressed }) => [
                  styles.inputCard,
                  Boolean(errors.tenants) && styles.inputCardError,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.inputCardText,
                    !tenantsDisplayText && styles.placeholderText,
                  ]}
                  numberOfLines={1}>
                  {tenantsDisplayText || 'Tap to select tenant'}
                </Text>
                <ChevronRight size={20} color={Colors.light.textMuted} strokeWidth={2} />
              </Pressable>
              {errors.tenants ? <Text style={styles.errorText}>{errors.tenants}</Text> : null}
            </View>

            {/* 4. Due Amount * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Due Amount <Text style={styles.required}>*</Text>
              </Text>
              <View
                style={[
                  styles.amountCard,
                  Boolean(errors.amount) && styles.inputCardError,
                ]}>
                <Text style={styles.currencyPrefix}>₹</Text>
                <KeyboardAwareTextInput
                  value={amountText}
                  onChangeText={(raw) => {
                    setAmountText(sanitizeDecimalAmount(raw));
                    if (errors.amount) {
                      setErrors((prev) => ({ ...prev, amount: undefined }));
                    }
                  }}
                  placeholder="0.00"
                  placeholderTextColor={Colors.light.textDisabled}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Due Amount"
                  style={styles.amountInput}
                />
              </View>
              {errors.amount ? <Text style={styles.errorText}>{errors.amount}</Text> : null}
            </View>

            {/* 5. Dues From * & Dues To * side-by-side */}
            <View style={styles.dateRow}>
              <View style={styles.dateCol}>
                <Text style={styles.label}>
                  Dues From <Text style={styles.required}>*</Text>
                </Text>
                <Pressable
                  onPress={() => setActiveDateField('from')}
                  accessibilityRole="button"
                  accessibilityLabel="Select Dues From date"
                  style={({ pressed }) => [
                    styles.dateCard,
                    Boolean(errors.dueFrom) && styles.inputCardError,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.dateCardText,
                      !dueFrom && styles.placeholderText,
                    ]}
                    numberOfLines={1}>
                    {dueFrom ? formatDueDateDisplay(dueFrom) : 'Select date'}
                  </Text>
                  <Calendar size={18} color={Colors.light.textMuted} strokeWidth={1.9} />
                </Pressable>
                {errors.dueFrom ? <Text style={styles.errorText}>{errors.dueFrom}</Text> : null}
              </View>

              <View style={styles.dateCol}>
                <Text style={styles.label}>
                  Dues To <Text style={styles.required}>*</Text>
                </Text>
                <Pressable
                  onPress={() => setActiveDateField('to')}
                  accessibilityRole="button"
                  accessibilityLabel="Select Dues To date"
                  style={({ pressed }) => [
                    styles.dateCard,
                    Boolean(errors.dueTo) && styles.inputCardError,
                    pressed && styles.pressed,
                  ]}>
                  <Text
                    style={[
                      styles.dateCardText,
                      !dueTo && styles.placeholderText,
                    ]}
                    numberOfLines={1}>
                    {dueTo ? formatDueDateDisplay(dueTo) : 'Select date'}
                  </Text>
                  <Calendar size={18} color={Colors.light.textMuted} strokeWidth={1.9} />
                </Pressable>
                {errors.dueTo ? <Text style={styles.errorText}>{errors.dueTo}</Text> : null}
              </View>
            </View>

            {/* 6. Description (Optional) */}
            <View style={styles.field}>
              <Text style={styles.label}>Description</Text>
              <KeyboardAwareTextInput
                value={description}
                onChangeText={setDescription}
                placeholder="What this due is for, and how it was worked out"
                placeholderTextColor={Colors.light.textDisabled}
                multiline
                textAlignVertical="top"
                maxLength={MAX_DESCRIPTION_LENGTH}
                accessibilityLabel="Description"
                style={styles.textArea}
              />
              <View style={styles.descriptionMetaRow}>
                <Text style={styles.descriptionHint}>
                  Shown to the tenant and on the invoice
                </Text>
                <Text style={styles.descriptionCounter}>
                  {description.length}/{MAX_DESCRIPTION_LENGTH}
                </Text>
              </View>
            </View>
          </View>
        </KeyboardAwareScrollView>

        {/* Pinned Bottom Action Button — remains anchored at bottom behind Android keyboard */}
        <View
          style={[
            styles.footer,
            {
              paddingBottom: Math.max(insets.bottom, Spacing.three),
              paddingLeft: Math.max(insets.left, Spacing.three),
              paddingRight: Math.max(insets.right, Spacing.three),
            },
          ]}>
          <View style={styles.footerInner}>
            <Pressable
              onPress={handleSubmit}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Add Dues"
              style={({ pressed }) => [
                styles.submitButton,
                (!isFormReady || isSubmitting) && styles.submitButtonMuted,
                pressed && !isSubmitting && styles.pressed,
              ]}>
              <CalendarPlus size={20} color={Colors.light.surface} strokeWidth={2.1} />
              <Text style={styles.submitText}>
                {isSubmitting ? 'Adding...' : 'Add Dues'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAwareForm>

      <SelectDueCategorySheet
        visible={categorySheetOpen}
        selectedId={categoryId}
        onSelect={handleSelectCategory}
        onClose={() => setCategorySheetOpen(false)}
      />

      <DueDatePickerModal
        visible={activeDateField !== null}
        value={activeDateField === 'from' ? dueFrom : dueTo}
        minDate={activeDateField === 'to' && isValidDateString(dueFrom) ? dueFrom : undefined}
        onConfirm={handleConfirmDate}
        onClose={() => setActiveDateField(null)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />

      <SuccessModal
        visible={successInfo !== null}
        title={successInfo?.title ?? 'Due Added'}
        message={successInfo?.message ?? ''}
        buttonLabel={returnToTenant ? 'Back to Rentbook' : 'View Pending Dues'}
        onConfirm={handleFinishSuccess}
      />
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
    paddingVertical: 14,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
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
  },
  scroll: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  scrollContent: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three + 2,
    paddingBottom: Spacing.four,
  },
  formInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
    gap: 18,
  },
  field: {
    gap: 8,
  },
  label: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  required: {
    color: '#DC2626',
  },
  inputCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
  },
  inputCardText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
  },
  textInputCard: {
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.light.text,
  },
  placeholderText: {
    color: Colors.light.textDisabled,
  },
  amountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    gap: 10,
  },
  currencyPrefix: {
    fontSize: 16,
    fontWeight: '500',
    color: Colors.light.textMuted,
  },
  amountInput: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    fontWeight: '500',
    color: Colors.light.text,
    paddingVertical: 12,
    fontVariant: ['tabular-nums'],
  },
  dateRow: {
    flexDirection: 'row',
    gap: 12,
  },
  dateCol: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  dateCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 52,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
  },
  dateCardText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14.5,
    color: Colors.light.text,
    fontVariant: ['tabular-nums'],
  },
  textArea: {
    minHeight: 112,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#DDE3EE',
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 14,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.light.text,
  },
  descriptionMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: -2,
  },
  descriptionHint: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textMuted,
  },
  descriptionCounter: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textMuted,
    fontVariant: ['tabular-nums'],
  },
  inputCardError: {
    borderColor: Colors.light.expense,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  footer: {
    paddingTop: 12,
    backgroundColor: Colors.light.surface,
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    alignSelf: 'center',
  },
  submitButton: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  submitButtonMuted: {
    backgroundColor: '#A3BCEE',
  },
  submitText: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
