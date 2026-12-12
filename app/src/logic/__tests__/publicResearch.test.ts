import test from 'node:test';
import assert from 'node:assert/strict';
import { latestPublicResearch, parsePublicResearch } from '../publicResearch';

const now = Date.parse('2026-12-12T11:00:00Z');
const p = {
  id: 'arxiv:2612.01000', originalTitle: 'Blockchain protocol on synthetic workloads',
  summary: 'Source metadata for a blockchain paper. Open the source for the original study and results.',
  source: 'arXiv', authors: ['Fictional Author'], url: 'https://arxiv.org/abs/2612.01000v2',
  pdfUrl: 'https://arxiv.org/pdf/2612.01000v2', published: '2026-12-12', status: 'preprint',
};
const wire = (papers: unknown[], generatedAt = '2026-12-12T09:00:00Z') =>
  ({ schemaVersion: 1, pipeline: 'reopsy-public-research-v1', generatedAt, topics: { blockchain: papers } });

test('accepts a bounded snapshot with versioned public provenance and deduplicates', () => {
  const feed = parsePublicResearch(wire([p, p]), now);
  assert.equal(feed?.topics.blockchain.length, 1);
  assert.equal(feed?.topics.blockchain[0].pdfUrl, p.pdfUrl);
  assert.equal(feed?.topics.blockchain[0].summaryBasis, 'metadata');
});
test('rejects empty, future, unsafe and unversioned payloads', () => {
  for (const snapshot of [
    wire([]), wire([p], '2026-12-13T09:00:00Z'),
    wire([{ ...p, url: 'https://arxiv.org.invalid/abs/2612.01000v2' }]),
    wire([{ ...p, url: 'https://arxiv.org/abs/2612.01000' }]),
    wire([{ ...p, published: '2026-12-31' }]),
    { ...wire([p]), topics: { '__proto__': [p], unknown: [p] } },
  ]) assert.equal(parsePublicResearch(snapshot, now), null);
});
test('older or missing fetch leaves last good; newest valid timestamp wins', () => {
  const old = parsePublicResearch(wire([p], '2026-12-11T09:00:00Z'), now);
  const current = parsePublicResearch(wire([p]), now);
  assert.equal(latestPublicResearch(current, null, old), current);
  assert.equal(latestPublicResearch(old, current), current);
});
