import test from 'node:test';
import assert from 'node:assert/strict';
import { providerSurveyTex, scopedLibraryExport, zoteroBatchResults } from '../exportScope';
import { LibraryEntry, Paper } from '../../types';

const make = (id: string, status: LibraryEntry['status']): LibraryEntry => ({
  status, addedOn: '2026-12-12', note: 'Sensitive note',
  matrix: { task: 'Sensitive task', method: '', data: '', metric: '', result: '', limitation: '' },
  paper: { id, originalTitle: id, authors: ['Source author'], url: 'https://doi.org/10.0000/example' } as Paper,
});
test('survey export never crosses into Saved or Read later', () => {
  const a = make('A', 'saved'), b = make('B', 'survey'), c = make('C', 'later'), d = make('D', 'survey');
  assert.deepEqual(scopedLibraryExport([a, b, c, d], 'survey'), [b, d]);
  assert.deepEqual(scopedLibraryExport([a, b, c, d], 'survey', new Set(['A', 'D'])), [d]);
});
test('provider handoff excludes the owner name, notes, edited or suggested matrix and private title by default', () => {
  const d = make('Source record', 'survey');
  d.paper.matrixRow = { ...d.matrix!, task: 'Suggested matrix' };
  const options = { title: 'Private survey title', author: 'Private author name' };
  const clean = providerSurveyTex([d], { ...options, includePrivate: false });
  assert.match(clean, /Source record/);
  assert.doesNotMatch(clean, /Private survey title|Private author name|Sensitive|Suggested matrix/);
  const full = providerSurveyTex([d], { ...options, includePrivate: true });
  assert.match(full, /Private survey title/);
  assert.match(full, /Sensitive note/);
});
test('only confirmed rejects can be retried, missing indexes stay unknown', () => {
  assert.deepEqual(zoteroBatchResults(4, { successful: { 0: 'A' }, failed: { 1: {} }, unchanged: { 2: 'C' } }),
    ['saved', 'rejected', 'unchanged', 'unknown']);
  assert.deepEqual(zoteroBatchResults(2, { success: { 0: 'A' }, failed: { 0: {} } }), ['unknown', 'unknown']);
});
