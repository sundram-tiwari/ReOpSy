import test from 'node:test';
import assert from 'node:assert/strict';
import { latestPublicResearch, parsePublicResearch } from '../publicResearch';
import { toCardView } from '../cardView';
import { qualityGate } from '../feed';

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
    wire([{ ...p, url: 'https://arxiv.org/abs/2612.01002v2' }]),
    wire([{ ...p, url: 'https://doi.org/10.9999/a' }]),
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

const digest = {
  summaryBasis: 'abstract',
  summarySource: 'arxiv',
  summaryKind: 'ai',
  summary: 'Reported that the measured error fell on synthetic workloads.',
  summaryParts: {
    goal: 'Compare a protocol on synthetic workloads.',
    method: 'The authors tested the protocol in a simulator.',
    finding: 'The measured error fell on synthetic workloads.',
  },
};
test('enriched cards keep stable source links and map only supported sections', () => {
  const feed = parsePublicResearch(wire([{ ...p, ...digest, abstract: 'must not be available in UI' }]), now);
  const paper = feed?.topics.blockchain[0];
  assert.equal(paper?.id, p.id);
  assert.equal(paper?.url, p.url);
  assert.equal(paper?.pdfUrl, p.pdfUrl);
  assert.equal(paper?.summary, digest.summary);
  assert.equal(paper?.summaryBasis, 'abstract');
  assert.equal(paper?.summarySource, 'arxiv');
  assert.equal(paper?.summaryKind, 'ai');
  assert.deepEqual(paper?.summaryParts, {
    problem: digest.summaryParts.goal, approach: digest.summaryParts.method, result: digest.summaryParts.finding, limits: '',
  });
  assert.equal(Object.hasOwn(paper ?? {}, 'abstract'), false);

  const minimal = parsePublicResearch(wire([{ ...p, ...digest, summaryParts: { method: 'Compare two synthetic protocols.' } }]), now);
  assert.deepEqual(minimal?.topics.blockchain[0].summaryParts, {
    problem: '', approach: 'Compare two synthetic protocols.', result: '', limits: '',
  });
});
test('malformed or unknown enrichment falls back without discarding correctly linked metadata', () => {
  for (const sketchy of [
    { summary: '<a href="https://hidden.invalid">Fake finding</a>' }, { summary: 'a'.repeat(301) },
    { summaryKind: 'verified' }, { summarySource: 'unknown' }, { summarySource: 'pubmed' },
  ]) {
    const paper = parsePublicResearch(wire([{ ...p, ...digest, ...sketchy }]), now)?.topics.blockchain[0];
    assert.equal(paper?.url, p.url);
    assert.match(paper?.summary ?? '', /Source metadata only/);
    assert.equal(paper?.summaryBasis, 'metadata');
    assert.equal(paper?.summaryParts, undefined);
  }
  const malformedSections = { goal: digest.summaryParts.goal, method: 'a'.repeat(137), finding: '<script>bad</script>' };
  const paper = parsePublicResearch(wire([{ ...p, ...digest, summaryParts: malformedSections }]), now)?.topics.blockchain[0];
  assert.equal(paper?.summary, digest.summary);
  assert.equal(paper?.summaryParts, undefined);
});
test('publication digest can disclose an identified PubMed abstract without changing its DOI link', () => {
  const url = 'https://doi.org/10.9999/a';
  const paper = parsePublicResearch(wire([{
    ...p, ...digest, id: 'doi:10.9999/a', status: undefined, source: 'crossref', url, doi: '10.9999/a',
    summarySource: 'pubmed', summaryKind: 'extractive', pdfUrl: null,
  }]), now)?.topics.blockchain[0];
  assert.equal(paper?.summarySource, 'pubmed');
  assert.equal(paper?.summaryKind, 'extractive');
  assert.equal(paper?.url, url);
});

test('render labels distinguish AI selection and plain excerpts; enrichment does not establish topic relevance', () => {
  const ai = parsePublicResearch(wire([{ ...p, ...digest }]), now)?.topics.blockchain[0];
  const extractive = parsePublicResearch(wire([{ ...p, ...digest, summaryKind: 'extractive' }]), now)?.topics.blockchain[0];
  assert.ok(ai && extractive);
  assert.equal(toCardView(ai).aiWritten, true);
  assert.match(toCardView(ai).summaryDisclosure ?? '', /AI-selected abstract highlights/);
  assert.equal(toCardView(extractive).aiWritten, false);
  assert.match(toCardView(extractive).summaryDisclosure ?? '', /Abstract highlights/);
  assert.equal(qualityGate(ai, 2026, /synthetic workloads/), null);
  assert.equal(qualityGate(ai, 2026, /measured error/), 'off_topic');
});

test('mismatched PDF versions are dropped without changing the paper link', () => {
  const paper = parsePublicResearch(wire([{ ...p, ...digest, pdfUrl: 'https://arxiv.org/pdf/2612.01000v1' }]), now)?.topics.blockchain[0];
  assert.equal(paper?.url, p.url);
  assert.equal(paper?.pdfUrl, null);
});
