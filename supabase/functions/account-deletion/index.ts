import { clients, device, identity, json, payload, verifyAction } from '../_shared/security.ts';

const safe = new Set([
  'Sign in again before deleting your account.', 'Appoint another Admin before deleting your account.',
  'Account deletion is already pending.', 'Account device mismatch.', 'SESSION_REPLACED'
]);

async function remove(account: string, job: string) {
  const { admin } = clients();
  const { error } = await admin.auth.admin.deleteUser(account);
  // An already deleted Auth user is an idempotent completion, checked again by the service RPC.
  const success = !error || error.status === 404 || error.code === 'user_not_found';
  const finished = await admin.rpc('finish_account_deletion_job', { p_job: job, p_success: success });
  return success && !finished.error;
}

Deno.serve(async request => {
  try {
    const body = await payload(request);
    const workerSecret = Deno.env.get('ACCOUNT_DELETION_WORKER_SECRET');
    if (!workerSecret || workerSecret.length < 32) return json({ error: 'Account deletion is temporarily unavailable. Please contact support.' }, 503);
    if (body.operation === 'process') {
      if (request.headers.get('Authorization') !== `Bearer ${workerSecret}`) return json({ error: 'Unauthorized.' }, 401);
      const { data, error } = await clients().admin.rpc('claim_account_deletion_jobs', { p_limit: 10 });
      if (error || !Array.isArray(data)) return json({ error: 'Deletion retry is unavailable.' }, 503);
      let completed = 0;
      for (const job of data) if (await remove(job.account_id, job.id)) completed++;
      // Counts only: no account IDs/email or provider errors are logged/returned.
      return json({ processed: data.length, completed, pending: data.length - completed });
    }
    if (body.operation !== 'delete' || body.confirmation !== 'DELETE' || typeof body.requestId !== 'string' ||
      !/^[a-f0-9-]{36}$/.test(body.requestId)) return json({ error: 'Confirm account deletion to continue.' }, 400);
    const who = await identity(request), d = await device(body);
    if (!await verifyAction(body, who.session, 'delete-account', body.requestId)) return json({ error: 'Human verification failed. Please retry.' }, 403);
    const { data, error } = await clients().admin.rpc('request_account_deletion', {
      p_account: who.account, p_session: who.session, p_device_hash: d.deviceHash, p_request: body.requestId
    });
    if (error) return json({ error: safe.has(error.message) ? error.message : 'Could not request deletion. Please sign in again and retry.' }, 403);
    const completed = await remove(who.account, data);
    return json({ status: completed ? 'DELETED' : 'PENDING', requestId: data }, completed ? 200 : 202);
  } catch { return json({ error: 'Deletion could not be requested. Please try again.' }, 503); }
});
