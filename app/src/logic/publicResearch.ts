import { Paper } from '../types';
import { validFeedTimestamp } from './dailyBrief';

export interface PublicResearchFeed {
  generatedAt: string;
  topics: Record<string, Paper[]>;
}
export const PUBLIC_RESEARCH_PIPELINE = 'reopsy-public-research-v1';
export const MAX_RESEARCH_BYTES = 1_300_000;
const TOPICS = new Set([
  'ai-mental-health', 'autism-diagnosis', 'blockchain',
  'quantum-communication', 'surveillance-anomaly-detection', 'discovery',
]);
const HOSTS = new Set(['arxiv.org', 'www.arxiv.org', 'doi.org', 'europepmc.org', 'www.ebi.ac.uk', 'pubmed.ncbi.nlm.nih.gov']);
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const string = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const publicLink = (value: unknown): value is string => {
  if (!string(value, 2048)) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && !u.port && HOSTS.has(u.hostname);
  } catch { return false; }
};

function paperFrom(value: unknown, topic: string, year: number): Paper | null {
  if (!object(value)) return null;
  const { id, originalTitle, summary, authors, source, url, pdfUrl, published, doi, venue } = value;
  if (!string(id, 240) || !string(originalTitle, 1200) || !string(summary, 3500) ||
      !Array.isArray(authors) || authors.length > 150 || authors.some((a) => !string(a, 350)) ||
      !string(source, 80) || source.toLowerCase() === 'system' || !publicLink(url)) return null;
  if (!string(published, 35) || !/^\d{4}-\d{2}-\d{2}(T|$)/.test(published)) return null;
  const date = published.slice(0, 10);
  const when = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(when.valueOf()) || when.toISOString().slice(0, 10) !== date || when.getUTCFullYear() > year) return null;
  if (value.status === 'preprint' && id.startsWith('arxiv:') && !/v[1-9]\d*\/?$/.test(new URL(url).pathname)) return null;
  const safePdf = pdfUrl && publicLink(pdfUrl) && /^https:\/\/(www\.)?arxiv\.org\/pdf\/.+v[1-9]\d*(?:\.pdf)?$/.test(pdfUrl) ? pdfUrl : null;
  return {
    id, originalTitle, catchyTitle: originalTitle, summary, authors: authors as string[], source,
    year: when.getUTCFullYear(), url, venue: string(venue, 500) ? venue : null, pdfUrl: safePdf,
    topics: [topic], likes: 0, published: date, summaryBasis: 'metadata',
    doi: string(doi, 220) && /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null,
    ...(value.status === 'preprint' ? { status: 'preprint' as const } : {}),
  };
}

/** Accept published, bounded, provenance-first metadata only. Never use malformed data as last good. */
export function parsePublicResearch(value: unknown, now = Date.now()): PublicResearchFeed | null {
  if (!object(value) || value.schemaVersion !== 1 || value.pipeline !== PUBLIC_RESEARCH_PIPELINE || !object(value.topics)) return null;
  const generatedAt = validFeedTimestamp(value.generatedAt);
  if (!generatedAt || Date.parse(generatedAt) > now + 15 * 60_000) return null;
  const year = new Date(now).getUTCFullYear();
  const topics: Record<string, Paper[]> = {};
  for (const [slug, candidates] of Object.entries(value.topics)) {
    if (!TOPICS.has(slug) || !Array.isArray(candidates) || candidates.length > 100) return null;
    const papers: Paper[] = [];
    const ids = new Set<string>();
    for (const candidate of candidates) {
      const paper = paperFrom(candidate, slug, year);
      if (!paper || Date.parse(paper.published!) > now + 24 * 60 * 60_000) return null;
      if (!ids.has(paper.id)) {
        ids.add(paper.id);
        papers.push(paper);
      }
    }
    if (papers.length) topics[slug] = papers;
  }
  return Object.keys(topics).length > 0 ? { generatedAt, topics } : null;
}

export function latestPublicResearch(...feeds: Array<PublicResearchFeed | null>): PublicResearchFeed | null {
  return feeds.reduce<PublicResearchFeed | null>((latest, value) =>
    value && (!latest || latest.generatedAt < value.generatedAt) ? value : latest, null);
}
