import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import ts from 'typescript';
const exports = {};
runInNewContext(ts.transpileModule(readFileSync(new URL('../lib/announcementsModel.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ESNext }
}).outputText, { exports });
const m = exports;
const id = n => `26120630-0000-4000-8000-${String(n).padStart(12, '0')}`;
const event = (n, sequence, remove = false) => remove ? { action: 'remove', id: id(n), sequence } : {
  action: 'upsert', id: id(n), sequence, revision: sequence, title: `Title ${sequence}`, body: 'Public copy',
  published_at: '2026-12-06T00:00:00Z', expires_at: null, language: 'en', fallback: false
};
const page = (items, cursor, until = cursor, start = 0, next = null) => m.parseAnnouncementPage({
  items, cursor, until, start, next_cursor: next, server_time: '2026-12-06T12:00:00Z'
});
test('announcement parser rejects malformed cursors, identities, text and non-advancing pages', () => {
  for (const args of [[[], -1], [[event(1, 2), event(2, 1)], 2], [[event(1, 3)], 2],
    [[{ ...event(1, 1), id: 'not-uuid' }], 1], [[{ ...event(1, 1), title: '' }], 1],
    [[], 0, 1, 0, 0]]) assert.throws(() => page(...args));
  assert.equal(m.parseAnnouncementCache('{broken').cursor, 0);
});
test('announcement replay, withdrawal and stale responses cannot resurrect removed copy', () => {
  let cache = m.applyAnnouncementPage(m.emptyAnnouncementCache(), page([event(1, 1)], 1));
  cache = m.applyAnnouncementPage(cache, page([event(1, 2, true)], 2, 2, 1));
  cache = m.applyAnnouncementPage(cache, page([event(1, 1)], 1));
  assert.equal(cache.items.length, 0);
  assert.equal(m.parseAnnouncementCache(JSON.stringify(cache)).cursor, 2);
});
test('100,001 immutable changes converge across duplicate pages and updates committed during pagination', () => {
  const latest = new Map(); let seq = 0;
  for (let n = 0; n < 100001; n++) { seq++; latest.set(n % 1000, event(n % 1000, seq, n % 11 === 0)); }
  const pinned = seq, snapshot = [...latest.values()].sort((a, b) => a.sequence - b.sequence);
  let cache = m.emptyAnnouncementCache();
  for (let offset = 0; offset < snapshot.length; offset += 50) {
    const chunk = snapshot.slice(offset, offset + 50), more = offset + 50 < snapshot.length;
    const p = page(chunk, more ? chunk.at(-1).sequence : pinned, pinned, 0, more ? chunk.at(-1).sequence : null);
    cache = m.applyAnnouncementPage(cache, p);
    cache = m.applyAnnouncementPage(cache, p);
    if (offset === 0) for (let n = 0; n < 100; n++) { seq++; latest.set(n, event(n, seq, n % 3 === 0)); }
  }
  const newer = [...latest.values()].filter(e => e.sequence > pinned).sort((a, b) => a.sequence - b.sequence);
  for (let offset = 0; offset < newer.length; offset += 50) {
    const chunk = newer.slice(offset, offset + 50), more = offset + 50 < newer.length;
    cache = m.applyAnnouncementPage(cache, page(chunk, more ? chunk.at(-1).sequence : seq, seq, pinned, more ? chunk.at(-1).sequence : null));
  }
  assert.equal(cache.cursor, seq);
  const expected = [...latest.values()].filter(e => e.action === 'upsert').map(e => `${e.id}:${e.sequence}`).sort();
  assert.deepEqual(Array.from(cache.items, e => `${e.id}:${e.sequence}`).sort(), expected);
});
test('future and expired announcements never appear as live, including offline cached copy', () => {
  const cache = m.applyAnnouncementPage(m.emptyAnnouncementCache(), page([
    { ...event(1, 1), expires_at: '2026-12-06T12:00:00Z' },
    { ...event(2, 2), published_at: '2026-12-07T00:00:00Z' }, event(3, 3)
  ], 3));
  assert.equal(m.visibleAnnouncements(cache, Date.parse('2026-12-06T12:00:00Z')).length, 1);
});
