import { useLocalSearchParams, useRouter } from 'expo-router';
import { Camera, ChevronDown, ImagePlus } from 'lucide-react-native';
import { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { ProfileOptionSheet } from '@/components/settings/profile-option-sheet';
import { SupportAttachmentStrip } from '@/components/settings/support-attachment-strip';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import { validateSupportTicketInput } from '@/lib/profile-settings-core';
import {
  MAX_SUPPORT_ATTACHMENTS,
  captureSupportAttachmentFromCamera,
  deleteSupportAttachmentFile,
  pickSupportAttachmentFromLibrary,
} from '@/lib/support-attachments';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  getOptionLabel,
} from '@/lib/support-constants';
import type {
  SupportAttachment,
  SupportTicketCategory,
  SupportTicketPriority,
} from '@/types/profile-support';

function resolveInitialCategory(param?: string): SupportTicketCategory {
  if (param && TICKET_CATEGORIES.some((item) => item.value === param)) {
    return param as SupportTicketCategory;
  }
  return 'general_inquiry';
}

export default function CreateSupportTicketScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ category?: string; subject?: string }>();
  const { ownerId, createTicket } = useOwnerProfileSettings();

  const [subject, setSubject] = useState(
    typeof params.subject === 'string' ? params.subject : ''
  );
  const [category, setCategory] = useState<SupportTicketCategory>(
    resolveInitialCategory(typeof params.category === 'string' ? params.category : undefined)
  );
  const [priority, setPriority] = useState<SupportTicketPriority>('medium');
  const [description, setDescription] = useState('');
  const [attachments, setAttachments] = useState<SupportAttachment[]>([]);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);

  const [errors, setErrors] = useState<{ subject?: string; description?: string }>({});
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const canAddMore = attachments.length < MAX_SUPPORT_ATTACHMENTS;

  const handlePickFromLibrary = async () => {
    if (!ownerId || !canAddMore || isPicking) return;
    setAttachmentError(null);
    setIsPicking(true);
    try {
      const result = await pickSupportAttachmentFromLibrary(ownerId);
      if (result.ok) {
        setAttachments((prev) => [...prev, result.attachment]);
      } else if (!result.cancelled && result.errorMessage) {
        setAttachmentError(result.errorMessage);
      }
    } finally {
      setIsPicking(false);
    }
  };

  const handleCaptureCamera = async () => {
    if (!ownerId || !canAddMore || isPicking) return;
    setAttachmentError(null);
    setIsPicking(true);
    try {
      const result = await captureSupportAttachmentFromCamera(ownerId);
      if (result.ok) {
        setAttachments((prev) => [...prev, result.attachment]);
      } else if (!result.cancelled && result.errorMessage) {
        setAttachmentError(result.errorMessage);
      }
    } finally {
      setIsPicking(false);
    }
  };

  const handleRemoveAttachment = (attachmentId: string) => {
    setAttachments((prev) => {
      const removed = prev.find((att) => att.id === attachmentId);
      if (removed) deleteSupportAttachmentFile(removed.uri);
      return prev.filter((att) => att.id !== attachmentId);
    });
  };

  const handleSubmit = () => {
    if (isSubmitting) return;
    setSubmitError(null);

    const validation = validateSupportTicketInput({ subject, description });
    if (!validation.valid) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setIsSubmitting(true);
    const created = createTicket({
      subject: subject.trim(),
      category,
      priority,
      description: description.trim(),
      attachments,
    });
    setIsSubmitting(false);

    if (!created) {
      setSubmitError('Unable to save your ticket. Please make sure you are signed in and try again.');
      return;
    }

    router.replace({
      pathname: '/settings/support/[ticketId]',
      params: { ticketId: created.id },
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="createTicketBgGrad" fadeHeight={210} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          style={styles.flex}
          contentContainerStyle={[
            styles.scrollContent,
            { paddingBottom: 112 + Math.max(insets.bottom, 12) },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.inner}>
            <FinanceFormScreenHeader
              title="Raise a Ticket"
              onBack={() => router.back()}
            />

            <View style={styles.formStack}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Subject *</Text>
                <TextInput
                  value={subject}
                  onChangeText={(text) => {
                    setSubject(text);
                    if (errors.subject) setErrors((prev) => ({ ...prev, subject: undefined }));
                  }}
                  placeholder="Briefly summarize your issue or request"
                  placeholderTextColor={Colors.light.textDisabled}
                  style={[styles.input, errors.subject && styles.inputError]}
                  maxLength={140}
                />
                {errors.subject ? <Text style={styles.fieldError}>{errors.subject}</Text> : null}
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Category</Text>
                <Pressable
                  onPress={() => setCategorySheetOpen(true)}
                  accessibilityRole="button"
                  accessibilityLabel="Select ticket category"
                  style={({ pressed }) => [styles.selectInput, pressed && styles.pressed]}>
                  <Text style={styles.selectText} numberOfLines={1}>
                    {getOptionLabel(TICKET_CATEGORIES, category)}
                  </Text>
                  <ChevronDown size={18} color={Colors.light.textSecondary} strokeWidth={2} />
                </Pressable>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Priority</Text>
                <View style={styles.priorityRow}>
                  {TICKET_PRIORITIES.map((opt) => {
                    const selected = opt.value === priority;
                    return (
                      <Pressable
                        key={opt.value}
                        onPress={() => setPriority(opt.value)}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        style={({ pressed }) => [
                          styles.priorityChip,
                          selected && styles.priorityChipActive,
                          pressed && styles.pressed,
                        ]}>
                        <Text
                          style={[
                            styles.priorityChipText,
                            selected && styles.priorityChipTextActive,
                          ]}>
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Description *</Text>
                <TextInput
                  value={description}
                  onChangeText={(text) => {
                    setDescription(text);
                    if (errors.description) {
                      setErrors((prev) => ({ ...prev, description: undefined }));
                    }
                  }}
                  placeholder="Describe what happened, steps to reproduce, or what help you need..."
                  placeholderTextColor={Colors.light.textDisabled}
                  multiline
                  textAlignVertical="top"
                  style={[styles.textarea, errors.description && styles.inputError]}
                  maxLength={2000}
                />
                {errors.description ? (
                  <Text style={styles.fieldError}>{errors.description}</Text>
                ) : null}
              </View>

              <View style={styles.fieldGroup}>
                <View style={styles.attachHeaderRow}>
                  <Text style={styles.label}>Attachments / Proof (Optional)</Text>
                  <Text style={styles.attachCount}>
                    {attachments.length}/{MAX_SUPPORT_ATTACHMENTS}
                  </Text>
                </View>

                <View style={styles.attachButtonsRow}>
                  <Pressable
                    onPress={() => {
                      void handlePickFromLibrary();
                    }}
                    disabled={!canAddMore || isPicking}
                    accessibilityRole="button"
                    accessibilityLabel="Attach image from gallery"
                    style={({ pressed }) => [
                      styles.attachBtn,
                      (!canAddMore || isPicking) && styles.attachBtnDisabled,
                      pressed && canAddMore && styles.pressed,
                    ]}>
                    <ImagePlus size={18} color={Colors.light.primary} strokeWidth={2} />
                    <Text style={styles.attachBtnText}>Gallery</Text>
                  </Pressable>

                  <Pressable
                    onPress={() => {
                      void handleCaptureCamera();
                    }}
                    disabled={!canAddMore || isPicking}
                    accessibilityRole="button"
                    accessibilityLabel="Capture proof photo with camera"
                    style={({ pressed }) => [
                      styles.attachBtn,
                      (!canAddMore || isPicking) && styles.attachBtnDisabled,
                      pressed && canAddMore && styles.pressed,
                    ]}>
                    <Camera size={18} color={Colors.light.primary} strokeWidth={2} />
                    <Text style={styles.attachBtnText}>Camera</Text>
                  </Pressable>
                </View>

                <Text style={styles.helperText}>
                  Attach screenshots or photos (JPG, PNG, WEBP, HEIC up to 10 MB). PDF/document uploads require adding expo-document-picker in a future native build.
                </Text>

                {attachmentError ? (
                  <Text style={styles.fieldError}>{attachmentError}</Text>
                ) : null}

                {attachments.length > 0 ? (
                  <SupportAttachmentStrip
                    attachments={attachments}
                    onRemove={handleRemoveAttachment}
                  />
                ) : null}
              </View>

              {submitError ? <Text style={styles.fieldError}>{submitError}</Text> : null}
            </View>
          </View>
        </ScrollView>

        <View style={[styles.stickyFooter, { paddingBottom: Math.max(insets.bottom, 14) }]}>
          <View style={styles.footerInner}>
            <Pressable
              onPress={handleSubmit}
              disabled={isSubmitting}
              accessibilityRole="button"
              accessibilityLabel="Submit Support Ticket"
              style={({ pressed }) => [
                styles.primaryBtn,
                isSubmitting && styles.attachBtnDisabled,
                pressed && !isSubmitting && styles.pressed,
              ]}>
              <Text style={styles.primaryBtnText}>
                {isSubmitting ? 'Submitting...' : 'Submit Ticket'}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      <ProfileOptionSheet
        visible={categorySheetOpen}
        title="Ticket Category"
        options={TICKET_CATEGORIES}
        selectedValue={category}
        onSelect={(val) => setCategory(val)}
        onClose={() => setCategorySheetOpen(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: Spacing.two,
  },
  formStack: {
    gap: 16,
  },
  fieldGroup: {
    gap: 7,
  },
  label: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  input: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    fontSize: 15,
    color: Colors.light.text,
  },
  textarea: {
    minHeight: 120,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14.5,
    lineHeight: 21,
    color: Colors.light.text,
  },
  inputError: {
    borderColor: Colors.light.expense,
  },
  selectInput: {
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  selectText: {
    flex: 1,
    fontSize: 15,
    color: Colors.light.text,
  },
  priorityRow: {
    flexDirection: 'row',
    gap: 8,
  },
  priorityChip: {
    flex: 1,
    minHeight: 42,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priorityChipActive: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  priorityChipText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  priorityChipTextActive: {
    color: Colors.light.surface,
  },
  attachHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  attachCount: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  attachButtonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  attachBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  attachBtnDisabled: {
    opacity: 0.55,
  },
  attachBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  helperText: {
    fontSize: 12,
    lineHeight: 17,
    color: Colors.light.textMuted,
  },
  fieldError: {
    fontSize: 12.5,
    color: Colors.light.expenseText,
    fontWeight: '500',
  },
  stickyFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.three,
    paddingTop: 12,
    alignItems: 'center',
  },
  footerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  primaryBtn: {
    minHeight: 52,
    borderRadius: 14,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
