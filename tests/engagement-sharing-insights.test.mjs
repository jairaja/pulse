import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
function load(path, imports = {}) {
  const exports = {};
  const js = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  runInNewContext(js, { exports, require: name => imports[name], URL, encodeURIComponent, process: { env: { EXPO_PUBLIC_SHARE_ORIGIN: 'https://links.example.test' } } });
  return exports;
}
test('engagement active time excludes background, idle and invalid intervals and clamps each sample', () => {
  const m = load('../lib/engagementModel.ts');
  assert.equal(m.foregroundInterval(15000, true, 500), 15000);
  assert.equal(m.foregroundInterval(15000, false, 500), 0);
  assert.equal(m.foregroundInterval(15000, true, 60001), 0);
  assert.equal(m.foregroundInterval(Infinity, true, 500), 0);
  assert.equal(m.foregroundInterval(-10, true, 500), 0);
  assert.equal(m.foregroundInterval(999999, true, 500), 60000);
  assert.equal(m.routeScreen('/account?email=private'), 'other', 'unknown routes never preserve raw paths or query strings');
  assert.equal(m.routeScreen('/past-results'), 'results');
});
test('no global tracker receives events until a consenting sink is registered', () => {
  const m = load('../lib/engagementModel.ts'), values = [];
  m.trackEngagement('share_opened');
  m.registerEngagementSink((...args) => values.push(args));
  m.trackEngagement('share_opened', 'whatsapp');
  m.registerEngagementSink(null);
  m.trackEngagement('screen_view');
  assert.deepEqual(values, [['share_opened', 'whatsapp']]);
});
test('social intents encode only the public text/link, with no invented direct Instagram/Facebook posting', async () => {
  const opened = [], copied = [], sheets = [], tracked = [];
  const sharing = load('../lib/sharing.ts', { 'react-native': { Linking: { openURL: async url => opened.push(url) }, Share: { dismissedAction: 'dismissed', share: async data => { sheets.push(data); return { action: 'dismissed' }; } } },
    'expo-clipboard': { setStringAsync: async text => copied.push(text) }, './engagementModel': { trackEngagement: (...args) => tracked.push(args) } });
  const id = '45000000-0000-4000-8000-000000000001';
  await sharing.shareQuestionTo('whatsapp', 'submission', id, 'A & B?');
  const whatsapp = new URL(opened[0]);
  assert.equal(whatsapp.hostname, 'wa.me');
  assert.match(whatsapp.searchParams.get('text'), /A & B\?/);
  assert.match(whatsapp.searchParams.get('text'), /https:\/\/links.example.test\/q\/submission\//);
  assert.equal(sharing.socialIntent('instagram', 'https://public', 'text'), null);
  await sharing.shareQuestionTo('instagram', 'question', id, 'Public question?');
  assert.equal(opened.length, 1, 'Instagram uses real system sheet, not an invented deep link');
  assert.equal(copied.length, 1);
  assert.equal(sheets.length, 1);
  assert.deepEqual(tracked.at(-1), ['share_cancelled', 'instagram']);
});
test('chart buckets preserve actual counts and empty denominators never create fake percentages', () => {
  const m = load('../lib/insights.ts');
  const days = Array.from({ length: 30 }, (_, i) => ({ day: String(i + 1), answers: i % 2, upvotes: 1, questions: 0 }));
  const rows = m.activityBuckets(days);
  assert.equal(rows.length, 5);
  assert.equal(rows.reduce((sum, r) => sum + r.answers, 0), 15);
  assert.equal(rows.reduce((sum, r) => sum + r.upvotes, 0), 30);
  assert.equal(m.ratio(0, 0), 0);
  assert.equal(m.ratio(2, 4), 50);
  assert.equal(m.ratio(50, 1), 100);
});
