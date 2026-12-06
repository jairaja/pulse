// Pure verdict validation and Google API transport. A client-decoded JWT is never trusted.
export type IntegrityPolicy = {
  android_mode: 'off' | 'required'; cloud_project_number: string | null; package_name: string;
  certificate_sha256: string[]; minimum_version_code: number | string;
  require_licensed: boolean; require_strong_integrity: boolean;
};
type RecordValue = Record<string, unknown>;
const object = (value: unknown): RecordValue => value && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : {};
export function normalizeCertificate(value: string): string | null {
  const hex = value.replaceAll(':','').toLowerCase();
  if (/^[a-f0-9]{64}$/.test(hex)) return hex;
  try {
    const decoded = atob(value.replaceAll('-','+').replaceAll('_','/'));
    return decoded.length===32 ? Array.from(decoded,c=>c.charCodeAt(0).toString(16).padStart(2,'0')).join('') : null;
  } catch { return null; }
}
export function validIntegrityVerdict(payload: unknown, policy: IntegrityPolicy, requestHash: string, issuedAt: number, now = Date.now()): boolean {
  const root=object(payload), request=object(root.requestDetails), app=object(root.appIntegrity), device=object(root.deviceIntegrity), account=object(root.accountDetails);
  const timestamp = Number(request.timestampMillis);
  if (!/^[a-f0-9]{64}$/.test(requestHash) || request.requestHash!==requestHash || request.requestPackageName!==policy.package_name ||
    !Number.isSafeInteger(timestamp) || timestamp<issuedAt-30_000 || timestamp>now+30_000 || now-timestamp>120_000) return false;
  if (app.appRecognitionVerdict!=='PLAY_RECOGNIZED' || app.packageName!==policy.package_name ||
    typeof app.versionCode!=='string' || !/^[1-9][0-9]*$/.test(app.versionCode)) return false;
  try { if (BigInt(app.versionCode)<BigInt(policy.minimum_version_code)) return false; } catch { return false; }
  if (!Array.isArray(app.certificateSha256Digest) || !app.certificateSha256Digest.length) return false;
  const allowed=policy.certificate_sha256.map(normalizeCertificate);
  if (!allowed.length || allowed.some(v=>v===null) || !app.certificateSha256Digest.every(c=>typeof c==='string' && allowed.includes(normalizeCertificate(c)))) return false;
  if (!Array.isArray(device.deviceRecognitionVerdict) || !device.deviceRecognitionVerdict.includes('MEETS_DEVICE_INTEGRITY') ||
    policy.require_strong_integrity && !device.deviceRecognitionVerdict.includes('MEETS_STRONG_INTEGRITY')) return false;
  return !policy.require_licensed || account.appLicensingVerdict==='LICENSED';
}
function base64url(bytes: Uint8Array | string) {
  const value=typeof bytes==='string' ? new TextEncoder().encode(bytes) : bytes;
  return btoa(Array.from(value,b=>String.fromCharCode(b)).join('')).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}
let cachedAccess: { identity: string; value: string; until: number } | null = null;
export async function decodeGoogleIntegrity(token: string, packageName: string, serviceAccountJSON: string, fetcher: typeof fetch = fetch): Promise<unknown> {
  const service=object(JSON.parse(serviceAccountJSON));
  if (typeof service.client_email!=='string' || typeof service.private_key!=='string' || !service.client_email.endsWith('.gserviceaccount.com')) throw new Error('Attestation service is unavailable.');
  const now=Date.now(); let access=cachedAccess?.identity===service.client_email && cachedAccess.until>now ? cachedAccess.value : null;
  if (!access) {
    const seconds=Math.floor(now/1000), header=base64url(JSON.stringify({alg:'RS256',typ:'JWT'}));
    const claims=base64url(JSON.stringify({iss:service.client_email,scope:'https://www.googleapis.com/auth/playintegrity',aud:'https://oauth2.googleapis.com/token',iat:seconds,exp:seconds+300}));
    const pem=service.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,'');
    const key=await crypto.subtle.importKey('pkcs8',Uint8Array.from(atob(pem),c=>c.charCodeAt(0)),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
    const unsigned=`${header}.${claims}`,signature=await crypto.subtle.sign('RSASSA-PKCS1-v1_5',key,new TextEncoder().encode(unsigned));
    const response=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
      body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion:`${unsigned}.${base64url(new Uint8Array(signature))}`}),signal:AbortSignal.timeout(5000)});
    if (!response.ok) throw new Error('Attestation service is unavailable.');
    const value=object(await response.json());
    if (typeof value.access_token!=='string' || typeof value.expires_in!=='number') throw new Error('Attestation service is unavailable.');
    access=value.access_token; cachedAccess={identity:service.client_email,value:access,until:now+Math.min(300,Math.max(0,value.expires_in-60))*1000};
  }
  const response=await fetcher(`https://playintegrity.googleapis.com/v1/${encodeURIComponent(packageName)}:decodeIntegrityToken`,{
    method:'POST',headers:{Authorization:`Bearer ${access}`,'Content-Type':'application/json'},body:JSON.stringify({integrity_token:token}),signal:AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error('Attestation service is unavailable.');
  const result=object(await response.json());
  return result.tokenPayloadExternal;
}
