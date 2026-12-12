/**
 * Read only public publication metadata. Never send reader IDs, private topics,
 * library entries, full papers, or an arbitrary URL to any provider.
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { dateOnly, plainText } from './sources.mjs';

export const EARLIEST_PUBLIC_DAY = '2025-12-01';
const MAX_ABSTRACT = 5000;
const MAX_BYTES = 2_000_000;
const MAX_PUBMED = 35;
const ARXIV = /^https?:\/\/arxiv\.org\/abs\/((\d{4}\.\d{4,5})v[1-9]\d{0,2})$/;
const DOI = /^10\.\d{4,9}\/[a-z\d][a-z\d_./():;-]{0,220}$/i;
const PMID = /^\d{1,10}$/;
const CORRECTION = /^(?:retract(?:ed|ion)|withdraw(?:al|n)|correction|corrigendum|erratum|expression of concern)(?:\s*[:—–-]|\s+(?:of|for|to|note)\b)/i;
const WITHDRAWN = /(?:\b(?:this (?:paper|article|manuscript|preprint) (?:has been|is|was) )?(?:withdrawn|retracted) by (?:the )?(?:authors?|submitters?|arxiv)\b|^(?:withdrawn|retracted)\b|\bthis (?:paper|article|manuscript|preprint) (?:has been|is|was) (?:withdrawn|retracted)\b)/i;
const XML_CONTROL = /<!DOCTYPE|<!ENTITY|<\?xml-stylesheet/i;
const PUBMED_ROOT = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
const PUBMED_ALLOWED = new Set(['esearch.fcgi', 'efetch.fcgi'].map(p => PUBMED_ROOT + p));
const PUBMED_DTD = /<!DOCTYPE\s+PubmedArticleSet\s+PUBLIC\s+"-\/\/NLM\/\/DTD PubMedArticle, [^"<>]{1,100}"\s+"https?:\/\/dtd\.nlm\.nih\.gov\/ncbi\/pubmed\/out\/pubmed_\d{6}\.dtd"\s*>/i;
const EEG_QUERY = '(EEG[ti] OR electroencephalography[ti] OR electroencephalographic[ti]) AND (depression[ti] OR depressive[ti])';
const EEG = /\b(?:EEG|electroencephalogra\w*)\b/i;
const DEPRESSION = /\b(?:depression|depressive|MDD)\b/i;
const METHOD = /\b(?:detect\w*|classif\w*|screen\w*|feature fusion|feature coupling|learning model)\b/i;
const EXCLUDE = /\b(?:cortical spreading depression|spreading depolarization)\b/i;
const PUBMED_BLOCKED_TYPE = /^(?:retracted publication|retraction of publication|published erratum|expression of concern|withdrawn publication)$/i;
const exec = promisify(execFile);

const xmlField = (source, tag) => new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i').exec(source)?.[1] ?? '';
const isoExactDay = (s) => {
  const m = /^(\d{4})-(\d\d)-(\d\d)(?:T\d\d:\d\d:\d\d(?:\.\d+)?Z)?$/.exec(s.trim());
  return m ? dateOnly(m.slice(1).map(Number)) : null;
};
const inside = (day, minDay, today) => day && day >= minDay && day <= today;
const sourceSizeOk = (body) => typeof body === 'string' && Buffer.byteLength(body) <= MAX_BYTES;
const safePoints = (raw) => typeof raw === 'string' && /^\d{1,4}$/.test(raw) ? Number(raw) : Number.NaN;

// The atom field is textual XML data. Preserve escaped mathematical operators
// instead of converting “p < 0.05” into a different claim. No markup is rendered.
function abstractText(raw) {
  if (!raw || /[<>]/.test(raw)) return ''; // actual nested markup is not expected in arXiv text Atom
  return raw.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, entity) => {
    if (entity.startsWith('#')) {
      const isHex = entity[1]?.toLowerCase() === 'x';
      const n = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      return n >= 32 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : ' ';
    }
    return {amp:'&', lt:'<', gt:'>', quot:'"', apos:"'"}[entity.toLowerCase()];
  }).replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/gu, ' ').trim();
}

/**
 * Parse the existing arXiv public Atom batch without a second provider request.
 * Keys are exact versioned source pages (never bare IDs). Values stay in memory.
 * arXiv's API terms release descriptive metadata, explicitly including
 * abstracts, under CC0: https://info.arxiv.org/help/api/tou.html .
 */
export function arxivAbstracts(xml, { minDay = EARLIEST_PUBLIC_DAY, today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!sourceSizeOk(xml) || XML_CONTROL.test(xml) ||
      !/<feed(?:\s|>)/i.test(xml) || !/<\/feed>\s*$/i.test(xml)) throw new Error('Unexpected arXiv metadata');
  const total = /<opensearch:totalResults[^>]*>\s*(\d+)\s*<\/opensearch:totalResults>/i.exec(xml);
  const entries = [...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/gi)];
  if (!total || (Boolean(Number(total[1])) !== Boolean(entries.length))) throw new Error('Unexpected arXiv result count');
  const byUrl = new Map();
  const conflictingUrls = new Set();
  const withdrawnBases = new Set();
  const lower = minDay >= EARLIEST_PUBLIC_DAY ? minDay : EARLIEST_PUBLIC_DAY;
  for (const [, entry] of entries) {
    const match = ARXIV.exec(xmlField(entry, 'id').trim());
    if (!match) continue;
    const [, version, base] = match;
    const title = plainText(xmlField(entry, 'title'));
    const summary = abstractText(xmlField(entry, 'summary'));
    const comment = plainText(xmlField(entry, 'arxiv:comment'));
    if (WITHDRAWN.test(title) || WITHDRAWN.test(comment) || WITHDRAWN.test(summary)) {
      withdrawnBases.add(base);
      continue;
    }
    const published = isoExactDay(xmlField(entry, 'published'));
    const rawUpdated = xmlField(entry, 'updated').trim();
    const updated = rawUpdated ? isoExactDay(rawUpdated) : null;
    if (title.length < 20 || CORRECTION.test(title) || !inside(published, lower, today) ||
        (rawUpdated && (!updated || updated < published || updated > today)) ||
        summary.length < 32 || summary.length > MAX_ABSTRACT) continue;
    const url = `https://arxiv.org/abs/${version}`;
    const current = { id: `arxiv:${base}`, title, abstract: summary, source: 'arxiv', url, published, updated };
    if (byUrl.has(url) && JSON.stringify(byUrl.get(url)) !== JSON.stringify(current)) conflictingUrls.add(url);
    byUrl.set(url, current);
  }
  for (const url of conflictingUrls) byUrl.delete(url);
  for (const [url, item] of byUrl) if (withdrawnBases.has(item.id.slice('arxiv:'.length))) byUrl.delete(url);
  return byUrl;
}

function safeEegTitle(title) {
  return title.length >= 20 && EEG.test(title) && DEPRESSION.test(title) && METHOD.test(title) &&
    !EXCLUDE.test(title) && !CORRECTION.test(title);
}

/**
 * PubMed metadata ONLY. A DOI reconciles identity; its explicit electronic
 * publication day remains PubMed's, never a Crossref deposit/update date.
 * Publisher abstracts are not copied, sent to an LLM, or stored.
 */
export function parsePubmedEeg(xml, { ids, minDay = EARLIEST_PUBLIC_DAY, today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!sourceSizeOk(xml) || !Array.isArray(ids) || ids.length > MAX_PUBMED || ids.some(id => !PMID.test(id))) throw new Error('Unexpected PubMed batch');
  const document = xml.replace(PUBMED_DTD, '');
  if (XML_CONTROL.test(document) || !/<PubmedArticleSet(?:\s|>)/.test(document) ||
      !/<\/PubmedArticleSet>\s*$/.test(document) || /<ERROR\b/i.test(document)) throw new Error('Unexpected PubMed XML');
  const wanted = new Set(ids), seen = new Set(), conflicted = new Set(), rows = new Map(), blockedDois = new Set();
  const lower = minDay >= EARLIEST_PUBLIC_DAY ? minDay : EARLIEST_PUBLIC_DAY;
  for (const [, item] of document.matchAll(/<PubmedArticle\b[^>]*>([\s\S]*?)<\/PubmedArticle>/g)) {
    const citation = xmlField(item, 'MedlineCitation');
    const pmid = xmlField(citation, 'PMID').trim();
    if (!wanted.has(pmid)) continue;
    if (seen.has(pmid)) { conflicted.add(pmid); continue; }
    seen.add(pmid);
    const article = xmlField(citation, 'Article');
    const title = plainText(xmlField(article, 'ArticleTitle'));
    // A nested ReferenceList also has ArticleIdList elements. A cited DOI
    // is not a DOI for this article, so only consider PubmedData's own list.
    const ownPubmedData = xmlField(item, 'PubmedData').split(/<ReferenceList(?:\s|>)/, 1)[0];
    const candidates = [...xmlField(ownPubmedData, 'ArticleIdList').matchAll(/<ArticleId\b[^>]*\bIdType="doi"[^>]*>([^<]*)<\/ArticleId>/g)]
      .map(([, d]) => d.trim().toLowerCase());
    if (new Set(candidates).size !== 1 || !DOI.test(candidates[0])) continue;
    const doi = candidates[0];
    const publicationTypes = [...article.matchAll(/<PublicationType\b[^>]*>([^<]*)<\/PublicationType>/g)].map(([, name]) => plainText(name));
    if (publicationTypes.some(t => PUBMED_BLOCKED_TYPE.test(t)) ||
        /<CommentsCorrections\b[^>]*\bRefType="(?:RetractionIn|RetractionOf|ExpressionOfConcernIn|ExpressionOfConcernFor)"/i.test(citation)) {
      blockedDois.add(doi);
      continue;
    }
    if (!safeEegTitle(title)) continue;
    const date = /<ArticleDate\b[^>]*\bDateType="Electronic"[^>]*>([\s\S]*?)<\/ArticleDate>/.exec(article)?.[1] ?? '';
    const published = dateOnly(['Year', 'Month', 'Day'].map(k => safePoints(xmlField(date, k).trim())));
    if (!inside(published, lower, today)) continue;
    const authorList = xmlField(article, 'AuthorList');
    const authors = [...authorList.matchAll(/<Author\b[^>]*>([\s\S]*?)<\/Author>/g)].slice(0, 20)
      .map(([, body]) => plainText(xmlField(body, 'CollectiveName') ||
        [xmlField(body, 'ForeName'), xmlField(body, 'LastName')].filter(Boolean).join(' '), 100)).filter(Boolean);
    if (!authors.length) continue;
    const venue = plainText(xmlField(xmlField(article, 'Journal'), 'Title'), 160) || null;
    rows.set(pmid, { id: `doi:${doi}`, doi, title, published, authors, venue, source: 'pubmed', url: `https://doi.org/${doi}`, pmid });
  }
  const byDoi = new Map();
  for (const row of rows.values()) if (!conflicted.has(row.pmid) && !blockedDois.has(row.doi) && !byDoi.has(row.doi)) byDoi.set(row.doi, row);
  return [...byDoi.values()].sort((a,b) => a.published < b.published ? 1 : a.published > b.published ? -1 : a.doi < b.doi ? -1 : 1);
}

export async function pubmedGet(url) {
  if (url.username || url.password || url.hash || !PUBMED_ALLOWED.has(url.origin + url.pathname)) {
    throw new Error('Unexpected PubMed URL');
  }
  const {stdout} = await exec('curl', [
    '-q', '--proto', '=https', '--max-redirs', '0', '--silent', '--show-error', '--fail',
    '--connect-timeout', '10', '--max-time', '25', '--max-filesize', String(MAX_BYTES),
    '--user-agent', 'ReOpSyResearchFeed/1.0 (https://github.com/sundram-tiwari/ReOpSy)', url.href,
  ], {maxBuffer: MAX_BYTES+1024, timeout: 30_000});
  return stdout;
}

/**
 * Targeted optional discovery; two bounded read-only E-utilities calls.
 * The caller owns provider-failure fallback; a reject is not a withdrawal.
 * Set REOPSY_NCBI_CONTACT before unattended use. If shipped, link NCBI's
 * copyright notice: https://www.ncbi.nlm.nih.gov/home/about/policies/ .
 */
export async function fetchPubmedEeg({
  now = new Date(), minDay = EARLIEST_PUBLIC_DAY, get = pubmedGet, spacing = 420, email = process.env.REOPSY_NCBI_CONTACT,
} = {}) {
  const today = now.toISOString().slice(0, 10);
  if (!isoExactDay(minDay) || minDay.length !== 10) throw new Error('Invalid discovery floor');
  const lower = minDay >= EARLIEST_PUBLIC_DAY ? minDay : EARLIEST_PUBLIC_DAY;
  if (lower > today) return [];
  const common = {db:'pubmed', tool:'reopsyresearchfeed'};
  if (email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) common.email = email;
  const search = new URL(PUBMED_ROOT + 'esearch.fcgi');
  search.search = new URLSearchParams({...common, retmode:'json', retmax:String(MAX_PUBMED),
    term: `${EEG_QUERY} AND ${lower.replaceAll('-', '/') }:${today.replaceAll('-', '/')}[epdt]`});
  const searchBody = await get(search);
  if (!sourceSizeOk(searchBody)) throw new Error('Unexpected PubMed search response');
  const result = JSON.parse(searchBody)?.esearchresult;
  const ids = result?.idlist;
  if ((result?.errorlist && Object.keys(result.errorlist).length) || !Array.isArray(ids) || ids.length > MAX_PUBMED || ids.some(id => typeof id !== 'string' || !PMID.test(id))) {
    throw new Error('Unexpected PubMed search result');
  }
  if (!ids.length) return [];
  if (spacing) await sleep(Math.max(350, spacing));
  const fetch = new URL(PUBMED_ROOT + 'efetch.fcgi');
  fetch.search = new URLSearchParams({...common, retmode:'xml', id:[...new Set(ids)].join(',')});
  return parsePubmedEeg(await get(fetch), {ids, minDay:lower, today});
}
