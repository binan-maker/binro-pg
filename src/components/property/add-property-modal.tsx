import { Check, ChevronDown, ChevronUp, Home, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  useKeyboardAwareForm,
} from '@/components/ui/keyboard-aware-form';
import { Colors, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  MAX_OWNER_NAME_LENGTH,
  MAX_PROPERTY_NAME_LENGTH,
  OWNER_PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  PROPERTY_TYPE_OPTIONS,
  areRequiredPropertyFieldsValid,
  filterOwnerPhoneInput,
  filterPincodeInput,
  validatePropertyForm,
  type PropertyFormField,
  type PropertyFormFieldErrors,
} from '@/lib/property-form';
import type { AddPropertyInput, MockProperty, PropertyType } from '@/types/home';

export type AddPropertyModalProps = {
  visible: boolean;
  onClose: () => void;
  onSubmitProperty: (input: AddPropertyInput) => MockProperty | Promise<MockProperty>;
};

/**
 * Root-level host that renders the single shared AddPropertyModal instance
 * driven by PropertyContext.
 */
export function AddPropertyModalHost() {
  const { isAddPropertyModalOpen, closeAddPropertyModal, addProperty } = usePropertySelection();

  return (
    <AddPropertyModal
      visible={isAddPropertyModalOpen}
      onClose={closeAddPropertyModal}
      onSubmitProperty={addProperty}
    />
  );
}

/**
 * Shared centered modal overlay for adding a new property without navigating away
 * from the active tab. Unmounts form state when hidden so reopening starts fresh.
 */
export function AddPropertyModal({
  visible,
  onClose,
  onSubmitProperty,
}: AddPropertyModalProps) {
  const insets = useSafeAreaInsets();
  const backHandlerRef = useRef<(() => void) | null>(null);

  const handleRequestClose = useCallback(() => {
    if (backHandlerRef.current) {
      backHandlerRef.current();
      return;
    }
    onClose();
  }, [onClose]);

  if (!visible) {
    return null;
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={handleRequestClose}>
      <KeyboardAwareForm bottomSafeAreaInset={insets.bottom}>
        <AddPropertyModalBody
          onClose={onClose}
          onSubmitProperty={onSubmitProperty}
          backHandlerRef={backHandlerRef}
        />
      </KeyboardAwareForm>
    </Modal>
  );
}

type AddPropertyModalBodyProps = {
  onClose: () => void;
  onSubmitProperty: (input: AddPropertyInput) => MockProperty | Promise<MockProperty>;
  backHandlerRef: { current: (() => void) | null };
};

function AddPropertyModalBody({
  onClose,
  onSubmitProperty,
  backHandlerRef,
}: AddPropertyModalBodyProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { isKeyboardVisible, scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();

  const isCompact = windowWidth < 360 || windowHeight < 680;
  const horizontalMargin = Math.max(Spacing.three, Math.max(insets.left, insets.right) + 12);
  const topMargin = Math.max(insets.top + Spacing.two, Spacing.three);
  const bottomMargin = Math.max(insets.bottom + Spacing.two, Spacing.three);

  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [propertyType, setPropertyType] = useState<PropertyType | null>(null);
  const [pincode, setPincode] = useState('');

  const [isTypeMenuOpen, setIsTypeMenuOpen] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<PropertyFormFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const fieldPositionsRef = useRef<Partial<Record<PropertyFormField, number>>>({});

  const nameInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const ownerNameInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const ownerPhoneInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const pincodeInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const requiredFieldsReady = areRequiredPropertyFieldsValid({ name, pincode });
  const isSubmitDisabled = isSubmitting || !requiredFieldsReady;

  const dismissAndClose = useCallback(() => {
    if (submittingRef.current) {
      return;
    }
    Keyboard.dismiss();
    setIsTypeMenuOpen(false);
    onClose();
  }, [onClose]);

  const handleBackAction = useCallback(() => {
    if (submittingRef.current) {
      return;
    }
    if (isTypeMenuOpen) {
      setIsTypeMenuOpen(false);
      return;
    }
    if (isKeyboardVisible) {
      Keyboard.dismiss();
      return;
    }
    onClose();
  }, [isTypeMenuOpen, isKeyboardVisible, onClose]);

  useEffect(() => {
    backHandlerRef.current = handleBackAction;
    return () => {
      if (backHandlerRef.current === handleBackAction) {
        backHandlerRef.current = null;
      }
    };
  }, [backHandlerRef, handleBackAction]);

  const recordFieldPosition = (field: PropertyFormField, y: number) => {
    fieldPositionsRef.current[field] = y;
  };

  const focusAndScrollToField = (field: PropertyFormField) => {
    const fieldY = fieldPositionsRef.current[field];
    if (typeof fieldY === 'number') {
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, fieldY - 12),
        animated: true,
      });
    }

    if (field === 'name') {
      nameInputRef.current?.focus();
    } else if (field === 'ownerName') {
      ownerNameInputRef.current?.focus();
    } else if (field === 'ownerPhone') {
      ownerPhoneInputRef.current?.focus();
    } else if (field === 'type') {
      setIsTypeMenuOpen(true);
    } else if (field === 'pincode') {
      pincodeInputRef.current?.focus();
    }
  };

  const handleChangeName = (text: string) => {
    setName(text);
    setSubmitError(null);
    if (fieldErrors.name) {
      setFieldErrors((prev) => ({ ...prev, name: undefined }));
    }
  };

  const handleChangeOwnerName = (text: string) => {
    setOwnerName(text);
    setSubmitError(null);
    if (fieldErrors.ownerName) {
      setFieldErrors((prev) => ({ ...prev, ownerName: undefined }));
    }
  };

  const handleChangeOwnerPhone = (raw: string) => {
    const filtered = filterOwnerPhoneInput(raw);
    setOwnerPhone(filtered.digits);
    setSubmitError(null);

    if (filtered.rejectedNonDigit) {
      setFieldErrors((prev) => ({
        ...prev,
        ownerPhone: 'Owner phone number must contain digits only.',
      }));
    } else if (filtered.exceededMaxLength) {
      setFieldErrors((prev) => ({
        ...prev,
        ownerPhone: `Owner phone number must be exactly ${OWNER_PHONE_DIGIT_LENGTH} digits.`,
      }));
    } else if (fieldErrors.ownerPhone) {
      setFieldErrors((prev) => ({ ...prev, ownerPhone: undefined }));
    }
  };

  const handleSelectType = (option: PropertyType) => {
    setPropertyType((prev) => (prev === option ? null : option));
    setIsTypeMenuOpen(false);
    setSubmitError(null);
    if (fieldErrors.type) {
      setFieldErrors((prev) => ({ ...prev, type: undefined }));
    }
  };

  const handleClearType = () => {
    setPropertyType(null);
    setSubmitError(null);
    if (fieldErrors.type) {
      setFieldErrors((prev) => ({ ...prev, type: undefined }));
    }
  };

  const handleChangePincode = (raw: string) => {
    const filtered = filterPincodeInput(raw);
    setPincode(filtered.digits);
    setSubmitError(null);

    if (filtered.rejectedNonDigit) {
      setFieldErrors((prev) => ({
        ...prev,
        pincode: 'Pincode must contain digits only.',
      }));
    } else if (filtered.exceededMaxLength) {
      setFieldErrors((prev) => ({
        ...prev,
        pincode: `Pincode must be exactly ${PINCODE_DIGIT_LENGTH} digits.`,
      }));
    } else if (fieldErrors.pincode) {
      setFieldErrors((prev) => ({ ...prev, pincode: undefined }));
    }
  };

  const handleSubmit = async () => {
    if (submittingRef.current) {
      return;
    }

    setSubmitError(null);
    const validation = validatePropertyForm({
      name,
      ownerName,
      ownerPhone,
      type: propertyType,
      pincode,
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      requestAnimationFrame(() => {
        focusAndScrollToField(validation.firstInvalidField);
      });
      return;
    }

    setFieldErrors({});
    setIsTypeMenuOpen(false);
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      await onSubmitProperty(validation.value);
      Keyboard.dismiss();
      onClose();
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message
          : 'Could not add property right now. Please check the details and try again.';
      setSubmitError(message);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <View
      style={[
        styles.backdrop,
        {
          paddingHorizontal: horizontalMargin,
          paddingTop: topMargin,
          paddingBottom: isKeyboardVisible ? Spacing.two : bottomMargin,
        },
      ]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleBackAction}
        accessibilityLabel="Dismiss Add New Property modal"
      />

      <View
        accessibilityViewIsModal
        style={[styles.card, isCompact && styles.cardCompact]}>
        <View style={[styles.header, isCompact && styles.headerCompact]}>
          <View style={styles.headerLeft}>
            <View style={styles.headerIconWrap}>
              <Home size={20} color={Colors.light.primary} strokeWidth={2.1} />
            </View>
            <Text style={styles.title} accessibilityRole="header">
              Add New Property
            </Text>
          </View>

          <Pressable
            onPress={dismissAndClose}
            disabled={isSubmitting}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Add New Property modal"
            style={({ pressed }) => [
              styles.closeButton,
              isSubmitting && styles.controlDisabled,
              pressed && !isSubmitting && styles.pressed,
            ]}>
            <X size={20} color={Colors.light.textSecondary} strokeWidth={2} />
          </Pressable>
        </View>

        <KeyboardAwareScrollView
          scrollViewRef={scrollViewRef}
          style={styles.formScroll}
          contentContainerStyle={[
            styles.formContent,
            isCompact && styles.formContentCompact,
          ]}>
          {/* 1. Property Name (Required) */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('name', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>
              Property Name <Text style={styles.requiredMark}>*</Text>
            </Text>
            <TextInput
              ref={nameInputRef}
              value={name}
              onChangeText={handleChangeName}
              onFocus={() => {
                setIsTypeMenuOpen(false);
                scrollInputIntoView(nameInputRef);
              }}
              onBlur={() => clearFocusedInput(nameInputRef)}
              placeholder="Enter property name"
              placeholderTextColor="#94A3B8"
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={MAX_PROPERTY_NAME_LENGTH}
              editable={!isSubmitting}
              returnKeyType="next"
              onSubmitEditing={() => ownerNameInputRef.current?.focus()}
              accessibilityLabel="Property Name, required"
              style={[
                styles.input,
                fieldErrors.name ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            {fieldErrors.name ? (
              <Text style={styles.fieldErrorText} accessibilityRole="alert">
                {fieldErrors.name}
              </Text>
            ) : null}
          </View>

          {/* 2. Owner Name (Optional) */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('ownerName', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>Owner Name</Text>
            <TextInput
              ref={ownerNameInputRef}
              value={ownerName}
              onChangeText={handleChangeOwnerName}
              onFocus={() => {
                setIsTypeMenuOpen(false);
                scrollInputIntoView(ownerNameInputRef);
              }}
              onBlur={() => clearFocusedInput(ownerNameInputRef)}
              placeholder="Enter owner name"
              placeholderTextColor="#94A3B8"
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={MAX_OWNER_NAME_LENGTH}
              editable={!isSubmitting}
              returnKeyType="next"
              onSubmitEditing={() => ownerPhoneInputRef.current?.focus()}
              accessibilityLabel="Owner Name, optional"
              style={[
                styles.input,
                fieldErrors.ownerName ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            {fieldErrors.ownerName ? (
              <Text style={styles.fieldErrorText} accessibilityRole="alert">
                {fieldErrors.ownerName}
              </Text>
            ) : null}
          </View>

          {/* 3. Owner Phone No (Optional) */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('ownerPhone', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>Owner Phone No</Text>
            <TextInput
              ref={ownerPhoneInputRef}
              value={ownerPhone}
              onChangeText={handleChangeOwnerPhone}
              onFocus={() => {
                setIsTypeMenuOpen(false);
                scrollInputIntoView(ownerPhoneInputRef);
              }}
              onBlur={() => clearFocusedInput(ownerPhoneInputRef)}
              placeholder="10-digit mobile number"
              placeholderTextColor="#94A3B8"
              keyboardType="phone-pad"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={OWNER_PHONE_DIGIT_LENGTH}
              editable={!isSubmitting}
              returnKeyType="next"
              onSubmitEditing={() => pincodeInputRef.current?.focus()}
              accessibilityLabel="Owner Phone Number, optional, 10 digits"
              style={[
                styles.input,
                fieldErrors.ownerPhone ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            {fieldErrors.ownerPhone ? (
              <Text style={styles.fieldErrorText} accessibilityRole="alert">
                {fieldErrors.ownerPhone}
              </Text>
            ) : null}
          </View>

          {/* 4. Property Type (Optional dropdown: PG, Flat, House) */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('type', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>Property Type</Text>
            <View
              style={[
                styles.dropdownTrigger,
                isTypeMenuOpen && styles.dropdownTriggerOpen,
                fieldErrors.type ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}>
              <Pressable
                onPress={() => {
                  Keyboard.dismiss();
                  setIsTypeMenuOpen((prev) => !prev);
                }}
                disabled={isSubmitting}
                accessibilityRole="button"
                accessibilityLabel={
                  propertyType
                    ? `Property Type: ${propertyType}. Tap to change.`
                    : 'Select Property Type, optional'
                }
                accessibilityState={{ expanded: isTypeMenuOpen, disabled: isSubmitting }}
                style={styles.dropdownTriggerMain}>
                <Text
                  style={[
                    styles.dropdownValueText,
                    !propertyType && styles.dropdownPlaceholderText,
                  ]}>
                  {propertyType ?? 'Select property type'}
                </Text>
                {isTypeMenuOpen ? (
                  <ChevronUp size={18} color={Colors.light.primary} strokeWidth={2.2} />
                ) : (
                  <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2.2} />
                )}
              </Pressable>

              {propertyType && !isSubmitting ? (
                <Pressable
                  onPress={handleClearType}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Clear selected property type"
                  style={({ pressed }) => [styles.clearTypeButton, pressed && styles.pressed]}>
                  <X size={15} color={Colors.light.textSecondary} strokeWidth={2.2} />
                </Pressable>
              ) : null}
            </View>

            {isTypeMenuOpen ? (
              <View style={styles.dropdownMenu} accessibilityRole="menu">
                {PROPERTY_TYPE_OPTIONS.map((option, index) => {
                  const selected = propertyType === option;
                  const isLast = index === PROPERTY_TYPE_OPTIONS.length - 1;
                  return (
                    <Pressable
                      key={option}
                      onPress={() => handleSelectType(option)}
                      accessibilityRole="menuitem"
                      accessibilityState={{ selected }}
                      style={({ pressed }) => [
                        styles.dropdownOption,
                        selected && styles.dropdownOptionSelected,
                        !isLast && styles.dropdownDivider,
                        pressed && styles.dropdownOptionPressed,
                      ]}>
                      <Text
                        style={[
                          styles.dropdownOptionText,
                          selected && styles.dropdownOptionTextSelected,
                        ]}>
                        {option}
                      </Text>
                      {selected ? (
                        <Check size={16} color={Colors.light.primary} strokeWidth={2.4} />
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {fieldErrors.type ? (
              <Text style={styles.fieldErrorText} accessibilityRole="alert">
                {fieldErrors.type}
              </Text>
            ) : null}
          </View>

          {/* 5. Pincode (Required) */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('pincode', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>
              Pincode <Text style={styles.requiredMark}>*</Text>
            </Text>
            <TextInput
              ref={pincodeInputRef}
              value={pincode}
              onChangeText={handleChangePincode}
              onFocus={() => {
                setIsTypeMenuOpen(false);
                scrollInputIntoView(pincodeInputRef);
              }}
              onBlur={() => clearFocusedInput(pincodeInputRef)}
              placeholder="6-digit pincode"
              placeholderTextColor="#94A3B8"
              keyboardType="number-pad"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={PINCODE_DIGIT_LENGTH}
              editable={!isSubmitting}
              returnKeyType="done"
              onSubmitEditing={() => {
                if (!isSubmitDisabled) {
                  void handleSubmit();
                }
              }}
              accessibilityLabel="Pincode, required, 6 digits"
              style={[
                styles.input,
                fieldErrors.pincode ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            {fieldErrors.pincode ? (
              <Text style={styles.fieldErrorText} accessibilityRole="alert">
                {fieldErrors.pincode}
              </Text>
            ) : null}
          </View>

          {submitError ? (
            <View style={styles.submitErrorBanner} accessibilityRole="alert">
              <Text style={styles.submitErrorText}>{submitError}</Text>
            </View>
          ) : null}
        </KeyboardAwareScrollView>

        <View style={[styles.footer, isCompact && styles.footerCompact]}>
          <Pressable
            onPress={() => {
              void handleSubmit();
            }}
            disabled={isSubmitDisabled}
            accessibilityRole="button"
            accessibilityLabel="Add Property"
            accessibilityState={{ disabled: isSubmitDisabled, busy: isSubmitting }}
            style={({ pressed }) => [
              styles.submitButton,
              isSubmitDisabled && styles.submitButtonDisabled,
              pressed && !isSubmitDisabled && styles.submitButtonPressed,
            ]}>
            {isSubmitting ? (
              <ActivityIndicator size="small" color={Colors.light.surface} />
            ) : null}
            <Text style={styles.submitButtonText}>
              {isSubmitting ? 'Adding...' : 'Add Property'}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    width: '100%',
    maxWidth: 440,
    maxHeight: '100%',
    flexShrink: 1,
    backgroundColor: Colors.light.surface,
    borderRadius: 20,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.light.border,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 14 },
        shadowOpacity: 0.22,
        shadowRadius: 28,
      },
      android: {
        elevation: 16,
      },
      web: {
        boxShadow: '0 16px 40px rgba(15, 23, 42, 0.24)',
      },
    }),
  },
  cardCompact: {
    borderRadius: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three + 2,
    paddingBottom: Spacing.three,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  headerCompact: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
    paddingBottom: 12,
  },
  headerLeft: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  title: {
    flexShrink: 1,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    color: Colors.light.text,
  },
  closeButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  formScroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  formContent: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.three,
    paddingBottom: Spacing.three,
    gap: 14,
  },
  formContentCompact: {
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    paddingBottom: 12,
    gap: 12,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  requiredMark: {
    color: Colors.light.expense,
    fontWeight: '700',
  },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
    color: Colors.light.text,
    backgroundColor: Colors.light.surface,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  inputDisabled: {
    backgroundColor: Colors.light.backgroundElement,
    opacity: 0.72,
  },
  dropdownTrigger: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
  },
  dropdownTriggerOpen: {
    borderColor: Colors.light.primary,
  },
  dropdownTriggerMain: {
    flex: 1,
    minWidth: 0,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  dropdownValueText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
  },
  dropdownPlaceholderText: {
    color: '#94A3B8',
  },
  clearTypeButton: {
    width: 34,
    height: 34,
    marginRight: 6,
    borderRadius: 17,
    backgroundColor: Colors.light.backgroundElement,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dropdownMenu: {
    borderWidth: 1,
    borderColor: '#C5DCDF',
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
  },
  dropdownOption: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  dropdownOptionSelected: {
    backgroundColor: Colors.light.primaryMuted,
  },
  dropdownOptionPressed: {
    backgroundColor: Colors.light.background,
  },
  dropdownDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  dropdownOptionText: {
    fontSize: 15,
    fontWeight: '500',
    color: Colors.light.text,
  },
  dropdownOptionTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  fieldErrorText: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expense,
  },
  submitErrorBanner: {
    backgroundColor: Colors.light.expenseMuted,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  submitErrorText: {
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.expense,
    fontWeight: '500',
  },
  footer: {
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two + 2,
    paddingBottom: Spacing.three + 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  footerCompact: {
    paddingHorizontal: Spacing.three,
    paddingBottom: Spacing.three,
  },
  submitButton: {
    width: '100%',
    minHeight: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingVertical: 12,
    ...Platform.select({
      web: {
        cursor: 'pointer',
      },
    }),
  },
  submitButtonDisabled: {
    backgroundColor: '#94B4B8',
    opacity: 0.78,
  },
  submitButtonPressed: {
    opacity: 0.88,
  },
  submitButtonText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '700',
    color: Colors.light.surface,
  },
  controlDisabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.72,
  },
});
