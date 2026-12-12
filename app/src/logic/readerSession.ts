import { LibraryEntry, NotRelevantReason, Paper, RecallItem, TriageAction } from '../types';
import { StoredStateV3 } from './appData';
import { scheduleNew } from './recall';
import { recordActivity } from './streak';
import { DeckCard } from './triage';

export interface TriageUndo {
  paperId: string;
  triage: StoredStateV3['triage'][string] | undefined;
  entry: LibraryEntry | undefined;
  position: number;
  createdRecall?: RecallItem;
}

export function applyTodayTriage(
  state: StoredStateV3, paper: Paper, action: TriageAction, day: string, reason?: NotRelevantReason,
): { next: StoredStateV3; undo: TriageUndo } {
  const position = state.library.findIndex((entry) => entry.paper.id === paper.id);
  const entry = state.library[position];
  const triage = { ...state.triage, [paper.id]: reason ? { action, day, reason } : { action, day } };
  let library = state.library;
  if (action === 'saved' || action === 'later' || action === 'survey') {
    const nextEntry: LibraryEntry = entry
      ? { ...entry, status: action }
      : { paper, status: action, addedOn: day };
    library = [nextEntry, ...library.filter((item) => item.paper.id !== paper.id)];
  }
  const createdRecall = (action === 'saved' || action === 'survey')
    && !state.recallQueue.some((item) => item.paperId === paper.id) ? scheduleNew(paper.id, day) : undefined;
  return {
    next: {
      ...state,
      triage,
      library,
      recallQueue: createdRecall ? [...state.recallQueue, createdRecall] : state.recallQueue,
      streak: recordActivity(state.streak, day).state,
    },
    undo: { paperId: paper.id, triage: state.triage[paper.id], entry, position, createdRecall },
  };
}

export function undoTodayTriage(state: StoredStateV3, snapshot: TriageUndo): StoredStateV3 {
  const triage = { ...state.triage };
  if (snapshot.triage) triage[snapshot.paperId] = snapshot.triage;
  else delete triage[snapshot.paperId];
  const library = state.library.filter((entry) => entry.paper.id !== snapshot.paperId);
  if (snapshot.entry) library.splice(Math.max(0, snapshot.position), 0, snapshot.entry);
  return {
    ...state, triage, library,
    // Remove only the exact item this operation created, not old progress
    // or an item that has since been independently replaced/graded.
    recallQueue: snapshot.createdRecall
      ? state.recallQueue.filter((item) => item !== snapshot.createdRecall)
      : state.recallQueue,
  };
}

export type PaperSource = 'saved' | 'today';

export function resolveReaderPaper(
  id: string,
  source: PaperSource | undefined,
  feedById: ReadonlyMap<string, Paper>,
  savedById: ReadonlyMap<string, Paper>,
  deckById: ReadonlyMap<string, Paper>,
): Paper | undefined {
  if (source === 'saved') return savedById.get(id) || feedById.get(id);
  if (source === 'today') return deckById.get(id) || feedById.get(id) || savedById.get(id);
  return feedById.get(id) || savedById.get(id);
}

export interface DailyDeckSnapshot {
  key: string;
  cards: DeckCard[];
}

export function dailyDeckKey(owner: string | null, day: string, followed: string[], goal: number): string {
  return JSON.stringify([owner, day, followed, goal]);
}

export function readDeckSnapshot(raw: unknown): DailyDeckSnapshot | null {
  if (!raw || typeof raw !== 'object') return null;
  const { key, cards } = raw as Partial<DailyDeckSnapshot>;
  if (typeof key !== 'string' || !Array.isArray(cards) || cards.length === 0 || cards.length > 15) return null;
  if (!cards.every((card) => card && typeof card.topic === 'string' && typeof card.serendipity === 'boolean'
    && card.paper && typeof card.paper.id === 'string' && typeof card.paper.originalTitle === 'string'
    && Array.isArray(card.paper.authors) && Array.isArray(card.paper.topics) && typeof card.paper.url === 'string')) return null;
  if (new Set(cards.map((card) => card.paper.id)).size !== cards.length) return null;
  return { key, cards };
}

export function preserveDailyDeck(
  previous: DailyDeckSnapshot | null, key: string, deck: DeckCard[], decidedPaper: string,
): DailyDeckSnapshot | null {
  if (previous?.key === key || !deck.some((card) => card.paper.id === decidedPaper)) return previous;
  return { key, cards: deck };
}
