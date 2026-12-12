import { Paper } from '../types';

/**
 * Client-side feed hygiene.
 *
 * Showing fewer, relevant cards beats filling a deck with mismatches. A
 * generated recommendation explanation is never evidence of topic relevance.
 */
export type GateReason = 'future_date' | 'placeholder_abstract' | 'too_short' | 'self_deposit' | 'off_topic';

const PLACEHOLDER = /(abstract (is )?(not )?available|embargo|no abstract|full abstract for this thesis)/i;
const SELF_DEPOSIT = /\b(zenodo|figshare|researchgate|ssrn preprint server)\b/i;

export function qualityGate(paper: Paper, currentYear: number, requiredTerms?: RegExp): GateReason | null {
  if (paper.year && paper.year > currentYear) return 'future_date';
  const summary = (typeof paper.summary === 'string' ? paper.summary : '').trim();
  if (paper.summaryBasis !== 'abstract' && PLACEHOLDER.test(summary)) return 'placeholder_abstract';
  // Metadata-only records deliberately have no abstract or model summary.
  if (paper.summaryBasis !== 'metadata' && paper.summaryBasis !== 'abstract' && !paper.summaryParts && summary.split(/\s+/).filter(Boolean).length < 12) return 'too_short';
  if (paper.venue && SELF_DEPOSIT.test(paper.venue)) return 'self_deposit';
  const evidence = paper.summaryBasis === 'metadata' || paper.summaryBasis === 'abstract' ||
    paper.summaryBasis === 'ai-selected-source-excerpt' ? '' : summary;
  if (requiredTerms && !new RegExp(requiredTerms.source, requiredTerms.flags.replace(/[gy]/g, '')).test(`${paper.originalTitle} ${evidence}`)) return 'off_topic';
  return null;
}

export function validCatalogPaper(paper: Paper): boolean {
  if (!paper || typeof paper.id !== 'string' || !paper.id || typeof paper.originalTitle !== 'string' ||
    !paper.originalTitle.trim() || paper.source === 'system') return false;
  try {
    const url = new URL(paper.url);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function identity(paper: Paper): string {
  const doi = (typeof paper.doi === 'string' ? paper.doi : '').trim().toLowerCase().replace(/^(doi:\s*|https?:\/\/(dx\.)?doi\.org\/)/, '');
  return doi ? 'doi:' + doi : paper.id;
}

/**
 * Curated exceptions are scoped to the bucket they were reviewed for, and
 * even that bucket enforces baseline quality. Prefer the public live batch
 * when it contains a verified match; use curated cards as a fallback.
 */
export function prepareFeed(
  base: Record<string, Paper[]>,
  curated: Record<string, Paper[]>,
  topicTerms: Record<string, string>,
  currentYear: number,
  options: { preferBase?: boolean } = {},
): Record<string, Paper[]> {
  const topics = new Set([...Object.keys(base), ...Object.keys(curated)].filter((t) => t !== 'global'));
  const curatedBucket = new Map<string, string>();
  const curatedIds = new Map<string, string>();
  for (const topic of [...topics].sort()) {
    for (const paper of curated[topic] || []) {
      if (!validCatalogPaper(paper) || qualityGate(paper, currentYear)) continue;
      const key = identity(paper);
      if (!curatedBucket.has(key)) curatedBucket.set(key, topic);
      if (!curatedIds.has(paper.id)) curatedIds.set(paper.id, topic);
    }
  }

  const placedIds = new Set<string>();
  const placedKeys = new Set<string>();
  return Object.fromEntries([...topics].sort().map((topic) => {
    const terms = Object.prototype.hasOwnProperty.call(topicTerms, topic) && topicTerms[topic] ? new RegExp(topicTerms[topic], 'i') : undefined;
    const list: Paper[] = [];
    const imported = (base[topic] || []).map((p) => ({ p, reviewed: false }));
    const reviewed = (curated[topic] || []).map((p) => ({ p, reviewed: true }));
    const candidates = options.preferBase ? [...imported, ...reviewed] : [...reviewed, ...imported];
    for (const { p, reviewed } of candidates) {
      if (!validCatalogPaper(p) || placedIds.has(p.id)) continue;
      const key = identity(p);
      if (placedKeys.has(key)) continue;
      const assigned = curatedIds.get(p.id) ?? curatedBucket.get(key);
      if (assigned && assigned !== topic) continue;
      if (qualityGate(p, currentYear, reviewed && topic === assigned ? undefined : terms)) continue;
      placedIds.add(p.id);
      placedKeys.add(key);
      list.push(p);
    }
    return [topic, list];
  }));
}
