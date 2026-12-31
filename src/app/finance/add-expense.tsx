import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import {
  Banknote,
  Camera,
  ChevronDown,
  CreditCard,
  ImagePlus,
  PlusCircle,
  Trash2,
} from 'lucide-react-native';
import { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { DateInputField } from '@/components/finance/date-input-field';
import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { SelectionSheet } from '@/components/finance/selection-sheet';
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
import type { PaymentThroughOption } from '@/types/home';
import { getTodayDateString, isValidDateString } from '@/utils/finance';

type FormErrors = {
  category?: string;
  amount?: string;
  paymentThrough?: string;
  paidOn?: string;
  paidBy?: string;
  paidTo?: string;
};

const PAYMENT_THROUGH_OPTIONS: readonly PaymentThroughOption[] = ['Online', 'Cash'];

export default function AddNewExpenseScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { selectedPropertyLabel } = usePropertySelection();

  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [paymentThrough, setPaymentThrough] = useState<PaymentThroughOption | null>(null);
  const [transactionId, setTransactionId] = useState('');
  const [paidOn, setPaidOn] = useState(getTodayDateString());
  const [paidBy, setPaidBy] = useState('');
  const [paidTo, setPaidTo] = useState('');
  const [description, setDescription] = useState('');
  const [receiptUri, setReceiptUri] = useState<string | null>(null);

  const [errors, setErrors] = useState<FormErrors>({});
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const handlePickFromLibrary = async () => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setNotice({
          title: 'Photo Access Required',
          message: 'Please allow media library access to attach a bill or receipt image.',
        });
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setReceiptUri(result.assets[0].uri);
      }
    } catch {
      setNotice({
        title: 'Unable to Select Image',
        message: 'Image selection is not available on this device or browser.',
      });
    }
  };

  const handleTakePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setNotice({
          title: 'Camera Access Required',
          message: 'Please allow camera access to capture a photo of the bill or receipt.',
        });
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        allowsEditing: false,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        setReceiptUri(result.assets[0].uri);
      }
    } catch {
      setNotice({
        title: 'Camera Unavailable',
        message: 'Camera capture is not supported on this device or browser.',
      });
    }
  };

  const handleSubmit = () => {
    const nextErrors: FormErrors = {
      category: 'Expense categories are awaiting approval and must be configured first.',
    };

    const parsedAmount = Number(amountText.replace(/,/g, '').trim());
    if (!amountText.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      nextErrors.amount = 'Enter a valid amount greater than 0.';
    }
    if (!paymentThrough) {
      nextErrors.paymentThrough = 'Please select Online or Cash.';
    }
    if (!isValidDateString(paidOn)) {
      nextErrors.paidOn = 'Enter a valid Paid On date (YYYY-MM-DD).';
    }
    if (!paidBy.trim()) {
      nextErrors.paidBy = 'Please enter who paid this expense.';
    }
    if (!paidTo.trim()) {
      nextErrors.paidTo = 'Please enter who received this payment.';
    }

    setErrors(nextErrors);

    setNotice({
      title: 'Expense Category Required',
      message:
        'The approved expense category list has not been defined yet in PLAN.md §4.4. To avoid saving fake categories, this form cannot submit until the official categories are configured.',
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="addExpenseBgGrad" />
      <KeyboardAwareForm bottomSafeAreaInset={0}>
        <View style={styles.container}>
          <FinanceFormScreenHeader
            title="Add New Expense"
            subtitle={`Scope: ${selectedPropertyLabel}`}
            onBack={() => router.back()}
          />

          <KeyboardAwareScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}>
            {/* 1. Expense Category * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Expense Category <Text style={styles.required}>*</Text>
              </Text>
              <Pressable
                onPress={() => setCategorySheetOpen(true)}
                accessibilityRole="button"
                accessibilityLabel="Select Expense Category (awaiting approval)"
                style={({ pressed }) => [
                  styles.selectTrigger,
                  Boolean(errors.category) && styles.inputError,
                  pressed && styles.pressed,
                ]}>
                <Text style={[styles.selectText, styles.placeholderText]} numberOfLines={1}>
                  Categories awaiting approval
                </Text>
                <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              </Pressable>
              {errors.category ? <Text style={styles.errorText}>{errors.category}</Text> : null}
            </View>

            {/* 2. Amount * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Amount <Text style={styles.required}>*</Text>
              </Text>
              <View style={[styles.amountInputWrap, Boolean(errors.amount) && styles.inputError]}>
                <Text style={styles.currencyPrefix}>₹</Text>
                <KeyboardAwareTextInput
                  value={amountText}
                  onChangeText={(text) => {
                    setAmountText(text);
                    if (errors.amount) setErrors((prev) => ({ ...prev, amount: undefined }));
                  }}
                  placeholder="Enter amount"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="decimal-pad"
                  accessibilityLabel="Expense Amount"
                  style={styles.amountInput}
                />
              </View>
              {errors.amount ? <Text style={styles.errorText}>{errors.amount}</Text> : null}
            </View>

            {/* 3. Payment Through * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Payment Through <Text style={styles.required}>*</Text>
              </Text>
              <View style={styles.optionRow}>
                {PAYMENT_THROUGH_OPTIONS.map((option) => {
                  const selected = paymentThrough === option;
                  const IconComponent = option === 'Online' ? CreditCard : Banknote;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => {
                        setPaymentThrough(option);
                        if (errors.paymentThrough) {
                          setErrors((prev) => ({ ...prev, paymentThrough: undefined }));
                        }
                      }}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: selected }}
                      style={({ pressed }) => [
                        styles.methodCard,
                        selected && styles.methodCardSelected,
                        pressed && styles.pressed,
                      ]}>
                      <IconComponent
                        size={18}
                        color={selected ? Colors.light.primary : Colors.light.textSecondary}
                        strokeWidth={2}
                      />
                      <Text
                        style={[
                          styles.methodText,
                          selected && styles.methodTextSelected,
                        ]}>
                        {option}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {errors.paymentThrough ? (
                <Text style={styles.errorText}>{errors.paymentThrough}</Text>
              ) : null}
            </View>

            {/* 4. Transaction ID (Optional) */}
            <View style={styles.field}>
              <Text style={styles.label}>Transaction ID (Optional)</Text>
              <KeyboardAwareTextInput
                value={transactionId}
                onChangeText={setTransactionId}
                placeholder="Enter UTR / Reference Number"
                placeholderTextColor={Colors.light.textMuted}
                autoCapitalize="characters"
                accessibilityLabel="Transaction ID"
                style={styles.textInput}
              />
            </View>

            {/* 5. Paid On * */}
            <DateInputField
              label="Paid On"
              required
              value={paidOn}
              onChange={(value) => {
                setPaidOn(value);
                if (errors.paidOn) setErrors((prev) => ({ ...prev, paidOn: undefined }));
              }}
              error={errors.paidOn}
            />

            {/* 6. Paid By * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Paid By <Text style={styles.required}>*</Text>
              </Text>
              <KeyboardAwareTextInput
                value={paidBy}
                onChangeText={(text) => {
                  setPaidBy(text);
                  if (errors.paidBy) setErrors((prev) => ({ ...prev, paidBy: undefined }));
                }}
                placeholder="Enter name"
                placeholderTextColor={Colors.light.textMuted}
                accessibilityLabel="Paid By"
                style={[styles.textInput, Boolean(errors.paidBy) && styles.inputError]}
              />
              {errors.paidBy ? <Text style={styles.errorText}>{errors.paidBy}</Text> : null}
            </View>

            {/* 7. Paid To * */}
            <View style={styles.field}>
              <Text style={styles.label}>
                Paid To <Text style={styles.required}>*</Text>
              </Text>
              <KeyboardAwareTextInput
                value={paidTo}
                onChangeText={(text) => {
                  setPaidTo(text);
                  if (errors.paidTo) setErrors((prev) => ({ ...prev, paidTo: undefined }));
                }}
                placeholder="Enter payee or vendor name"
                placeholderTextColor={Colors.light.textMuted}
                accessibilityLabel="Paid To"
                style={[styles.textInput, Boolean(errors.paidTo) && styles.inputError]}
              />
              {errors.paidTo ? <Text style={styles.errorText}>{errors.paidTo}</Text> : null}
            </View>

            {/* 8. Description (Optional) */}
            <View style={styles.field}>
              <Text style={styles.label}>Description (Optional)</Text>
              <KeyboardAwareTextInput
                value={description}
                onChangeText={setDescription}
                placeholder="Add optional expense notes"
                placeholderTextColor={Colors.light.textMuted}
                multiline
                numberOfLines={3}
                textAlignVertical="top"
                accessibilityLabel="Description"
                style={styles.textArea}
              />
            </View>

            {/* 9. Bill / Receipt Upload (Optional) */}
            <View style={styles.field}>
              <Text style={styles.label}>Bill / Receipt Upload (Optional)</Text>
              {receiptUri ? (
                <View style={styles.receiptPreviewCard}>
                  <Image
                    source={{ uri: receiptUri }}
                    style={styles.receiptImage}
                    contentFit="cover"
                  />
                  <Pressable
                    onPress={() => setReceiptUri(null)}
                    accessibilityRole="button"
                    accessibilityLabel="Remove receipt image"
                    style={({ pressed }) => [styles.removeReceiptBtn, pressed && styles.pressed]}>
                    <Trash2 size={16} color={Colors.light.expense} strokeWidth={2} />
                    <Text style={styles.removeReceiptText}>Remove Receipt</Text>
                  </Pressable>
                </View>
              ) : (
                <View style={styles.uploadRow}>
                  <Pressable
                    onPress={handlePickFromLibrary}
                    accessibilityRole="button"
                    accessibilityLabel="Choose receipt from gallery"
                    style={({ pressed }) => [styles.uploadTile, pressed && styles.pressed]}>
                    <View style={styles.uploadIconCircle}>
                      <ImagePlus size={20} color={Colors.light.primary} strokeWidth={2} />
                    </View>
                    <Text style={styles.uploadBtnText}>Choose Image</Text>
                    <Text style={styles.uploadHint}>From gallery</Text>
                  </Pressable>

                  <Pressable
                    onPress={handleTakePhoto}
                    accessibilityRole="button"
                    accessibilityLabel="Take photo of receipt"
                    style={({ pressed }) => [styles.uploadTile, pressed && styles.pressed]}>
                    <View style={styles.uploadIconCircle}>
                      <Camera size={20} color={Colors.light.primary} strokeWidth={2} />
                    </View>
                    <Text style={styles.uploadBtnText}>Take Photo</Text>
                    <Text style={styles.uploadHint}>Use camera</Text>
                  </Pressable>
                </View>
              )}
            </View>
          </KeyboardAwareScrollView>

          <View
            style={[
              styles.bottomBar,
              { paddingBottom: Math.max(insets.bottom, Spacing.three) },
            ]}>
            <Pressable
              onPress={handleSubmit}
              accessibilityRole="button"
              accessibilityLabel="Add Expense"
              style={({ pressed }) => [styles.submitButton, pressed && styles.pressed]}>
              <PlusCircle size={18} color={Colors.light.surface} strokeWidth={2.2} />
              <Text style={styles.submitText}>Add Expense</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAwareForm>

      <SelectionSheet
        visible={categorySheetOpen}
        title="Expense Category"
        options={[]}
        selectedValue={null}
        onSelect={() => {}}
        onClose={() => setCategorySheetOpen(false)}
        emptyTitle="Categories awaiting approval"
        emptyMessage="The approved expense category list has not yet been finalized in PLAN.md §4.4. Once approved, categories will appear here for selection."
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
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
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
    borderWidth: 1,
    borderColor: Colors.light.outline,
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
  optionRow: {
    flexDirection: 'row',
    gap: Spacing.two + 4,
  },
  methodCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    paddingVertical: 10,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
  },
  methodCardSelected: {
    backgroundColor: Colors.light.primaryMuted,
    borderColor: Colors.light.primary,
    borderWidth: 1,
  },
  methodText: {
    fontSize: 15,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  methodTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  textInput: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: Spacing.three,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
  },
  textArea: {
    minHeight: 96,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: Spacing.three,
    paddingVertical: 14,
    fontSize: 15,
    color: Colors.light.text,
  },
  uploadRow: {
    flexDirection: 'row',
    gap: Spacing.two + 4,
  },
  uploadTile: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 18,
    paddingHorizontal: Spacing.two,
    borderRadius: 16,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: Colors.light.primary,
    backgroundColor: Colors.light.primaryMuted,
  },
  uploadIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  uploadBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  uploadHint: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
  },
  receiptPreviewCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    overflow: 'hidden',
  },
  receiptImage: {
    width: '100%',
    height: 180,
  },
  removeReceiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  removeReceiptText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.expenseText,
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
  bottomBar: {
    paddingTop: Spacing.two + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    backgroundColor: BrandedBackground.baseColor,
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
  submitText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.74,
  },
});
