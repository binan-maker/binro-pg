import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Camera,
  ChevronDown,
  X,
} from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { PropertySelectionSheet } from '@/components/home/property-selection-sheet';
import {
  AmenitiesSelectionSheet,
  BedsSelectionSheet,
  CustomAmenityModal,
  CustomFloorModal,
  FloorSelectionSheet,
  PhotoSourceSheet,
} from '@/components/property/room-picker-sheets';
import {
  KeyboardAwareForm,
  KeyboardAwareScrollView,
  useKeyboardAwareForm,
} from '@/components/ui/keyboard-aware-form';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { usePropertySelection } from '@/context/property-context';
import {
  BUILT_IN_FLOORS,
  MAX_ROOM_NAME_LENGTH,
  MAX_ROOM_PHOTOS,
  canAddRoomPhoto,
  filterRentInput,
  formatBedsLabel,
  formatPaiseAsRupeesString,
  formatRoomAmenitiesSummary,
  validateRoomForm,
  type RoomFormField,
  type RoomFormFieldErrors,
} from '@/lib/room-form';
import { ALL_PROPERTIES_ID, type MockRoom } from '@/types/home';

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

export type RoomFormViewProps =
  | {
      mode: 'create';
      initialRoom?: undefined;
    }
  | {
      mode: 'edit';
      initialRoom: MockRoom;
    };

export function RoomFormView(props: RoomFormViewProps) {
  const insets = useSafeAreaInsets();

  return (
    <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="roomFormBgGrad" />
      <KeyboardAwareForm bottomSafeAreaInset={insets.bottom}>
        <RoomFormBody {...props} />
      </KeyboardAwareForm>
    </SafeAreaView>
  );
}

function getInitialRentText(room?: MockRoom): string {
  if (!room) return '';
  if (typeof room.rentPerBedPaise === 'number' && Number.isFinite(room.rentPerBedPaise)) {
    return formatPaiseAsRupeesString(room.rentPerBedPaise);
  }
  if (typeof room.rentPerBed === 'number' && Number.isFinite(room.rentPerBed)) {
    return String(room.rentPerBed);
  }
  return '';
}

function RoomFormBody({ mode, initialRoom }: RoomFormViewProps) {
  const router = useRouter();
  const { width: windowWidth } = useWindowDimensions();
  const { isKeyboardVisible, scrollInputIntoView, clearFocusedInput } = useKeyboardAwareForm();

  const {
    properties,
    rooms,
    selectedPropertyId,
    selectProperty,
    openAddPropertyModal,
    addRoom,
    updateRoom,
    getCustomFloorForProperty,
    setCustomFloorForProperty,
    getCustomAmenitiesForProperty,
    addCustomAmenityForProperty,
  } = usePropertySelection();

  const isEditMode = mode === 'edit' && Boolean(initialRoom);

  const [targetPropertyOverrideId, setTargetPropertyOverrideId] = useState<string | null>(null);

  const effectivePropertyId = useMemo(() => {
    if (isEditMode && initialRoom) {
      return initialRoom.propertyId;
    }
    if (
      targetPropertyOverrideId &&
      properties.some((property) => property.id === targetPropertyOverrideId)
    ) {
      return targetPropertyOverrideId;
    }
    if (
      selectedPropertyId !== ALL_PROPERTIES_ID &&
      properties.some((property) => property.id === selectedPropertyId)
    ) {
      return selectedPropertyId;
    }
    return properties[0]?.id ?? '';
  }, [initialRoom, isEditMode, properties, selectedPropertyId, targetPropertyOverrideId]);

  const targetProperty = useMemo(
    () => properties.find((property) => property.id === effectivePropertyId) ?? null,
    [properties, effectivePropertyId]
  );

  const configuredCustomFloor = useMemo(
    () => (effectivePropertyId ? getCustomFloorForProperty(effectivePropertyId) : null),
    [effectivePropertyId, getCustomFloorForProperty]
  );

  const propertyCustomAmenities = useMemo(
    () => (effectivePropertyId ? getCustomAmenitiesForProperty(effectivePropertyId) : []),
    [effectivePropertyId, getCustomAmenitiesForProperty]
  );

  // If editing a room whose saved floor is a custom floor, pass it cleanly as allowed.
  const effectiveCustomFloorOption = useMemo(() => {
    if (configuredCustomFloor) return configuredCustomFloor;
    if (initialRoom?.floor && !BUILT_IN_FLOORS.includes(initialRoom.floor)) {
      return initialRoom.floor;
    }
    return null;
  }, [configuredCustomFloor, initialRoom]);

  // Form state (prepopulated in edit mode, preserved across property switches in create mode)
  const [roomNumber, setRoomNumber] = useState(initialRoom?.roomNumber ?? '');
  const [totalBeds, setTotalBeds] = useState<number | null>(initialRoom?.totalBeds ?? null);
  const [floor, setFloor] = useState(initialRoom?.floor ?? '');
  const [rentText, setRentText] = useState(() => getInitialRentText(initialRoom));
  const [hasIndividualMeter, setHasIndividualMeter] = useState(
    Boolean(initialRoom?.hasIndividualMeter)
  );
  const [isAC, setIsAC] = useState(Boolean(initialRoom?.isAC));
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>(() =>
    initialRoom?.amenities ? [...initialRoom.amenities] : []
  );
  const [photos, setPhotos] = useState<string[]>(() =>
    initialRoom?.photos ? [...initialRoom.photos] : []
  );

  // Feedback state
  const [fieldErrors, setFieldErrors] = useState<RoomFormFieldErrors>({});
  const [photoFeedback, setPhotoFeedback] = useState<string | null>(null);
  const [propertySwitchNote, setPropertySwitchNote] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Sheets & modals (non-overlapping via delayed handoffs)
  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [bedsSheetOpen, setBedsSheetOpen] = useState(false);
  const [floorSheetOpen, setFloorSheetOpen] = useState(false);
  const [customFloorModalOpen, setCustomFloorModalOpen] = useState(false);
  const [amenitiesSheetOpen, setAmenitiesSheetOpen] = useState(false);
  const [customAmenityModalOpen, setCustomAmenityModalOpen] = useState(false);
  const [photoSourceSheetOpen, setPhotoSourceSheetOpen] = useState(false);

  const submittingRef = useRef(false);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const fieldPositionsRef = useRef<Partial<Record<RoomFormField, number>>>({});
  const roomNameInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const rentInputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const stackTwoColumns = windowWidth < 340;
  const amenitiesSummary = useMemo(
    () => formatRoomAmenitiesSummary(selectedAmenities),
    [selectedAmenities]
  );

  const clearFieldError = useCallback((field: RoomFormField) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  const recordFieldPosition = useCallback((field: RoomFormField, y: number) => {
    fieldPositionsRef.current[field] = y;
  }, []);

  const focusField = useCallback((field: RoomFormField) => {
    const y = fieldPositionsRef.current[field];
    if (typeof y === 'number') {
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, y - Spacing.three),
        animated: true,
      });
    }
    setTimeout(() => {
      if (field === 'roomNumber') {
        roomNameInputRef.current?.focus();
      } else if (field === 'rentPerBed') {
        rentInputRef.current?.focus();
      }
    }, 120);
  }, []);

  const handleSelectTargetProperty = useCallback(
    (propertyId: string) => {
      if (isEditMode) {
        return;
      }
      if (propertyId === ALL_PROPERTIES_ID) {
        setPropertySwitchNote('Rooms must belong to a specific property. Kept current selection.');
        return;
      }
      if (!properties.some((p) => p.id === propertyId)) {
        return;
      }

      setTargetPropertyOverrideId(propertyId);
      clearFieldError('propertyId');
      clearFieldError('roomNumber');

      const nextCustomFloor = getCustomFloorForProperty(propertyId);
      const isBuiltInFloor = floor ? BUILT_IN_FLOORS.includes(floor) : true;
      if (floor && !isBuiltInFloor && nextCustomFloor !== floor) {
        setFloor('');
        setPropertySwitchNote(
          'Previous custom floor belonged to another property. Please select a floor again.'
        );
      } else {
        setPropertySwitchNote(null);
      }
    },
    [clearFieldError, floor, getCustomFloorForProperty, isEditMode, properties]
  );

  const handleSetCustomFloor = useCallback(
    (rawFloor: string) => {
      if (!effectivePropertyId) {
        return { ok: false as const, error: 'Select a property first.' };
      }
      const result = setCustomFloorForProperty(effectivePropertyId, rawFloor);
      if (result.ok) {
        setFloor(result.value);
        clearFieldError('floor');
        setPropertySwitchNote(null);
      }
      return result;
    },
    [clearFieldError, effectivePropertyId, setCustomFloorForProperty]
  );

  const handleAddCustomAmenity = useCallback(
    (rawName: string) => {
      if (!effectivePropertyId) {
        return { ok: false as const, error: 'Select a property first.' };
      }
      const result = addCustomAmenityForProperty(effectivePropertyId, rawName);
      if (result.ok) {
        setSelectedAmenities((prev) =>
          prev.some((item) => item.toLowerCase() === result.value.toLowerCase())
            ? prev
            : [...prev, result.value]
        );
      }
      return result;
    },
    [addCustomAmenityForProperty, effectivePropertyId]
  );

  const appendPhotoUri = useCallback(
    (uri: string) => {
      setPhotos((prev) => {
        const check = canAddRoomPhoto(prev, uri);
        if (!check.ok) {
          setPhotoFeedback(check.message);
          return prev;
        }
        setPhotoFeedback(null);
        return [...prev, check.uri];
      });
      clearFieldError('photos');
    },
    [clearFieldError]
  );

  const handlePickFromGallery = useCallback(async () => {
    if (photos.length >= MAX_ROOM_PHOTOS) {
      setPhotoFeedback(`You can add up to ${MAX_ROOM_PHOTOS} photos per room.`);
      return;
    }

    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setPhotoFeedback(
          'Media library permission was denied. Allow photo access in settings to add room photos.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        allowsMultipleSelection: false,
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        appendPhotoUri(result.assets[0].uri);
      }
    } catch {
      setPhotoFeedback('Photo picker is unavailable on this device.');
    }
  }, [appendPhotoUri, photos.length]);

  const handleTakePhoto = useCallback(async () => {
    if (photos.length >= MAX_ROOM_PHOTOS) {
      setPhotoFeedback(`You can add up to ${MAX_ROOM_PHOTOS} photos per room.`);
      return;
    }

    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setPhotoFeedback(
          'Camera permission was denied. Allow camera access in settings to take room photos.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]?.uri) {
        appendPhotoUri(result.assets[0].uri);
      }
    } catch {
      setPhotoFeedback('Camera capture is unavailable on this device.');
    }
  }, [appendPhotoUri, photos.length]);

  const handlePressAddPhoto = useCallback(() => {
    Keyboard.dismiss();
    if (photos.length >= MAX_ROOM_PHOTOS) {
      setPhotoFeedback(`Maximum of ${MAX_ROOM_PHOTOS} photos reached for this room.`);
      return;
    }
    setPhotoFeedback(null);
    setPhotoSourceSheetOpen(true);
  }, [photos.length]);

  const handleRemovePhoto = useCallback(
    (uri: string) => {
      setPhotos((prev) => prev.filter((item) => item !== uri));
      setPhotoFeedback(null);
      clearFieldError('photos');
    },
    [clearFieldError]
  );

  const handleSubmit = useCallback(() => {
    if (submittingRef.current) {
      return;
    }

    setSubmitError(null);
    const validation = validateRoomForm(
      {
        propertyId: effectivePropertyId,
        roomNumber,
        totalBeds,
        floor,
        rentPerBed: rentText,
        hasIndividualMeter,
        isAC,
        amenities: selectedAmenities,
        photos,
      },
      {
        existingRooms: rooms,
        validPropertyIds: properties.map((p) => p.id),
        configuredCustomFloor: effectiveCustomFloorOption,
        excludeRoomId: isEditMode ? initialRoom?.id : undefined,
        existingOccupiedBeds: isEditMode ? initialRoom?.occupiedBeds : undefined,
      }
    );

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      focusField(validation.firstInvalidField);
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    Keyboard.dismiss();

    try {
      const payload = {
        propertyId: validation.value.propertyId,
        roomNumber: validation.value.roomNumber,
        totalBeds: validation.value.totalBeds,
        floor: validation.value.floor,
        rentPerBed: validation.value.rentPerBed,
        hasIndividualMeter: validation.value.hasIndividualMeter,
        isAC: validation.value.isAC,
        amenities: validation.value.amenities,
        photos: validation.value.photos,
      };

      if (isEditMode && initialRoom) {
        updateRoom(initialRoom.id, payload);
        router.back();
        return;
      }

      addRoom(payload);

      if (
        selectedPropertyId !== ALL_PROPERTIES_ID &&
        selectedPropertyId !== validation.value.propertyId
      ) {
        selectProperty(validation.value.propertyId);
      }

      router.back();
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : isEditMode
            ? 'Unable to save room changes. Please try again.'
            : 'Unable to add room. Please try again.'
      );
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  }, [
    addRoom,
    effectiveCustomFloorOption,
    effectivePropertyId,
    floor,
    focusField,
    hasIndividualMeter,
    initialRoom,
    isAC,
    isEditMode,
    photos,
    properties,
    rentText,
    roomNumber,
    rooms,
    router,
    selectProperty,
    selectedAmenities,
    selectedPropertyId,
    totalBeds,
    updateRoom,
  ]);

  const hasProperties = properties.length > 0;
  const headerTitle = isEditMode ? 'Edit Room' : 'Add Room';
  const submitLabel = isEditMode ? 'Save Changes' : 'Add Room';

  return (
    <View style={styles.screen}>
      {/* Header */}
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}>
          <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>

        <Text style={styles.headerTitle} numberOfLines={1}>
          {headerTitle}
        </Text>

        {hasProperties ? (
          isEditMode ? (
            <View
              style={styles.propertyChip}
              accessibilityLabel={`Property: ${targetProperty?.name ?? 'Property'}`}>
              <Text style={styles.propertyChipText} numberOfLines={1} ellipsizeMode="tail">
                {targetProperty?.name ?? 'Property'}
              </Text>
            </View>
          ) : (
            <Pressable
              onPress={() => {
                Keyboard.dismiss();
                setPropertySheetOpen(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={`Target property: ${targetProperty?.name ?? 'Select property'}. Tap to switch property.`}
              style={({ pressed }) => [styles.propertyChip, pressed && styles.pressed]}>
              <Text style={styles.propertyChipText} numberOfLines={1} ellipsizeMode="tail">
                {targetProperty?.name ?? 'Select property'}
              </Text>
              <ChevronDown size={14} color={Colors.light.primary} strokeWidth={2.3} />
            </Pressable>
          )
        ) : null}
      </View>

      {!hasProperties && !isEditMode ? (
        <View style={styles.emptyPropertiesWrap}>
          <View style={styles.emptyPropertiesIcon}>
            <Building2 size={32} color={Colors.light.primary} strokeWidth={1.7} />
          </View>
          <Text style={styles.emptyPropertiesTitle}>No properties yet</Text>
          <Text style={styles.emptyPropertiesText}>
            Add a property first before creating rooms.
          </Text>
          <Pressable
            onPress={openAddPropertyModal}
            accessibilityRole="button"
            accessibilityLabel="Add New Property"
            style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}>
            <Text style={styles.primaryButtonText}>Add Property</Text>
          </Pressable>
        </View>
      ) : (
        <>
          <KeyboardAwareScrollView
            scrollViewRef={scrollViewRef}
            style={styles.scrollView}
            contentContainerStyle={[
              styles.scrollContent,
              isKeyboardVisible && styles.scrollContentKeyboard,
            ]}>
            <View style={styles.inner}>
              {propertySwitchNote ? (
                <View style={styles.infoBanner}>
                  <AlertCircle size={14} color={Colors.light.primary} strokeWidth={2.1} />
                  <Text style={styles.infoBannerText}>{propertySwitchNote}</Text>
                </View>
              ) : null}

              {fieldErrors.propertyId ? <FieldError message={fieldErrors.propertyId} /> : null}

              {/* 1. Room Name / Number */}
              <View
                style={styles.fieldGroup}
                onLayout={(event) => recordFieldPosition('roomNumber', event.nativeEvent.layout.y)}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>
                    Room Name / Number <Text style={styles.asterisk}>*</Text>
                  </Text>
                  <Text style={styles.counter}>
                    {roomNumber.length}/{MAX_ROOM_NAME_LENGTH}
                  </Text>
                </View>
                <TextInput
                  ref={roomNameInputRef}
                  value={roomNumber}
                  onChangeText={(text) => {
                    setRoomNumber(text.slice(0, MAX_ROOM_NAME_LENGTH));
                    clearFieldError('roomNumber');
                  }}
                  onFocus={() => scrollInputIntoView(roomNameInputRef)}
                  onBlur={() => clearFocusedInput(roomNameInputRef)}
                  placeholder="e.g. 101 or Sunrise"
                  placeholderTextColor={Colors.light.textSecondary}
                  maxLength={MAX_ROOM_NAME_LENGTH}
                  returnKeyType="next"
                  accessibilityLabel="Room Name or Number"
                  style={[styles.input, Boolean(fieldErrors.roomNumber) && styles.inputError]}
                />
                <FieldError message={fieldErrors.roomNumber} />
              </View>

              {/* 2. No. of Beds & Floor */}
              <View style={[styles.rowTwoCol, stackTwoColumns && styles.rowStacked]}>
                <View
                  style={[styles.fieldGroup, !stackTwoColumns && styles.colHalf]}
                  onLayout={(event) =>
                    recordFieldPosition('totalBeds', event.nativeEvent.layout.y)
                  }>
                  <Text style={styles.label}>
                    No. of Beds <Text style={styles.asterisk}>*</Text>
                  </Text>
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setBedsSheetOpen(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`No. of Beds: ${totalBeds ? formatBedsLabel(totalBeds) : 'Select'}`}
                    style={({ pressed }) => [
                      styles.selectField,
                      Boolean(fieldErrors.totalBeds) && styles.inputError,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[
                        styles.selectText,
                        totalBeds === null && styles.placeholderText,
                      ]}
                      numberOfLines={1}>
                      {totalBeds !== null ? formatBedsLabel(totalBeds) : 'Select'}
                    </Text>
                    <ChevronDown size={17} color={Colors.light.textSecondary} strokeWidth={2.2} />
                  </Pressable>
                  <FieldError message={fieldErrors.totalBeds} />
                </View>

                <View
                  style={[styles.fieldGroup, !stackTwoColumns && styles.colHalf]}
                  onLayout={(event) => recordFieldPosition('floor', event.nativeEvent.layout.y)}>
                  <Text style={styles.label}>
                    Floor <Text style={styles.asterisk}>*</Text>
                  </Text>
                  <Pressable
                    onPress={() => {
                      Keyboard.dismiss();
                      setFloorSheetOpen(true);
                    }}
                    accessibilityRole="button"
                    accessibilityLabel={`Floor: ${floor || 'Select'}`}
                    style={({ pressed }) => [
                      styles.selectField,
                      Boolean(fieldErrors.floor) && styles.inputError,
                      pressed && styles.pressed,
                    ]}>
                    <Text
                      style={[styles.selectText, !floor && styles.placeholderText]}
                      numberOfLines={1}>
                      {floor || 'Select'}
                    </Text>
                    <ChevronDown size={17} color={Colors.light.textSecondary} strokeWidth={2.2} />
                  </Pressable>
                  <FieldError message={fieldErrors.floor} />
                </View>
              </View>

              {/* 3. Rent per Bed */}
              <View
                style={styles.fieldGroup}
                onLayout={(event) => recordFieldPosition('rentPerBed', event.nativeEvent.layout.y)}>
                <Text style={styles.label}>
                  Rent per Bed <Text style={styles.asterisk}>*</Text>
                </Text>
                <View
                  style={[
                    styles.currencyInputWrap,
                    Boolean(fieldErrors.rentPerBed) && styles.inputError,
                  ]}>
                  <Text style={styles.currencyPrefix}>₹</Text>
                  <TextInput
                    ref={rentInputRef}
                    value={rentText}
                    onChangeText={(text) => {
                      setRentText(filterRentInput(text));
                      clearFieldError('rentPerBed');
                    }}
                    onFocus={() => scrollInputIntoView(rentInputRef)}
                    onBlur={() => clearFocusedInput(rentInputRef)}
                    placeholder="0"
                    placeholderTextColor={Colors.light.textSecondary}
                    keyboardType={Platform.OS === 'ios' ? 'decimal-pad' : 'numeric'}
                    returnKeyType="done"
                    accessibilityLabel="Rent per Bed in rupees"
                    style={styles.currencyInput}
                  />
                </View>
                <FieldError message={fieldErrors.rentPerBed} />
              </View>

              {/* 4. Room Facilities Switches */}
              <View style={styles.switchCard}>
                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>Has individual meter</Text>
                  <Switch
                    value={hasIndividualMeter}
                    onValueChange={setHasIndividualMeter}
                    accessibilityLabel="Has individual meter"
                    trackColor={{
                      false: Colors.light.border,
                      true: Colors.light.primary,
                    }}
                    thumbColor={Colors.light.surface}
                    ios_backgroundColor={Colors.light.border}
                  />
                </View>

                <View style={styles.switchDivider} />

                <View style={styles.switchRow}>
                  <Text style={styles.switchLabel}>AC room</Text>
                  <Switch
                    value={isAC}
                    onValueChange={setIsAC}
                    accessibilityLabel="AC room"
                    trackColor={{
                      false: Colors.light.border,
                      true: Colors.light.primary,
                    }}
                    thumbColor={Colors.light.surface}
                    ios_backgroundColor={Colors.light.border}
                  />
                </View>
              </View>

              {/* 5. Amenities */}
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Amenities</Text>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    setAmenitiesSheetOpen(true);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Amenities: ${amenitiesSummary || 'Select amenities'}`}
                  style={({ pressed }) => [styles.selectField, pressed && styles.pressed]}>
                  <Text
                    style={[styles.selectText, !amenitiesSummary && styles.placeholderText]}
                    numberOfLines={1}
                    ellipsizeMode="tail">
                    {amenitiesSummary || 'Select amenities'}
                  </Text>
                  <ChevronDown size={17} color={Colors.light.textSecondary} strokeWidth={2.2} />
                </Pressable>
              </View>

              {/* 6. Photos */}
              <View
                style={styles.fieldGroup}
                onLayout={(event) => recordFieldPosition('photos', event.nativeEvent.layout.y)}>
                <View style={styles.labelRow}>
                  <Text style={styles.label}>Photos</Text>
                  <Text style={styles.counter}>
                    {photos.length}/{MAX_ROOM_PHOTOS}
                  </Text>
                </View>

                <View style={styles.photosGrid}>
                  {photos.map((uri, index) => (
                    <View key={uri} style={styles.photoThumbWrap}>
                      <Image
                        source={{ uri }}
                        contentFit="cover"
                        accessibilityLabel={`Room photo ${index + 1}`}
                        style={styles.photoThumb}
                      />
                      <Pressable
                        onPress={() => handleRemovePhoto(uri)}
                        hitSlop={6}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove room photo ${index + 1}`}
                        style={({ pressed }) => [styles.removePhotoBtn, pressed && styles.pressed]}>
                        <X size={12} color={Colors.light.surface} strokeWidth={2.8} />
                      </Pressable>
                    </View>
                  ))}

                  {photos.length < MAX_ROOM_PHOTOS ? (
                    <Pressable
                      onPress={handlePressAddPhoto}
                      accessibilityRole="button"
                      accessibilityLabel="Add room photo"
                      style={({ pressed }) => [styles.addPhotoTile, pressed && styles.pressed]}>
                      <Camera size={24} color={Colors.light.primary} strokeWidth={1.8} />
                      <Text style={styles.addPhotoLabel}>Add</Text>
                    </Pressable>
                  ) : null}
                </View>

                {photoFeedback ? (
                  <View style={styles.fieldErrorRow} accessibilityRole="alert">
                    <AlertCircle size={13.5} color={Colors.light.due} strokeWidth={2.2} />
                    <Text style={styles.photoFeedbackText}>{photoFeedback}</Text>
                  </View>
                ) : null}
                <FieldError message={fieldErrors.photos} />
              </View>

              {submitError ? (
                <View style={styles.submitErrorBanner} accessibilityRole="alert">
                  <AlertCircle size={15} color={Colors.light.expense} strokeWidth={2.2} />
                  <Text style={styles.submitErrorText}>{submitError}</Text>
                </View>
              ) : null}
            </View>
          </KeyboardAwareScrollView>

          {/* Pinned Bottom Submit Button */}
          <View style={styles.footer}>
            <Pressable
              onPress={handleSubmit}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityState={{ busy: isSubmitting, disabled: isSubmitting }}
              accessibilityLabel={submitLabel}
              style={({ pressed }) => [
                styles.primaryButton,
                isSubmitting && styles.primaryButtonBusy,
                pressed && !isSubmitting && styles.pressed,
              ]}>
              {isSubmitting ? (
                <ActivityIndicator size="small" color={Colors.light.surface} />
              ) : (
                <Text style={styles.primaryButtonText}>{submitLabel}</Text>
              )}
            </Pressable>
          </View>
        </>
      )}

      {!isEditMode ? (
        <PropertySelectionSheet
          visible={propertySheetOpen}
          properties={properties}
          selectedPropertyId={effectivePropertyId}
          onClose={() => setPropertySheetOpen(false)}
          onSelect={handleSelectTargetProperty}
          onAddNewProperty={openAddPropertyModal}
        />
      ) : null}

      <BedsSelectionSheet
        visible={bedsSheetOpen}
        selectedBeds={totalBeds}
        onSelect={(count) => {
          setTotalBeds(count);
          clearFieldError('totalBeds');
        }}
        onClose={() => setBedsSheetOpen(false)}
      />

      <FloorSelectionSheet
        visible={floorSheetOpen}
        selectedFloor={floor}
        configuredCustomFloor={effectiveCustomFloorOption}
        onSelect={(selected) => {
          setFloor(selected);
          clearFieldError('floor');
          setPropertySwitchNote(null);
        }}
        onRequestOtherFloor={() => setCustomFloorModalOpen(true)}
        onClose={() => setFloorSheetOpen(false)}
      />

      <CustomFloorModal
        visible={customFloorModalOpen}
        configuredCustomFloor={effectiveCustomFloorOption}
        onCancel={() => setCustomFloorModalOpen(false)}
        onSetFloor={handleSetCustomFloor}
      />

      <AmenitiesSelectionSheet
        visible={amenitiesSheetOpen}
        selectedAmenities={selectedAmenities}
        customAmenities={propertyCustomAmenities}
        onChangeSelected={setSelectedAmenities}
        onRequestAddCustomAmenity={() => setCustomAmenityModalOpen(true)}
        onClose={() => setAmenitiesSheetOpen(false)}
      />

      <CustomAmenityModal
        visible={customAmenityModalOpen}
        onCancel={() => setCustomAmenityModalOpen(false)}
        onAddAmenity={handleAddCustomAmenity}
      />

      <PhotoSourceSheet
        visible={photoSourceSheetOpen}
        remainingCount={Math.max(0, MAX_ROOM_PHOTOS - photos.length)}
        onPickGallery={handlePickFromGallery}
        onTakePhoto={handleTakePhoto}
        onClose={() => setPhotoSourceSheetOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  screen: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: Spacing.two + 2,
    backgroundColor: 'transparent',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'transparent',
  },
  backButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -6,
  },
  headerTitle: {
    flexShrink: 0,
    fontSize: 20,
    lineHeight: 25,
    fontWeight: '600',
    letterSpacing: -0.2,
    color: Colors.light.text,
  },
  propertyChip: {
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    maxWidth: '50%',
    minHeight: 34,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 17,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  propertyChipText: {
    flexShrink: 1,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three + 2,
    paddingBottom: Spacing.five,
  },
  scrollContentKeyboard: {
    paddingBottom: Spacing.six,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 18,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
  },
  infoBannerText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.primary,
  },
  fieldGroup: {
    gap: 7,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
  },
  label: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  asterisk: {
    color: Colors.light.expenseText,
  },
  counter: {
    fontSize: 12,
    lineHeight: 16,
    color: Colors.light.textSecondary,
    fontVariant: ['tabular-nums'],
  },
  input: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 15,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.light.text,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  rowTwoCol: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  rowStacked: {
    flexDirection: 'column',
    gap: 18,
  },
  colHalf: {
    flex: 1,
    minWidth: 0,
  },
  selectField: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: Colors.light.text,
  },
  placeholderText: {
    color: Colors.light.textSecondary,
  },
  currencyInputWrap: {
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 15,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  currencyPrefix: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  currencyInput: {
    flex: 1,
    fontSize: 15.5,
    color: Colors.light.text,
    paddingVertical: 10,
  },
  switchCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 16,
    overflow: 'hidden',
  },
  switchRow: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.two,
    paddingVertical: 8,
  },
  switchLabel: {
    flex: 1,
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '500',
    color: Colors.light.text,
  },
  switchDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.light.border,
  },
  photosGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  photoThumbWrap: {
    width: 88,
    height: 88,
    borderRadius: 14,
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: Colors.light.backgroundElement,
    borderWidth: 1,
    borderColor: Colors.light.outline,
  },
  photoThumb: {
    width: '100%',
    height: '100%',
  },
  removePhotoBtn: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(17, 24, 28, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addPhotoTile: {
    width: 88,
    height: 88,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: Colors.light.primaryLight,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  addPhotoLabel: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  fieldErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  fieldErrorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.expenseText,
  },
  photoFeedbackText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.due,
  },
  submitErrorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 11,
    borderRadius: 12,
    backgroundColor: Colors.light.expenseMuted,
  },
  submitErrorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.light.expenseText,
  },
  footer: {
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two + 2,
    paddingBottom: Spacing.three,
    backgroundColor: Colors.light.background,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    alignItems: 'center',
  },
  primaryButton: {
    width: '100%',
    maxWidth: MaxContentWidth,
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
  },
  primaryButtonBusy: {
    opacity: 0.78,
  },
  primaryButtonText: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  emptyPropertiesWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.four,
    gap: Spacing.three,
  },
  emptyPropertiesIcon: {
    width: 60,
    height: 60,
    borderRadius: 18,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyPropertiesTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptyPropertiesText: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.textSecondary,
    textAlign: 'center',
    maxWidth: 280,
  },
  pressed: {
    opacity: 0.72,
  },
});
