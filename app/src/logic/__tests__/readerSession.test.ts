import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState } from '../appData';
import { applyTodayTriage, dailyDeckKey, preserveDailyDeck, readDeckSnapshot, resolveReaderPaper, undoTodayTriage } from '../readerSession';
import { buildDailyDeck, deckProgress } from '../triage';
import { Paper } from '../../types';

const day = '2026-12-11';
const p = (id: string, revision = 'v1'): Paper => ({
  id, originalTitle: `${id} ${revision}`, catchyTitle: `${id} ${revision}`, authors: [],
  source: 'arxiv', year: 2026, venue: null, pdfUrl: null, url: `https://arxiv.org/abs/2608.10295${revision}`, summary: '', topics: [], likes: 0,
});

test('undo Save and Survey from Read later removes only the newly created Recall question and restores notes', () => {
  for (const action of ['saved', 'survey'] as const) {
    const paper = p('a');
    const unrelated = { paperId: 'b', dueOn: '2026-12-19', box: 2 };
    const before = {
      ...defaultState(),
      library: [{ paper, status: 'later' as const, addedOn: day, note: 'Keep this note' }],
      recallQueue: [unrelated],
    };
    const { next, undo } = applyTodayTriage(before, paper, action, day);
    assert.equal(next.library[0].status, action);
    assert.deepEqual(next.recallQueue[1], { paperId: 'a', dueOn: '2026-12-12', box: 0 });
    const restored = undoTodayTriage(next, undo);
    assert.deepEqual(restored.library, before.library);
    assert.deepEqual(restored.triage, before.triage);
    assert.deepEqual(restored.recallQueue, before.recallQueue);
  }
});

test('undo never removes a previous recall, even if the paper is no longer in the library', () => {
  const paper = p('a');
  const previous = { paperId: 'a', dueOn: '2026-12-19', box: 2 };
  for (const library of [[], [{ paper, status: 'saved' as const, addedOn: day }]]) {
    const before = { ...defaultState(), recallQueue: [previous], library };
    const { next, undo } = applyTodayTriage(before, paper, 'saved', day);
    assert.strictEqual(undoTodayTriage(next, undo).recallQueue[0], previous);
  }
});

test('undo of a new Save never removes a question that an independent review already replaced', () => {
  const paper = p('a');
  const { next, undo } = applyTodayTriage(defaultState(), paper, 'saved', day);
  assert.equal(undoTodayTriage(next, undo).recallQueue.length, 0);
  const updated = { ...next.recallQueue[0], dueOn: '2026-12-19', box: 2 };
  assert.strictEqual(undoTodayTriage({ ...next, recallQueue: [updated] }, undo).recallQueue[0], updated);
});

test('saved revisions drive Library and Recall; Today details use the displayed card', () => {
  const v1 = p('a'), v2 = p('a', 'v2'), v3 = p('a', 'v3');
  const saved = new Map([['a', v1]]);
  const feed = new Map([['a', v3]]);
  const deck = new Map([['a', v2]]);
  assert.strictEqual(resolveReaderPaper('a', 'saved', feed, saved, deck), v1);
  assert.strictEqual(resolveReaderPaper('a', 'today', feed, saved, deck), v2);
  assert.strictEqual(resolveReaderPaper('a', undefined, feed, saved, deck), v3);
  assert.strictEqual(resolveReaderPaper('a', 'saved', feed, new Map(), deck), v3);
});

test('an in-progress deck survives a source refresh and local reload; day, account and settings changes do not reuse it', () => {
  const key = dailyDeckKey(null, day, ['ml'], 5);
  const deckInput = { day, goal: 5, followed: ['ml'], triage: {} };
  const deck = buildDailyDeck({ ...deckInput, papersByTopic: { ml: [p('a'), p('b'), p('c')] } });
  const refreshed = buildDailyDeck({ ...deckInput, papersByTopic: { ml: [p('d'), p('b'), p('c')] } });
  assert.equal(preserveDailyDeck(null, key, refreshed, 'a'), null);
  const frozen = preserveDailyDeck(null, key, deck, 'a');
  assert.ok(frozen);
  const reloaded = readDeckSnapshot(JSON.parse(JSON.stringify(frozen)));
  assert.deepEqual(reloaded, frozen);
  assert.strictEqual(preserveDailyDeck(reloaded, key, refreshed, 'b'), reloaded);
  const { next } = applyTodayTriage(defaultState(), p('a'), 'seen', day);
  assert.equal(deckProgress(reloaded!.cards, next.triage, day).done, 1);
  assert.equal(deckProgress(refreshed, next.triage, day).done, 0);
  for (const changed of [
    dailyDeckKey('account', day, ['ml'], 5),
    dailyDeckKey(null, '2026-12-12', ['ml'], 5),
    dailyDeckKey(null, day, ['ml', 'hci'], 5),
    dailyDeckKey(null, day, ['ml'], 10),
  ]) assert.notEqual(reloaded!.key, changed);
  assert.equal(readDeckSnapshot({ key, cards: [deck[0], deck[0]] }), null);
});

test('Discovery does not relabel a matching paper just because it is also in another topic', () => {
  const deck = buildDailyDeck({
    day, goal: 5, triage: {}, followed: ['own-topic'],
    papersByTopic: { 'own-topic': ['a', 'b', 'c', 'd', 'e'].map((id) => p(id)), adjacent: [p('e')] },
  });
  assert.equal(deck.length, 5);
  assert.equal(deck[4].paper.id, 'e');
  assert.equal(deck[4].serendipity, false);
});
