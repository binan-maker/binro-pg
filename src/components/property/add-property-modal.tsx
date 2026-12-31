import { AlertCircle, ChevronDown, ChevronUp, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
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
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  CitySelectionSheet,
  StateSelectionSheet,
} from '@/components/property/location-picker-sheets';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  useKeyboardAwareForm,
} from '@/components/ui/keyboard-aware-form';
import { BrandedSheetBackground } from '@/components/ui/branded-screen-background';
import {
  SheetOverlayBackdrop,
  useSheetOverlayTransition,
} from '@/components/ui/sheet-overlay-modal';
import { BrandedBackground, Colors, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  OTHER_CITY_LABEL,
  SUPPORTED_COUNTRY,
  getIndianStateByCode,
  warmCitiesIndexForState,
  type LocationState,
} from '@/lib/locations';
import {
  MAX_AREA_LENGTH,
  MAX_CITY_NAME_LENGTH,
  MAX_FULL_ADDRESS_LENGTH,
  MAX_OWNER_NAME_LENGTH,
  MAX_PROPERTY_NAME_LENGTH,
  OWNER_PHONE_DIGIT_LENGTH,
  PINCODE_DIGIT_LENGTH,
  PROPERTY_TYPE_OPTIONS,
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
 * Shared bottom-sheet modal for adding a new property without navigating away
 * from the active tab. Unmounts form state when hidden so reopening starts fresh.
 */
export function AddPropertyModal({
  visible,
  onClose,
  onSubmitProperty,
}: AddPropertyModalProps) {
  const backHandlerRef = useRef<(() => void) | null>(null);
  const { mounted, progress } = useSheetOverlayTransition({ visible });

  const handleRequestClose = useCallback(() => {
    if (backHandlerRef.current) {
      backHandlerRef.current();
      return;
    }
    onClose();
  }, [onClose]);

  if (!mounted) {
    return null;
  }

  return (
    <Modal
      visible={mounted}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={handleRequestClose}>
      <View
        style={styles.modalOverlayRoot}
        pointerEvents={visible ? 'auto' : 'none'}>
        <SheetOverlayBackdrop
          progress={progress}
          onPress={handleRequestClose}
          accessibilityLabel="Dismiss Add Property sheet"
        />

        <KeyboardAwareForm bottomSafeAreaInset={0}>
          <AddPropertyModalBody
            onClose={onClose}
            onSubmitProperty={onSubmitProperty}
            backHandlerRef={backHandlerRef}
            progress={progress}
          />
        </KeyboardAwareForm>
      </View>
    </Modal>
  );
}

type AddPropertyModalBodyProps = {
  onClose: () => void;
  onSubmitProperty: (input: AddPropertyInput) => MockProperty | Promise<MockProperty>;
  backHandlerRef: { current: (() => void) | null };
  progress: SharedValue<number>;
};

type ActiveLocationSheet = 'state' | 'city' | null;

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }
  return (
    <View style={styles.fieldErrorRow} accessibilityRole="alert">
      <AlertCircle size={13.5} color={Colors.light.expense} strokeWidth={2.2} />
      <Text style={styles.fieldErrorText}>{message}</Text>
    </View>
  );
}

function AddPropertyModalBody({
  onClose,
  onSubmitProperty,
  backHandlerRef,
  progress,
}: AddPropertyModalBodyProps) {
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const { isKeyboardVisible, scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();

  const isCompact = windowWidth < 360 || windowHeight < 680;
  const topMargin = Math.max(insets.top + Spacing.two, Spacing.three);
  const preferredSheetMaxHeight = Math.round(windowHeight * 0.92);
  const sheetSlideDistance = useSharedValue(preferredSheetMaxHeight);
  const sheetAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * sheetSlideDistance.value }],
  }));

  const [name, setName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [propertyType, setPropertyType] = useState<PropertyType | null>(null);

  const [selectedStateCode, setSelectedStateCode] = useState<string>('');
  const [selectedCity, setSelectedCity] = useState<string>('');
  const [isCustomCity, setIsCustomCity] = useState(false);
  const [manualCity, setManualCity] = useState('');
  const [area, setArea] = useState('');
  const [pincode, setPincode] = useState('');
  const [fullAddress, setFullAddress] = useState('');

  const [isTypeMenuOpen, setIsTypeMenuOpen] = useState(false);
  const [activeLocationSheet, setActiveLocationSheet] = useState<ActiveLocationSheet>(null);

  const [fieldErrors, setFieldErrors] = useState<PropertyFormFieldErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const submittingRef = useRef(false);
  const isKeyboardVisibleRef = useRef(isKeyboardVisible);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const fieldPositionsRef = useRef<Partial<Record<PropertyFormField, number>>>({});

  useEffect(() => {
    isKeyboardVisibleRef.current = isKeyboardVisible;
  }, [isKeyboardVisible]);

  const nameInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const ownerNameInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const ownerPhoneInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const manualCityInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const areaInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const pincodeInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const fullAddressInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const selectedState = useMemo(
    () => getIndianStateByCode(selectedStateCode),
    [selectedStateCode]
  );

  const effectiveCityValue = isCustomCity ? manualCity : selectedCity;

  const dismissAndClose = useCallback(() => {
    if (submittingRef.current) {
      return;
    }
    Keyboard.dismiss();
    setIsTypeMenuOpen(false);
    setActiveLocationSheet(null);
    onClose();
  }, [onClose]);

  const handleBackAction = useCallback(() => {
    if (submittingRef.current) {
      return;
    }
    if (activeLocationSheet !== null) {
      if (isKeyboardVisibleRef.current) {
        Keyboard.dismiss();
      }
      setActiveLocationSheet(null);
      return;
    }
    if (isTypeMenuOpen) {
      setIsTypeMenuOpen(false);
      return;
    }
    if (isKeyboardVisibleRef.current) {
      Keyboard.dismiss();
      return;
    }
    onClose();
  }, [activeLocationSheet, isTypeMenuOpen, onClose]);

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

  const scrollToField = useCallback((field: PropertyFormField) => {
    const fieldY = fieldPositionsRef.current[field];
    if (typeof fieldY === 'number') {
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, fieldY - 12),
        animated: true,
      });
    }
  }, []);

  const openStateSheet = useCallback(() => {
    if (submittingRef.current) {
      return;
    }
    if (isKeyboardVisibleRef.current) {
      Keyboard.dismiss();
    }
    setIsTypeMenuOpen(false);
    setActiveLocationSheet('state');
  }, []);

  const openCitySheet = useCallback(() => {
    if (submittingRef.current || !selectedState) {
      return;
    }
    if (isKeyboardVisibleRef.current) {
      Keyboard.dismiss();
    }
    warmCitiesIndexForState(selectedState.code);
    setIsTypeMenuOpen(false);
    setActiveLocationSheet('city');
  }, [selectedState]);

  const closeLocationSheet = useCallback(() => {
    setActiveLocationSheet(null);
  }, []);

  const focusAndScrollToField = (field: PropertyFormField) => {
    scrollToField(field);

    if (field === 'name') {
      nameInputRef.current?.focus();
    } else if (field === 'ownerName') {
      ownerNameInputRef.current?.focus();
    } else if (field === 'ownerPhone') {
      ownerPhoneInputRef.current?.focus();
    } else if (field === 'type') {
      Keyboard.dismiss();
      setIsTypeMenuOpen(true);
    } else if (field === 'state') {
      openStateSheet();
    } else if (field === 'city') {
      if (isCustomCity && selectedState) {
        manualCityInputRef.current?.focus();
      } else if (selectedState) {
        openCitySheet();
      } else {
        openStateSheet();
      }
    } else if (field === 'area') {
      areaInputRef.current?.focus();
    } else if (field === 'pincode') {
      pincodeInputRef.current?.focus();
    } else if (field === 'fullAddress') {
      fullAddressInputRef.current?.focus();
    }
  };

  const handleChangeName = (text: string) => {
    setName(text);
    setSubmitError(null);
    if (
      fieldErrors.name &&
      text.trim().length > 0 &&
      text.trim().length <= MAX_PROPERTY_NAME_LENGTH
    ) {
      setFieldErrors((prev) => ({ ...prev, name: undefined }));
    }
  };

  const handleChangeOwnerName = (text: string) => {
    setOwnerName(text);
    setSubmitError(null);
    if (fieldErrors.ownerName && text.trim().length <= MAX_OWNER_NAME_LENGTH) {
      setFieldErrors((prev) => ({ ...prev, ownerName: undefined }));
    }
  };

  const handleChangeOwnerPhone = (raw: string) => {
    const filtered = filterOwnerPhoneInput(raw);
    setOwnerPhone(filtered.digits);
    setSubmitError(null);

    if (filtered.rejectedNonDigit || filtered.exceededMaxLength) {
      setFieldErrors((prev) => ({
        ...prev,
        ownerPhone: 'Enter a valid 10-digit mobile number.',
      }));
    } else if (fieldErrors.ownerPhone) {
      setFieldErrors((prev) => ({ ...prev, ownerPhone: undefined }));
    }
  };

  const handleSelectType = (option: PropertyType) => {
    // Property Type is required and cannot be unset once chosen; users can switch options.
    setPropertyType(option);
    setIsTypeMenuOpen(false);
    setSubmitError(null);
    if (fieldErrors.type) {
      setFieldErrors((prev) => ({ ...prev, type: undefined }));
    }
  };

  const handleSelectState = useCallback(
    (state: LocationState) => {
      const didChangeState = state.code !== selectedStateCode;
      setSelectedStateCode(state.code);
      setActiveLocationSheet(null);
      setSubmitError(null);
      warmCitiesIndexForState(state.code);

      if (didChangeState) {
        // Changing state clears any previously selected or manually entered city.
        setSelectedCity('');
        setIsCustomCity(false);
        setManualCity('');
      }

      setFieldErrors((prev) => ({
        ...prev,
        state: undefined,
        ...(didChangeState ? { city: undefined } : null),
      }));
    },
    [selectedStateCode]
  );

  const handleSelectCity = useCallback((cityName: string) => {
    setSelectedCity(cityName);
    setIsCustomCity(false);
    setManualCity('');
    setActiveLocationSheet(null);
    setSubmitError(null);
    setFieldErrors((prev) => ({ ...prev, city: undefined }));
  }, []);

  const handleSelectOtherCity = useCallback(() => {
    setSelectedCity('');
    setIsCustomCity(true);
    setActiveLocationSheet(null);
    setSubmitError(null);
    setFieldErrors((prev) => ({ ...prev, city: undefined }));
    setTimeout(() => {
      scrollToField('city');
      manualCityInputRef.current?.focus();
    }, 120);
  }, [scrollToField]);

  const handleChangeManualCity = (text: string) => {
    setManualCity(text);
    setSubmitError(null);
    const trimmed = text.trim();
    if (
      fieldErrors.city &&
      trimmed.length > 0 &&
      trimmed.length <= MAX_CITY_NAME_LENGTH &&
      trimmed.toLowerCase() !== OTHER_CITY_LABEL.toLowerCase() &&
      /[A-Za-z0-9]/.test(trimmed)
    ) {
      setFieldErrors((prev) => ({ ...prev, city: undefined }));
    }
  };

  const handleChangeArea = (text: string) => {
    setArea(text);
    setSubmitError(null);
    if (fieldErrors.area && text.trim().length <= MAX_AREA_LENGTH) {
      setFieldErrors((prev) => ({ ...prev, area: undefined }));
    }
  };

  const handleChangePincode = (raw: string) => {
    const filtered = filterPincodeInput(raw);
    setPincode(filtered.digits);
    setSubmitError(null);

    if (filtered.rejectedNonDigit || filtered.exceededMaxLength) {
      setFieldErrors((prev) => ({
        ...prev,
        pincode: 'Enter a valid 6-digit pincode.',
      }));
    } else if (fieldErrors.pincode && filtered.digits.length === PINCODE_DIGIT_LENGTH) {
      setFieldErrors((prev) => ({ ...prev, pincode: undefined }));
    }
  };

  const handleChangeFullAddress = (text: string) => {
    setFullAddress(text);
    setSubmitError(null);
    if (fieldErrors.fullAddress && text.trim().length <= MAX_FULL_ADDRESS_LENGTH) {
      setFieldErrors((prev) => ({ ...prev, fullAddress: undefined }));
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
      country: SUPPORTED_COUNTRY.name,
      countryCode: SUPPORTED_COUNTRY.code,
      state: selectedState?.name ?? null,
      stateCode: selectedStateCode,
      city: effectiveCityValue,
      isCustomCity,
      area,
      pincode,
      fullAddress,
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
    setActiveLocationSheet(null);
    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      await onSubmitProperty({
        name: validation.value.name,
        ownerName: validation.value.ownerName,
        ownerPhone: validation.value.ownerPhone,
        type: validation.value.type,
        country: validation.value.country,
        countryCode: validation.value.countryCode,
        state: validation.value.state,
        stateCode: validation.value.stateCode,
        city: validation.value.city,
        isCustomCity,
        area: validation.value.area,
        pincode: validation.value.pincode,
        fullAddress: validation.value.fullAddress,
      });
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

  const cityDisplayLabel = isCustomCity
    ? OTHER_CITY_LABEL
    : selectedCity || (selectedState ? 'Select city' : 'Select a state first');

  const hasCitySelection = isCustomCity || Boolean(selectedCity);

  return (
    <View style={[styles.backdrop, { paddingTop: topMargin }]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={handleBackAction}
        accessibilityLabel="Dismiss Add Property sheet"
      />

      <Animated.View
        accessibilityViewIsModal
        onLayout={(event) => {
          const measuredHeight = event.nativeEvent.layout.height;
          if (measuredHeight > 0) {
            sheetSlideDistance.value = measuredHeight + 24;
          }
        }}
        style={[
          styles.sheet,
          { maxHeight: preferredSheetMaxHeight },
          sheetAnimatedStyle,
        ]}>
        <BrandedSheetBackground gradientId="addPropertySheetBgGrad" />
        <View style={styles.handle} />

        <View style={[styles.header, isCompact && styles.headerCompact]}>
          <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
            Add Property
          </Text>

          <Pressable
            onPress={dismissAndClose}
            disabled={isSubmitting}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Close Add Property sheet"
            style={({ pressed }) => [
              styles.closeButton,
              isSubmitting && styles.controlDisabled,
              pressed && !isSubmitting && styles.pressed,
            ]}>
            <X size={18} color={Colors.light.text} strokeWidth={2} />
          </Pressable>
        </View>

        <KeyboardAwareScrollView
          scrollViewRef={scrollViewRef}
          style={styles.formScroll}
          contentContainerStyle={[
            styles.formContent,
            isCompact && styles.formContentCompact,
          ]}>
          {/* 1. Property Name * */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('name', event.nativeEvent.layout.y)}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>
                Property Name <Text style={styles.requiredMark}>*</Text>
              </Text>
              <Text style={styles.charCounter}>
                {name.length} / {MAX_PROPERTY_NAME_LENGTH}
              </Text>
            </View>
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
              placeholderTextColor={Colors.light.textMuted}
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
            <FieldError message={fieldErrors.name} />
          </View>

          {/* 2. Owner Name */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('ownerName', event.nativeEvent.layout.y)}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Owner Name</Text>
              <Text style={styles.charCounter}>
                {ownerName.length} / {MAX_OWNER_NAME_LENGTH}
              </Text>
            </View>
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
              placeholderTextColor={Colors.light.textMuted}
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={MAX_OWNER_NAME_LENGTH}
              editable={!isSubmitting}
              returnKeyType="next"
              onSubmitEditing={() => ownerPhoneInputRef.current?.focus()}
              accessibilityLabel="Owner Name"
              style={[
                styles.input,
                fieldErrors.ownerName ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            <FieldError message={fieldErrors.ownerName} />
          </View>

          {/* 3. Owner Phone No */}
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
              placeholderTextColor={Colors.light.textMuted}
              keyboardType="phone-pad"
              inputMode="numeric"
              autoComplete="tel-national"
              maxLength={OWNER_PHONE_DIGIT_LENGTH}
              editable={!isSubmitting}
              returnKeyType="next"
              onSubmitEditing={() => {
                Keyboard.dismiss();
                setIsTypeMenuOpen(true);
              }}
              accessibilityLabel="Owner Phone Number, 10 digits"
              style={[
                styles.input,
                fieldErrors.ownerPhone ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            <FieldError message={fieldErrors.ownerPhone} />
          </View>

          {/* 4. Property Type * */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('type', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>
              Property Type <Text style={styles.requiredMark}>*</Text>
            </Text>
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
                  : 'Select Property Type, required'
              }
              accessibilityState={{ expanded: isTypeMenuOpen, disabled: isSubmitting }}
              style={[
                styles.selectTrigger,
                isTypeMenuOpen && styles.selectTriggerOpen,
                fieldErrors.type ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.selectValueText,
                  !propertyType && styles.selectPlaceholderText,
                ]}>
                {propertyType ?? 'Select property type'}
              </Text>
              {isTypeMenuOpen ? (
                <ChevronUp size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              ) : (
                <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
              )}
            </Pressable>

            {isTypeMenuOpen ? (
              <View style={styles.typeMenu} accessibilityRole="menu">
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
                        styles.typeOption,
                        selected && styles.typeOptionSelected,
                        !isLast && styles.typeDivider,
                        pressed && styles.typeOptionPressed,
                      ]}>
                      <Text
                        style={[
                          styles.typeOptionText,
                          selected && styles.typeOptionTextSelected,
                        ]}>
                        {option}
                      </Text>
                      <View style={[styles.radioOuter, selected && styles.radioOuterSelected]}>
                        {selected ? <View style={styles.radioInner} /> : null}
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <FieldError message={fieldErrors.type} />
          </View>

          {/* 5. Country * */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('country', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>
              Country <Text style={styles.requiredMark}>*</Text>
            </Text>
            <View
              accessible
              accessibilityLabel={`Country: ${SUPPORTED_COUNTRY.name}`}
              style={styles.countryField}>
              <Text style={styles.countryValueText}>{SUPPORTED_COUNTRY.name}</Text>
            </View>
            <FieldError message={fieldErrors.country} />
          </View>

          {/* 6. State * */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('state', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>
              State <Text style={styles.requiredMark}>*</Text>
            </Text>
            <Pressable
              onPress={openStateSheet}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel={
                selectedState
                  ? `State: ${selectedState.name}. Tap to change.`
                  : 'Select State, required'
              }
              accessibilityState={{ expanded: activeLocationSheet === 'state', disabled: isSubmitting }}
              style={[
                styles.selectTrigger,
                fieldErrors.state ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.selectValueText,
                  !selectedState && styles.selectPlaceholderText,
                ]}>
                {selectedState ? selectedState.name : 'Select state'}
              </Text>
              <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
            </Pressable>
            <FieldError message={fieldErrors.state} />
          </View>

          {/* 7. City * */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('city', event.nativeEvent.layout.y)}>
            <Text style={styles.label}>
              City <Text style={styles.requiredMark}>*</Text>
            </Text>
            <Pressable
              onPress={openCitySheet}
              disabled={isSubmitting || !selectedState}
              accessibilityRole="button"
              accessibilityLabel={
                !selectedState
                  ? 'City, disabled until a state is selected'
                  : hasCitySelection
                    ? `City: ${cityDisplayLabel}. Tap to change.`
                    : 'Select City, required'
              }
              accessibilityState={{
                expanded: activeLocationSheet === 'city',
                disabled: isSubmitting || !selectedState,
              }}
              style={[
                styles.selectTrigger,
                fieldErrors.city && !isCustomCity ? styles.inputError : null,
                isSubmitting || !selectedState ? styles.inputDisabled : null,
              ]}>
              <Text
                numberOfLines={1}
                style={[
                  styles.selectValueText,
                  (!hasCitySelection || !selectedState) && styles.selectPlaceholderText,
                ]}>
                {cityDisplayLabel}
              </Text>
              <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
            </Pressable>

            {isCustomCity && selectedState ? (
              <View style={styles.manualCityWrap}>
                <View style={styles.labelRow}>
                  <Text style={styles.manualCityLabel}>
                    City Name <Text style={styles.requiredMark}>*</Text>
                  </Text>
                  <Text style={styles.charCounter}>
                    {manualCity.length} / {MAX_CITY_NAME_LENGTH}
                  </Text>
                </View>
                <TextInput
                  ref={manualCityInputRef}
                  value={manualCity}
                  onChangeText={handleChangeManualCity}
                  onFocus={() => {
                    setIsTypeMenuOpen(false);
                    scrollInputIntoView(manualCityInputRef);
                  }}
                  onBlur={() => clearFocusedInput(manualCityInputRef)}
                  placeholder={`Enter city or town in ${selectedState.name}`}
                  placeholderTextColor={Colors.light.textMuted}
                  autoCapitalize="words"
                  autoCorrect={false}
                  maxLength={MAX_CITY_NAME_LENGTH}
                  editable={!isSubmitting}
                  returnKeyType="next"
                  onSubmitEditing={() => areaInputRef.current?.focus()}
                  accessibilityLabel="Manual City Name, required"
                  style={[
                    styles.input,
                    fieldErrors.city ? styles.inputError : null,
                    isSubmitting ? styles.inputDisabled : null,
                  ]}
                />
              </View>
            ) : null}

            <FieldError message={fieldErrors.city} />
          </View>

          {/* 8. Area / Locality */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('area', event.nativeEvent.layout.y)}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Area / Locality</Text>
              <Text style={styles.charCounter}>
                {area.length} / {MAX_AREA_LENGTH}
              </Text>
            </View>
            <TextInput
              ref={areaInputRef}
              value={area}
              onChangeText={handleChangeArea}
              onFocus={() => {
                setIsTypeMenuOpen(false);
                scrollInputIntoView(areaInputRef);
              }}
              onBlur={() => clearFocusedInput(areaInputRef)}
              placeholder="e.g., Palarivattom, Kakkanad"
              placeholderTextColor={Colors.light.textMuted}
              autoCapitalize="words"
              autoCorrect={false}
              maxLength={MAX_AREA_LENGTH}
              editable={!isSubmitting}
              returnKeyType="next"
              onSubmitEditing={() => pincodeInputRef.current?.focus()}
              accessibilityLabel="Area or Locality"
              style={[
                styles.input,
                fieldErrors.area ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            <FieldError message={fieldErrors.area} />
          </View>

          {/* 9. Pincode * */}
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
              placeholderTextColor={Colors.light.textMuted}
              keyboardType="number-pad"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={PINCODE_DIGIT_LENGTH}
              editable={!isSubmitting}
              returnKeyType="next"
              onSubmitEditing={() => fullAddressInputRef.current?.focus()}
              accessibilityLabel="Pincode, required, 6 digits"
              style={[
                styles.input,
                fieldErrors.pincode ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            <FieldError message={fieldErrors.pincode} />
          </View>

          {/* 10. Full Address */}
          <View
            style={styles.fieldGroup}
            onLayout={(event) => recordFieldPosition('fullAddress', event.nativeEvent.layout.y)}>
            <View style={styles.labelRow}>
              <Text style={styles.label}>Full Address</Text>
              <Text style={styles.charCounter}>
                {fullAddress.length} / {MAX_FULL_ADDRESS_LENGTH}
              </Text>
            </View>
            <TextInput
              ref={fullAddressInputRef}
              value={fullAddress}
              onChangeText={handleChangeFullAddress}
              onFocus={() => {
                setIsTypeMenuOpen(false);
                scrollInputIntoView(fullAddressInputRef);
              }}
              onBlur={() => clearFocusedInput(fullAddressInputRef)}
              placeholder="Building name, street, landmark"
              placeholderTextColor={Colors.light.textMuted}
              multiline
              numberOfLines={3}
              textAlignVertical="top"
              autoCapitalize="sentences"
              maxLength={MAX_FULL_ADDRESS_LENGTH}
              editable={!isSubmitting}
              accessibilityLabel="Full Address"
              style={[
                styles.input,
                styles.multilineInput,
                fieldErrors.fullAddress ? styles.inputError : null,
                isSubmitting ? styles.inputDisabled : null,
              ]}
            />
            <FieldError message={fieldErrors.fullAddress} />
          </View>

          {submitError ? (
            <View style={styles.submitErrorBanner} accessibilityRole="alert">
              <AlertCircle size={15} color={Colors.light.expense} strokeWidth={2.2} />
              <Text style={styles.submitErrorText}>{submitError}</Text>
            </View>
          ) : null}
        </KeyboardAwareScrollView>

        <View
          style={[
            styles.footer,
            isCompact && styles.footerCompact,
            { paddingBottom: Math.max(insets.bottom, 16) },
          ]}>
          <Pressable
            onPress={() => {
              void handleSubmit();
            }}
            disabled={isSubmitting}
            accessibilityRole="button"
            accessibilityLabel="Add Property"
            accessibilityState={{ disabled: isSubmitting, busy: isSubmitting }}
            style={({ pressed }) => [
              styles.submitButton,
              isSubmitting && styles.submitButtonBusy,
              pressed && !isSubmitting && styles.submitButtonPressed,
            ]}>
            {isSubmitting ? (
              <ActivityIndicator size="small" color={Colors.light.surface} />
            ) : null}
            <Text style={styles.submitButtonText}>
              {isSubmitting ? 'Adding...' : 'Add Property'}
            </Text>
          </Pressable>
        </View>
      </Animated.View>

      <StateSelectionSheet
        visible={activeLocationSheet === 'state'}
        selectedStateCode={selectedStateCode}
        isKeyboardVisible={isKeyboardVisible}
        onSelectState={handleSelectState}
        onClose={closeLocationSheet}
      />

      <CitySelectionSheet
        visible={activeLocationSheet === 'city'}
        selectedState={selectedState}
        selectedCity={selectedCity}
        isCustomCity={isCustomCity}
        isKeyboardVisible={isKeyboardVisible}
        onSelectCity={handleSelectCity}
        onSelectOtherCity={handleSelectOtherCity}
        onClose={closeLocationSheet}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  modalOverlayRoot: {
    flex: 1,
  },
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  sheet: {
    width: '100%',
    maxWidth: 520,
    flexShrink: 1,
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.light.borderStrong,
    marginTop: 10,
    marginBottom: 8,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 4,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  headerCompact: {
    paddingHorizontal: Spacing.three,
    paddingBottom: 10,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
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
    paddingHorizontal: 20,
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
  labelRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
  },
  label: {
    flexShrink: 1,
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: '500',
    color: Colors.light.text,
  },
  requiredMark: {
    color: Colors.light.expenseText,
    fontSize: 13.5,
    fontWeight: '600',
  },
  charCounter: {
    flexShrink: 0,
    fontSize: 11.5,
    lineHeight: 16,
    fontWeight: '400',
    color: Colors.light.textMuted,
    fontVariant: ['tabular-nums'],
  },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
    backgroundColor: Colors.light.surface,
  },
  multilineInput: {
    minHeight: 80,
    paddingTop: 11,
    paddingBottom: 11,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  inputDisabled: {
    backgroundColor: Colors.light.backgroundElement,
    opacity: 0.72,
  },
  countryField: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: Colors.light.surface,
    justifyContent: 'center',
  },
  countryValueText: {
    fontSize: 15,
    color: Colors.light.text,
  },
  selectTrigger: {
    minHeight: 46,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  selectTriggerOpen: {
    borderColor: Colors.light.primary,
  },
  selectValueText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
  },
  selectPlaceholderText: {
    color: Colors.light.textMuted,
  },
  typeMenu: {
    borderWidth: 1,
    borderColor: Colors.light.outline,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    overflow: 'hidden',
  },
  typeOption: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  typeOptionSelected: {
    backgroundColor: Colors.light.primaryMuted,
  },
  typeOptionPressed: {
    backgroundColor: Colors.light.background,
  },
  typeDivider: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  typeOptionText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '400',
    color: Colors.light.text,
  },
  typeOptionTextSelected: {
    color: Colors.light.primary,
    fontWeight: '600',
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: Colors.light.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  radioOuterSelected: {
    borderWidth: 1.75,
    borderColor: Colors.light.primary,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: Colors.light.primary,
  },
  manualCityWrap: {
    marginTop: 4,
    gap: 6,
  },
  manualCityLabel: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
    color: Colors.light.text,
  },
  fieldErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingTop: 1,
  },
  fieldErrorText: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  submitErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: Colors.light.expenseMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  submitErrorText: {
    flex: 1,
    minWidth: 0,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.expenseText,
    fontWeight: '500',
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    backgroundColor: 'transparent',
  },
  footerCompact: {
    paddingHorizontal: Spacing.three,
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
  submitButtonBusy: {
    opacity: 0.78,
  },
  submitButtonPressed: {
    opacity: 0.88,
  },
  submitButtonText: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  controlDisabled: {
    opacity: 0.55,
  },
  pressed: {
    opacity: 0.72,
  },
});
