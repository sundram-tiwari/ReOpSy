import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  LibraryEntry,
  LibraryStatus,
  MatrixRow,
  NotRelevantReason,
  Paper,
  RecallGrade,
  TriageAction,
} from '../types';
import { recordActivity } from '../logic/streak';
import { dayKey } from '../logic/date';
import { StoredStateV3, ThemePrefValue, defaultState, mergeStates, migrate, pruneTriage, withPaperLike, withReadingPreference } from '../logic/appData';
import { buildDailyDeck, DeckCard } from '../logic/triage';
import { applyTodayTriage, dailyDeckKey, DailyDeckSnapshot, PaperSource, preserveDailyDeck, readDeckSnapshot, resolveReaderPaper, TriageUndo, undoTodayTriage } from '../logic/readerSession';
import { gradeItem, scheduleNew } from '../logic/recall';
import { prepareFeed } from '../logic/feed';
import { topicTerms } from '../config';
import { usePrivateTopics, type PrivateTopicControls } from '../hooks/usePrivateTopics';
import { activePrivateTopicIds, withPrivateTopicFeed } from '../logic/privateTopics';
import { privateTopicStarterCatalog } from '../data/privateTopicStarters';
import { useAuth } from '../hooks/useAuth';
import { db, isFirebaseConfigured } from '../services/firebase';
import { fetchLiveFeed, LiveFeedData } from '../services/feedService';
import { ThemePrefContext } from '../ui/theme';
import dailyFeedJson from '../data/dailyFeed.json';
import v2SamplesJson from '../data/v2Samples.json';

export const STORAGE_KEY = 'reopsy_v3_state';
const LEGACY_KEY = 'reopsy_v2_state';

// Local session cache only; no extra reading events or deck data sync to the account.
const LOCAL_DECK_KEY = 'reopsy_daily_deck_v1';

export interface AppStateContext extends PrivateTopicControls {
  isLoaded: boolean;
  today: string;
  state: StoredStateV3;
  feed: Record<string, Paper[]>;
  liveFeed: LiveFeedData | null;
  deck: DeckCard[];
  followedTopicsForReading: string[];
  findPaper: (id: string, source?: PaperSource) => Paper | undefined;
  libraryEntry: (id: string) => LibraryEntry | undefined;

  setPaperLiked: (id: string, liked: boolean) => void;
  triagePaper: (paper: Paper, action: TriageAction, reason?: NotRelevantReason) => void;
  undoLastTriage: () => void;
  setLibraryStatus: (paper: Paper, status: LibraryStatus | null) => void;
  updateEntry: (paperId: string, patch: { note?: string; matrix?: MatrixRow }) => void;
  gradeRecall: (paperId: string, grade: RecallGrade) => void;
  finishRecallSession: () => void;

  toggleTopic: (slug: string) => void;
  setDailyGoal: (goal: number) => void;
  completeOnboarding: () => void;
  setThemePref: (pref: ThemePrefValue) => void;
  setSurveyTitle: (title: string) => void;
  blockUser: (uid: string) => void;
  unblockUser: (uid: string) => void;
  markInboxSeen: () => void;
  noteExport: () => void;
  notePost: () => void;
  setZotero: (z: StoredStateV3['zotero']) => void;
  resetLocalData: () => Promise<void>;
}

const AppContext = createContext<AppStateContext | null>(null);

const staticFeed = ((dailyFeedJson as { topics?: Record<string, Paper[]> }).topics || {}) as Record<string, Paper[]>;
const savedCatalog = ((v2SamplesJson as { topics?: Record<string, Paper[]> }).topics || {}) as Record<string, Paper[]>;
const curatedFeed = { ...savedCatalog, discovery: [...(savedCatalog.discovery || []), ...privateTopicStarterCatalog] };

/** Firestore rejects `undefined` values; JSON round-trip strips them. */
function toFirestore(state: StoredStateV3, today: string): StoredStateV3 {
  return JSON.parse(JSON.stringify({ ...state, triage: pruneTriage(state.triage, today) }));
}

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, loading } = useAuth();
  const privateTopics = usePrivateTopics(user?.uid ?? (loading ? undefined : null));
  const [isLoaded, setIsLoaded] = useState(false);
  const [state, setState] = useState<StoredStateV3>(defaultState);
  const [today, setToday] = useState(dayKey());
  const [liveFeed, setLiveFeed] = useState<LiveFeedData | null>(null);
  const [frozenDeck, setFrozenDeck] = useState<DailyDeckSnapshot | null>(null);
  const undoRef = useRef<TriageUndo | null>(null);
  const hydratedUid = useRef<string | null>(null);
  const hydrating = useRef(false);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The day rolls over while the app stays open in the background.
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (s) => {
      if (s === 'active') setToday(dayKey());
    });
    return () => sub.remove();
  }, []);

  // 1. Local load (with migration from the v2 key).
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const raw = (await AsyncStorage.getItem(STORAGE_KEY)) ?? (await AsyncStorage.getItem(LEGACY_KEY));
        if (alive && raw) setState(migrate(JSON.parse(raw), dayKey()));
        const storedDeck = await AsyncStorage.getItem(LOCAL_DECK_KEY);
        if (alive && storedDeck) setFrozenDeck(readDeckSnapshot(JSON.parse(storedDeck)));
      } catch {
        // Corrupt storage: start fresh rather than crash.
      } finally {
        if (alive) setIsLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  // 2. Validated public refresh, independent of private account storage.
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let lastAttempt = 0;
    const refresh = () => {
      setToday(dayKey());
      if (!alive || inFlight || Date.now() - lastAttempt < 60_000) return;
      inFlight = true;
      lastAttempt = Date.now();
      fetchLiveFeed()
        .then((live) => {
          if (!alive || !live) return;
          setLiveFeed((current) =>
            current?.generatedAt && (!live.generatedAt || live.generatedAt < current.generatedAt) ? current : live,
          );
        })
        .catch(() => {})
        .finally(() => { inFlight = false; });
    };
    refresh();
    const sub = RNAppState.addEventListener('change', (s) => { if (s === 'active') refresh(); });
    const polling = setInterval(() => { if (RNAppState.currentState === 'active') refresh(); }, 15 * 60_000);
    return () => {
      alive = false;
      clearInterval(polling);
      sub.remove();
    };
  }, []);

  // 3. Cloud hydration on sign-in; local data is cleared on sign-out.
  useEffect(() => {
    if (!isLoaded) return;
    if (!user) {
      if (hydratedUid.current) {
        hydratedUid.current = null;
        setState(defaultState());
        setFrozenDeck(null);
        undoRef.current = null;
        AsyncStorage.multiRemove([STORAGE_KEY, LEGACY_KEY, LOCAL_DECK_KEY]).catch(() => {});
      }
      return;
    }
    if (hydratedUid.current === user.uid || !isFirebaseConfigured() || !db) return;
    hydratedUid.current = user.uid;
    hydrating.current = true;
    const ref = doc(db, 'users', user.uid);
    getDoc(ref)
      .then((snap) => {
        setState((local) => {
          const merged = snap.exists() ? mergeStates(local, migrate(snap.data(), dayKey())) : local;
          setDoc(ref, toFirestore(merged, dayKey())).catch(() => {});
          return merged;
        });
      })
      .catch(() => {})
      .finally(() => {
        hydrating.current = false;
      });
  }, [user, isLoaded]);

  // 4. Persist locally on every change; sync to the cloud, debounced.
  useEffect(() => {
    if (!isLoaded) return;
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state)).catch(() => {});
    if (!user || !db || hydrating.current) return;
    if (syncTimer.current) clearTimeout(syncTimer.current);
    const uid = user.uid;
    syncTimer.current = setTimeout(() => {
      if (db) setDoc(doc(db, 'users', uid), toFirestore(state, dayKey())).catch(() => {});
    }, 1500);
  }, [state, isLoaded, user]);

  useEffect(() => {
    if (isLoaded && frozenDeck) AsyncStorage.setItem(LOCAL_DECK_KEY, JSON.stringify(frozenDeck)).catch(() => {});
  }, [frozenDeck, isLoaded]);

  const presetFeed = useMemo(
    () => prepareFeed(liveFeed?.topics || staticFeed, curatedFeed, topicTerms(), new Date().getFullYear(), { preferBase: !!liveFeed }),
    [liveFeed],
  );
  const feed = useMemo(
    () => withPrivateTopicFeed(presetFeed, privateTopics.privateTopics, new Date().getFullYear()),
    [presetFeed, privateTopics.privateTopics],
  );
  const followedTopicsForReading = useMemo(
    () => [...state.followedTopics, ...activePrivateTopicIds(privateTopics.privateTopics)],
    [state.followedTopics, privateTopics.privateTopics],
  );

  const paperIndex = useMemo(() => {
    const m = new Map<string, Paper>();
    for (const list of Object.values(feed)) for (const p of list) m.set(p.id, p);
    return m;
  }, [feed]);
  const savedIndex = useMemo(() => new Map(state.library.map((entry) => [entry.paper.id, entry.paper])), [state.library]);
    const choiceKey = dailyDeckKey(user?.uid ?? null, today, followedTopicsForReading, state.dailyGoal);
  const deckKey = privateTopics.discoveryEnabled ? choiceKey : choiceKey + ':no-discovery';

  const candidateDeck = useMemo(
    () =>
      buildDailyDeck({
        papersByTopic: feed,
        followed: followedTopicsForReading,
        serendipity: privateTopics.discoveryEnabled,
        triage: state.triage,
        goal: state.dailyGoal,
        day: today,
      }),
    [feed, followedTopicsForReading, privateTopics.discoveryEnabled, state.dailyGoal, today, state.triage],
  );
  // Before any action, a genuine feed refresh may replace a bundled deck.
  // After the first action, keep this visible deck for the day so a refreshed
  // source cannot silently replace a completed card or reset progress.
  const deck = frozenDeck?.key === deckKey ? frozenDeck.cards : candidateDeck;
  const deckIndex = useMemo(() => new Map(deck.map((card) => [card.paper.id, card.paper])), [deck]);

  const update = useCallback((fn: (s: StoredStateV3) => StoredStateV3) => setState((s) => fn(s)), []);

  const setPaperLiked = useCallback((id: string, liked: boolean) => {
    const now = Date.now();
    update((s) => withPaperLike(s, id, liked, now));
  }, [update]);

  const triagePaper = useCallback(
    (paper: Paper, action: TriageAction, reason?: NotRelevantReason) => {
      setFrozenDeck((previous) => preserveDailyDeck(previous, deckKey, deck, paper.id));
      update((s) => {
        const { next, undo } = applyTodayTriage(s, paper, action, today, reason);
        undoRef.current = undo;
        return next;
      });
    },
    [deck, deckKey, today, update],
  );

  const undoLastTriage = useCallback(() => {
    const snapshot = undoRef.current;
    if (!snapshot) return;
    undoRef.current = null;
    update((s) => undoTodayTriage(s, snapshot));
  }, [update]);

  const setLibraryStatus = useCallback(
    (paper: Paper, status: LibraryStatus | null) => {
      update((s) => {
        const others = s.library.filter((e) => e.paper.id !== paper.id);
        if (!status) return { ...s, library: others, recallQueue: s.recallQueue.filter((q) => q.paperId !== paper.id) };
        const existing = s.library.find((e) => e.paper.id === paper.id);
        const entry: LibraryEntry = existing ? { ...existing, status } : { paper, status, addedOn: today };
        const recallQueue =
          status !== 'later' && !s.recallQueue.some((q) => q.paperId === paper.id)
            ? [...s.recallQueue, scheduleNew(paper.id, today)]
            : s.recallQueue;
        return { ...s, library: [entry, ...others], recallQueue };
      });
    },
    [today, update],
  );

  const updateEntry = useCallback(
    (paperId: string, patch: { note?: string; matrix?: MatrixRow }) => {
      update((s) => ({
        ...s,
        library: s.library.map((e) => (e.paper.id === paperId ? { ...e, ...patch } : e)),
      }));
    },
    [update],
  );

  const gradeRecall = useCallback(
    (paperId: string, grade: RecallGrade) => {
      update((s) => ({
        ...s,
        recallQueue: s.recallQueue.map((q) => (q.paperId === paperId ? gradeItem(q, grade, today) : q)),
      }));
    },
    [today, update],
  );

  const finishRecallSession = useCallback(() => {
    update((s) => ({
      ...s,
      recallSessions: s.recallSessions + 1,
      recallDays: s.recallDays.includes(today) ? s.recallDays : [...s.recallDays, today],
      streak: recordActivity(s.streak, today).state,
    }));
  }, [today, update]);

  const value = useMemo<AppStateContext>(
    () => ({
      ...privateTopics,
      isLoaded,
      today,
      state,
      feed,
      liveFeed,
      deck,
      followedTopicsForReading,
      findPaper: (id, source) => resolveReaderPaper(id, source, paperIndex, savedIndex, deckIndex),
      libraryEntry: (id) => state.library.find((e) => e.paper.id === id),
      setPaperLiked,
      triagePaper,
      undoLastTriage,
      setLibraryStatus,
      updateEntry,
      gradeRecall,
      finishRecallSession,
      toggleTopic: (slug) => {
        const now = Date.now();
        update((s) => withReadingPreference(
          s,
          'followedTopics',
          s.followedTopics.includes(slug) ? s.followedTopics.filter((t) => t !== slug) : [...s.followedTopics, slug],
          now,
        ));
      },
      setDailyGoal: (goal) => {
        if (![5, 10, 15].includes(goal)) return;
        const now = Date.now();
        update((s) => withReadingPreference(s, 'dailyGoal', goal, now));
      },
      completeOnboarding: () => update((s) => ({ ...s, onboardingComplete: true })),
      setThemePref: (themePref) => {
        const now = Date.now();
        update((s) => withReadingPreference(s, 'themePref', themePref, now));
      },
      setSurveyTitle: (surveyTitle) => {
        const now = Date.now();
        update((s) => withReadingPreference(s, 'surveyTitle', surveyTitle, now));
      },
      blockUser: (uid) => update((s) => ({ ...s, blockedUids: [...new Set([...s.blockedUids, uid])] })),
      unblockUser: (uid) => update((s) => ({ ...s, blockedUids: s.blockedUids.filter((u) => u !== uid) })),
      markInboxSeen: () => update((s) => ({ ...s, lastInboxSeenAt: Date.now() })),
      noteExport: () => update((s) => ({ ...s, exportsCount: s.exportsCount + 1 })),
      notePost: () => update((s) => ({ ...s, postsCount: s.postsCount + 1 })),
      setZotero: (zotero) => update((s) => ({ ...s, zotero })),
      resetLocalData: async () => {
        await Promise.all([AsyncStorage.multiRemove([STORAGE_KEY, LEGACY_KEY, LOCAL_DECK_KEY]).catch(() => {}), privateTopics.clearPrivateTopics().catch(() => {})]);
        setState(defaultState());
        setFrozenDeck(null);
        undoRef.current = null;
      },
    }),
    [privateTopics, isLoaded, today, state, feed, liveFeed, deck, followedTopicsForReading, paperIndex, savedIndex, deckIndex, setPaperLiked, triagePaper, undoLastTriage, setLibraryStatus, updateEntry, gradeRecall, finishRecallSession, update],
  );

  if (!isLoaded) return null;

  return (
    <AppContext.Provider value={value}>
      <ThemePrefContext.Provider value={state.themePref}>{children}</ThemePrefContext.Provider>
    </AppContext.Provider>
  );
};

export const useAppState = (): AppStateContext => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
};
