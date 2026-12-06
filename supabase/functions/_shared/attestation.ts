import { hash } from './security.ts';
import { decodeGoogleIntegrity, validIntegrityVerdict, type IntegrityPolicy } from './playIntegrity.ts';

type Admin = { rpc: (name: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };
export class AttestationError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message); }
}
const unavailable = () => new AttestationError('DEVICE_ATTESTATION_UNAVAILABLE',503,'Device verification is unavailable. Please try again.');
const rejected = () => new AttestationError('DEVICE_ATTESTATION_REQUIRED',403,'Verify this action using the current Pulse app installed from Google Play.');
export async function attestationPolicy(admin: Admin): Promise<IntegrityPolicy> {
  const {data,error}=await admin.rpc('get_device_attestation_server_policy');
  if (error || !data || typeof data!=='object' || !['off','required'].includes((data as IntegrityPolicy).android_mode)) throw unavailable();
  return data as IntegrityPolicy;
}
export async function verifyAndroidAttestation(admin: Admin, body: Record<string,unknown>, purpose: string, binding: string,
 deviceHash: string, account: string | null, session: string | null) {
  const evidence=body.deviceEvidence as {platform?: string}|undefined;
  // A client-supplied platform flag cannot justify an unverified iOS exemption.
  const policy=await attestationPolicy(admin);
  if (policy.android_mode==='off') return;
  if (evidence?.platform!=='android') throw new AttestationError('IOS_ATTESTATION_NOT_READY',403,
    'Protected actions require platform verification. iOS App Attest setup is not ready for this release.');
  const proof=body.attestation as {challengeId?: unknown;token?: unknown}|undefined;
  if (!proof || typeof proof.challengeId!=='string' || !/^[a-f0-9-]{36}$/.test(proof.challengeId) ||
    typeof proof.token!=='string' || proof.token.length<20 || proof.token.length>16000 || typeof body.credential!=='string') throw rejected();
  const {data,error}=await admin.rpc('get_device_attestation_challenge',{p_id:proof.challengeId});
  const challenge=data as Record<string,unknown>|null, credentialHash=await hash(body.credential);
  if (error) throw unavailable();
  if (!challenge || challenge.credential_hash!==credentialHash || challenge.device_hash!==deviceHash || challenge.account_id!==account ||
    challenge.session_id!==session || challenge.purpose!==purpose || challenge.binding!==binding || typeof challenge.request_hash!=='string' ||
    typeof challenge.created_at!=='string' || typeof challenge.expires_at!=='string' || Date.parse(challenge.expires_at)<=Date.now() || challenge.consumed_at!==null) throw rejected();
  // Claim once before the external decode: invalid tokens/provider failures cannot repeatedly
  // spend Google quota using the same challenge. Retrying needs a fresh challenge/token.
  const consumed=await admin.rpc('consume_device_attestation_challenge',{p_id:proof.challengeId,p_credential_hash:credentialHash,p_device_hash:deviceHash,
    p_account:account,p_session:session,p_purpose:purpose,p_binding:binding,p_request_hash:challenge.request_hash});
  if (consumed.error) throw unavailable();
  if (consumed.data!==true) throw rejected();
  let verdict;
  try {
    const service=Deno.env.get('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON'); if (!service) throw unavailable();
    verdict=await decodeGoogleIntegrity(proof.token,policy.package_name,service);
  } catch { throw unavailable(); }
  if (!validIntegrityVerdict(verdict,policy,challenge.request_hash,Date.parse(challenge.created_at))) throw rejected();
}
