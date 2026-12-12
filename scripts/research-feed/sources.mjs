/** Public, fixed queries. Saved topics, user identities and reading history are never inputs. */
export const TOPIC_RULES = {
  'ai-mental-health': {
    query: 'depression anxiety mental health machine learning artificial intelligence predictive model',
    exclude: /\b(?:token|range|performance)[ -]anxiety\b/iu,
    matches: /\b(?:mental[ -]health|depressi\w*|anxiety|psychiatr\w*|suicid\w*|post.?traumatic stress)\b/iu,
    also: /\b(?:AI|machine learning|deep learning|natural language processing|neural network\w*|large language model\w*|transformer\w*|GPT|language model\w*|computer vision)\b/iu,
    arxiv: '(ti:depression OR ti:anxiety OR ti:"mental health")',
  },
  'autism-diagnosis': {
    query: 'autism diagnosis detection screening prediction machine learning autistic spectrum',
    matches: /\b(?:autis\w*|ASD)\b/iu,
    also: /\b(?:screen\w*|diagnos\w*|detect\w*|classif\w*|predict\w*|identif\w*|assess\w*|machine learning|deep learning)\b/iu,
    arxiv: '(ti:autism OR ti:autistic)',
  },
  blockchain: {
    query: 'blockchain smart contract decentralized ledger cross chain',
    matches: /\b(?:blockchain\w*|smart contracts?|distributed ledgers?|cross[ -]chain|consensus protocols?|cryptocurrenc\w*|Ethereum|Bitcoin|DeFi)\b/iu,
    arxiv: '(ti:blockchain OR ti:"smart contract" OR ti:"cross-chain")',
  },
  'quantum-communication': {
    query: 'quantum key distribution communication network repeater channel teleportation',
    matches: /\b(?:quantum[ -](?:key|communication\w*|network\w*|internet|repeater\w*|channel\w*|teleport\w*)|QKD|entanglement distribution)\b/iu,
    arxiv: '(ti:"quantum key" OR ti:"quantum communication" OR ti:"quantum network" OR ti:QKD)',
  },
  'surveillance-anomaly-detection': {
    query: 'video anomaly detection multi camera multi view visual anomaly surveillance',
    matches: /\b(?:video anomaly|multi[ -](?:camera|view)|video surveillance|CCTV|anomalous event\w*|anomalous behavio\w*|re-identification)\b/iu,
    also: /\b(?:anomal\w*|surveill\w*|track\w*|re-identification|detect\w*|monitor\w*)\b/iu,
    arxiv: '(ti:"video anomaly" OR ti:"multi-camera" OR ti:"video surveillance")',
  },
};

export const DISCOVERY_RULES = [
  { query: 'urban heat island roof greening tree canopy pedestrian cooling', matches: /\b(?:urban heat|urban warming|green roofs?|tree canop\w*|urban cooling)\b/iu },
  { query: 'multilingual text misinformation fake news detection natural language processing', matches: /\b(?:misinformation|disinformation|fake news|fact[ -]check\w*)\b/iu },
];

export const TOPICS = [...Object.keys(TOPIC_RULES), 'discovery'];
export const SOURCE_NAMES = ['Crossref', 'arXiv'];
export const DAY = 86400000;
const DOI = /^10\.\d{4,9}\/[a-z\d][a-z\d_./():;-]{0,220}$/i;
const PAPER_FIELDS = new Set([
  'id', 'originalTitle', 'catchyTitle', 'summary', 'summaryBasis', 'authors',
  'source', 'year', 'url', 'venue', 'pdfUrl', 'topics', 'likes', 'status',
  'openAccess', 'doi', 'published', 'summaryParts', 'summarySource', 'summaryKind',
]);
const ARXIV = /^(\d{4}\.\d{4,5})v([1-9]\d{0,2})$/;
const NOTICE = /^(?:retract(?:ed|ion)|withdraw(?:al|n)|correction|corrigendum|erratum|expression of concern)(?:\s*[:—–-]|\s+(?:of|for|to|note)\b)/i;

export function plainText(raw, limit = 400) {
  if (typeof raw !== 'string') return '';
  const safeCodePoint = (s, radix) => {
    const n = Number.parseInt(s, radix);
    if (!Number.isFinite(n) || n < 32 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return ' ';
    return String.fromCodePoint(n);
  };
  return raw.slice(0, limit * 4)
    .replace(/&#x([0-9a-f]+);/gi, (_, p) => safeCodePoint(p, 16))
    .replace(/&#(\d+);/g, (_, p) => safeCodePoint(p, 10))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, k) => ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '})[k])
    .replace(/<[^>]{1,1000}>/gu, ' ').replace(/[<>]/g, '')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, limit).trim();
}

export function dateOnly(parts) {
  if (!Array.isArray(parts) || parts.length < 3 || parts.slice(0, 3).some(n => !Number.isInteger(n))) return null;
  const [y, m, d] = parts;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const s = [y, String(m).padStart(2, '0'), String(d).padStart(2, '0')].join('-');
  const dt = new Date(s);
  return Number.isFinite(+dt) && dt.toISOString().slice(0, 10) === s ? s : null;
}

function isoDay(value) {
  const m = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})(?=T|$)/.exec(value);
  return m ? dateOnly(m.slice(1).map(Number)) : null;
}

function inWindow(published, minDay, today) {
  return published && published >= minDay && published <= today;
}

export function matchesRule(text, rule) {
  return rule.matches.test(text) && (!rule.also || rule.also.test(text)) && (!rule.exclude || !rule.exclude.test(text));
}

function metadata(p) {
  const source = p.source === 'arxiv' ? 'arXiv' : 'Crossref';
  const qualifier = p.source === 'arxiv' ? 'preprint' : 'publication';
  return `${source} ${qualifier} record, dated ${p.published}. This card uses source metadata only; open the source page for the authors’ abstract and methods.`;
}

function makePaper({ id, originalTitle, authors, source, published, url, venue, pdfUrl, topic, doi = null }) {
  const paper = {
    id, originalTitle, catchyTitle: originalTitle, authors, source,
    year: Number(published.slice(0, 4)), url, venue, pdfUrl, topics: [topic],
    likes: 0, summaryBasis: 'metadata', doi, published,
  };
  if (source === 'arxiv') {
    paper.status = 'preprint';
    paper.openAccess = true;
  }
  return { ...paper, summary: metadata(paper) };
}

export function fromCrossref(item, topic, rule, minDay, today) {
  const title = plainText(item?.title?.[0]);
  const doi = typeof item?.DOI === 'string' ? item.DOI.toLowerCase() : '';
  if (!item || !['journal-article', 'proceedings-article'].includes(item.type) ||
      title.length < 20 || NOTICE.test(title) || !DOI.test(doi) ||
      !matchesRule(title, rule) || item['update-to']?.length ||
      item['updated-by']?.some?.(u => /^retract|^withdraw/i.test(u?.type ?? u?.['update-type'] ?? ''))) return null;
  // Use the earliest known full published date, not a deposit/index timestamp.
  // If a source lacks an exact day, do not invent January 1 and present it as recent.
  const published = ['published-print', 'published-online', 'published', 'issued']
    .map(k => dateOnly(item[k]?.['date-parts']?.[0])).filter(Boolean).sort()[0];
  if (!inWindow(published, minDay, today)) return null;
  const authors = (Array.isArray(item.author) ? item.author : []).slice(0, 20)
    .map(a => plainText([a?.given, a?.family].filter(Boolean).join(' ') || a?.name, 100)).filter(Boolean);
  if (!authors.length) return null;
  return makePaper({ id: `doi:${doi}`, originalTitle: title, authors, source: 'crossref', published,
    url: `https://doi.org/${doi}`, venue: plainText(item['container-title']?.[0], 160) || null,
    pdfUrl: null, topic, doi });
}

const value = (str, tag) => new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(str)?.[1] ?? '';
const feedCount = /<opensearch:totalResults[^>]*>\s*(\d+)\s*<\/opensearch:totalResults>/i;

export function arxivItems(xml, minDay, today) {
  if (typeof xml !== 'string' || !/<feed(?:\s|>)/i.test(xml) || !/<\/feed>\s*$/i.test(xml) || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unexpected arXiv response');
  const total = feedCount.exec(xml);
  if (!total) throw new Error('arXiv response missing result count');
  const matches = [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)];
  if (+total[1] && !matches.length) throw new Error('arXiv reported results but returned no complete entries');
  if (!+total[1] && matches.length) throw new Error('arXiv returned an unexpected error entry');
  const buckets = Object.fromEntries(Object.keys(TOPIC_RULES).map(t => [t, []]));
  for (const [, entry] of matches) {
    const abs = /^https?:\/\/arxiv\.org\/abs\/([^\s/]+)$/.exec(value(entry, 'id').trim());
    const arxiv = abs && ARXIV.exec(abs[1]);
    const title = plainText(value(entry, 'title'));
    const comment = plainText(value(entry, 'arxiv:comment'));
    const published = isoDay(value(entry, 'published').trim());
    if (!arxiv || title.length < 20 || NOTICE.test(title) || /\b(?:withdrawn|retracted)\b/i.test(comment) ||
        !inWindow(published, minDay, today)) continue;
    const authors = [...entry.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/gi)].slice(0, 20)
      .map(([, author]) => plainText(value(author, 'name'), 100)).filter(Boolean);
    if (!authors.length) continue;
    for (const [topic, rule] of Object.entries(TOPIC_RULES)) {
      if (!matchesRule(title, rule)) continue;
      buckets[topic].push(makePaper({ id: `arxiv:${arxiv[1]}`, originalTitle: title, authors,
        source: 'arxiv', published, url: `https://arxiv.org/abs/${arxiv[0]}`,
        venue: null, pdfUrl: `https://arxiv.org/pdf/${arxiv[0]}`, topic,
        doi: DOI.test(value(entry, 'arxiv:doi').trim()) ? value(entry, 'arxiv:doi').trim().toLowerCase() : null }));
    }
  }
  return buckets;
}

export function titleKey(title) {
  return title.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

export function versionOf(paper) {
  return paper.source === 'arxiv' ? Number(ARXIV.exec(paper.url.split('/').at(-1))?.[2] || 0) : 0;
}

function validSummary(p) {
  if (p.summaryBasis === 'metadata') return p.summary === metadata(p) &&
    !('summaryParts' in p) && !('summarySource' in p) && !('summaryKind' in p);
  if (p.summaryBasis !== 'abstract' || p.source !== 'arxiv' || p.summarySource !== 'arxiv' ||
      !['ai', 'extractive'].includes(p.summaryKind) ||
      !p.summaryParts || typeof p.summaryParts !== 'object' || Array.isArray(p.summaryParts)) return false;
  const parts = Object.entries(p.summaryParts);
  if (!parts.length || parts.some(([key, text]) => !['goal','method','finding'].includes(key) ||
      typeof text !== 'string' || text.length < 16 || text.length > 136 || text !== plainText(text, 136))) return false;
  const combined = ['goal','finding','method'].flatMap(key => p.summaryParts[key] ? [p.summaryParts[key]] : []).slice(0,2).join(' ');
  return p.summary === combined && combined.length <= 273;
}

export function validPaper(p, topic, today) {
  if (!p || Object.keys(p).some(k => !PAPER_FIELDS.has(k)) || !Array.isArray(p.topics) || p.topics.length !== 1 || p.topics[0] !== topic ||
      typeof p.originalTitle !== 'string' || p.originalTitle.length < 20 || p.originalTitle.length > 400 ||
      p.originalTitle !== plainText(p.originalTitle) || p.catchyTitle !== p.originalTitle ||
      !Array.isArray(p.authors) || !p.authors.length || p.authors.length > 20 ||
      p.authors.some(a => !a || a !== plainText(a, 100)) ||
      !isoDay(p.published) || p.published !== isoDay(p.published) || p.published > today ||
      p.year !== Number(p.published.slice(0, 4)) || p.likes !== 0 ||
      !validSummary(p) || ('keyNumbers' in p) || ('whyShown' in p) ||
      (p.venue !== null && (typeof p.venue !== 'string' || !p.venue || p.venue !== plainText(p.venue, 160))) ||
      typeof p.url !== 'string' || ('codeUrl' in p) || ('recall' in p) ||
      (p.doi !== null && (typeof p.doi !== 'string' || !DOI.test(p.doi)))) return false;
  const rule = TOPIC_RULES[topic];
  if (!(rule ? matchesRule(p.originalTitle, rule) : DISCOVERY_RULES.some(r => matchesRule(p.originalTitle, r)))) return false;
  if (p.source === 'crossref') return p.id === `doi:${p.doi}` && DOI.test(p.doi ?? '') &&
    p.url === `https://doi.org/${p.doi}` && p.pdfUrl === null && !p.status && !p.openAccess;
  if (p.source !== 'arxiv') return false;
  const id = p.url.match(/^https:\/\/arxiv\.org\/abs\/([^/]+)$/)?.[1];
  const arxiv = id && ARXIV.exec(id);
  return Boolean(arxiv && p.id === `arxiv:${arxiv[1]}` &&
    p.pdfUrl === `https://arxiv.org/pdf/${id}` && p.status === 'preprint' && p.openAccess === true);
}
