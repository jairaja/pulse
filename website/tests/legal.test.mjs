import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.mjs';
import { legalResponse } from '../worker/legal.mjs';

const request = (path, method = 'GET') => new Request(`https://pulse.example${path}`, { method });
const reviewed = { LEGAL_OPERATOR_NAME: 'Example Operator', LEGAL_CONTACT_EMAIL: 'support@example.com', LEGAL_EFFECTIVE_DATE: '2026-12-06', LEGAL_APPROVED_VERSION: '2026-12-06' };

test('policies cannot silently publish before operator/contact/version approval', async () => {
  for (const path of ['/privacy', '/terms', '/delete-account', '/support']) {
    const response = legalResponse(request(path), {});
    assert.equal(response.status, 503);
    const html = await response.text();
    assert.match(html, /awaiting operator review/);
    assert.doesNotMatch(html, /mailto:/);
    assert.equal(response.headers.get('X-Robots-Tag'), 'noindex');
  }
});
test('approved deletion page offers a no-app request path without inventing an inbox', async () => {
  const response = legalResponse(request('/delete-account'), reviewed);
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /Request account deletion/);
  assert.match(html, /support%40example.com\?subject=Pulse%20account%20deletion%20request/);
  assert.match(html, /Same-day recognized-device/);
});
test('invalid dates, wrong versions and malicious metadata are rejected or escaped', async () => {
  assert.equal(legalResponse(request('/privacy'), { ...reviewed, LEGAL_EFFECTIVE_DATE: '2026-02-30' }).status, 503);
  assert.equal(legalResponse(request('/privacy'), { ...reviewed, LEGAL_APPROVED_VERSION: 'old' }).status, 503);
  const html = await legalResponse(request('/terms'), { ...reviewed, LEGAL_OPERATOR_NAME: '<script>evil()</script>' }).text();
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});
test('legal routes retain website security headers, no-cache policy and HEAD behavior', async () => {
  const response = await worker.fetch(request('/privacy', 'HEAD'), reviewed, {});
  assert.equal(response.status, 200);
  assert.equal(await response.text(), '');
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.match(response.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal(legalResponse(request('/privacy', 'POST'), reviewed).status, 405);
  assert.equal(legalResponse(request('/unrelated'), reviewed), null);
});
