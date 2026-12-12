import { execFile } from 'node:child_process';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { TOPIC_RULES, TOPICS, DISCOVERY_RULES, SOURCE_NAMES, arxivItems, fromCrossref, titleKey, validPaper, versionOf } from './sources.mjs';

import { enrichCatalogTopics, selectViaLocalModel } from './abstract-briefs.mjs';
import { arxivAbstracts } from './abstract-sources.mjs';

export const PIPELINE = 'reopsy-public-research-v1';
export const CATALOG_REPOSITORY_URL = 'https://raw.githubusercontent.com/sundram-tiwari/ReOpSy/main/app/public/research-feed.json';
const MAX_PER_TOPIC = 24;
const MIN_PER_TOPIC = 1;
export const PUBLICATION_FLOOR = '2025-12-01';
const RECENT_SCAN_MS = 60 * 86_400_000;
const MAX_BYTES = 2_000_000;
const OUTPUT = fileURLToPath(new URL('../../app/public/research-feed.json', import.meta.url));
const CROSSFILTER = 'DOI,type,title,author,container-title,published-print,published-online,published,issued,update-to,updated-by';
const utcDay = d => d.toISOString().slice(0, 10);
const exec = promisify(execFile);

function catalogHash(topics) {
  return createHash('sha256').update(JSON.stringify(topics)).digest('hex');
}

function canonicalTime(s) {
  if (typeof s !== 'string') return false;
  const d = new Date(s);
  return Number.isFinite(+d) && d.toISOString() === s;
}

export function validateCatalog(catalog, now = new Date()) {
  if (!catalog || catalog.schemaVersion !== 1 || catalog.pipeline !== PIPELINE ||
      !canonicalTime(catalog.generatedAt) || +new Date(catalog.generatedAt) > +now + 300_000 ||
      !catalog.topics || Array.isArray(catalog.topics) ||
      Object.keys(catalog.topics).sort().join(',') !== TOPICS.slice().sort().join(',') ||
      !Array.isArray(catalog.sources) || catalog.sources.length !== SOURCE_NAMES.length ||
      catalog.sources.map(s => s?.name).join(',') !== SOURCE_NAMES.join(',')) throw new Error('Invalid feed header');
  const ids = new Set(), dois = new Set(), titles = new Set();
  const paperCounts = new Map();
  for (const t of TOPICS) {
    const papers = catalog.topics[t];
    if (!Array.isArray(papers) || papers.length < MIN_PER_TOPIC || papers.length > MAX_PER_TOPIC) {
      throw new Error(`Feed coverage check failed: ${t}`);
    }
    for (const p of papers) {
      if (!validPaper(p, t, utcDay(now))) throw new Error(`Feed paper rejected: ${t}`);
      const title = titleKey(p.originalTitle);
      if (ids.has(p.id) || (p.doi && dois.has(p.doi)) || titles.has(title)) throw new Error('Duplicate paper in feed');
      ids.add(p.id); if (p.doi) dois.add(p.doi); titles.add(title);
      const key = p.source === 'arxiv' ? 'arXiv' : 'Crossref';
      paperCounts.set(key, (paperCounts.get(key) ?? 0) + 1);
    }
  }
  for (const source of catalog.sources) {
    if (source.paperCount !== (paperCounts.get(source.name) ?? 0) ||
        (source.latestFetchedAt !== null && (!canonicalTime(source.latestFetchedAt) ||
         +new Date(source.latestFetchedAt) > +new Date(catalog.generatedAt) + 1000)) ||
        (source.latestFetchedAt === null && source.paperCount > 0)) throw new Error('Invalid source provenance');
  }
  if (catalog.digest !== catalogHash(catalog.topics)) throw new Error('Feed digest mismatch');
  if (Buffer.byteLength(JSON.stringify(catalog)) > MAX_BYTES) throw new Error('Catalog size limit exceeded');
  return catalog;
}

export async function publicGet(url) {
  if (url.protocol !== 'https:' || url.username || url.password ||
      !['https://api.crossref.org/works', 'https://export.arxiv.org/api/query'].includes(url.origin + url.pathname)) {
    throw new Error('Unexpected public source URL');
  }
  // Use curl's inherited HTTPS proxy, bounds and TLS validation. No redirects,
  // credentials, file output or interpolation into a shell command.
  const { stdout } = await exec('curl', [
    '-q', '--proto', '=https', '--max-redirs', '0', '--silent', '--show-error', '--fail',
    '--connect-timeout', '10', '--max-time', '24', '--max-filesize', String(MAX_BYTES),
    '--retry', url.hostname === 'export.arxiv.org' ? '0' : '1', '--retry-max-time', '28',
    '--user-agent', 'ReOpSyResearchFeed/1.0 (https://github.com/sundram-tiwari/ReOpSy)',
    url.href,
  ], { maxBuffer: MAX_BYTES + 1024, timeout: 52_000 });
  return stdout;
}

export async function crossrefSearch(rule, minDay, today, get) {
  const url = new URL('https://api.crossref.org/works');
  url.search = new URLSearchParams({
    'query.bibliographic': rule.query,
    filter: `from-pub-date:${minDay},until-pub-date:${today}`,
    select: CROSSFILTER, rows: '35', sort: 'relevance',
  });
  let response;
  try { response = JSON.parse(await get(url)); } catch { throw new Error('Crossref request or JSON failed'); }
  if (response?.status !== 'ok' || response['message-type'] !== 'work-list' || !Array.isArray(response.message?.items)) {
    throw new Error('Unexpected Crossref response');
  }
  return response.message.items;
}

export async function fetchSources(now, get = publicGet, spacing = 450, backfill = false) {
  const recent = utcDay(new Date(+now - RECENT_SCAN_MS));
  const minDay = backfill || recent < PUBLICATION_FLOOR ? PUBLICATION_FLOOR : recent, today = utcDay(now);
  const topical = Object.entries(TOPIC_RULES);
  const pool = Object.fromEntries(TOPICS.map(t => [t, []]));
  const crossrefRules = [...topical, ...DISCOVERY_RULES.map(rule => ['discovery', rule])];
  for (const [i, [slug, rule]] of crossrefRules.entries()) {
    if (i > 0 && spacing) await sleep(spacing);
    const items = await crossrefSearch(rule, minDay, today, get);
    pool[slug].push(...items.map(item => fromCrossref(item, slug, rule, minDay, today)).filter(Boolean));
  }
  const crossrefSpanned = Object.values(pool).filter(q => q.length).length;
  if (crossrefSpanned < 4) throw new Error('Crossref batch failed coverage floor; preserving last good catalog');

  const start = minDay.replaceAll('-', '') + '0000', end = today.replaceAll('-', '') + '2359';
  const arxiv = new URL('https://export.arxiv.org/api/query');
  arxiv.search = new URLSearchParams({
    search_query: `(${topical.map(([, r]) => r.arxiv).join(' OR ')}) AND submittedDate:[${start} TO ${end}]`,
    max_results: '100', sortBy: 'submittedDate', sortOrder: 'descending',
  });
  let arXivOk = false, abstracts = new Map();
  try {
    const xml = await get(arxiv);
    const buckets = arxivItems(xml, minDay, today);
    abstracts = arxivAbstracts(xml, {minDay, today});
    for (const [slug, papers] of Object.entries(buckets)) pool[slug].push(...papers);
    arXivOk = true;
  } catch {
    // Exact status is logged without exposing arbitrary remote response content.
    console.warn('arXiv could not be checked; retaining eligible arXiv entries from the last good catalog.');
  }
  return { pool, arXivOk, abstracts };
}

const sameFormat = (a, b) => a.source === 'arxiv' && b.source === 'arxiv';
const ascending = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const precedence = (a, b) => {
  if (a.id === b.id && sameFormat(a, b)) return versionOf(b) - versionOf(a);
  // Keep the publication over an identical-title preprint if both resolve to
  // an identical DOI/title. Otherwise sort for recency and stable ordering.
  if ((a.doi && a.doi === b.doi || titleKey(a.originalTitle) === titleKey(b.originalTitle)) &&
      a.source !== b.source) return a.source === 'crossref' ? -1 : 1;
  return ascending(b.published, a.published) || ascending(a.id, b.id);
};

export function buildCatalog({ pool, arXivOk }, previous, now) {
  const today = utcDay(now), generatedAt = now.toISOString(), minRetained = PUBLICATION_FLOOR;
  if (previous) validateCatalog(previous, now);
  const used = new Set(), dois = new Set(), titles = new Set();
  const topics = Object.fromEntries(TOPICS.map(t => [t, []]));
  for (const topic of TOPICS) {
    // Fresh rows precede equally-ranked last-good entries. Use a per-topic
    // bound so a high-volume discipline cannot crowd out lower-volume topics.
    const candidates = [...(pool[topic] ?? []), ...(previous?.topics[topic] ?? [])]
      .filter(p => p.published >= minRetained && validPaper(p, topic, today));
    const byId = new Map();
    for (const p of candidates) {
      const known = byId.get(p.id);
      if (!known || precedence(p, known) < 0) byId.set(p.id, p);
    }
    // Select publications before identical preprints without relying on an
    // intransitive pairwise sort (date precedence vs duplicate precedence).
    const publicationDois = new Set();
    const publicationTitles = new Set();
    for (const p of byId.values()) {
      if (p.source === 'crossref') {
        publicationDois.add(p.doi); publicationTitles.add(titleKey(p.originalTitle));
      }
    }
    const candidatesByDate = [...byId.values()].filter(p => p.source === 'crossref' ||
      ((!p.doi || !publicationDois.has(p.doi)) && !publicationTitles.has(titleKey(p.originalTitle))))
      .sort((a,b) => ascending(b.published, a.published) || ascending(a.id,b.id));
    for (const p of candidatesByDate) {
      if (topics[topic].length === MAX_PER_TOPIC) break;
      const title = titleKey(p.originalTitle);
      if (used.has(p.id) || p.doi && dois.has(p.doi) || titles.has(title)) continue;
      used.add(p.id); if (p.doi) dois.add(p.doi); titles.add(title);
      topics[topic].push(p);
    }
  }
  const digest = catalogHash(topics);
  if (previous?.digest === digest) return { catalog: previous, changed: false };
  const selected = Object.values(topics).flat();
  const catalog = {
    schemaVersion: 1, pipeline: PIPELINE, generatedAt, digest, topics,
    sources: [
      { name: 'Crossref', latestFetchedAt: generatedAt, paperCount: selected.filter(p => p.source === 'crossref').length },
      { name: 'arXiv', latestFetchedAt: arXivOk ? generatedAt : (previous?.sources[1]?.latestFetchedAt ?? null),
        paperCount: selected.filter(p => p.source === 'arxiv').length },
    ],
  };
  return { catalog: validateCatalog(catalog, now), changed: true };
}

export async function readCatalog(output) {
  let str;
  try { str = await readFile(output, 'utf8'); } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
  if (Buffer.byteLength(str) > MAX_BYTES) throw new Error('Existing feed exceeds allowed size');
  return JSON.parse(str);
}

export async function refresh({ output = OUTPUT, now = new Date(), get = publicGet, spacing, dry = false, select, backfill = false } = {}) {
  const previous = await readCatalog(output);
  if (previous) validateCatalog(previous, now);
  const fetched = await fetchSources(now, get, spacing, backfill);
  const base = buildCatalog(fetched, previous, now).catalog;
  const topics = Object.fromEntries(TOPICS.map(topic=>[topic, [...base.topics[topic]]]));
  const briefs = await enrichCatalogTopics(topics, previous, fetched.abstracts, select);
  const digest = catalogHash(topics);
  const changed = previous?.digest !== digest;
  const catalog = changed ? validateCatalog({...base, topics, digest, generatedAt:now.toISOString()},now) : previous;
  if (changed && !dry) {
    const temp = resolve(dirname(output), `.${basename(output)}.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, JSON.stringify(catalog, null, 2) + '\n', { flag: 'wx', mode: 0o644 });
      await rename(temp, output);
    } finally {
      await rm(temp, { force: true });
    }
  }
  return { catalog, changed, arXivOk: fetched.arXivOk, briefs };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = new Set(process.argv.slice(2));
    if ([...args].some(a => !['--dry-run', '--check','--backfill'].includes(a))) throw new Error('Unknown command argument');
    const dry = args.has('--dry-run');
    const { catalog, changed, arXivOk, briefs } = args.has('--check') ?
      { catalog: validateCatalog(await readCatalog(OUTPUT)), changed: false } : await refresh({ dry, backfill: args.has('--backfill'), select: process.env.REOPSY_LOCAL_MODEL === '1' ? selectViaLocalModel : undefined });
    const counts = Object.fromEntries(TOPICS.map(t => [t, catalog.topics[t].length]));
    console.log(JSON.stringify({ changed, dry, generatedAt: catalog.generatedAt, counts, arXivChecked: arXivOk ?? null, abstractBriefs: briefs ?? null }, null, 2));
  } catch (error) {
    console.error(`Feed not published: ${error.message}`);
    process.exitCode = 1;
  }
}
