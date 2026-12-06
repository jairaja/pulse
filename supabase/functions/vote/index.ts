import { createClient } from 'npm:@supabase/supabase-js@2';
import { AttestationError, verifyAndroidAttestation } from '../_shared/attestation.ts';

const jsonHeaders = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: jsonHeaders });
const audit = (event: string, requestId: string, details: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ event, requestId, timestamp: new Date().toISOString(), ...details }));

type DeviceEvidence = {
  platform?: unknown;
  deviceIdentifier?: unknown;
  deviceType?: unknown;
  isPhysicalDevice?: unknown;
  isRooted?: unknown;
};

async function fingerprintDevice(evidence: DeviceEvidence, pepper: string) {
  if (
    (evidence.platform !== 'android' && evidence.platform !== 'ios') ||
    typeof evidence.deviceIdentifier !== 'string' ||
    evidence.deviceIdentifier.length < 8 ||
    evidence.deviceIdentifier.length > 200 ||
    (evidence.deviceType !== 'phone' && evidence.deviceType !== 'tablet') ||
    evidence.isPhysicalDevice !== true ||
    evidence.isRooted !== false
  ) return null;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC', key, encoder.encode(`${evidence.platform}:${evidence.deviceIdentifier}`)
  );
  return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function verifyTurnstile(request: Request, token: unknown, expectedCdata: unknown) {
  const secret = Deno.env.get('TURNSTILE_SECRET_KEY');
  const expectedHostname = Deno.env.get('TURNSTILE_EXPECTED_HOSTNAME');
  if (!secret || !expectedHostname) return false;
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return false;
  if (typeof expectedCdata !== 'string' || !/^[a-f0-9]{64}$/.test(expectedCdata)) return false;

  const form = new FormData();
  form.set('secret', secret);
  form.set('response', token);

  const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST', body: form, signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) return false;
  const result = await response.json() as { success?: boolean; action?: string; cdata?: string; hostname?: string; challenge_ts?: string };
  const timestamp = Date.parse(result.challenge_ts ?? '');
  return Number.isFinite(timestamp) && timestamp <= Date.now() + 30_000 && Date.now() - timestamp <= 300_000 &&
    result.success === true && result.action === 'pulse-vote' &&
    result.hostname === expectedHostname && result.cdata === expectedCdata;
}

Deno.serve(async (request) => {
  const requestId = crypto.randomUUID();
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const publishableKey = Deno.env.get('SUPABASE_ANON_KEY');
  const secretKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const fingerprintPepper = Deno.env.get('DEVICE_FINGERPRINT_PEPPER');
  if (!url || !publishableKey || !secretKey || !fingerprintPepper || fingerprintPepper.length < 32) {
    audit('vote_gateway_unavailable', requestId);
    return respond({ error: 'Server unavailable.' }, 503);
  }

  let payload: {
    operation?: unknown;
    credential?: unknown;
    captchaToken?: unknown;
    captchaBinding?: unknown;
    deviceEvidence?: DeviceEvidence;
    questionId?: unknown;
    choice?: unknown;
    idempotencyKey?: unknown;
    attestation?: unknown;
  };
  try { payload = await request.json(); } catch { return respond({ error: 'Invalid JSON.' }, 400); }
  if (
    !payload || typeof payload !== 'object' || Array.isArray(payload) ||
    (payload.operation !== undefined && payload.operation !== 'submit' && payload.operation !== 'status') ||
    typeof payload.credential !== 'string' ||
    typeof payload.questionId !== 'string' ||
    (payload.operation !== 'status' && (
      typeof payload.idempotencyKey !== 'string' ||
      (payload.choice !== 'YES' && payload.choice !== 'NO')
    ))
  ) return respond({ error: 'Invalid vote request.' }, 400);

  const deviceFingerprintHash = await fingerprintDevice(payload.deviceEvidence ?? {}, fingerprintPepper);
  if (!deviceFingerprintHash) {
    audit('vote_rejected', requestId, { reason: 'device_evidence' });
    return respond({ error: 'Physical device check failed.', requestId }, 403);
  }

  // Receipt recovery is read-only. Authenticate account identity on the server for both operations.
  let accountId: string | null = null;
  let sessionId: string | null = null;
  const authorization = request.headers.get('Authorization');
  const bearer = authorization?.startsWith('Bearer ') ? authorization.slice(7) : null;
  if (bearer?.split('.').length === 3) {
    const authClient = createClient(url, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });
    const { data, error } = await authClient.auth.getUser(bearer);
    if (error || !data.user) return respond({ error: 'Invalid session.' }, 401);
    accountId = data.user.id;
    try { sessionId = JSON.parse(atob(bearer.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).session_id; }
    catch { return respond({ error: 'Invalid session.' }, 401); }
    if (typeof sessionId !== 'string' || !/^[a-f0-9-]{36}$/.test(sessionId)) return respond({ error: 'Invalid session.' }, 401);
  }

  const admin = createClient(url, secretKey, {
    auth: { autoRefreshToken: false, persistSession: false }
  });
  if (payload.operation === 'status') {
    const { data, error } = await admin.rpc('get_device_vote_receipt', {
      p_credential: payload.credential,
      p_account_id: accountId,
      p_session_id: sessionId,
      p_device_fingerprint_hash: deviceFingerprintHash,
      p_question_id: payload.questionId
    });
    if (error) {
      audit('vote_receipt_unavailable', requestId, { code: error.code });
      return respond({ error: 'Vote status could not be verified.' }, 503);
    }
    if (!Array.isArray(data) || data.length > 1) {
      audit('vote_receipt_unavailable', requestId, { reason: 'invalid_response' });
      return respond({ error: 'Vote status could not be verified.' }, 503);
    }
    if (data.length === 0) return respond({ status: 'NOT_VOTED' });
    const receipt = data[0];
    if (!receipt || typeof receipt.receipt_id !== 'string' || !receipt.receipt_id ||
      (receipt.accepted_choice !== null && receipt.accepted_choice !== 'YES' && receipt.accepted_choice !== 'NO') ||
      typeof receipt.accepted_at !== 'string' || !Number.isFinite(Date.parse(receipt.accepted_at))) {
      audit('vote_receipt_unavailable', requestId, { reason: 'invalid_response' });
      return respond({ error: 'Vote status could not be verified.' }, 503);
    }
    return respond({ status: 'ALREADY_VOTED', receipt_id: receipt.receipt_id,
      accepted_choice: receipt.accepted_choice, accepted_at: receipt.accepted_at });
  }
  const expectedBindingBytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`${payload.credential}:${payload.questionId}:${payload.choice}:${payload.idempotencyKey}`)
  );
  const expectedBinding = Array.from(new Uint8Array(expectedBindingBytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (payload.captchaBinding !== expectedBinding || !(await verifyTurnstile(request, payload.captchaToken, expectedBinding))) {
    audit('vote_rejected', requestId, { reason: 'captcha' });
    return respond({ error: 'Human verification failed.', code: 'CAPTCHA_REQUIRED', requestId }, 403);
  }

  try {
    await verifyAndroidAttestation(admin,payload as Record<string,unknown>,'vote',expectedBinding,deviceFingerprintHash,accountId,sessionId);
  } catch (error) {
    if (error instanceof AttestationError) {
      audit('vote_rejected',requestId,{reason:'attestation',code:error.code});
      return respond({error:error.message,code:error.code,requestId},error.status);
    }
    audit('vote_rejected',requestId,{reason:'attestation_unavailable'});
    return respond({error:'Device verification is unavailable. Please try again.',code:'DEVICE_ATTESTATION_UNAVAILABLE',requestId},503);
  }

  const registration = await admin.rpc('register_installation', {
    p_credential: payload.credential,
    p_account_id: accountId,
    p_device_fingerprint_hash: deviceFingerprintHash
  });
  if (registration.error) {
    audit('vote_rejected', requestId, { reason: 'installation', code: registration.error.code });
    return respond({ error: 'Installation rejected.', requestId }, 403);
  }

  const { data, error } = await admin.rpc('submit_vote', {
    p_credential: payload.credential,
    p_account_id: accountId,
      p_session_id: sessionId,
    p_question_id: payload.questionId,
    p_choice: payload.choice,
    p_idempotency_key: payload.idempotencyKey
  });
  if (error) {
    audit('vote_failed', requestId, { code: error.code });
    if (error.message==='AUTH_REQUIRED') return respond({status:'AUTH_REQUIRED'});
    if (error.message==='This question is unavailable for safety review.') return respond({error:'This question is unavailable for safety review.',code:'QUESTION_UNAVAILABLE',requestId},403);
    return respond({ error: 'Vote could not be processed.', requestId }, 400);
  }
  const result = Array.isArray(data) ? data[0] : data;
  audit('vote_processed', requestId, { status: result?.status ?? 'UNKNOWN' });
  return respond(result);
});
