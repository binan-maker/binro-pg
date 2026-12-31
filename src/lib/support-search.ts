import { BINRO_FAQS, BINRO_HELP_TOPICS } from '@/lib/support-constants';
import type {
  FaqCategory,
  FaqItem,
  HelpTopic,
  SupportSearchResults,
  SupportTicketRecord,
} from '@/types/profile-support';

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function tokenize(query: string): string[] {
  return normalize(query)
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2);
}

function scoreTextMatch(
  normalizedQuery: string,
  tokens: readonly string[],
  primaryText: string,
  secondaryText: string,
  keywords: readonly string[]
): number {
  const primary = normalize(primaryText);
  const secondary = normalize(secondaryText);
  const keywordJoined = keywords.map(normalize).join(' ');

  let score = 0;

  if (primary.includes(normalizedQuery)) score += 10;
  if (keywordJoined.includes(normalizedQuery)) score += 7;
  if (secondary.includes(normalizedQuery)) score += 5;

  for (const token of tokens) {
    if (primary.includes(token)) score += 3;
    if (keywordJoined.includes(token)) score += 2.5;
    if (secondary.includes(token)) score += 1;
  }

  return score;
}

export function searchFaqs(
  query: string,
  options?: {
    category?: FaqCategory | 'all';
    faqs?: readonly FaqItem[];
  }
): readonly FaqItem[] {
  const faqs = options?.faqs ?? BINRO_FAQS;
  const category = options?.category ?? 'all';
  const filteredByCategory =
    category === 'all' ? faqs : faqs.filter((item) => item.category === category);

  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return filteredByCategory;

  const tokens = tokenize(normalizedQuery);

  return filteredByCategory
    .map((item) => ({
      item,
      score: scoreTextMatch(normalizedQuery, tokens, item.question, item.answer, item.keywords),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item);
}

export function searchHelpTopics(
  query: string,
  topics: readonly HelpTopic[] = BINRO_HELP_TOPICS
): readonly HelpTopic[] {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return topics;

  const tokens = tokenize(normalizedQuery);

  return topics
    .map((topic) => ({
      topic,
      score: scoreTextMatch(normalizedQuery, tokens, topic.title, topic.description, topic.keywords),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.topic);
}

export function searchSupportTickets(
  query: string,
  tickets: readonly SupportTicketRecord[]
): readonly SupportTicketRecord[] {
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return tickets;

  const tokens = tokenize(normalizedQuery);

  return tickets
    .map((ticket) => {
      const primary = `${ticket.ticketNumber} ${ticket.subject}`;
      const secondary = `${ticket.description} ${ticket.category.replace(/_/g, ' ')} ${ticket.status.replace(/_/g, ' ')}`;
      return {
        ticket,
        score: scoreTextMatch(normalizedQuery, tokens, primary, secondary, [
          ticket.ticketNumber,
          ticket.priority,
        ]),
      };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.ticket);
}

export function searchSupportContent(params: {
  query: string;
  tickets: readonly SupportTicketRecord[];
  faqs?: readonly FaqItem[];
  topics?: readonly HelpTopic[];
}): SupportSearchResults {
  const faqs = searchFaqs(params.query, { faqs: params.faqs });
  const topics = searchHelpTopics(params.query, params.topics);
  const tickets = searchSupportTickets(params.query, params.tickets);

  return {
    faqs,
    topics,
    tickets,
    totalCount: faqs.length + topics.length + tickets.length,
  };
}
