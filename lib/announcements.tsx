import Storage from 'expo-sqlite/kv-store';
import { onlineManager } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useAuth } from './auth';
import { usePreferences } from './preferences';
import { localGeneration, writeLocal } from './localReset';
import { fetchAnnouncementPage, fetchAnnouncementReads, setAnnouncementRead } from './announcementsApi';
import { applyAnnouncementPage, emptyAnnouncementCache, parseAnnouncementCache, visibleAnnouncements, type Announcement, type AnnouncementCache } from './announcementsModel';

type Value = {
  items: Announcement[]; member: boolean; reads: Record<string, number>; newItems: boolean;
  refreshing: boolean; error: string; hasMore: boolean; refresh: () => Promise<void>;
  seen: () => void; mark: (item: Announcement, read: boolean) => Promise<void>;
};
const Context = createContext<Value | null>(null);
export function AnnouncementsProvider({ children }: { children: ReactNode }) {
  const { session, loading } = useAuth();
  const { preferences } = usePreferences();
  const language = preferences.language, owner = session?.user.id ?? null;
  const scope = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'unconfigured';
  const key = `pulse.announcements.v1.${scope}.${language}`;
  const [state, setState] = useState<{ key: string; owner: string | null; cache: AnnouncementCache; reads: Record<string, number>; error: string; refreshing: boolean; hasMore: boolean }>({
    key, owner, cache: emptyAnnouncementCache(), reads: {}, error: '', refreshing: false, hasMore: false
  });
  const [clock, setClock] = useState(() => Date.now());
  const [offset, setOffset] = useState(0);
  const actions = useRef<{ refresh: () => Promise<void>; seen: () => void }>({ refresh: async () => undefined, seen: () => undefined });
  useEffect(() => {
    if (loading) return;
    let live = true, pending: Promise<void> | null = null, cache = emptyAnnouncementCache();
    const generation = localGeneration(), abort = new AbortController();
    const emit = (values: Partial<typeof state>) => { if (live && generation === localGeneration()) setState(previous => ({ ...previous, key, owner, ...values })); };
    const persist = async () => { if (live) await writeLocal(key, JSON.stringify(cache), generation); };
    const refresh = (): Promise<void> => {
      if (pending) return pending;
      const operation = (async () => {
        emit({ refreshing: true, error: '' });
        try {
          let start = cache.cursor, until: number | null = null, hasMore = false;
          for (let pageIndex = 0; pageIndex < 20; pageIndex++) {
            let page;
            try { page = await fetchAnnouncementPage(language, cache.cursor, until, start, abort.signal); }
            catch (error) {
              // An old cache may belong to a database recreated with a lower sequence.
              // Do not retry arbitrary failures or wipe offline content automatically.
              throw error;
            }
            if (!live || generation !== localGeneration()) return;
            if (until !== null && page.until !== until || page.start !== start) throw new Error('Announcement pagination changed. Refresh to continue.');
            until = page.until;
            cache = applyAnnouncementPage(cache, page);
            setOffset(Date.parse(page.serverTime) - Date.now()); setClock(Date.now());
            hasMore = page.nextCursor !== null;
            emit({ cache, hasMore });
            if (!hasMore) break;
          }
          await persist();
          let reads: Record<string, number> = {};
          if (owner && cache.items.length) reads = await fetchAnnouncementReads(cache.items.map(item => item.id), abort.signal);
          emit({ reads, hasMore, error: '' });
        } catch (error) {
          if (!abort.signal.aborted) emit({ error: error instanceof Error ? error.message : 'Announcements could not be refreshed.' });
        } finally { emit({ refreshing: false }); }
      })();
      pending = operation;
      void operation.finally(() => { if (pending === operation) pending = null; });
      return operation;
    };
    actions.current = { refresh, seen: () => {
      cache = { ...cache, seenCursor: cache.cursor }; emit({ cache });
      void persist().catch(() => undefined);
    } };
    void Storage.getItem(key).then(value => {
      if (!live || generation !== localGeneration()) return;
      cache = parseAnnouncementCache(value); emit({ cache, reads: {} });
      void refresh();
    }).catch(() => { if (live) void refresh(); });
    const foreground = AppState.addEventListener('change', phase => { if (phase === 'active') void refresh(); });
    const online = onlineManager.subscribe(value => { if (value) void refresh(); });
    const timer = setInterval(() => { if (AppState.currentState === 'active') { setClock(Date.now()); void refresh(); } }, 60_000);
    return () => { live = false; abort.abort(); foreground.remove(); online(); clearInterval(timer); actions.current = { refresh: async () => undefined, seen: () => undefined }; };
  // state is deliberately emitted through functional updates, not an effect dependency.
  }, [key, language, loading, owner]);
  const refresh = useCallback(() => actions.current.refresh(), []);
  const seen = useCallback(() => actions.current.seen(), []);
  const mark = useCallback(async (item: Announcement, read: boolean) => {
    if (!owner) return;
    const generation = localGeneration();
    await setAnnouncementRead(item, read, owner);
    if (generation !== localGeneration()) return;
    setState(previous => previous.owner === owner ? { ...previous, reads: { ...previous.reads, [item.id]: read ? item.revision : 0 } } : previous);
  }, [owner]);
  const cache = state.key === key ? state.cache : emptyAnnouncementCache();
  const items = visibleAnnouncements(cache, clock + offset);
  const reads = state.owner === owner ? state.reads : {};
  const newItems = owner ? items.some(item => (reads[item.id] ?? 0) < item.revision) : items.some(item => item.sequence > cache.seenCursor);
  return <Context.Provider value={{ items, member: Boolean(owner), reads, newItems, refreshing: state.refreshing,
    error: state.error, hasMore: state.hasMore, refresh, seen, mark }}>{children}</Context.Provider>;
}
export function useAnnouncements() {
  const value = useContext(Context);
  if (!value) throw new Error('AnnouncementsProvider is required.');
  return value;
}
