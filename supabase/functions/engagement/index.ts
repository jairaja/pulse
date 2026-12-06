import { clients, json, payload } from '../_shared/security.ts';

Deno.serve(async request => {
  try {
    const body = await payload(request);
    const { admin } = clients();
    if (body.operation === 'begin') {
      const { data, error } = await admin.rpc('begin_engagement_session', { p_consent_version: body.consentVersion });
      return error ? json({ error: 'Optional engagement collection is unavailable.' }, 429) : json(data);
    }
    if (body.operation === 'erase') {
      const { error } = await admin.rpc('erase_engagement_session', { p_token: body.token });
      return error ? json({ error: 'Could not erase this optional engagement session.' }, 400) : json({ erased: true });
    }
    if (body.operation !== 'record') return json({ error: 'Invalid engagement operation.' }, 400);
    const { data, error } = await admin.rpc('record_engagement_batch', { p_token: body.token, p_batch: body.batchId, p_events: body.events });
    return error ? json({ error: 'Optional engagement collection is unavailable.' }, 400) : json(data);
  } catch { return json({ error: 'Optional engagement collection is unavailable.' }, 503); }
});
