import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paperAccessLinks } from '../paperAccess';

test('verified article link and publisher stay separate', () => {
  const url = 'https://doi.org/10.3390/s26123861';
  assert.deepEqual(paperAccessLinks({ doi: 'DOI: 10.3390/S26123861', url, pdfUrl: null }), [
    { label: 'Publisher page', url },
    { label: 'Article PDF', url: 'https://www.mdpi.com/1424-8220/26/12/3861/pdf' },
  ]);
});

test('DREAMER accepted manuscript never points to similarly named dataset', () => {
  const url = 'https://doi.org/10.1109/JBHI.2017.2688239';
  const links = paperAccessLinks({ doi: url, url, pdfUrl: 'https://zenodo.org/records/546113' });
  assert.deepEqual(links.map(x => x.label), ['Publisher page', 'Accepted manuscript']);
  assert.equal(new URL(links[1].url).hostname, 'myresearchspace.uws.ac.uk');
});

test('unknown work with a supplied but unverified copy keeps only its source link', () => {
  const url = 'https://example.org/article';
  assert.deepEqual(paperAccessLinks({ doi: '10.1234/unknown', url, pdfUrl: 'https://example.org/unverified.pdf' }), [{ label: 'Source page', url }]);
});

test('conflicting DOI resolver is not paired with curated copies', () => {
  const url = 'https://doi.org/10.1234/other';
  assert.deepEqual(paperAccessLinks({ doi: '10.3390/s26123861', url, pdfUrl: null }), [{ label: 'Source page', url }]);
});

test('arXiv PDF needs an exact ID and version match at the official origin', () => {
  const url = 'https://arxiv.org/abs/2608.10295v1';
  const pdf = 'https://arxiv.org/pdf/2608.10295v1';
  assert.deepEqual(paperAccessLinks({ url, pdfUrl: pdf }), [{ label: 'Source page', url }, { label: 'arXiv PDF', url: pdf }]);
  for (const pdfUrl of [pdf.replace(/v1$/, ''), pdf.replace('10295', '10296'), pdf.replace('arxiv.org', 'arxiv.org.example.com'), pdf + '?redirect=1']) {
    assert.deepEqual(paperAccessLinks({ url, pdfUrl }), [{ label: 'Source page', url }]);
  }
});

test('malformed, non-web and credentialed links are not exposed', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'https://user@example.org/paper', '/relative', 'not a URL']) {
    assert.deepEqual(paperAccessLinks({ url, pdfUrl: null }), []);
  }
});

test('known peer-reviewed work without a verified copy has only its publisher link', () => {
  const doi = '10.1093/qje/qjae044';
  const url = 'https://doi.org/' + doi;
  assert.deepEqual(paperAccessLinks({ doi, url, status: 'peer-reviewed', pdfUrl: null }), [{ label: 'Publisher page', url }]);
});
