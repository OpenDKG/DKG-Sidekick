// SPDX-License-Identifier: GPL-3.0-or-later
import type { GroupMessage } from '@dkg-mini/shared';

export const CHAT_SESSION_GAP_MS = 10 * 60 * 1000;
export const MAX_SESSION_TAGS = 10;

const STOPWORDS = new Set([
  // English common words
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had', 'are', 'was',
  'were', 'will', 'would', 'could', 'should', 'can', 'not', 'but', 'you', 'your', 'our',
  'they', 'them', 'their', 'what', 'when', 'where', 'which', 'who', 'why', 'how', 'all',
  'any', 'some', 'more', 'most', 'just', 'like', 'into', 'over', 'after', 'before', 'about',
  'also', 'then', 'than', 'here', 'there', 'only', 'very', 'well', 'been', 'being', 'does',
  'did', 'doing', 'done', 'make', 'made', 'get', 'got', 'going', 'see', 'look', 'yes', 'yeah',
  'okay', 'thanks', 'thank', 'hello', 'hey', 'please', 'sure', 'good', 'great', 'nice',
  // Serbian / Croatian / Bosnian common words
  'ali', 'ili', 'kao', 'sto', 'što', 'ovo', 'ono', 'taj', 'tako', 'moze', 'može', 'treba',
  'ima', 'imam', 'imas', 'imaš', 'nije', 'nisu', 'bilo', 'bila', 'biti', 'ovde', 'tamo',
  'samo', 'jos', 'još', 'vec', 'već', 'kod', 'bez', 'pre', 'posle', 'nego', 'onda', 'sad',
  'sada', 'sve', 'svi', 'svih', 'sam', 'smo', 'ste', 'jesu', 'jeste', 'meni', 'tebi', 'nama',
  'vama', 'njega', 'nje', 'nas', 'vas', 'koji', 'koja', 'koje', 'kako', 'kada', 'gde', 'zasto',
  'zašto', 'dobro', 'super', 'hvala', 'vazi', 'važi', 'naravno', 'mozda', 'možda', 'nekako',
  'ustvari', 'dakle', 'recimo', 'tipa', 'cisto', 'čisto', 'opet', 'malo', 'puno', 'mnogo',
]);

export interface ChatSessionCluster {
  id: string;
  messages: GroupMessage[];
  startIso: string;
  endIso: string;
  participants: string[];
  hasAgent: boolean;
  hasImage: boolean;
  tags: string[];
  isLatest: boolean;
}

/**
 * Extracts up to 10 quick-glance topic tags from a 10-minute chat session block.
 * Prioritizes explicit #hashtags, then top frequent meaningful keywords, and adds
 * lightweight media/handoff signals if present.
 */
export function extractSessionTags(
  messages: ReadonlyArray<GroupMessage>,
  maxTags = MAX_SESSION_TAGS,
): string[] {
  const hashtagCounts = new Map<string, number>();
  const wordCounts = new Map<string, number>();
  let hasImage = false;
  let hasHandoff = false;

  for (const msg of messages) {
    if (msg.kind === 'system') continue;
    if (msg.imageUrl) hasImage = true;
    if (msg.kind === 'handoff') hasHandoff = true;

    const text = msg.body || '';
    // 1. Explicit #hashtags
    const hashMatches = text.match(/#[a-z0-9čćžšđ_-]{2,28}/gi) ?? [];
    for (const raw of hashMatches) {
      const tag = raw.slice(1).toLowerCase();
      if (tag && !STOPWORDS.has(tag)) {
        hashtagCounts.set(tag, (hashtagCounts.get(tag) ?? 0) + 1);
      }
    }

    // 2. Strip URLs, @mentions, and #hashtags before counting keywords
    const cleaned = text
      .replace(/https?:\/\/\S+/gi, ' ')
      .replace(/@[a-z0-9._:/-]+/gi, ' ')
      .replace(/#[a-z0-9čćžšđ_-]+/gi, ' ')
      .toLowerCase();

    const tokens = cleaned.match(/[a-z0-9čćžšđ][a-z0-9čćžšđ_-]{2,26}/gi) ?? [];
    for (const token of tokens) {
      const normalized = token.replace(/^[_-]+|[_-]+$/g, '');
      if (normalized.length < 3 || /^\d+$/.test(normalized) || STOPWORDS.has(normalized)) {
        continue;
      }
      wordCounts.set(normalized, (wordCounts.get(normalized) ?? 0) + 1);
    }
  }

  const tags: string[] = [];
  const seen = new Set<string>();
  const pushTag = (tag: string) => {
    const clean = tag.toLowerCase().trim();
    if (!clean || seen.has(clean) || tags.length >= maxTags) return;
    seen.add(clean);
    tags.push(clean);
  };

  // Explicit hashtags first
  for (const [tag] of [...hashtagCounts.entries()].sort((a, b) => b[1] - a[1])) {
    pushTag(tag);
  }

  // Structural signals if relevant
  if (hasHandoff) pushTag('handoff');
  if (hasImage) pushTag('image');

  // Top keywords ranked by frequency, then slight preference for longer descriptive words
  const sortedWords = [...wordCounts.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    return b[0].length - a[0].length;
  });
  for (const [word] of sortedWords) {
    pushTag(word);
  }

  return tags;
}

/**
 * Groups chronologically ordered messages into conversation blocks separated by
 * >= 10 minutes of inactivity.
 */
export function groupMessagesIntoSessions(
  messages: ReadonlyArray<GroupMessage>,
  gapMs = CHAT_SESSION_GAP_MS,
): ChatSessionCluster[] {
  if (messages.length === 0) return [];

  const buckets: GroupMessage[][] = [];
  let current: GroupMessage[] = [];
  let lastTs: number | null = null;

  for (const msg of messages) {
    const ts = Date.parse(msg.createdAt);
    const validTs = Number.isFinite(ts);
    if (current.length > 0 && validTs && lastTs !== null && ts - lastTs >= gapMs) {
      buckets.push(current);
      current = [msg];
    } else {
      current.push(msg);
    }
    if (validTs) {
      lastTs = ts;
    }
  }
  if (current.length > 0) {
    buckets.push(current);
  }

  return buckets.map((bucket, idx) => {
    const participantSet = new Set<string>();
    let hasAgent = false;
    let hasImage = false;
    for (const m of bucket) {
      if (m.kind !== 'system') {
        participantSet.add(m.senderHandle);
      }
      if (m.senderKind === 'agent') hasAgent = true;
      if (m.imageUrl) hasImage = true;
    }
    const first = bucket[0]!;
    const last = bucket[bucket.length - 1]!;
    return {
      id: `session_${first.id}`,
      messages: bucket,
      startIso: first.createdAt,
      endIso: last.createdAt,
      participants: [...participantSet],
      hasAgent,
      hasImage,
      tags: extractSessionTags(bucket, MAX_SESSION_TAGS),
      isLatest: idx === buckets.length - 1,
    };
  });
}
