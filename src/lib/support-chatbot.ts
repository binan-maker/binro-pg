import {
  BINRO_FAQS,
  BINRO_HELP_TOPICS,
  BINRO_SUPPORT_EMAIL,
  BINRO_SUPPORT_HOURS,
  BINRO_SUPPORT_PHONE_DISPLAY,
  SUGGESTED_CHATBOT_QUESTIONS,
} from '@/lib/support-constants';
import { searchFaqs, searchHelpTopics } from '@/lib/support-search';
import type { ChatbotReply, FaqItem, HelpTopic } from '@/types/profile-support';

const GREETING_PATTERNS = [
  /^(hi|hello|hey|namaste|good morning|good afternoon|good evening)\b/i,
];

const HUMAN_SUPPORT_PATTERNS = [
  /\b(call|phone|whatsapp|talk to (someone|human|agent|support)|contact|number)\b/i,
];

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'this',
  'that',
  'how',
  'what',
  'where',
  'when',
  'can',
  'does',
  'are',
  'you',
  'your',
  'app',
  'binro',
  'help',
  'please',
  'tell',
  'about',
  'need',
  'want',
]);

function meaningfulQuery(raw: string): string {
  const tokens = raw
    .trim()
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
  return tokens.join(' ');
}

function getRelatedTopicsForFaqs(
  faqs: readonly FaqItem[],
  topics: readonly HelpTopic[]
): string[] {
  const topicIds = new Set<string>();
  for (const faq of faqs) {
    if (faq.relatedTopicId && topics.some((topic) => topic.id === faq.relatedTopicId)) {
      topicIds.add(faq.relatedTopicId);
    }
  }
  return Array.from(topicIds);
}

/**
 * Pure, local FAQ-based help assistant.
 * Deliberately does NOT claim to be a live human agent or cloud AI model.
 */
export function generateLocalSupportReply(
  userQuery: string,
  options?: {
    faqs?: readonly FaqItem[];
    topics?: readonly HelpTopic[];
  }
): ChatbotReply {
  const trimmed = userQuery.trim();
  const faqs = options?.faqs ?? BINRO_FAQS;
  const topics = options?.topics ?? BINRO_HELP_TOPICS;

  if (!trimmed) {
    return {
      text: 'Type a question about properties, tenants, bookings, rent dues, deposits, profile settings, or support tickets and I will look it up in the BinRo PG help guide.',
      matchedFaqIds: [],
      relatedTopicIds: [],
      usedFallback: true,
      suggestedFollowUps: [...SUGGESTED_CHATBOT_QUESTIONS.slice(0, 3)],
    };
  }

  if (GREETING_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return {
      text: 'Hello! I am the BinRo PG Help Assistant. Pick a quick topic below or ask a question about properties, tenants, bookings, finance, or your profile.',
      matchedFaqIds: [],
      relatedTopicIds: ['topic-properties', 'topic-tenants', 'topic-finance'],
      usedFallback: false,
      suggestedFollowUps: [...SUGGESTED_CHATBOT_QUESTIONS.slice(0, 4)],
    };
  }

  if (HUMAN_SUPPORT_PATTERNS.some((pattern) => pattern.test(trimmed))) {
    return {
      text: `You can reach us directly at ${BINRO_SUPPORT_PHONE_DISPLAY} (${BINRO_SUPPORT_HOURS}) by phone or WhatsApp, email ${BINRO_SUPPORT_EMAIL}, or create a support ticket in Help & Support to track your request with screenshots.`,
      matchedFaqIds: ['faq-contact-support', 'faq-raise-ticket'],
      relatedTopicIds: ['topic-support'],
      usedFallback: false,
      suggestedFollowUps: [
        'How do I raise a support ticket?',
        'How do I request account deletion?',
      ],
    };
  }

  const distilled = meaningfulQuery(trimmed);
  const queryToSearch = distilled || trimmed;
  const matchedFaqs = searchFaqs(queryToSearch, { faqs }).slice(0, 3);
  const matchedTopics = searchHelpTopics(queryToSearch, topics).slice(0, 2);

  if (matchedFaqs.length === 0) {
    return {
      text: `I could not find an exact match for "${trimmed}" in the BinRo PG help guide. You can browse FAQs below, call or WhatsApp ${BINRO_SUPPORT_PHONE_DISPLAY}, email ${BINRO_SUPPORT_EMAIL}, or raise a support ticket with screenshots.`,
      matchedFaqIds: [],
      relatedTopicIds: matchedTopics.map((topic) => topic.id),
      usedFallback: true,
      suggestedFollowUps: [...SUGGESTED_CHATBOT_QUESTIONS.slice(0, 3)],
    };
  }

  const primaryFaq = matchedFaqs[0];
  const relatedTopicIds = Array.from(
    new Set([
      ...getRelatedTopicsForFaqs(matchedFaqs, topics),
      ...matchedTopics.map((topic) => topic.id),
    ])
  ).slice(0, 3);

  const suggestedFollowUps = matchedFaqs
    .slice(1)
    .map((faq) => faq.question)
    .concat(
      SUGGESTED_CHATBOT_QUESTIONS.filter(
        (question) =>
          question.toLowerCase() !== primaryFaq.question.toLowerCase() &&
          !matchedFaqs.some((faq) => faq.question === question)
      )
    )
    .slice(0, 3);

  return {
    text: primaryFaq.answer,
    matchedFaqIds: matchedFaqs.map((faq) => faq.id),
    relatedTopicIds,
    usedFallback: false,
    suggestedFollowUps,
  };
}
