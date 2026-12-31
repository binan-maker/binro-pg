import { useRouter } from 'expo-router';
import { BookOpen, Bot, Send, Ticket } from 'lucide-react-native';
import { type ComponentRef, useCallback, useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { FinanceFormScreenHeader } from '@/components/finance/finance-form-screen-header';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { computeAndroidKeyboardInset } from '@/components/ui/keyboard-aware-form';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { generateLocalSupportReply } from '@/lib/support-chatbot';
import {
  BINRO_FAQS,
  BINRO_HELP_TOPICS,
  BINRO_SUPPORT_EMAIL,
  BINRO_SUPPORT_PHONE_DISPLAY,
  SUGGESTED_CHATBOT_QUESTIONS,
} from '@/lib/support-constants';
import type { SupportChatMessage } from '@/types/profile-support';

function createInitialMessages(): SupportChatMessage[] {
  return [
    {
      id: 'welcome',
      role: 'assistant',
      text: `Hi! Ask me anything about properties, tenants, bookings, rent dues, deposits, or your profile. For direct help, call or WhatsApp ${BINRO_SUPPORT_PHONE_DISPLAY}, email ${BINRO_SUPPORT_EMAIL}, or raise a ticket.`,
      createdAt: new Date().toISOString(),
      suggestedFollowUps: SUGGESTED_CHATBOT_QUESTIONS.slice(0, 4),
    },
  ];
}

export default function SupportAssistantScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baselineHeightRef = useRef(0);
  const currentHeightRef = useRef(0);
  const keyboardVisibleRef = useRef(false);
  const rawKeyboardHeightRef = useRef(0);
  const shouldAutoScrollRef = useRef(false);

  const [messages, setMessages] = useState<SupportChatMessage[]>(createInitialMessages);
  const [input, setInput] = useState('');
  const [keyboardInset, setKeyboardInset] = useState(0);

  const scheduleScrollToBottom = useCallback((delayMs = 80) => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      scrollTimerRef.current = null;
      scrollRef.current?.scrollToEnd({ animated: true });
    }, delayMs);
  }, []);

  const syncAndroidInset = useCallback(
    (rawHeight: number) => {
      const nextInset = computeAndroidKeyboardInset({
        keyboardHeight: rawHeight,
        baselineHeight: baselineHeightRef.current,
        currentHeight: currentHeightRef.current,
        bottomSafeAreaInset: 0,
        navBarInset: insets.bottom,
      });
      setKeyboardInset(nextInset);
    },
    [insets.bottom]
  );

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      const height = Math.max(0, Math.round(event.endCoordinates.height));
      keyboardVisibleRef.current = true;
      rawKeyboardHeightRef.current = height;
      shouldAutoScrollRef.current = true;

      if (Platform.OS === 'android') {
        syncAndroidInset(height);
      } else {
        setKeyboardInset(height);
      }

      scheduleScrollToBottom(Platform.OS === 'android' ? 100 : 60);
    });

    const hideSub = Keyboard.addListener(hideEvent, () => {
      keyboardVisibleRef.current = false;
      rawKeyboardHeightRef.current = 0;
      setKeyboardInset(0);
    });

    return () => {
      showSub.remove();
      hideSub.remove();
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, [scheduleScrollToBottom, syncAndroidInset]);

  const handleContainerLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const nextHeight = event.nativeEvent.layout.height;
      if (nextHeight <= 0) return;
      currentHeightRef.current = nextHeight;

      if (!keyboardVisibleRef.current) {
        baselineHeightRef.current = nextHeight;
        return;
      }

      if (Platform.OS === 'android' && rawKeyboardHeightRef.current > 0) {
        syncAndroidInset(rawKeyboardHeightRef.current);
      }
    },
    [syncAndroidInset]
  );

  const sendQuestion = (questionText: string) => {
    const trimmed = questionText.trim();
    if (!trimmed) return;

    const nowMs = Date.now();
    const userMsg: SupportChatMessage = {
      id: `usr_${nowMs}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date(nowMs).toISOString(),
    };

    const reply = generateLocalSupportReply(trimmed);
    const matchedFaqs = BINRO_FAQS.filter((faq) => reply.matchedFaqIds.includes(faq.id));
    const relatedTopics = BINRO_HELP_TOPICS.filter((topic) =>
      reply.relatedTopicIds.includes(topic.id)
    );

    const botMsg: SupportChatMessage = {
      id: `bot_${nowMs + 1}`,
      role: 'assistant',
      text: reply.text,
      createdAt: new Date(nowMs + 1).toISOString(),
      matchedFaqs,
      relatedTopics,
      showCreateTicketCta: reply.usedFallback,
      suggestedFollowUps: reply.suggestedFollowUps,
    };

    shouldAutoScrollRef.current = true;
    setMessages((prev) => [...prev, userMsg, botMsg]);
    setInput('');
    scheduleScrollToBottom(80);
  };

  const handleContentSizeChange = useCallback(() => {
    if (shouldAutoScrollRef.current || keyboardVisibleRef.current) {
      shouldAutoScrollRef.current = false;
      scrollRef.current?.scrollToEnd({ animated: true });
    }
  }, []);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="assistantBgGrad" fadeHeight={200} />
      <View
        style={[styles.flex, { paddingBottom: keyboardInset }]}
        onLayout={handleContainerLayout}>
        <View style={styles.headerWrap}>
          <View style={styles.headerInner}>
            <FinanceFormScreenHeader
              title="Help Assistant"
              onBack={() => router.back()}
            />
          </View>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          onContentSizeChange={handleContentSizeChange}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}>
          <View style={styles.inner}>
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <View key={msg.id} style={styles.messageBlock}>
                  <View style={isUser ? styles.userBubble : styles.assistantBubble}>
                    {!isUser ? (
                      <View style={styles.assistantHeader}>
                        <View style={styles.botBadge}>
                          <Bot size={13} color={Colors.light.primary} strokeWidth={2.2} />
                        </View>
                        <Text style={styles.assistantName}>BinRo Help Guide</Text>
                      </View>
                    ) : null}
                    <Text style={isUser ? styles.userText : styles.assistantText}>{msg.text}</Text>
                  </View>

                  {!isUser && msg.relatedTopics && msg.relatedTopics.length > 0 ? (
                    <View style={styles.inlineLinksWrap}>
                      {msg.relatedTopics.map((topic) => (
                        <Pressable
                          key={topic.id}
                          onPress={() =>
                            router.push({
                              pathname: '/settings/support/faqs',
                              params: { category: topic.category },
                            })
                          }
                          style={({ pressed }) => [styles.topicLinkBtn, pressed && styles.pressed]}>
                          <BookOpen size={13} color={Colors.light.primary} strokeWidth={2} />
                          <Text style={styles.topicLinkText}>{topic.title}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  {!isUser && msg.showCreateTicketCta ? (
                    <View style={styles.fallbackActions}>
                      <Pressable
                        onPress={() => router.push('/settings/support/faqs')}
                        style={({ pressed }) => [styles.softBtn, pressed && styles.pressed]}>
                        <BookOpen size={14} color={Colors.light.primary} strokeWidth={2} />
                        <Text style={styles.softBtnText}>Browse FAQs</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => router.push('/settings/support/create-ticket')}
                        style={({ pressed }) => [styles.solidBtn, pressed && styles.pressed]}>
                        <Ticket size={14} color={Colors.light.surface} strokeWidth={2} />
                        <Text style={styles.solidBtnText}>Raise a Ticket</Text>
                      </Pressable>
                    </View>
                  ) : null}

                  {!isUser &&
                  msg.id === messages[messages.length - 1]?.id &&
                  msg.suggestedFollowUps &&
                  msg.suggestedFollowUps.length > 0 ? (
                    <View style={styles.suggestionsWrap}>
                      <Text style={styles.suggestionsLabel}>Suggested questions</Text>
                      <View style={styles.suggestionsList}>
                        {msg.suggestedFollowUps.map((question) => (
                          <Pressable
                            key={question}
                            onPress={() => sendQuestion(question)}
                            style={({ pressed }) => [
                              styles.suggestionChip,
                              pressed && styles.pressed,
                            ]}>
                            <Text style={styles.suggestionText}>{question}</Text>
                          </Pressable>
                        ))}
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </ScrollView>

        <View
          style={[
            styles.composerWrap,
            { paddingBottom: keyboardInset > 0 ? 10 : Math.max(insets.bottom, 12) },
          ]}>
          <View style={styles.composerInner}>
            <TextInput
              value={input}
              onChangeText={setInput}
              onFocus={() => {
                if (keyboardVisibleRef.current) {
                  scheduleScrollToBottom(80);
                }
              }}
              placeholder="Ask about properties, bookings, deposits..."
              placeholderTextColor={Colors.light.textDisabled}
              style={styles.input}
              multiline
              maxLength={1000}
              textAlignVertical="center"
            />
            <Pressable
              onPress={() => sendQuestion(input)}
              disabled={!input.trim()}
              accessibilityRole="button"
              accessibilityLabel="Send question"
              style={({ pressed }) => [
                styles.sendBtn,
                !input.trim() && styles.sendBtnDisabled,
                pressed && styles.pressed,
              ]}>
              <Send size={18} color={Colors.light.surface} strokeWidth={2.2} />
            </Pressable>
          </View>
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
  flex: {
    flex: 1,
  },
  headerWrap: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  headerInner: {
    width: '100%',
    maxWidth: MaxContentWidth,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.two,
    paddingBottom: 24,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 14,
  },
  messageBlock: {
    gap: 8,
  },
  userBubble: {
    alignSelf: 'flex-end',
    maxWidth: '84%',
    backgroundColor: Colors.light.primary,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  userText: {
    fontSize: 14.5,
    lineHeight: 20,
    color: Colors.light.surface,
  },
  assistantBubble: {
    alignSelf: 'flex-start',
    maxWidth: '92%',
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.border,
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  assistantHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  botBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assistantName: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  assistantText: {
    fontSize: 14,
    lineHeight: 21,
    color: Colors.light.text,
  },
  inlineLinksWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  topicLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  topicLinkText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  fallbackActions: {
    flexDirection: 'row',
    gap: 8,
  },
  softBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  softBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  solidBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: Colors.light.primary,
  },
  solidBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.surface,
  },
  suggestionsWrap: {
    gap: 6,
    marginTop: 2,
  },
  suggestionsLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.light.textMuted,
  },
  suggestionsList: {
    gap: 6,
  },
  suggestionChip: {
    alignSelf: 'flex-start',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  suggestionText: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.light.primary,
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
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 112,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.background,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 11,
    fontSize: 14.5,
    lineHeight: 20,
    color: Colors.light.text,
  },
  sendBtn: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: Colors.light.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.72,
  },
});
