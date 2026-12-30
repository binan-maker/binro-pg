import { useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarPlus, ChevronDown, ChevronRight } from 'lucide-react-native';
import { useMemo, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DateInputField } from '@/components/finance/date-input-field';
import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import {
  SelectionSheet,
  type SelectionOption,
} from '@/components/finance/selection-sheet';
import { SuccessModal } from '@/components/finance/success-modal';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
} from '@/components/ui/keyboard-aware-form';
import { Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  DUE_CATEGORY_OPTIONS,
  type DueCategory,
} from '@/types/home';
import {
  filterByProperty,
  formatINR,
  getTodayDateString,
  isValidDateString,
} from '@/utils/finance';

type FormErrors = {
  category?: string;
  tenantId?: string;
  amount?: string;
  dueFrom?: string;
  dueTo?: string;
};

const CATEGORY_OPTIONS: readonly SelectionOption[] = DUE_CATEGORY_OPTIONS.map((category) => ({
  value: category,
  label: category,
}));

export default function AddNewDueScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tenantId?: string; returnTo?: string }>();
  const initialTenantId = typeof params.tenantId === 'string' ? params.tenantId : null;
  const returnToTenant = params.returnTo === 'tenant' && Boolean(initialTenantId);
  const insets = useSafeAreaInsets();
  const {
    isDemoMode,
    properties,
    tenants,
    selectedPropertyId,
    selectedPropertyLabel,
    addMockDue,
    setActiveFinanceTab,
  } = usePropertySelection();

  const [category, setCategory] = useState<DueCategory | null>(null);
  const [tenantId, setTenantId] = useState<string | null>(initialTenantId);
  const [amountText, setAmountText] = useState('');
  const [dueFrom, setDueFrom] = useState(getTodayDateString());
  const [dueTo, setDueTo] = useState(getTodayDateString());
  const [description, setDescription] = useState('');

  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [tenantSheetOpen, setTenantSheetOpen] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successInfo, setSuccessInfo] = useState<{ tenantName: string; amount: number } | null>(
    null
  );

  const submittingRef = useRef(false);

  const propertyMap = useMemo(
    () => new Map(properties.map((p) => [p.id, p.name])),
    [properties]
  );

  const scopedTenants = useMemo(
    () => (initialTenantId ? tenants : filterByProperty(tenants, selectedPropertyId)),
    [initialTenantId, tenants, selectedPropertyId]
  );

  const tenantOptions: readonly SelectionOption[] = useMemo(
    () =>
      scopedTenants.map((tenant) => ({
        value: tenant.id,
        label: `${tenant.name} — Room ${tenant.roomNumber}`,
        subtitle: `${tenant.bedLabel} · ${propertyMap.get(tenant.propertyId) ?? 'Property'}`,
      })),
    [scopedTenants, propertyMap]
  );

  const selectedTenant = useMemo(
    () => scopedTenants.find((t) => t.id === tenantId) ?? null,
    [scopedTenants, tenantId]
  );

  const handleSubmit = () => {
    if (submittingRef.current) return;

    const nextErrors: FormErrors = {};
    if (!category) {
      nextErrors.category = 'Please select a due category.';
    }
    if (!selectedTenant) {
      nextErrors.tenantId = 'Please select a tenant and room.';
    }
    const parsedAmount = Number(amountText.replace(/,/g, '').trim());
    if (!amountText.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = 'Enter a valid amount greater than 0.';
    }
    if (!isValidDateString(dueFrom)) {
      nextErrors.dueFrom = 'Enter a valid Due From date (YYYY-MM-DD).';
    }
    if (!isValidDateString(dueTo)) {
      nextErrors.dueTo = 'Enter a valid Due To date (YYYY-MM-DD).';
    } else if (isValidDateString(dueFrom) && dueTo < dueFrom) {
      nextErrors.dueTo = 'Due To date cannot be earlier than Due From.';
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0 || !category || !selectedTenant) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    addMockDue({
      category,
      tenantId: selectedTenant.id,
      propertyId: selectedTenant.propertyId,
      amount: parsedAmount,
      dueFrom: dueFrom.trim(),
      dueTo: dueTo.trim(),
      description,
    });

    setSuccessInfo({ tenantName: selectedTenant.name, amount: parsedAmount });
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
      <KeyboardAwareForm bottomSafeAreaInset={0}>
        <View style={styles.container}>
          <FinanceFormScreenHeader
            title="Add New Due"
            subtitle={`Scope: ${selectedPropertyLabel}`}
            onBack={() => router.back()}
          />

          <KeyboardAwareScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}>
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
                  styles.selectTrigger,
                  Boolean(errors.category) && styles.inputError,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.selectText,
                    !category && styles.placeholderText,
                  ]}
                  numberOfLines={1}>
                  {category ?? 'Select due category'}
                </Text>
                <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>
              {errors.category ? <Text style={styles.errorText}>{errors.category}</Text> : null}
            </View>

            {/* 2. Tenant / Room * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Tenant / Room <Text style={styles.required}>*</Text>
              </Text>
              <Pressable
                onPress={() => setTenantSheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Select Tenant or Room"
                style={({ pressed }) => [
                  styles.selectTrigger,
                  Boolean(errors.tenantId) && styles.inputError,
                  pressed && styles.pressed,
                ]}>
                <Text
                  style={[
                    styles.selectText,
                    !selectedTenant && styles.placeholderText,
                  ]}
                  numberOfLines={1}>
                  {selectedTenant
                    ? `${selectedTenant.name} — Room ${selectedTenant.roomNumber}`
                    : 'Select tenant / room'}
                </Text>
                <ChevronRight size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>
              {errors.tenantId ? <Text style={styles.errorText}>{errors.tenantId}</Text> : null}
            </View>

            {/* 3. Due Amount * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Due Amount <Text style={styles.required}>*</Text>
              </Text>
              <View style={[styles.amountInputWrap, Boolean(errors.amount) && styles.inputError]}>
                <Text style={styles.currencyPrefix}>₹</Text>
                <TextInput
                  value={amountText}
                  onChangeText={(text) => {
                    setAmountText(text);
                    if (errors.amount) {
                      setErrors((prev) => ({ ...prev, amount: undefined }));
                    }
                  }}
                  placeholder="Enter amount"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Due Amount"
                  style={styles.amountInput}
                />
              </View>
              {errors.amount ? <Text style={styles.errorText}>{errors.amount}</Text> : null}
            </View>

            {/* 4 & 5. Due From * and Due To * side-by-side */}
            <View style={styles.dateRow}>
              <View style={styles.dateCol}>
                <DateInputField
                  label="Due From"
                  required
                  compact
                  value={dueFrom}
                  onChange={(value) => {
                    setDueFrom(value);
                    if (errors.dueFrom) {
                      setErrors((prev) => ({ ...prev, dueFrom: undefined }));
                    }
                  }}
                  error={errors.dueFrom}
                />
              </View>

              <View style={styles.dateCol}>
                <DateInputField
                  label="Due To"
                  required
                  compact
                  value={dueTo}
                  onChange={(value) => {
                    setDueTo(value);
                    if (errors.dueTo) {
                      setErrors((prev) => ({ ...prev, dueTo: undefined }));
                    }
                  }}
                  error={errors.dueTo}
                />
              </View>
            </View>

            {/* 6. Description (Optional) */}
            <View style={styles.field}>
              <Text style={styles.label}>Description (Optional)</Text>
              <TextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Add optional notes about this due"
                placeholderTextColor={Colors.light.textMuted}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
                accessibilityLabel="Description"
                style={styles.textArea}
              />
            </View>

            {isDemoMode ? (
              <Text style={styles.mockNote}>
                Demo mode · Submitting saves this due only in temporary mock state.
              </Text>
            ) : null}
          </KeyboardAwareScrollView>

          <View
            style={[
              styles.bottomBar,
              { paddingBottom: Math.max(insets.bottom, Spacing.three) },
            ]}>
            <Pressable
              onPress={handleSubmit}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Add Dues"
              style={({ pressed }) => [
                styles.submitButton,
                isSubmitting && styles.submitDisabled,
                pressed && !isSubmitting && styles.pressed,
              ]}>
              <CalendarPlus size={18} color={Colors.light.surface} strokeWidth={2.2} />
              <Text style={styles.submitText}>
                {isSubmitting ? 'Saving...' : 'Add Dues'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAwareForm>

      <SelectionSheet
        visible={categorySheetOpen}
        title="Select Due Category"
        options={CATEGORY_OPTIONS}
        selectedValue={category}
        onSelect={(val) => {
          setCategory(val as DueCategory);
          setErrors((prev) => ({ ...prev, category: undefined }));
        }}
        onClose={() => setCategorySheetOpen(false)}
      />

      <SelectionSheet
        visible={tenantSheetOpen}
        title="Select Tenant / Room"
        options={tenantOptions}
        selectedValue={tenantId}
        onSelect={(val) => {
          setTenantId(val);
          setErrors((prev) => ({ ...prev, tenantId: undefined }));
        }}
        onClose={() => setTenantSheetOpen(false)}
        emptyTitle="No tenants available"
        emptyMessage={
          isDemoMode
            ? 'No mock tenants exist under the currently selected property.'
            : 'No tenants exist under the currently selected property.'
        }
      />

      <SuccessModal
        visible={successInfo !== null}
        title="Due Added (Mock)"
        message={
          successInfo
            ? `Added ${formatINR(successInfo.amount)} due for ${successInfo.tenantName} to the mock Dues list.`
            : ''
        }
        buttonLabel={returnToTenant ? 'Back to Rentbook' : 'Back to Dues'}
        onConfirm={handleFinishSuccess}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: Colors.light.background,
    alignItems: 'center',
  },
  flex: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
  },
  container: {
    flex: 1,
    width: '100%',
    maxWidth: MaxContentWidth,
    paddingHorizontal: Spacing.three,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingTop: Spacing.two,
    paddingBottom: Spacing.four,
    gap: Spacing.three,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: '600',
    color: Colors.light.text,
  },
  required: {
    color: Colors.light.expenseText,
  },
  selectTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
  },
  selectText: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
  },
  placeholderText: {
    color: Colors.light.textMuted,
  },
  amountInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: Spacing.three,
    gap: 8,
  },
  currencyPrefix: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  amountInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
    paddingVertical: 10,
    fontVariant: ['tabular-nums'],
  },
  dateRow: {
    flexDirection: 'row',
    gap: 12,
  },
  dateCol: {
    flex: 1,
    minWidth: 0,
  },
  textArea: {
    minHeight: 108,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    fontSize: 15,
    color: Colors.light.text,
  },
  inputError: {
    borderColor: Colors.light.expense,
    borderWidth: 1,
  },
  errorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  mockNote: {
    fontSize: 12.5,
    lineHeight: 18,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    paddingTop: Spacing.one,
  },
  bottomBar: {
    paddingTop: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    backgroundColor: Colors.light.background,
  },
  submitButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.two,
    minHeight: 50,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
  },
  submitDisabled: {
    opacity: 0.6,
  },
  submitText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.74,
  },
});
