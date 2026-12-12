import { AbstractSource, Paper } from '../types';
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

const ABSTRACT_SOURCES = new Set<AbstractSource>(['arxiv', 'pubmed', 'crossref']);
// These are plain text, not markdown, markup, links or arbitrary model objects.
function summaryText(value: unknown, max: number): value is string {
  return string(value, max) && value.trim().length >= 12 &&
    !/[<>\p{Cc}\p{Cf}]/u.test(value) && !/\b(?:https?:\/\/|www\.)/i.test(value);
}

function readSummary(value: Record<string, unknown>, source: string, published: string):
Pick<Paper, 'summary' | 'summaryBasis' | 'summarySource' | 'summaryKind' | 'summaryParts'> | null {
  if (value.summaryBasis !== 'abstract') {
    return string(value.summary, 3500) ? { summary: value.summary, summaryBasis: 'metadata' } : null;
  }
  const { summary, summaryKind, summarySource, summaryParts } = value;
  const arxiv = source.toLowerCase() === 'arxiv';
  const sameWork = arxiv === (summarySource === 'arxiv');
  if (!sameWork || !ABSTRACT_SOURCES.has(summarySource as AbstractSource) ||
      (summaryKind !== 'ai' && summaryKind !== 'extractive') || !summaryText(summary, 300)) {
    return {
      summary: `Source metadata only, dated ${published}. Open the original paper to read the abstract and methods.`,
      summaryBasis: 'metadata',
    };
  }
  let parts: Paper['summaryParts'];
  if (object(summaryParts)) {
    const { goal, method, finding } = summaryParts;
    const values = [goal, method, finding];
    if (values.some(v => v !== undefined) &&
        values.every(v => v === undefined || summaryText(v, 136))) {
      parts = {
        problem: typeof goal === 'string' ? goal.trim() : '',
        approach: typeof method === 'string' ? method.trim() : '',
        result: typeof finding === 'string' ? finding.trim() : '',
        limits: '',
      };
    }
  }
  return {
    summary: summary.trim(), summaryBasis: 'abstract', summarySource: summarySource as AbstractSource, summaryKind,
    ...(parts ? { summaryParts: parts } : {}),
  };
}

function paperFrom(value: unknown, topic: string, year: number): Paper | null {
  if (!object(value)) return null;
  const { id, originalTitle, authors, source, url, pdfUrl, published, doi, venue } = value;
  if (!string(id, 240) || !string(originalTitle, 1200) ||
      !Array.isArray(authors) || authors.length > 150 || authors.some((a) => !string(a, 350)) ||
      !string(source, 80) || source.toLowerCase() === 'system' || !publicLink(url)) return null;
  if (!string(published, 35) || !/^\d{4}-\d{2}-\d{2}(T|$)/.test(published)) return null;
  const date = published.slice(0, 10);
  const when = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(when.valueOf()) || when.toISOString().slice(0, 10) !== date || when.getUTCFullYear() > year) return null;
  let safePdf = null;
  if (id.startsWith('arxiv:') || source.toLowerCase() === 'arxiv') {
    const ref = /^https:\/\/(?:www\.)?arxiv\.org\/abs\/((\d{4}\.\d{4,5})v[1-9]\d{0,2})$/.exec(url);
    if (!ref || id !== 'arxiv:' + ref[2] || source.toLowerCase() !== 'arxiv' || value.status !== 'preprint') return null;
    if (pdfUrl === 'https://arxiv.org/pdf/' + ref[1]) safePdf = pdfUrl;
  }
  const summary = readSummary(value, source, date);
  if (!summary) return null;
  return {
    id, originalTitle, catchyTitle: originalTitle, ...summary, authors: authors as string[], source,
    year: when.getUTCFullYear(), url, venue: string(venue, 500) ? venue : null, pdfUrl: safePdf,
    topics: [topic], likes: 0, published: date,
    doi: string(doi, 220) && /^10\.\d{4,9}\/\S+$/.test(doi) ? doi : null,
    ...(value.status === 'preprint' ? { status: 'preprint' as const } : {}),
  };
}

/** Accept bounded, provenance-first metadata and optional abstract digests. Never use malformed data as last good. */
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
