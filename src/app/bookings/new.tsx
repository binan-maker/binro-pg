import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowLeft, Calendar, Check, ChevronDown } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  ActionNoticeModal,
  type ActionNotice,
} from '@/components/home/action-notice-modal';
import { TenantDatePickerModal } from '@/components/tenants/tenant-picker-sheets';
import { KeyboardAwareForm, KeyboardAwareScrollView } from '@/components/ui/keyboard-aware-form';
import {
  BrandedScreenBackground,
  BrandedSheetBackground,
} from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, Radius, Spacing } from '@/constants/theme';
import { useAuth } from '@/context/auth-context';
import { usePropertySelection } from '@/context/property-context';
import {
  getAvailableBedLabelsForRoom,
  getRoomBedOccupancySnapshot,
} from '@/lib/bookings';
import {
  filterMoneyInput,
  sanitizeDigits,
  TENANT_GENDER_OPTIONS,
  TENANT_RENTAL_TYPE_OPTIONS,
} from '@/lib/tenant-form';
import type { BookingFormErrors } from '@/types/bookings';
import type { TenantGender, TenantRentalType } from '@/types/home';
import { formatShortDate, getTodayDateString } from '@/utils/finance';

export default function NewBookingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ propertyId?: string; roomId?: string }>();
  const { profile } = useAuth();
  const {
    properties,
    rooms,
    tenants,
    movedOutTenants,
    bookings,
    selectedPropertyId,
    addBooking,
  } = usePropertySelection();

  const initialPropertyId = useMemo(() => {
    if (typeof params.propertyId === 'string' && properties.some((p) => p.id === params.propertyId)) {
      return params.propertyId;
    }
    if (selectedPropertyId !== 'all' && properties.some((p) => p.id === selectedPropertyId)) {
      return selectedPropertyId;
    }
    return properties[0]?.id ?? '';
  }, [params.propertyId, properties, selectedPropertyId]);

  const todayISO = getTodayDateString();
  const [propertyId, setPropertyId] = useState(initialPropertyId);
  const [roomId, setRoomId] = useState(
    typeof params.roomId === 'string' ? params.roomId : ''
  );
  const [bedLabel, setBedLabel] = useState('');
  const [fullName, setFullName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState<TenantGender | ''>('');
  const [rentalType, setRentalType] = useState<TenantRentalType | ''>('Monthly');
  const [bookingDate, setBookingDate] = useState(todayISO);
  const [expectedMoveInDate, setExpectedMoveInDate] = useState(todayISO);
  const [expectedRentAmount, setExpectedRentAmount] = useState('');
  const [expectedDepositAmount, setExpectedDepositAmount] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<BookingFormErrors>({});
  const [notice, setNotice] = useState<ActionNotice | null>(null);

  const [propertySheetOpen, setPropertySheetOpen] = useState(false);
  const [roomSheetOpen, setRoomSheetOpen] = useState(false);
  const [bedSheetOpen, setBedSheetOpen] = useState(false);
  const [dateTarget, setDateTarget] = useState<'booking' | 'move_in' | null>(null);

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === propertyId) ?? null,
    [properties, propertyId]
  );

  const propertyRooms = useMemo(
    () => rooms.filter((r) => r.propertyId === propertyId),
    [rooms, propertyId]
  );

  const selectedRoom = useMemo(
    () => propertyRooms.find((r) => r.id === roomId) ?? null,
    [propertyRooms, roomId]
  );

  const roomOptions = useMemo(
    () =>
      propertyRooms.map((room) => {
        const snapshot = getRoomBedOccupancySnapshot({
          room,
          activeTenants: tenants,
          movedOutTenants,
          bookings,
        });
        return { room, snapshot };
      }),
    [propertyRooms, tenants, movedOutTenants, bookings]
  );

  const availableBedLabels = useMemo(() => {
    if (!selectedRoom) return [];
    return getAvailableBedLabelsForRoom({
      room: selectedRoom,
      activeTenants: tenants,
      movedOutTenants,
      bookings,
    });
  }, [selectedRoom, tenants, movedOutTenants, bookings]);

  const handleSelectProperty = (nextId: string) => {
    setPropertyId(nextId);
    setRoomId('');
    setBedLabel('');
    setErrors((prev) => ({ ...prev, propertyId: undefined, roomId: undefined, bedLabel: undefined }));
    setPropertySheetOpen(false);
  };

  const handleSelectRoom = (nextRoomId: string) => {
    setRoomId(nextRoomId);
    setBedLabel('');
    const matched = propertyRooms.find((r) => r.id === nextRoomId);
    if (matched?.rentPerBed && !expectedRentAmount.trim()) {
      setExpectedRentAmount(String(matched.rentPerBed));
    }
    setErrors((prev) => ({ ...prev, roomId: undefined, bedLabel: undefined }));
    setRoomSheetOpen(false);
  };

  const handleSubmit = () => {
    const result = addBooking({
      propertyId,
      roomId,
      bedLabel: bedLabel || undefined,
      fullName,
      phoneCountryCode: '+91',
      phoneNumber,
      email: email.trim() || undefined,
      gender: gender || undefined,
      rentalType: rentalType || undefined,
      expectedRentAmount,
      expectedDepositAmount,
      bookingDate,
      expectedMoveInDate,
      notes: notes.trim() || undefined,
      actorName:
        [profile?.first_name, profile?.last_name].filter(Boolean).join(' ').trim() || undefined,
    });

    if (!result.ok) {
      if (result.errors) setErrors(result.errors);
      setNotice({ title: 'Cannot Create Booking', message: result.message });
      return;
    }

    router.replace({
      pathname: '/bookings/[bookingId]',
      params: { bookingId: result.booking.id },
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="bookingsNewBgGrad" />
      <View style={styles.header}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
          <ArrowLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
        </Pressable>
        <Text style={styles.headerTitle}>New Booking</Text>
        <View style={styles.headerSpacer} />
      </View>

      <KeyboardAwareForm>
        <KeyboardAwareScrollView
          style={styles.scroll}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: Math.max(insets.bottom, 20) + 90 },
          ]}
          showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Guest Details</Text>

            <View style={styles.field}>
              <Text style={styles.label}>Full Name *</Text>
              <TextInput
                value={fullName}
                onChangeText={(text) => {
                  setFullName(text);
                  if (errors.fullName) setErrors((p) => ({ ...p, fullName: undefined }));
                }}
                placeholder="e.g. Rohan Sharma"
                placeholderTextColor={Colors.light.textMuted}
                style={[styles.input, Boolean(errors.fullName) && styles.inputError]}
              />
              {errors.fullName ? <Text style={styles.errorText}>{errors.fullName}</Text> : null}
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Mobile Number *</Text>
              <View style={[styles.phoneRow, Boolean(errors.phoneNumber) && styles.inputError]}>
                <Text style={styles.phoneCode}>+91</Text>
                <TextInput
                  value={phoneNumber}
                  onChangeText={(text) => {
                    setPhoneNumber(sanitizeDigits(text, 10));
                    if (errors.phoneNumber) setErrors((p) => ({ ...p, phoneNumber: undefined }));
                  }}
                  placeholder="10-digit mobile number"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="phone-pad"
                  maxLength={10}
                  style={styles.phoneInput}
                />
              </View>
              {errors.phoneNumber ? <Text style={styles.errorText}>{errors.phoneNumber}</Text> : null}
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Email (optional)</Text>
              <TextInput
                value={email}
                onChangeText={(text) => {
                  setEmail(text);
                  if (errors.email) setErrors((p) => ({ ...p, email: undefined }));
                }}
                placeholder="guest@example.com"
                placeholderTextColor={Colors.light.textMuted}
                keyboardType="email-address"
                autoCapitalize="none"
                style={[styles.input, Boolean(errors.email) && styles.inputError]}
              />
              {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Gender (optional)</Text>
              <View style={styles.chipRow}>
                {TENANT_GENDER_OPTIONS.map((opt) => {
                  const selected = gender === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => setGender(selected ? '' : opt)}
                      style={[styles.chip, selected && styles.chipActive]}>
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>{opt}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Room & Bed Allocation</Text>

            <View style={styles.field}>
              <Text style={styles.label}>Property *</Text>
              <Pressable
                onPress={() => setPropertySheetOpen(true)}
                style={[styles.selectBox, Boolean(errors.propertyId) && styles.inputError]}>
                <Text style={[styles.selectText, !selectedProperty && styles.placeholderText]}>
                  {selectedProperty ? selectedProperty.name : 'Select property'}
                </Text>
                <ChevronDown size={18} color={Colors.light.textMuted} />
              </Pressable>
              {errors.propertyId ? <Text style={styles.errorText}>{errors.propertyId}</Text> : null}
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Room *</Text>
              <Pressable
                disabled={!propertyId}
                onPress={() => setRoomSheetOpen(true)}
                style={[
                  styles.selectBox,
                  !propertyId && styles.selectDisabled,
                  Boolean(errors.roomId) && styles.inputError,
                ]}>
                <Text style={[styles.selectText, !selectedRoom && styles.placeholderText]}>
                  {selectedRoom ? `Room ${selectedRoom.roomNumber}` : 'Select room'}
                </Text>
                <ChevronDown size={18} color={Colors.light.textMuted} />
              </Pressable>
              {errors.roomId ? <Text style={styles.errorText}>{errors.roomId}</Text> : null}
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Preferred Bed (optional)</Text>
              <Pressable
                disabled={!selectedRoom}
                onPress={() => setBedSheetOpen(true)}
                style={[
                  styles.selectBox,
                  !selectedRoom && styles.selectDisabled,
                  Boolean(errors.bedLabel) && styles.inputError,
                ]}>
                <Text style={[styles.selectText, !bedLabel && styles.placeholderText]}>
                  {bedLabel || 'Any available bed'}
                </Text>
                <ChevronDown size={18} color={Colors.light.textMuted} />
              </Pressable>
              {errors.bedLabel ? <Text style={styles.errorText}>{errors.bedLabel}</Text> : null}
            </View>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Dates & Terms</Text>

            <View style={styles.twoCol}>
              <View style={[styles.field, styles.halfCol]}>
                <Text style={styles.label}>Booking Date *</Text>
                <Pressable
                  onPress={() => setDateTarget('booking')}
                  style={[styles.selectBox, Boolean(errors.bookingDate) && styles.inputError]}>
                  <Text style={styles.selectText}>{formatShortDate(bookingDate)}</Text>
                  <Calendar size={16} color={Colors.light.textMuted} />
                </Pressable>
              </View>

              <View style={[styles.field, styles.halfCol]}>
                <Text style={styles.label}>Expected Move-In *</Text>
                <Pressable
                  onPress={() => setDateTarget('move_in')}
                  style={[styles.selectBox, Boolean(errors.expectedMoveInDate) && styles.inputError]}>
                  <Text style={styles.selectText}>{formatShortDate(expectedMoveInDate)}</Text>
                  <Calendar size={16} color={Colors.light.textMuted} />
                </Pressable>
              </View>
            </View>
            {errors.expectedMoveInDate ? (
              <Text style={styles.errorText}>{errors.expectedMoveInDate}</Text>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>Stay Type</Text>
              <View style={styles.chipRow}>
                {TENANT_RENTAL_TYPE_OPTIONS.map((opt) => {
                  const selected = rentalType === opt;
                  return (
                    <Pressable
                      key={opt}
                      onPress={() => setRentalType(opt)}
                      style={[styles.chip, selected && styles.chipActive]}>
                      <Text style={[styles.chipText, selected && styles.chipTextActive]}>{opt}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            <View style={styles.twoCol}>
              <View style={[styles.field, styles.halfCol]}>
                <Text style={styles.label}>Expected Rent (₹)</Text>
                <TextInput
                  value={expectedRentAmount}
                  onChangeText={(text) => setExpectedRentAmount(filterMoneyInput(text))}
                  placeholder="Optional"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>

              <View style={[styles.field, styles.halfCol]}>
                <Text style={styles.label}>Expected Deposit (₹)</Text>
                <TextInput
                  value={expectedDepositAmount}
                  onChangeText={(text) => setExpectedDepositAmount(filterMoneyInput(text))}
                  placeholder="Optional"
                  placeholderTextColor={Colors.light.textMuted}
                  keyboardType="numeric"
                  style={styles.input}
                />
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Notes (optional)</Text>
              <TextInput
                value={notes}
                onChangeText={setNotes}
                placeholder="Any arrival notes or preferences"
                placeholderTextColor={Colors.light.textMuted}
                multiline
                numberOfLines={3}
                style={[styles.input, styles.notesInput]}
              />
            </View>
          </View>
        </KeyboardAwareScrollView>
      </KeyboardAwareForm>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <Pressable
          onPress={handleSubmit}
          accessibilityRole="button"
          style={({ pressed }) => [styles.submitBtn, pressed && styles.submitBtnPressed]}>
          <Text style={styles.submitText}>Save Booking</Text>
        </Pressable>
      </View>

      {/* Property picker */}
      <Modal visible={propertySheetOpen} transparent animationType="slide" onRequestClose={() => setPropertySheetOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setPropertySheetOpen(false)}>
          <Pressable style={styles.sheetCard} onPress={(e) => e.stopPropagation()}>
            <BrandedSheetBackground gradientId="newBookingPropertySheetBgGrad" />
            <Text style={styles.sheetTitle}>Select Property</Text>
            <ScrollView style={styles.sheetList}>
              {properties.map((prop) => (
                <Pressable
                  key={prop.id}
                  onPress={() => handleSelectProperty(prop.id)}
                  style={styles.sheetRow}>
                  <Text style={styles.sheetRowText}>{prop.name}</Text>
                  {prop.id === propertyId ? <Check size={18} color={Colors.light.primary} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Room picker */}
      <Modal visible={roomSheetOpen} transparent animationType="slide" onRequestClose={() => setRoomSheetOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setRoomSheetOpen(false)}>
          <Pressable style={styles.sheetCard} onPress={(e) => e.stopPropagation()}>
            <BrandedSheetBackground gradientId="newBookingRoomSheetBgGrad" />
            <Text style={styles.sheetTitle}>Select Room</Text>
            <ScrollView style={styles.sheetList}>
              {roomOptions.length === 0 ? (
                <Text style={styles.sheetEmpty}>No rooms found in this property.</Text>
              ) : (
                roomOptions.map(({ room, snapshot }) => (
                  <Pressable
                    key={room.id}
                    disabled={snapshot.freeBeds <= 0}
                    onPress={() => handleSelectRoom(room.id)}
                    style={[styles.sheetRow, snapshot.freeBeds <= 0 && styles.sheetRowDisabled]}>
                    <View>
                      <Text style={styles.sheetRowText}>Room {room.roomNumber}</Text>
                      <Text style={styles.sheetRowMeta}>
                        {snapshot.freeBeds > 0
                          ? `${snapshot.freeBeds} bed${snapshot.freeBeds === 1 ? '' : 's'} available`
                          : 'Full (no beds available)'}
                        {snapshot.heldByBookings > 0 ? ` · ${snapshot.heldByBookings} reserved` : ''}
                      </Text>
                    </View>
                    {room.id === roomId ? <Check size={18} color={Colors.light.primary} /> : null}
                  </Pressable>
                ))
              )}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Bed picker */}
      <Modal visible={bedSheetOpen} transparent animationType="slide" onRequestClose={() => setBedSheetOpen(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setBedSheetOpen(false)}>
          <Pressable style={styles.sheetCard} onPress={(e) => e.stopPropagation()}>
            <BrandedSheetBackground gradientId="newBookingBedSheetBgGrad" />
            <Text style={styles.sheetTitle}>Select Bed</Text>
            <ScrollView style={styles.sheetList}>
              <Pressable
                onPress={() => {
                  setBedLabel('');
                  setBedSheetOpen(false);
                }}
                style={styles.sheetRow}>
                <Text style={styles.sheetRowText}>Any available bed</Text>
                {!bedLabel ? <Check size={18} color={Colors.light.primary} /> : null}
              </Pressable>
              {availableBedLabels.map((label) => (
                <Pressable
                  key={label}
                  onPress={() => {
                    setBedLabel(label);
                    setErrors((prev) => ({ ...prev, bedLabel: undefined }));
                    setBedSheetOpen(false);
                  }}
                  style={styles.sheetRow}>
                  <Text style={styles.sheetRowText}>{label}</Text>
                  {bedLabel === label ? <Check size={18} color={Colors.light.primary} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <TenantDatePickerModal
        visible={dateTarget !== null}
        value={dateTarget === 'booking' ? bookingDate : expectedMoveInDate}
        onSelect={(date) => {
          if (dateTarget === 'booking') {
            setBookingDate(date);
            if (expectedMoveInDate < date) setExpectedMoveInDate(date);
          } else if (dateTarget === 'move_in') {
            setExpectedMoveInDate(date);
          }
          setErrors((prev) => ({ ...prev, bookingDate: undefined, expectedMoveInDate: undefined }));
          setDateTarget(null);
        }}
        onClose={() => setDateTarget(null)}
      />

      <ActionNoticeModal notice={notice} onClose={() => setNotice(null)} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  header: {
    height: 56,
    paddingHorizontal: Spacing.three,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'transparent',
    borderBottomWidth: 1,
    borderBottomColor: 'transparent',
  },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.text,
  },
  headerSpacer: {
    width: 36,
    height: 36,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: Spacing.three,
    gap: 12,
  },
  card: {
    backgroundColor: Colors.light.surface,
    borderRadius: Radius.card,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 16,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 2,
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  input: {
    height: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    fontSize: 14.5,
    color: Colors.light.text,
  },
  notesInput: {
    height: 82,
    paddingTop: 10,
    textAlignVertical: 'top',
  },
  phoneRow: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 12,
    gap: 8,
  },
  phoneCode: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
    paddingRight: 8,
    borderRightWidth: 1,
    borderRightColor: Colors.light.border,
  },
  phoneInput: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.text,
  },
  selectBox: {
    height: 46,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  selectDisabled: {
    opacity: 0.5,
    backgroundColor: Colors.light.backgroundElement,
  },
  selectText: {
    fontSize: 14.5,
    color: Colors.light.text,
    flex: 1,
  },
  placeholderText: {
    color: Colors.light.textMuted,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  errorText: {
    fontSize: 12,
    fontWeight: '500',
    color: Colors.light.expense,
  },
  twoCol: {
    flexDirection: 'row',
    gap: 10,
  },
  halfCol: {
    flex: 1,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.light.borderStrong,
    backgroundColor: Colors.light.surface,
  },
  chipActive: {
    backgroundColor: Colors.light.primaryMuted,
    borderColor: Colors.light.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  chipTextActive: {
    color: Colors.light.primary,
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    backgroundColor: Colors.light.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.light.border,
  },
  submitBtn: {
    height: 50,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnPressed: {
    backgroundColor: Colors.light.primaryAccent,
  },
  submitText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: Colors.light.surface,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: Colors.light.scrim,
    justifyContent: 'flex-end',
  },
  sheetCard: {
    backgroundColor: BrandedBackground.baseColor,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: Spacing.four,
    maxHeight: '60%',
    overflow: 'hidden',
  },
  sheetTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.light.text,
    marginBottom: 12,
  },
  sheetList: {
    maxHeight: 320,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  sheetRowDisabled: {
    opacity: 0.45,
  },
  sheetRowText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.light.text,
  },
  sheetRowMeta: {
    fontSize: 12.5,
    color: Colors.light.textSecondary,
    marginTop: 2,
  },
  sheetEmpty: {
    fontSize: 14,
    color: Colors.light.textMuted,
    paddingVertical: 20,
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
});
