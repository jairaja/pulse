export type Announcement = {
  id: string; sequence: number; revision: number; title: string; body: string;
  publishedAt: string; expiresAt: string | null; language: string; fallback: boolean;
};
export type AnnouncementCache = { cursor: number; seenCursor: number; items: Announcement[] };
export type AnnouncementChange = { action: 'remove'; sequence: number; id: string } |
  { action: 'upsert'; sequence: number; id: string; announcement: Announcement };
export type AnnouncementPage = { cursor: number; until: number; start: number; nextCursor: number | null; serverTime: string; items: AnnouncementChange[] };
export const emptyAnnouncementCache = (): AnnouncementCache => ({ cursor: 0, seenCursor: 0, items: [] });

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid announcement response.');
  return value as Record<string, unknown>;
}
function count(value: unknown, minimum = 0) {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isSafeInteger(number) || number < minimum) throw new Error('Invalid announcement sequence.');
  return number;
}
function text(value: unknown, maximum = 10000) {
  if (typeof value !== 'string' || !value || value.length > maximum) throw new Error('Invalid announcement text.');
  return value;
}
function time(value: unknown) {
  const result = text(value);
  if (!Number.isFinite(Date.parse(result))) throw new Error('Invalid announcement time.');
  return result;
}
function id(value: unknown) {
  const result = text(value, 36);
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(result)) throw new Error('Invalid announcement ID.');
  return result;
}
export function parseAnnouncementPage(value: unknown): AnnouncementPage {
  const row = object(value), until = count(row.until), cursor = count(row.cursor), start = count(row.start);
  const next = row.next_cursor === null ? null : count(row.next_cursor);
  if (cursor > until || start > cursor || next !== null && next !== cursor || !Array.isArray(row.items) || row.items.length > 100) throw new Error('Invalid announcement page.');
  let previous = start;
  const items: AnnouncementChange[] = row.items.map(value => {
    const change = object(value), sequence = count(change.sequence, 1), key = id(change.id);
    if (sequence <= previous || sequence > cursor) throw new Error('Announcements arrived out of order.');
    previous = sequence;
    if (change.action === 'remove') return { action: 'remove', sequence, id: key };
    if (change.action !== 'upsert') throw new Error('Invalid announcement action.');
    const announcement: Announcement = { id: key, sequence, revision: count(change.revision, 1),
      title: text(change.title, 160), body: text(change.body, 4000), publishedAt: time(change.published_at),
      expiresAt: change.expires_at === null ? null : time(change.expires_at), language: text(change.language, 20), fallback: change.fallback === true };
    return { action: 'upsert', sequence, id: key, announcement };
  });
  if (next !== null && (!items.length || cursor <= start)) throw new Error('Announcement pagination did not advance.');
  return { until, cursor, start, nextCursor: next, serverTime: time(row.server_time), items };
}
export function applyAnnouncementPage(cache: AnnouncementCache, page: AnnouncementPage): AnnouncementCache {
  // Replayed pages and tombstones are idempotent; newer state is never overwritten by an older reply.
  if (page.cursor < cache.cursor) return cache;
  const records = new Map(cache.items.map(item => [item.id, item]));
  for (const event of page.items) {
    if (event.sequence <= cache.cursor) continue;
    if (event.action === 'remove') records.delete(event.id);
    else records.set(event.id, event.announcement);
  }
  return { cursor: Math.max(cache.cursor, page.cursor), seenCursor: cache.seenCursor,
    items: [...records.values()].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || b.sequence - a.sequence) };
}
export function visibleAnnouncements(cache: AnnouncementCache, now: number) {
  return cache.items.filter(item => Date.parse(item.publishedAt) <= now && (!item.expiresAt || Date.parse(item.expiresAt) > now));
}
export function parseAnnouncementCache(value: string | null): AnnouncementCache {
  if (!value) return emptyAnnouncementCache();
  try {
    const row = object(JSON.parse(value));
    if (!Array.isArray(row.items) || row.items.length > 1000) return emptyAnnouncementCache();
    const cursor = count(row.cursor), seenCursor = Math.min(count(row.seenCursor), cursor);
    // Reuse the network parser rather than trusting device storage as typed data.
    const events = row.items;
    const page = parseAnnouncementPage({ until: cursor, cursor, start: 0, next_cursor: null, server_time: new Date().toISOString(),
      items: [] });
    const items: Announcement[] = [];
    for (const value of events) {
      const item = object(value);
      const one = parseAnnouncementPage({ until: cursor, cursor, start: 0, next_cursor: null, server_time: page.serverTime,
        items: [{ action: 'upsert', sequence: item.sequence, id: item.id, revision: item.revision, title: item.title,
          body: item.body, published_at: item.publishedAt, expires_at: item.expiresAt, language: item.language, fallback: item.fallback }] });
      const change = one.items[0]; if (change.action === 'upsert') items.push(change.announcement);
    }
    return { cursor, seenCursor, items };
  } catch { return emptyAnnouncementCache(); }
}
