import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { TOPICS, TOPIC_RULES, arxivItems, dateOnly, fromCrossref } from './sources.mjs';
import { buildCatalog, refresh, validateCatalog } from './refresh.mjs';

const now = new Date('2026-12-12T06:00:00.000Z');
const day = '2026-12-12', minDay = '2026-10-13';
const names = {
  'ai-mental-health': 'Machine learning to study depression in synthetic example records',
  'autism-diagnosis': 'Machine learning for screening autism in a synthetic example',
  'blockchain': 'Cross-chain smart contract design in a synthetic example',
  'quantum-communication': 'Quantum key distribution for a synthetic example network',
  'surveillance-anomaly-detection': 'Video anomaly detection in a synthetic example dataset',
  'discovery': 'Urban heat islands and green roofs in synthetic example city',
};
const article = (title, key, other = {}) => ({
  DOI: `10.9999/test.${key}`, title: [title], type: 'journal-article',
  author: [{ given: 'Sample', family: 'Researcher' }], abstract: 'This abstract must never enter the exported record.',
  'published-online': {'date-parts': [[2026,12,10]]}, 'container-title': ['Synthetic Journal'],
  link: [{URL: 'https://example.invalid/not-verified.pdf' }], ...other,
});
const records = Object.values(names).map((t, i) => article(t, i));
const response = (items = records) => JSON.stringify({status:'ok','message-type':'work-list',message:{items}});
const atom = (entries = []) => `<feed xmlns:opensearch="http://a9.com/-/spec/opensearch/1.1/">
<opensearch:totalResults>${entries.length}</opensearch:totalResults>${entries.join('')}</feed>`;
const arxiv = (v, title = 'Video anomaly detection in different synthetic images') =>
  `<entry><id>http://arxiv.org/abs/2612.99999v${v}</id><title>${title}</title>
   <author><name>Example Author</name></author><published>2026-12-10T02:17:00Z</published></entry>`;
const remote = async url => url.hostname === 'api.crossref.org' ? response() : atom([arxiv(1), arxiv(2)]);
const caseDir = async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'reopsy-feed-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return join(dir, 'research-feed.json');
};

test('strict full publication day, exact dates, no fake or malformed paper', () => {
  const map = (o) => fromCrossref(o, 'blockchain', TOPIC_RULES.blockchain, minDay, day);
  assert.equal(dateOnly([2026,2,30]), null);
  assert.equal(dateOnly([2026,12]), null);
  assert.equal(map(article('Biology of some entirely unrelated organisms', 9)), null);
  assert.equal(map(article('Blockchain study in a synthetic dataset', 9, {
    'published-online': { 'date-parts': [[2026,12,99]] },
  })), null);
  assert.equal(map(article('Blockchain study in a synthetic dataset', 9, {
    'published-online': { 'date-parts': [[2027,1,5]] },
  })), null);
  assert.equal(map(article('Retraction: Blockchain study in a synthetic dataset', 9)), null);
  assert.equal(map(article('Blockchain study in a synthetic dataset', 9, {
    'updated-by': [{ type: 'retraction' }],
  })), null);
  assert.equal(map(article('Blockchain study in a synthetic dataset', 9, { DOI: '10.9999/x?foo=bad' })), null);
  const valid = map(article('Blockchain study in a synthetic dataset', 'Verified'));
  assert.equal(valid.doi, '10.9999/test.verified');
  assert.equal(valid.url, 'https://doi.org/10.9999/test.verified');
  assert.equal(valid.pdfUrl, null);
  assert.equal(valid.status, undefined);
  assert.equal(valid.summaryBasis, 'metadata');
  assert.equal(valid.summary.includes('never enter'), false);
});

test('arXiv allows only exact versioned origin and excludes malformed feed', () => {
  const valid = arxivItems(atom([arxiv(2)]), minDay, day)['surveillance-anomaly-detection'][0];
  assert.equal(valid.status, 'preprint');
  assert.equal(valid.id, 'arxiv:2612.99999');
  assert.equal(valid.url, 'https://arxiv.org/abs/2612.99999v2');
  assert.equal(valid.pdfUrl, 'https://arxiv.org/pdf/2612.99999v2');
  assert.equal(arxivItems(atom([arxiv(2).replace('arxiv.org', 'example.invalid')]), minDay, day)['surveillance-anomaly-detection'].length, 0);
  assert.equal(arxivItems(atom([arxiv(2).replace('99999v2', '99999')]), minDay, day)['surveillance-anomaly-detection'].length, 0);
  assert.throws(() => arxivItems('<div>rate-limited</div>', minDay, day));
  assert.throws(() => arxivItems(atom([]).replace('>0</', '>1</'), minDay, day));
});

test('live-shape test via mocked HTTP: strict coverage, stable ID, higher revision, no republish if unchanged', async t => {
  const output = await caseDir(t);
  const requests = [];
  const get = u => { requests.push(u); return remote(u); };
  const first = await refresh({ output, get, now, spacing: 0 });
  assert.equal(first.changed, true);
  assert.equal(first.arXivOk, true);
  assert.equal(requests.length, 8);
  assert.equal(requests.filter(u => u.hostname === 'export.arxiv.org').length, 1);
  assert.deepEqual(Object.keys(first.catalog.topics), TOPICS);
  assert.equal(first.catalog.topics['surveillance-anomaly-detection'].find(x=>x.source==='arxiv').url.endsWith('v2'), true);
  assert.equal(first.catalog.sources[0].paperCount, 6);
  assert.equal(first.catalog.sources[1].paperCount, 1);
  assert.equal(first.catalog.topics.discovery.length, 1);
  assert.doesNotThrow(() => validateCatalog(first.catalog, now));
  const bytes = await readFile(output);
  const second = await refresh({ output, get: remote, now: new Date(+now+3600000), spacing: 0 });
  assert.equal(second.changed, false);
  assert.deepEqual(await readFile(output), bytes);
  assert.equal(second.catalog.generatedAt, first.catalog.generatedAt);
});

test('primary source error, malformed JSON and empty coverage never replace last good', async t => {
  const output = await caseDir(t);
  await refresh({ output, get: remote, now, spacing: 0 });
  const before = await readFile(output);
  const limited = async () => { throw new Error('429'); };
  await assert.rejects(refresh({ output, get: limited, now, spacing: 0 }), /Crossref request or JSON failed/);
  await assert.rejects(refresh({ output, get: async () => 'html?', now, spacing: 0 }), /Crossref request or JSON failed/);
  await assert.rejects(refresh({ output, get: async () => response([]), now, spacing: 0 }), /failed coverage/);
  assert.deepEqual(await readFile(output), before);
});

test('secondary source outage preserves older valid records without falsely updating arXiv timestamp', async t => {
  const output = await caseDir(t);
  const first = await refresh({ output, get: remote, now, spacing: 0 });
  const next = new Date(+now+86400000);
  const get = async u => {
    if (u.hostname === 'export.arxiv.org') throw new Error('503');
    return response([...records, article('Blockchain in a new synthetic example analysis', 50)]);
  };
  const result = await refresh({ output, get, now: next, spacing: 0 });
  assert.equal(result.changed, true);
  assert.equal(result.arXivOk, false);
  assert.equal(result.catalog.sources[1].latestFetchedAt, first.catalog.sources[1].latestFetchedAt);
  assert.equal(result.catalog.sources[1].paperCount, first.catalog.sources[1].paperCount);
  assert.notEqual(result.catalog.generatedAt, first.catalog.generatedAt);
});

test('invalid previous feed and tampered external links fail closed', async(t) => {
  const output = await caseDir(t);
  const { catalog } = await refresh({ output, get: remote, now, spacing: 0 });
  const p = catalog.topics.discovery[0];
  assert.throws(() => validateCatalog({ ...catalog, topics: { ...catalog.topics, discovery: [{ ...p, url:'https://example.invalid/' }] } }, now), /rejected/);
  assert.throws(() => validateCatalog({ ...catalog, generatedAt: '2099-12-12T08:00:00.000Z' }, now), /header/);
  assert.throws(() => validateCatalog({ ...catalog, digest: 'fake' }, now), /digest/);
  assert.throws(() => buildCatalog({ pool: {}, arXivOk: true }, null, now), /coverage/);
});

test('dry-run validates real shape but writes no output path', async t => {
  const output = await caseDir(t);
  const result = await refresh({ output, now, get: remote, spacing: 0, dry: true });
  assert.equal(result.changed, true);
  await assert.rejects(readFile(output), {code: 'ENOENT'});
});
