import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  History,
  ImagePlus,
  RotateCcw,
  Send,
} from 'lucide-react-native';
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

import { SupportAttachmentStrip } from '@/components/settings/support-attachment-strip';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import {
  MAX_SUPPORT_ATTACHMENTS,
  deleteSupportAttachmentFile,
  pickSupportAttachmentFromLibrary,
} from '@/lib/support-attachments';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITY_META,
  TICKET_STATUS_META,
  getOptionLabel,
} from '@/lib/support-constants';
import type { SupportAttachment } from '@/types/profile-support';

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export default function SupportTicketDetailsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ ticketId?: string }>();
  const ticketId = typeof params.ticketId === 'string' ? params.ticketId : '';

  const { ownerId, getTicketById, addTicketReply, setTicketClosedState } =
    useOwnerProfileSettings();
  const ticket = getTicketById(ticketId);

  const [replyText, setReplyText] = useState('');
  const [replyAttachments, setReplyAttachments] = useState<SupportAttachment[]>([]);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [isPicking, setIsPicking] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  if (!ticket) {
    return (
      <SafeAreaView edges={['top', 'left', 'right', 'bottom']} style={styles.safeArea}>
        <BrandedScreenBackground gradientId="ticketMissingBgGrad" />
        <View style={styles.missingWrap}>
          <Text style={styles.missingTitle}>Ticket not found</Text>
          <Text style={styles.missingSubtitle}>
            This support ticket is unavailable under the active owner account.
          </Text>
          <Pressable
            onPress={() => router.back()}
            style={({ pressed }) => [styles.missingBtn, pressed && styles.pressed]}>
            <Text style={styles.missingBtnText}>Back to Help & Support</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const statusMeta = TICKET_STATUS_META[ticket.status];
  const priorityMeta = TICKET_PRIORITY_META[ticket.priority];
  const categoryLabel = getOptionLabel(TICKET_CATEGORIES, ticket.category);
  const isClosed = ticket.status === 'closed';

  const handlePickReplyAttachment = async () => {
    if (!ownerId || isPicking || replyAttachments.length >= MAX_SUPPORT_ATTACHMENTS) return;
    setReplyError(null);
    setIsPicking(true);
    try {
      const result = await pickSupportAttachmentFromLibrary(ownerId);
      if (result.ok) {
        setReplyAttachments((prev) => [...prev, result.attachment]);
      } else if (!result.cancelled && result.errorMessage) {
        setReplyError(result.errorMessage);
      }
    } finally {
      setIsPicking(false);
    }
  };

  const handleRemoveReplyAttachment = (id: string) => {
    setReplyAttachments((prev) => {
      const found = prev.find((item) => item.id === id);
      if (found) deleteSupportAttachmentFile(found.uri);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleSendReply = () => {
    const trimmed = replyText.trim();
    if (!trimmed && replyAttachments.length === 0) return;
    setReplyError(null);
    const updated = addTicketReply({
      ticketId: ticket.id,
      body: trimmed,
      attachments: replyAttachments,
    });
    if (!updated) {
      setReplyError('Could not save your follow-up message. Please try again.');
      return;
    }
    setReplyText('');
    setReplyAttachments([]);
  };

  const handleToggleClosed = () => {
    setTicketClosedState(ticket.id, !isClosed);
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="ticketDetailsBgGrad" fadeHeight={190} />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.headerWrap}>
          <View style={styles.headerInner}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ChevronLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>

            <View style={styles.headerTitleBlock}>
              <Text style={styles.headerTicketNum}>{ticket.ticketNumber}</Text>
              <Text style={styles.headerTitle} numberOfLines={1}>
                {ticket.subject}
              </Text>
            </View>

            <Pressable
              onPress={handleToggleClosed}
              accessibilityRole="button"
              accessibilityLabel={isClosed ? 'Reopen ticket' : 'Close ticket'}
              style={({ pressed }) => [
                styles.statusActionBtn,
                isClosed && styles.reopenActionBtn,
                pressed && styles.pressed,
              ]}>
              {isClosed ? (
                <RotateCcw size={14} color={Colors.light.primary} strokeWidth={2.2} />
              ) : (
                <CheckCircle2 size={14} color={Colors.light.successText} strokeWidth={2.2} />
              )}
              <Text
                style={[
                  styles.statusActionText,
                  isClosed && styles.reopenActionText,
                ]}>
                {isClosed ? 'Reopen' : 'Close'}
              </Text>
            </Pressable>
          </View>
        </View>

        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.inner}>
            <View style={styles.metaCard}>
              <Text style={styles.subjectHeading}>{ticket.subject}</Text>
              <View style={styles.badgesRow}>
                <View
                  style={[
                    styles.pillBadge,
                    { backgroundColor: statusMeta.bg, borderColor: statusMeta.border },
                  ]}>
                  <Text style={[styles.pillText, { color: statusMeta.text }]}>
                    {statusMeta.label}
                  </Text>
                </View>
                <View
                  style={[
                    styles.pillBadge,
                    { backgroundColor: priorityMeta.bg, borderColor: priorityMeta.border },
                  ]}>
                  <Text style={[styles.pillText, { color: priorityMeta.text }]}>
                    {priorityMeta.label} Priority
                  </Text>
                </View>
                <View style={styles.categoryBadge}>
                  <Text style={styles.categoryBadgeText}>{categoryLabel}</Text>
                </View>
              </View>
              <Text style={styles.timestampText}>
                Submitted {formatDateTime(ticket.createdAt)}
              </Text>
            </View>

            <View style={styles.threadStack}>
              {ticket.messages.map((msg) => (
                <View key={msg.id} style={styles.ownerBubble}>
                  <View style={styles.bubbleHeader}>
                    <Text style={styles.bubbleSender}>You</Text>
                    <Text style={styles.bubbleTime}>{formatDateTime(msg.createdAt)}</Text>
                  </View>
                  {msg.body ? <Text style={styles.bubbleBody}>{msg.body}</Text> : null}
                  {msg.attachments.length > 0 ? (
                    <View style={styles.bubbleAttachments}>
                      <SupportAttachmentStrip attachments={msg.attachments} compact />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>

            <View style={styles.historyCard}>
              <Pressable
                onPress={() => setShowHistory((prev) => !prev)}
                accessibilityRole="button"
                accessibilityLabel="Toggle ticket history"
                style={styles.historyHeader}>
                <View style={styles.historyTitleRow}>
                  <History size={16} color={Colors.light.textSecondary} strokeWidth={2} />
                  <Text style={styles.historyTitle}>
                    Ticket History ({ticket.history.length})
                  </Text>
                </View>
                {showHistory ? (
                  <ChevronUp size={17} color={Colors.light.textMuted} strokeWidth={2} />
                ) : (
                  <ChevronDown size={17} color={Colors.light.textMuted} strokeWidth={2} />
                )}
              </Pressable>

              {showHistory ? (
                <View style={styles.historyList}>
                  {ticket.history.map((event) => (
                    <View key={event.id} style={styles.historyRow}>
                      <View style={styles.historyDot} />
                      <View style={styles.historyTextWrap}>
                        <Text style={styles.historySummary}>{event.summary}</Text>
                        <Text style={styles.historyTime}>{formatDateTime(event.createdAt)}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </View>
        </ScrollView>

        <View style={[styles.composerWrap, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <View style={styles.composerInner}>
            {replyError ? <Text style={styles.replyErrorText}>{replyError}</Text> : null}

            {replyAttachments.length > 0 ? (
              <SupportAttachmentStrip
                attachments={replyAttachments}
                onRemove={handleRemoveReplyAttachment}
                compact
              />
            ) : null}

            <View style={styles.composerRow}>
              <Pressable
                onPress={() => {
                  void handlePickReplyAttachment();
                }}
                disabled={isPicking || replyAttachments.length >= MAX_SUPPORT_ATTACHMENTS}
                accessibilityRole="button"
                accessibilityLabel="Attach screenshot"
                style={({ pressed }) => [
                  styles.composerIconBtn,
                  (isPicking || replyAttachments.length >= MAX_SUPPORT_ATTACHMENTS) &&
                    styles.disabled,
                  pressed && styles.pressed,
                ]}>
                <ImagePlus size={20} color={Colors.light.primary} strokeWidth={2} />
              </Pressable>

              <TextInput
                value={replyText}
                onChangeText={setReplyText}
                placeholder={
                  isClosed ? 'Add a reply to reopen this ticket...' : 'Write a follow-up note...'
                }
                placeholderTextColor={Colors.light.textDisabled}
                style={styles.composerInput}
                multiline
                maxLength={1500}
              />

              <Pressable
                onPress={handleSendReply}
                disabled={!replyText.trim() && replyAttachments.length === 0}
                accessibilityRole="button"
                accessibilityLabel="Send reply"
                style={({ pressed }) => [
                  styles.sendBtn,
                  !replyText.trim() && replyAttachments.length === 0 && styles.sendBtnDisabled,
                  pressed && styles.pressed,
                ]}>
                <Send size={18} color={Colors.light.surface} strokeWidth={2.2} />
              </Pressable>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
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
  headerWrap: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.light.border,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.outline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  headerTicketNum: {
    fontSize: 11.5,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  headerTitle: {
    fontSize: 16.5,
    fontWeight: '600',
    color: Colors.light.text,
  },
  statusActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.successBorder,
    backgroundColor: Colors.light.successMuted,
  },
  reopenActionBtn: {
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.primaryMuted,
  },
  statusActionText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: Colors.light.successText,
  },
  reopenActionText: {
    color: Colors.light.primary,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    paddingBottom: 24,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 14,
  },
  metaCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    gap: 10,
  },
  subjectHeading: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: Colors.light.text,
  },
  badgesRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  pillBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
  },
  pillText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  categoryBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: Colors.light.backgroundElement,
    borderWidth: 1,
    borderColor: Colors.light.border,
  },
  categoryBadgeText: {
    fontSize: 11.5,
    fontWeight: '500',
    color: Colors.light.textSecondary,
  },
  timestampText: {
    fontSize: 12,
    color: Colors.light.textMuted,
  },
  threadStack: {
    gap: 12,
  },
  ownerBubble: {
    alignSelf: 'flex-end',
    width: '92%',
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    padding: 13,
    gap: 6,
  },
  bubbleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  bubbleSender: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  bubbleTime: {
    fontSize: 11,
    color: Colors.light.textMuted,
  },
  bubbleBody: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.light.text,
  },
  bubbleAttachments: {
    marginTop: 4,
  },
  historyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    overflow: 'hidden',
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  historyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  historyTitle: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  historyList: {
    paddingHorizontal: 14,
    paddingBottom: 12,
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingTop: 10,
  },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  historyDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.light.primary,
    marginTop: 5,
  },
  historyTextWrap: {
    flex: 1,
    gap: 1,
  },
  historySummary: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.text,
  },
  historyTime: {
    fontSize: 11.5,
    color: Colors.light.textMuted,
  },
  composerWrap: {
    backgroundColor: Colors.light.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
    paddingHorizontal: Spacing.three,
    paddingTop: 10,
    alignItems: 'center',
  },
  composerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 8,
  },
  replyErrorText: {
    fontSize: 12,
    color: Colors.light.expenseText,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  composerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerInput: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14.5,
    color: Colors.light.text,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  disabled: {
    opacity: 0.5,
  },
  missingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    gap: 10,
  },
  missingTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: Colors.light.text,
  },
  missingSubtitle: {
    fontSize: 14,
    color: Colors.light.textSecondary,
    textAlign: 'center',
  },
  missingBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
  },
  missingBtnText: {
    fontSize: 14.5,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  pressed: {
    opacity: 0.72,
  },
});
