import { useRouter } from 'expo-router';
import {
  BookOpen,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Inbox,
  MessageSquarePlus,
  Paperclip,
  Phone,
  Search,
  X,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { WhatsAppLogo } from '@/components/home/whatsapp-logo';
import {
  openSupportPhoneCall,
  openSupportWhatsApp,
} from '@/components/settings/support-contact-actions';
import { BrandedScreenBackground } from '@/components/ui/branded-screen-background';
import { BrandedBackground, Colors, MaxContentWidth, Spacing } from '@/constants/theme';
import { useOwnerProfileSettings } from '@/hooks/use-owner-profile-settings';
import { filterTicketsByTab } from '@/lib/profile-settings-core';
import {
  BINRO_SUPPORT_PHONE_DISPLAY,
  TICKET_CATEGORIES,
  TICKET_FILTER_TABS,
  TICKET_PRIORITY_META,
  TICKET_STATUS_META,
  getOptionLabel,
} from '@/lib/support-constants';
import { searchSupportContent } from '@/lib/support-search';
import type { SupportTicketFilterTab, SupportTicketRecord } from '@/types/profile-support';

function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function HelpAndSupportScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { tickets } = useOwnerProfileSettings();

  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<SupportTicketFilterTab>('overview');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>(null);
  const [contactError, setContactError] = useState<string | null>(null);

  const isSearching = query.trim().length > 0;

  const searchResults = useMemo(
    () => searchSupportContent({ query, tickets }),
    [query, tickets]
  );

  const filteredTickets = useMemo(() => {
    const base = isSearching ? searchResults.tickets : tickets;
    return filterTicketsByTab(base, activeTab);
  }, [isSearching, searchResults.tickets, tickets, activeTab]);

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
      <BrandedScreenBackground gradientId="helpSupportBgGrad" fadeHeight={230} />

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: 108 + Math.max(insets.bottom, 12) },
        ]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}>
        <View style={styles.inner}>
          <View style={styles.header}>
            <Pressable
              onPress={() => router.back()}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Go back"
              style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}>
              <ChevronLeft size={22} color={Colors.light.text} strokeWidth={2.2} />
            </Pressable>

            <Text style={styles.headerTitle} numberOfLines={1}>
              Help & Support
            </Text>

            <View style={styles.headerActions}>
              <Pressable
                onPress={() => {
                  setContactError(null);
                  void openSupportPhoneCall((msg) => setContactError(msg));
                }}
                accessibilityRole="button"
                accessibilityLabel={`Call ${BINRO_SUPPORT_PHONE_DISPLAY}`}
                style={({ pressed }) => [styles.headerIconBtn, pressed && styles.pressed]}>
                <Phone size={18} color={Colors.light.primary} strokeWidth={2.1} />
              </Pressable>

              <Pressable
                onPress={() => {
                  setContactError(null);
                  void openSupportWhatsApp(
                    'Hi, I need help with BinRo PG.',
                    (msg) => setContactError(msg)
                  );
                }}
                accessibilityRole="button"
                accessibilityLabel={`WhatsApp ${BINRO_SUPPORT_PHONE_DISPLAY}`}
                style={({ pressed }) => [styles.headerIconBtn, pressed && styles.pressed]}>
                <WhatsAppLogo size={20} />
              </Pressable>
            </View>
          </View>

          {contactError ? <Text style={styles.errorBanner}>{contactError}</Text> : null}

          <View style={styles.searchBar}>
            <Search size={18} color={Colors.light.textMuted} strokeWidth={2} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search FAQs, help topics, or tickets..."
              placeholderTextColor={Colors.light.textDisabled}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
            />
            {query.length > 0 ? (
              <Pressable
                onPress={() => setQuery('')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search">
                <X size={17} color={Colors.light.textMuted} strokeWidth={2.2} />
              </Pressable>
            ) : null}
          </View>

          {!isSearching ? (
            <View style={styles.shortcutsRow}>
              <Pressable
                onPress={() => router.push('/settings/support/faqs')}
                accessibilityRole="button"
                accessibilityLabel="Browse FAQs"
                style={({ pressed }) => [styles.shortcutCard, pressed && styles.pressed]}>
                <View style={styles.shortcutIconWrap}>
                  <BookOpen size={20} color={Colors.light.primary} strokeWidth={2} />
                </View>
                <View style={styles.shortcutTextWrap}>
                  <Text style={styles.shortcutTitle}>FAQs</Text>
                </View>
              </Pressable>

              <Pressable
                onPress={() => router.push('/settings/support/assistant')}
                accessibilityRole="button"
                accessibilityLabel="Open Help Assistant"
                style={({ pressed }) => [styles.shortcutCard, pressed && styles.pressed]}>
                <View style={styles.shortcutIconWrap}>
                  <Bot size={20} color={Colors.light.primary} strokeWidth={2} />
                </View>
                <View style={styles.shortcutTextWrap}>
                  <Text style={styles.shortcutTitle}>Help Assistant</Text>
                </View>
              </Pressable>
            </View>
          ) : null}

          {isSearching ? (
            <View style={styles.searchResultsStack}>
              {searchResults.totalCount === 0 ? (
                <View style={styles.emptyCard}>
                  <Search size={28} color={Colors.light.textMuted} strokeWidth={1.7} />
                  <Text style={styles.emptyTitle}>No matches found</Text>
                  <Text style={styles.emptySubtitle}>
                    We could not find FAQs, topics, or tickets matching &ldquo;{query.trim()}&rdquo;.
                  </Text>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/settings/support/create-ticket',
                        params: { subject: query.trim() },
                      })
                    }
                    style={({ pressed }) => [styles.emptyCta, pressed && styles.pressed]}>
                    <Text style={styles.emptyCtaText}>Raise a Ticket Instead</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  {searchResults.faqs.length > 0 ? (
                    <View style={styles.resultSection}>
                      <Text style={styles.sectionTitle}>
                        FAQs ({searchResults.faqs.length})
                      </Text>
                      {searchResults.faqs.slice(0, 5).map((faq) => {
                        const expanded = expandedFaqId === faq.id;
                        return (
                          <Pressable
                            key={faq.id}
                            onPress={() => setExpandedFaqId(expanded ? null : faq.id)}
                            style={styles.faqCard}>
                            <View style={styles.faqHeader}>
                              <Text style={styles.faqQuestion}>{faq.question}</Text>
                              {expanded ? (
                                <ChevronUp size={18} color={Colors.light.primary} strokeWidth={2.2} />
                              ) : (
                                <ChevronDown size={18} color={Colors.light.textMuted} strokeWidth={2.2} />
                              )}
                            </View>
                            {expanded ? (
                              <Text style={styles.faqAnswer}>{faq.answer}</Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}

                  {searchResults.topics.length > 0 ? (
                    <View style={styles.resultSection}>
                      <Text style={styles.sectionTitle}>
                        Help Topics ({searchResults.topics.length})
                      </Text>
                      {searchResults.topics.map((topic) => (
                        <Pressable
                          key={topic.id}
                          onPress={() =>
                            router.push({
                              pathname: '/settings/support/faqs',
                              params: { category: topic.category },
                            })
                          }
                          style={({ pressed }) => [styles.topicCard, pressed && styles.pressed]}>
                          <View style={styles.topicText}>
                            <Text style={styles.topicTitle}>{topic.title}</Text>
                            <Text style={styles.topicDesc}>{topic.description}</Text>
                          </View>
                          <ChevronRight size={17} color={Colors.light.textMuted} strokeWidth={2} />
                        </Pressable>
                      ))}
                    </View>
                  ) : null}

                  {searchResults.tickets.length > 0 ? (
                    <View style={styles.resultSection}>
                      <Text style={styles.sectionTitle}>
                        My Tickets ({searchResults.tickets.length})
                      </Text>
                      {searchResults.tickets.map((ticket) => (
                        <TicketCard
                          key={ticket.id}
                          ticket={ticket}
                          onPress={() =>
                            router.push({
                              pathname: '/settings/support/[ticketId]',
                              params: { ticketId: ticket.id },
                            })
                          }
                        />
                      ))}
                    </View>
                  ) : null}
                </>
              )}
            </View>
          ) : (
            <View style={styles.ticketsSection}>
              <Text style={styles.sectionTitle}>My Support Tickets</Text>

              <View style={styles.filterPillsRow}>
                {TICKET_FILTER_TABS.map((tab) => {
                  const selected = activeTab === tab.value;
                  return (
                    <Pressable
                      key={tab.value}
                      onPress={() => setActiveTab(tab.value)}
                      accessibilityRole="tab"
                      accessibilityState={{ selected }}
                      style={({ pressed }) => [
                        styles.filterPill,
                        selected && styles.filterPillActive,
                        pressed && styles.pressed,
                      ]}>
                      <Text
                        style={[
                          styles.filterPillText,
                          selected && styles.filterPillTextActive,
                        ]}>
                        {tab.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              {filteredTickets.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Inbox size={30} color={Colors.light.textMuted} strokeWidth={1.6} />
                  <Text style={styles.emptyTitle}>
                    {activeTab === 'overview'
                      ? 'No support tickets yet'
                      : activeTab === 'in_review'
                        ? 'No open tickets'
                        : 'No resolved or closed tickets'}
                  </Text>
                  <Text style={styles.emptySubtitle}>
                    {activeTab === 'overview'
                      ? 'Raise a ticket anytime to document an issue with screenshots.'
                      : 'Switch tabs or raise a new ticket below.'}
                  </Text>
                </View>
              ) : (
                <View style={styles.ticketList}>
                  {filteredTickets.map((ticket) => (
                    <TicketCard
                      key={ticket.id}
                      ticket={ticket}
                      onPress={() =>
                        router.push({
                          pathname: '/settings/support/[ticketId]',
                          params: { ticketId: ticket.id },
                        })
                      }
                    />
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <View style={[styles.stickyFooter, { paddingBottom: Math.max(insets.bottom, 14) }]}>
        <View style={styles.footerInner}>
          <Pressable
            onPress={() => router.push('/settings/support/create-ticket')}
            accessibilityRole="button"
            accessibilityLabel="Raise a Ticket"
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}>
            <MessageSquarePlus size={18} color={Colors.light.surface} strokeWidth={2.2} />
            <Text style={styles.primaryBtnText}>Raise a Ticket</Text>
          </Pressable>
        </View>
      </View>
    </SafeAreaView>
  );
}

function TicketCard({
  ticket,
  onPress,
}: {
  ticket: SupportTicketRecord;
  onPress: () => void;
}) {
  const statusMeta = TICKET_STATUS_META[ticket.status];
  const priorityMeta = TICKET_PRIORITY_META[ticket.priority];
  const categoryLabel = getOptionLabel(TICKET_CATEGORIES, ticket.category, 'Support');
  const totalAttachments =
    ticket.messages.reduce((sum, msg) => sum + msg.attachments.length, 0) ||
    ticket.attachments.length;

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Ticket ${ticket.ticketNumber}: ${ticket.subject}`}
      style={({ pressed }) => [styles.ticketCard, pressed && styles.pressed]}>
      <View style={styles.ticketTopRow}>
        <Text style={styles.ticketNumber}>{ticket.ticketNumber}</Text>
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: statusMeta.bg, borderColor: statusMeta.border },
          ]}>
          <Text style={[styles.statusBadgeText, { color: statusMeta.text }]}>
            {statusMeta.label}
          </Text>
        </View>
      </View>

      <Text style={styles.ticketSubject} numberOfLines={2}>
        {ticket.subject}
      </Text>

      <View style={styles.ticketMetaRow}>
        <Text style={styles.ticketMetaText}>{categoryLabel}</Text>
        <Text style={styles.metaDot}>•</Text>
        <Text style={[styles.ticketPriorityText, { color: priorityMeta.text }]}>
          {priorityMeta.label}
        </Text>
        <Text style={styles.metaDot}>•</Text>
        <Text style={styles.ticketMetaText}>{formatShortDate(ticket.createdAt)}</Text>
      </View>

      <View style={styles.ticketFooter}>
        <View style={styles.attachmentCountRow}>
          {totalAttachments > 0 ? (
            <>
              <Paperclip size={13} color={Colors.light.textMuted} strokeWidth={2} />
              <Text style={styles.attachmentCountText}>
                {totalAttachments} {totalAttachments === 1 ? 'file' : 'files'}
              </Text>
            </>
          ) : (
            <Text style={styles.attachmentCountText}>
              {ticket.messages.length}{' '}
              {ticket.messages.length === 1 ? 'message' : 'messages'}
            </Text>
          )}
        </View>

        <View style={styles.openConvRow}>
          <Text style={styles.openConvText}>Open conversation</Text>
          <ChevronRight size={15} color={Colors.light.primary} strokeWidth={2.2} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BrandedBackground.baseColor,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    alignItems: 'center',
    paddingHorizontal: Spacing.three,
  },
  inner: {
    width: '100%',
    maxWidth: MaxContentWidth,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: Spacing.two,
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
  headerTitle: {
    flex: 1,
    fontSize: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.light.surface,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorBanner: {
    fontSize: 12.5,
    color: Colors.light.expenseText,
    backgroundColor: Colors.light.expenseMuted,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
    backgroundColor: Colors.light.surface,
  },
  searchInput: {
    flex: 1,
    fontSize: 14.5,
    color: Colors.light.text,
    paddingVertical: 8,
  },
  shortcutsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  shortcutCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 12,
  },
  shortcutIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.light.primaryMuted,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  shortcutTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  shortcutTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  ticketsSection: {
    gap: 10,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.light.text,
  },
  filterPillsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.light.border,
    backgroundColor: Colors.light.surface,
  },
  filterPillActive: {
    backgroundColor: Colors.light.primary,
    borderColor: Colors.light.primary,
  },
  filterPillText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.textSecondary,
  },
  filterPillTextActive: {
    color: Colors.light.surface,
  },
  ticketList: {
    gap: 10,
  },
  ticketCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 14,
    gap: 8,
  },
  ticketTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ticketNumber: {
    fontSize: 12.5,
    fontWeight: '700',
    color: Colors.light.primary,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  statusBadgeText: {
    fontSize: 11.5,
    fontWeight: '600',
  },
  ticketSubject: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    color: Colors.light.text,
  },
  ticketMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
  },
  ticketMetaText: {
    fontSize: 12,
    color: Colors.light.textMuted,
  },
  ticketPriorityText: {
    fontSize: 12,
    fontWeight: '600',
  },
  metaDot: {
    fontSize: 12,
    color: Colors.light.textDisabled,
  },
  ticketFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.light.border,
  },
  attachmentCountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  attachmentCountText: {
    fontSize: 12,
    color: Colors.light.textMuted,
  },
  openConvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  openConvText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.light.primary,
  },
  searchResultsStack: {
    gap: 14,
  },
  resultSection: {
    gap: 8,
  },
  faqCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 13,
    gap: 8,
  },
  faqHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  faqQuestion: {
    flex: 1,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
    color: Colors.light.text,
  },
  faqAnswer: {
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.light.textSecondary,
  },
  topicCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.light.border,
    padding: 13,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topicText: {
    flex: 1,
    gap: 2,
  },
  topicTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.light.text,
  },
  topicDesc: {
    fontSize: 12.5,
    lineHeight: 17,
    color: Colors.light.textMuted,
  },
  emptyCard: {
    backgroundColor: Colors.light.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.light.border,
    paddingVertical: 28,
    paddingHorizontal: 18,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 15.5,
    fontWeight: '600',
    color: Colors.light.text,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: Colors.light.textMuted,
    textAlign: 'center',
  },
  emptyCta: {
    marginTop: 4,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: Colors.light.primaryMuted,
    borderWidth: 1,
    borderColor: Colors.light.primaryBorder,
  },
  emptyCtaText: {
    fontSize: 13.5,
    fontWeight: '600',
    color: Colors.light.primary,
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
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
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
