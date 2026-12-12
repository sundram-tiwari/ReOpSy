import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Paper } from '../../types';
import { paperAccessLinks } from '../paperAccess';
import { citationSourceUrl, newerRevision, paperArxivRevision, paperNotices, paperReferences, studyEvidence } from '../paperEvidence';
import { arxivId, shortCitation, toBibTeX, toMarkdown, toMatrixCSV, toRIS } from '../exporters';
import { prepareFeed } from '../feed';

function paper(overrides: Partial<Paper> = {}): Paper {
  return {
    id: 'fixture', originalTitle: 'Fixture', catchyTitle: 'Fixture', summary: '', authors: [], source: 'Fixture',
    year: 2026, url: 'https://example.org/article', venue: 'Journal', pdfUrl: null, topics: [], likes: 0, ...overrides,
  };
}
const eeg = paper({ doi: ' DOI: 10.3390/E28111275 ', url: 'https://doi.org/10.3390/e28111275' });

test('publication-linked reference subsets use exact DOI, not reverse or conflicting matches', () => {
  assert.deepEqual(paperReferences(eeg)?.items.map(r => r.url), [
    'https://doi.org/10.3389/fnins.2024.1373515',
    'https://doi.org/10.1016/j.patter.2023.100804',
  ]);
  assert.equal(paperReferences(paper({ url: 'https://doi.org/10.1093/qje/qjae044' }))?.items.length, 2);
  assert.equal(paperReferences({ ...eeg, url: 'https://doi.org/10.1093/qje/qjae044' }), undefined);
  assert.equal(paperReferences({ ...eeg, url: 'https://doi.org/%zz' }), undefined);
  assert.equal(paperReferences({ ...eeg, doi: '10.3389/fnins.2024.1373515' }), undefined);
});

test('one audited v1 is pinned for old saved cards, newer and unknown versions are not relabeled', () => {
  const legacy = paper({
    id: 'arxiv:2608.10295', originalTitle: 'Frozen Brain-MRI Foundation Models Are Site Fingerprints',
    url: 'https://arxiv.org/abs/2608.10295', pdfUrl: 'https://arxiv.org/pdf/2608.10295',
  });
  const matchedUrl = 'https://arxiv.org/abs/2608.10295v1';
  assert.equal(citationSourceUrl(legacy), matchedUrl);
  assert.deepEqual(paperAccessLinks(legacy), [
    { label: 'Source page', url: matchedUrl },
    { label: 'arXiv PDF', url: 'https://arxiv.org/pdf/2608.10295v1' },
  ]);
  assert.equal(newerRevision(legacy)?.url, 'https://arxiv.org/abs/2608.10295v2');
  assert.equal(newerRevision({ ...legacy, url: 'https://arxiv.org/abs/2608.10295v2' }), undefined);
  assert.equal(newerRevision({ ...legacy, originalTitle: 'Other content' }), undefined);
  assert.equal(paperArxivRevision({ ...legacy, url: 'https://arxiv.org/abs/2608.10296v1' }), null);
  assert.equal(paperArxivRevision({ ...legacy, url: 'https://arxiv.org.example.com/abs/2608.10295v1' }), null);
  assert.equal(arxivId(legacy), '2608.10295', 'canonical ID is not the cited version');
  assert.match(toBibTeX([legacy]), /eprint = {2608\.10295v1}/);
  assert.match(shortCitation(legacy), /arXiv:2608\.10295v1/);
  assert.match(toRIS([{ paper: legacy, status: 'saved', addedOn: '2026-12-12' }]), /UR  - https:\/\/arxiv\.org\/abs\/2608\.10295v1/);
});

test('fixture in the actual curated feed uses v1 metadata + PDF, with a distinct newer version', () => {
  function readTopics(file: string): Record<string, Paper[]> {
    return JSON.parse(readFileSync(`src/data/${file}`, 'utf8')).topics;
  }
  const feed = prepareFeed(readTopics('dailyFeed.json'), readTopics('v2Samples.json'), {}, 2026);
  const v1 = Object.values(feed).flat().find(p => p.id === 'arxiv:2608.10295');
  assert.ok(v1);
  assert.equal(v1.url, 'https://arxiv.org/abs/2608.10295v1');
  assert.equal(v1.pdfUrl, 'https://arxiv.org/pdf/2608.10295v1');
  assert.equal(newerRevision(v1)?.url, 'https://arxiv.org/abs/2608.10295v2');
  const covered = Object.values(feed).flat().filter(p => paperReferences(p)?.items.length === 2);
  assert.equal(covered.length, 2);
});

test('source notices follow paper exports, but absence never declares a work safe', () => {
  const noNotice = paper({ id: 'unknown', url: 'https://doi.org/10.1234/no-record' });
  const retracted = paper({ doi: '10.1021/am300292v', url: 'https://doi.org/10.1021/am300292v' });
  assert.deepEqual(paperNotices(noNotice), []);
  assert.equal(paperNotices(retracted)[0].kind, 'Retraction');
  assert.match(shortCitation(retracted), /Retraction \(2019-07-26\)/);
  assert.match(toBibTeX([retracted]), /note = {Retraction .*10\.1021\/acsami\.9b11759}/);
  const e = { paper: retracted, status: 'survey' as const, addedOn: '2026-12-12', note: 'Keep this private note in my export.' };
  for (const exportFn of [toRIS, toMarkdown, toMatrixCSV]) {
    const result = exportFn([e]);
    assert.match(result, /Keep this private note in my export\./);
    assert.match(result, /Retraction.*10\.1021\/acsami\.9b11759/);
  }
  assert.doesNotMatch(toBibTeX([noNotice]), /clear|verified|retraction/i);
});

test('benchmarks and raw data are distinct; an unversioned/newer paper cannot inherit v2 evidence', () => {
  const l = paper({ id: 'arxiv:2605.22893', url: 'https://arxiv.org/abs/2605.22893v2' });
  const data = studyEvidence(l)?.datasets;
  assert.equal(data?.length, 2);
  assert.match(data?.[0].url || '', /ml_preproc_data$/);
  assert.match(data?.[1].url || '', /\/commit\//);
  assert.match(studyEvidence(l)?.evaluation?.context || '', /has not been verified/);
  for (const url of ['https://arxiv.org/abs/2605.22893', 'https://arxiv.org/abs/2605.22893v3']) {
    assert.equal(studyEvidence({ ...l, url }), undefined);
  }
});
