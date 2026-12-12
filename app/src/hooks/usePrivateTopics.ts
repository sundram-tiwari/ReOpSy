import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createPrivateTopicStore,
  emptyPrivateTopicPreferences,
  followPrivateTopic,
  privateTopicStorageKey,
  removePrivateTopicPreference,
  togglePrivateTopicPreference,
} from '../logic/privateTopics';
import type { PrivateTopicPreferences } from '../logic/privateTopics';

const store = createPrivateTopicStore(AsyncStorage);
const EMPTY = emptyPrivateTopicPreferences();

export interface PrivateTopicControls extends PrivateTopicPreferences {
  privateTopicsReady: boolean;
  addPrivateTopic: (label: string) => Promise<void>;
  togglePrivateTopic: (id: string) => Promise<void>;
  removePrivateTopic: (id: string) => Promise<void>;
  setDiscoveryEnabled: (enabled: boolean) => Promise<void>;
  clearPrivateTopics: () => Promise<void>;
}

/** Guest and each signed-in account have independent, device-only topic settings. */
export function usePrivateTopics(uid: string | null | undefined): PrivateTopicControls {
  const key = privateTopicStorageKey(uid);
  const mountedKey = useRef<string | null>(null);
  const [snapshot, setSnapshot] = useState<{ key: string; value: PrivateTopicPreferences } | null>(null);

  useEffect(() => {
    if (!key) return;
    let alive = true;
    mountedKey.current = key;
    setSnapshot(null);
    store.load(key)
      .then((value) => { if (alive) setSnapshot({ key, value }); })
      .catch(() => { if (alive) setSnapshot({ key, value: EMPTY }); });
    return () => {
      alive = false;
      if (mountedKey.current === key) mountedKey.current = null;
    };
  }, [key]);

  const edit = useCallback(async (update: (previous: PrivateTopicPreferences) => PrivateTopicPreferences) => {
    if (!key) throw new Error('Topic settings are still loading.');
    const value = await store.edit(key, update);
    if (mountedKey.current === key) setSnapshot({ key, value });
  }, [key]);

  const addPrivateTopic = useCallback((label: string) => edit((p) => followPrivateTopic(p, label)), [edit]);
  const togglePrivateTopic = useCallback((id: string) => edit((p) => togglePrivateTopicPreference(p, id)), [edit]);
  const removePrivateTopic = useCallback((id: string) => edit((p) => removePrivateTopicPreference(p, id)), [edit]);
  const setDiscoveryEnabled = useCallback((enabled: boolean) => edit((p) =>
    p.discoveryEnabled === enabled ? p : { ...p, discoveryEnabled: enabled }), [edit]);
  const clearPrivateTopics = useCallback(async () => {
    if (!key) return;
    const value = await store.clear(key);
    if (mountedKey.current === key) setSnapshot({ key, value });
  }, [key]);

  const current = key !== null && snapshot?.key === key ? snapshot.value : null;
  return useMemo(() => ({
    ...(current ?? EMPTY),
    privateTopicsReady: current !== null,
    addPrivateTopic,
    togglePrivateTopic,
    removePrivateTopic,
    setDiscoveryEnabled,
    clearPrivateTopics,
  }), [current, addPrivateTopic, togglePrivateTopic, removePrivateTopic, setDiscoveryEnabled, clearPrivateTopics]);
}
