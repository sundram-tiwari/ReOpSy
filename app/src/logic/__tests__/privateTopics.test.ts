import test from 'node:test';
import assert from 'node:assert/strict';
import type { Paper } from '../../types';
import { privateTopicStarterCatalog } from '../../data/privateTopicStarters';
import { qualityGate, prepareFeed } from '../feed';
import {
  activePrivateTopicIds, createPrivateTopicStore, emptyPrivateTopicPreferences, followPrivateTopic, privateTopicMatches,
  privateTopicStorageKey, readPrivateTopicPreferences, removePrivateTopicPreference, togglePrivateTopicPreference,
  validatePrivateTopicLabel, withPrivateTopicFeed,
} from '../privateTopics';

function paper(id: string, over: Partial<Paper> = {}): Paper {
  return {
    id,
    originalTitle: 'Exoplanet populations',
    catchyTitle: 'Exoplanet populations',
    summary: 'We consider populations discovered by this transit survey and compare telescope detections to independent data.',
    authors: ['Test Author'],
    source: 'crossref',
    year: 2026,
    url: 'https://doi.org/10.0000/example',
    venue: null,
    pdfUrl: null,
    topics: ['planets'],
    likes: 0,
    ...over,
  };
}

test('custom topic example shows the two sourced papers, never an unrelated close-looking card', () => {
  const discovery = [...privateTopicStarterCatalog, paper('miss', {
    originalTitle: 'Constructing heat maps of marketing in islands',
    whyShown: 'Matches urban heat islands.',
  })];
  const data = { discovery, 'private-topic-test': [paper('bad', { originalTitle: 'Urban heat islands' })] };
  assert.deepEqual(privateTopicMatches(data, '  Urban heat islands  ', 2026).map((p) => p.doi), [
    '10.1038/s41467-026-71825-x', '10.1038/s42949-026-00354-9',
  ]);
  assert.deepEqual(privateTopicMatches(data, 'uhi', 2026).map((p) => p.doi), privateTopicMatches(data, 'Urban heat islands', 2026).map((p) => p.doi));
  assert.deepEqual(privateTopicMatches(data, 'rare lanternfish folklore', 2026), []);
});

test('query aliases are explicit and only title or eligible source text supports a match', () => {
  const feed = {
    discovery: [
      paper('eeg', { originalTitle: 'A benchmark for Electroencephalographic validation' }),
      paper('quantum', { originalTitle: 'A source of quantum-key distribution' }),
      paper('future', { originalTitle: 'Electroencephalographic validation', year: 2027 }),
      paper('metadata', { summaryBasis: 'metadata', summary: 'Artificial intelligence machine learning EEG' }),
      paper('generated', { summaryBasis: 'ai-selected-source-excerpt', summary: 'A machine learning EEG statement written to satisfy our publication needs and nothing else.' }),
      paper('source', { summaryBasis: 'source-excerpt', summary: 'We show a different way to detect errors in EEG records with many distinct subjects.' }),
      paper('unsafe', { originalTitle: 'EEG', url: 'http://example.com' }),
    ],
  };
  assert.deepEqual(privateTopicMatches(feed, ' eeg ', 2026).map((p) => p.id), ['eeg', 'source']);
  assert.deepEqual(privateTopicMatches(feed, 'QKD', 2026).map((p) => p.id), ['quantum']);
  assert.equal(validatePrivateTopicLabel('&&&'), 'Enter a research term with at least two characters.');
  assert.equal(validatePrivateTopicLabel('न्यूरल नेटवर्क'), null);
});

test('pausing or removing one private topic does not change another topic or touch the public paper', () => {
  const one = followPrivateTopic(emptyPrivateTopicPreferences(), 'Urban heat islands');
  const two = followPrivateTopic(one, 'Text misinformation');
  assert.equal(followPrivateTopic(two, ' uhi '), two);
  const [climate, nlp] = two.privateTopics;
  const paused = togglePrivateTopicPreference(two, climate.id);
  assert.deepEqual(activePrivateTopicIds(paused.privateTopics), [nlp.id]);
  const data = { discovery: [privateTopicStarterCatalog[0]] };
  const indexed = withPrivateTopicFeed(data, two.privateTopics, 2026);
  assert.equal(indexed[climate.id][0], data.discovery[0]);
  assert.equal(indexed[climate.id][0].topics.includes(climate.label), false);
  assert.ok(!(climate.id in withPrivateTopicFeed(data, paused.privateTopics, 2026)));
  assert.deepEqual(withPrivateTopicFeed(data, paused.privateTopics, 2026)[nlp.id], []);
  assert.deepEqual(removePrivateTopicPreference(paused, climate.id).privateTopics, [nlp]);
  assert.deepEqual(two.privateTopics.map((t) => t.active), [true, true]);
});

test('persistent updates serialize and are isolated between guest and each account', async () => {
  const memory = new Map<string, string>();
  const store = createPrivateTopicStore({
    getItem: async (key) => memory.get(key) ?? null,
    setItem: async (key, value) => { memory.set(key, value); },
    removeItem: async (key) => { memory.delete(key); },
  });
  const guest = privateTopicStorageKey(null)!;
  const alice = privateTopicStorageKey('alice')!;
  const bob = privateTopicStorageKey('bob')!;
  assert.equal(privateTopicStorageKey(undefined), null);
  await Promise.all([
    store.edit(alice, (p) => followPrivateTopic(p, 'Urban heat islands')),
    store.edit(alice, (p) => followPrivateTopic(p, 'Hinglish misinformation')),
    store.edit(alice, (p) => ({ ...p, discoveryEnabled: false })),
    store.edit(bob, (p) => followPrivateTopic(p, 'Wildlife studies')),
  ]);
  assert.deepEqual((await store.load(alice)).privateTopics.map((t) => t.label), ['Urban heat islands', 'Hinglish misinformation']);
  assert.equal((await store.load(alice)).discoveryEnabled, false);
  assert.deepEqual((await store.load(bob)).privateTopics.map((t) => t.label), ['Wildlife studies']);
  assert.deepEqual(await store.load(guest), emptyPrivateTopicPreferences());
  await assert.rejects(() => store.edit(alice, (p) => followPrivateTopic(p, '!!!!')));
  await store.clear(alice);
  assert.deepEqual(await store.load(alice), emptyPrivateTopicPreferences());
  assert.equal((await store.load(bob)).privateTopics.length, 1);
  assert.deepEqual(readPrivateTopicPreferences('{invalidjson'), emptyPrivateTopicPreferences());
});

test('whyShown cannot pass a preset gate; review exemptions are scoped, and current live data can win', () => {
  const title = 'Quantum-key distribution on metropolitan links';
  const terms = { quantum: /qkd|quantum[- ]key/i.source, planets: 'exoplanet' };
  const notQuantum = paper('p0', { whyShown: 'Featured for quantum-key distribution.' });
  assert.equal(qualityGate(notQuantum, 2026, /qkd|quantum[- ]key/i), 'off_topic');
  const metadata = paper('p1', { originalTitle: title, summaryBasis: 'metadata', summary: '' });
  assert.equal(qualityGate(metadata, 2026, /qkd|quantum[- ]key/gi), null);
  assert.equal(qualityGate(metadata, 2026, /qkd|quantum[- ]key/gi), null);
  const curated = paper('p2', { headline: 'Curated', doi: '10.0000/audit' });
  const duplicate = paper('p3', { doi: 'HTTPS://DOI.ORG/10.0000/AUDIT' });
  const base = { planets: [duplicate], quantum: [notQuantum, metadata, { ...curated, originalTitle: title, headline: 'New' }] };
  const sample = { quantum: [curated] };
  const offline = prepareFeed(base, sample, terms, 2026);
  assert.deepEqual(offline.quantum.map((p) => p.id), ['p2', 'p1']);
  assert.deepEqual(offline.planets, []);
  const live = prepareFeed(base, sample, terms, 2026, { preferBase: true });
  assert.deepEqual(live.quantum.map((p) => p.id), ['p1', 'p2']);
  assert.equal(live.quantum[1].headline, 'New');
  assert.equal(prepareFeed({}, { quantum: [{ ...curated, year: 2027 }] }, terms, 2026).quantum.length, 0);
});
