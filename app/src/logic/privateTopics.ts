import type { Paper } from '../types';
import { verifiedStarterTopicTerms } from '../data/privateTopicStarters';
import { qualityGate, validCatalogPaper } from './feed';

export const PRIVATE_TOPIC_MAX_LENGTH = 64;
export const PRIVATE_TOPIC_LIMIT = 8;
export const PRIVATE_TOPIC_PREFIX = 'private-topic-';

export interface PrivateTopic {
  id: string;
  label: string;
  active: boolean;
}

export interface PrivateTopicPreferences {
  privateTopics: PrivateTopic[];
  discoveryEnabled: boolean;
}

export const emptyPrivateTopicPreferences = (): PrivateTopicPreferences => ({ privateTopics: [], discoveryEnabled: true });

/** undefined = authentication still resolving; null = anonymous guest. */
export function privateTopicStorageKey(uid: string | null | undefined): string | null {
  if (uid === undefined) return null;
  return uid === null ? 'reopsy_private_topics_v1_guest' : 'reopsy_private_topics_v1_user_' + encodeURIComponent(uid);
}

export function normalizePrivateTopicLabel(value: string): string {
  return value.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu, '').trim().replace(/\s+/g, ' ');
}

const aliases: [RegExp, string][] = [
  [/\b(?:urban heat islands?|uhi)\b/g, ' urbanheatisland '],
  [/\b(?:electroencephalogra(?:m|ms|phic|phy)|eeg)\b/g, ' electroencephalography '],
  [/\b(?:autism spectrum disorders?|asd|autism)\b/g, ' autismspectrum '],
  [/\b(?:quantum key distribution|qkd)\b/g, ' quantumkeydistribution '],
  [/\b(?:machine learning|ml)\b/g, ' machinelearning '],
  [/\b(?:deep learning|dl)\b/g, ' deeplearning '],
  [/\b(?:artificial intelligence|ai)\b/g, ' artificialintelligence '],
  [/\b(?:natural language processing|nlp)\b/g, ' naturallanguageprocessing '],
  [/\b(?:functional mri|fmri)\b/g, ' functionalmri '],
  [/\b(?:cross chain|crosschain)\b/g, ' crosschain '],
  [/\b(?:preprints?|pre prints?)\b/g, ' preprint '],
  [/\b(?:news articles?|news reports?)\b/g, ' news '],
];
const stopWords = new Set(['a', 'an', 'and', 'the', 'of', 'in', 'on', 'by', 'with', 'to', 'for', 'or']);

function topicTokens(value: string): string[] {
  let text = value.normalize('NFKD').replace(/(\p{Script=Latin})\p{M}+/gu, '$1').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ');
  for (const [pattern, alias] of aliases) text = text.replace(pattern, alias);
  return (text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) || []).filter((word) => !stopWords.has(word));
}

export function validatePrivateTopicLabel(value: string): string | null {
  const label = normalizePrivateTopicLabel(value);
  if (label.length < 2 || topicTokens(label).length === 0) return 'Enter a research term with at least two characters.';
  if (label.length > PRIVATE_TOPIC_MAX_LENGTH) return `Use up to ${PRIVATE_TOPIC_MAX_LENGTH} characters.`;
  return null;
}

export function readPrivateTopicPreferences(raw: string | null): PrivateTopicPreferences {
  if (!raw) return emptyPrivateTopicPreferences();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyPrivateTopicPreferences();
    const value = parsed as Partial<PrivateTopicPreferences>;
    const usedIds = new Set<string>();
    const usedTerms = new Set<string>();
    const privateTopics: PrivateTopic[] = [];
    for (const item of Array.isArray(value.privateTopics) ? value.privateTopics.slice(0, PRIVATE_TOPIC_LIMIT) : []) {
      if (!item || typeof item.id !== 'string' || !/^private-topic-[a-z0-9]+(?:-\d+)?$/.test(item.id)
        || typeof item.label !== 'string' || validatePrivateTopicLabel(item.label) || typeof item.active !== 'boolean') continue;
      const label = normalizePrivateTopicLabel(item.label);
      const terms = topicTokens(label).join(' ');
      if (usedIds.has(item.id) || usedTerms.has(terms)) continue;
      usedIds.add(item.id);
      usedTerms.add(terms);
      privateTopics.push({ id: item.id, label, active: item.active });
    }
    return { privateTopics, discoveryEnabled: value.discoveryEnabled !== false };
  } catch {
    return emptyPrivateTopicPreferences();
  }
}

function privateTopicId(label: string, usedIds: Set<string>): string {
  let hash = 2166136261;
  for (const character of label) hash = Math.imul(hash ^ (character.codePointAt(0) ?? 0), 16777619);
  const base = PRIVATE_TOPIC_PREFIX + (hash >>> 0).toString(36);
  let id = base;
  for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
  return id;
}

/** No private terms become public taxonomy values or get written into papers. */
export function followPrivateTopic(preferences: PrivateTopicPreferences, value: string): PrivateTopicPreferences {
  const error = validatePrivateTopicLabel(value);
  if (error) throw new Error(error);
  const label = normalizePrivateTopicLabel(value);
  const normalized = topicTokens(label).join(' ');
  const existing = preferences.privateTopics.find((topic) => topicTokens(topic.label).join(' ') === normalized);
  if (existing) {
    if (existing.active) return preferences;
    return { ...preferences, privateTopics: preferences.privateTopics.map((topic) => topic.id === existing.id ? { ...topic, active: true } : topic) };
  }
  if (preferences.privateTopics.length >= PRIVATE_TOPIC_LIMIT) throw new Error(`You can keep ${PRIVATE_TOPIC_LIMIT} private topics on this device.`);
  const id = privateTopicId(normalized, new Set(preferences.privateTopics.map((topic) => topic.id)));
  return { ...preferences, privateTopics: [...preferences.privateTopics, { id, label, active: true }] };
}

export function togglePrivateTopicPreference(preferences: PrivateTopicPreferences, id: string): PrivateTopicPreferences {
  return { ...preferences, privateTopics: preferences.privateTopics.map((topic) => topic.id === id ? { ...topic, active: !topic.active } : topic) };
}

export function removePrivateTopicPreference(preferences: PrivateTopicPreferences, id: string): PrivateTopicPreferences {
  return { ...preferences, privateTopics: preferences.privateTopics.filter((topic) => topic.id !== id) };
}

export function activePrivateTopicIds(topics: readonly PrivateTopic[]): string[] {
  return topics.filter((topic) => topic.active).map((topic) => topic.id);
}

export function privateTopicLabel(id: string, topics: readonly PrivateTopic[]): string | undefined {
  const current = topics.find((topic) => topic.id === id);
  return current?.label;
}

/**
 * Match public paper text only. Synonyms above are explicit; explanation copy,
 * generated descriptions, user settings, and the ranking itself are not evidence.
 */
function matchScore(paper: Paper, query: string[]): number {
  const title = topicTokens(paper.originalTitle || '');
  const summary = paper.summaryBasis === 'metadata' || paper.summaryBasis === 'abstract' ||
    paper.summaryBasis === 'ai-selected-source-excerpt' ||
    paper.summaryParts ? [] : topicTokens(typeof paper.summary === 'string' ? paper.summary : '');
  const required = new Set(query);
  const phrase = (tokens: string[]) => tokens.some((_, i) => query.every((word, j) => tokens[i + j] === word));
  const near = (tokens: string[]) => tokens.some((word, i) => required.has(word) && (() => {
    const window = new Set(tokens.slice(i, i + Math.max(10, query.length + 4)));
    return [...required].every((term) => window.has(term));
  })());
  if (phrase(title)) return 4;
  if (query.length > 1 && near(title)) return 3;
  if (phrase(summary) || (verifiedStarterTopicTerms.get(typeof paper.doi === 'string' ? paper.doi.trim().toLowerCase() : '') || []).some((term) => phrase(topicTokens(term)))) return 2;
  if (query.length > 1 && near(summary)) return 1;
  return 0;
}

function catalogPapers(feed: Record<string, Paper[]>, year: number): Paper[] {
  const byId = new Map<string, Paper>();
  for (const [bucket, papers] of Object.entries(feed)) {
    if (bucket.startsWith(PRIVATE_TOPIC_PREFIX)) continue;
    for (const paper of papers) {
      if (!validCatalogPaper(paper) || byId.has(paper.id) || qualityGate(paper, year)) continue;
      byId.set(paper.id, paper);
    }
  }
  return [...byId.values()];
}

function rankPrivateTopicMatches(catalog: Paper[], label: string): Paper[] {
  if (validatePrivateTopicLabel(label)) return [];
  const query = topicTokens(label);
  return catalog.map((paper) => ({ paper, score: matchScore(paper, query) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || (b.paper.published || '').localeCompare(a.paper.published || '') ||
      a.paper.originalTitle.localeCompare(b.paper.originalTitle) || a.paper.id.localeCompare(b.paper.id))
    .map(({ paper }) => paper);
}

export function privateTopicMatches(feed: Record<string, Paper[]>, label: string, year = new Date().getFullYear()): Paper[] {
  return rankPrivateTopicMatches(catalogPapers(feed, year), label);
}

/** Only active custom topic buckets enter the deck. The papers themselves stay unmodified. */
export function withPrivateTopicFeed(feed: Record<string, Paper[]>, topics: readonly PrivateTopic[], year = new Date().getFullYear()): Record<string, Paper[]> {
  const active = topics.filter((topic) => topic.active);
  if (!active.length) return feed;
  const catalog = catalogPapers(feed, year);
  return {
    ...feed,
    ...Object.fromEntries(active.map(({ id, label }) => [id, rankPrivateTopicMatches(catalog, label)])),
  };
}

interface TopicStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Serialize reads, writes and clears per scope, including overlapping mounted consumers. */
export function createPrivateTopicStore(storage: TopicStorage) {
  const pending = new Map<string, Promise<void>>();
  const enqueue = <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const next = (pending.get(key) ?? Promise.resolve()).then(work);
    const settled = next.then(() => undefined, () => undefined);
    pending.set(key, settled);
    void settled.then(() => { if (pending.get(key) === settled) pending.delete(key); });
    return next;
  };
  const load = (key: string) => enqueue(key, async () => readPrivateTopicPreferences(await storage.getItem(key)));
  const edit = (key: string, update: (previous: PrivateTopicPreferences) => PrivateTopicPreferences) => enqueue(key, async () => {
    const previous = readPrivateTopicPreferences(await storage.getItem(key));
    const result = update(previous);
    if (result !== previous) await storage.setItem(key, JSON.stringify(result));
    return result;
  });
  const clear = (key: string) => enqueue(key, async () => {
    await storage.removeItem(key);
    return emptyPrivateTopicPreferences();
  });
  return { load, edit, clear };
}
