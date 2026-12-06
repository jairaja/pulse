import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgeModule } from './helpers/edge.mjs';

test('account deletion requires fresh gateway proof, preserves pending work on provider failure and retries without exposing identity', async () => {
  let handler, verified = false, providerFails = false, requestError = null;
  const calls = [], secret = 'worker-secret-'.repeat(4), requestId = '26120640-0000-4000-8000-000000000001';
  const admin = { rpc: async (name, args) => {
    calls.push([name, args]);
    if (name === 'request_account_deletion') return { data: requestId, error: requestError };
    if (name === 'finish_account_deletion_job') return { data: null, error: null };
    if (name === 'claim_account_deletion_jobs') return { data: [{ account_id: 'account', id: requestId }], error: null };
    throw new Error(`Unexpected RPC ${name}`);
  }, auth: { admin: { deleteUser: async account => { calls.push(['deleteUser', account]); return { error: providerFails ? { status: 503, message: 'sensitive provider detail' } : null }; } } } };
  edgeModule('account-deletion/index.ts', { '../_shared/security.ts': {
    clients: () => ({ admin }), json: (data, status = 200) => Response.json(data, { status }), payload: request => request.json(),
    identity: async () => ({ account: 'account', session: 'verified-session' }), device: async () => ({ deviceHash: 'device-hash' }),
    verifyAction: async (_body, session, purpose, target) => {
      assert.equal(session, 'verified-session'); assert.equal(purpose, 'delete-account'); assert.equal(target, requestId); return verified;
    }
  } }, { Deno: { serve: fn => { handler = fn; }, env: { get: () => secret } } });
  const send = (body, bearer) => handler(new Request('https://test.invalid', { method: 'POST',
    headers: bearer ? { Authorization: `Bearer ${bearer}` } : {}, body: JSON.stringify(body) }));
  const body = { operation: 'delete', confirmation: 'DELETE', requestId };
  assert.equal((await send({ ...body, confirmation: 'delete' })).status, 400);
  assert.equal((await send(body)).status, 403);
  assert.equal(calls.length, 0, 'Failed human verification never requests deletion');
  verified = true; requestError = { message: 'private SQL detail' };
  let response = await send(body);
  assert.equal(response.status, 403); assert.ok(!JSON.stringify(await response.json()).includes('private SQL'));
  assert.ok(!calls.some(([name]) => name === 'deleteUser'), 'Server eligibility must pass before Auth deletion');
  calls.length = 0; requestError = null; providerFails = true;
  response = await send(body);
  assert.equal(response.status, 202); assert.equal((await response.json()).status, 'PENDING');
  assert.deepEqual(calls.map(([name]) => name), ['request_account_deletion', 'deleteUser', 'finish_account_deletion_job']);
  assert.equal(calls.at(-1)[1].p_success, false);
  calls.length = 0;
  assert.equal((await send({ operation: 'process' }, 'wrong')).status, 401);
  assert.equal(calls.length, 0, 'Wrong worker secret cannot claim or erase accounts');
  providerFails = false;
  response = await send({ operation: 'process' }, secret);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { processed: 1, completed: 1, pending: 0 });
  assert.equal(calls.at(-1)[1].p_success, true);
});
