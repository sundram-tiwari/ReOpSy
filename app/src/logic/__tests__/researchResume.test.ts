import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { blankResume, cleanResumeDraft, normalizeResumeDoi, normalizeResumeWebsite, normalizeScholarProfile, parseResumeDraft, resumeDoiUrl, resumePlainText, resumeStorageKey } from '../researchResume';

test('resume storage separates guest and multiple signed-in accounts', () => {
  assert.equal(new Set([resumeStorageKey(null), resumeStorageKey('guest'), resumeStorageKey('a:b'), resumeStorageKey('a%3Ab')]).size, 4);
});

test('references are DOI-based, normalized and opened only through canonical HTTPS', () => {
  assert.equal(normalizeResumeDoi('https://doi.org/10.1234/Example%28Paper%29'), '10.1234/example(paper)');
  assert.equal(normalizeResumeDoi(' DOI: 10.1234/My#Paper '), '10.1234/my#paper');
  assert.equal(resumeDoiUrl('10.1234/my#paper'), 'https://doi.org/10.1234/my%23paper');
  assert.equal(normalizeResumeDoi('https://doi.org.evil.invalid/10.1234/paper'), null);
  assert.equal(normalizeResumeDoi('https://hidden@doi.org/10.1234/paper'), null);
  assert.equal(normalizeResumeDoi('https://doi.org/10.1234/paper?secret=1'), null);
  assert.equal(normalizeResumeDoi('javascript:alert(1)'), null);
});

test('only intended public-facing link types survive validation', () => {
  assert.equal(normalizeScholarProfile('https://scholar.google.com/citations?hl=en&user=Xyz12&sortby=pubdate'), 'https://scholar.google.com/citations?user=Xyz12');
  assert.equal(normalizeScholarProfile('https://scholar.google.com/scholar?user=Xyz12'), null);
  assert.equal(normalizeScholarProfile('https://other.example/citations?user=Xyz12'), null);
  assert.equal(normalizeResumeWebsite('https://example.org/about'), 'https://example.org/about');
  assert.equal(normalizeResumeWebsite('https://pass@example.org/'), null);
  assert.equal(normalizeResumeWebsite('https://127.0.0.1/'), null);
  assert.equal(normalizeResumeWebsite('https://laptop.local/'), null);
});

test('stored draft ignores unknown fields, corrupt content and duplicate works', () => {
  assert.deepEqual(parseResumeDraft('{'), blankResume());
  const out = parseResumeDraft(JSON.stringify({ name: ' A Name ', email: 'secret@example.org', works: [
    { title: 'First', doi: '10.1234/first' },
    { title: 'Duplicate', doi: 'https://doi.org/10.1234/FIRST' },
    { title: 'Fake', doi: 'javascript:bad' },
  ], verified: true }));
  assert.deepEqual(out, { ...blankResume(), name: 'A Name', works: [{ title: 'First', doi: '10.1234/first' }] });
});

test('typed IDs remain self-entered; export contains only the intentionally entered résumé fields', () => {
  const data = { ...blankResume(), name: 'Alex Example', orcid: '0000-0002-1825-0097', website: 'javascript:bad',
    works: [{ title: 'Public paper', doi: '10.1234/test' }], uid: 'not-exported', readingHistory: ['not-exported'] };
  assert.equal(cleanResumeDraft(data).website, '');
  const content = resumePlainText(data);
  assert.match(content, /ORCID \(self-entered\)/);
  assert.match(content, /authorship not verified/);
  assert.match(content, /https:\/\/doi\.org\/10\.1234\/test/);
  assert.doesNotMatch(content, /not-exported|javascript:/);
});
