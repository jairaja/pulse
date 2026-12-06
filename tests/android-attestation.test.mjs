import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { edgeModule } from './helpers/edge.mjs';

const integrity = edgeModule('_shared/playIntegrity.ts', {}, { btoa, URLSearchParams });
const fingerprint = 'ab'.repeat(32), binding='cd'.repeat(32), hash='ef'.repeat(32);
const policy = { android_mode:'required', package_name:'com.pulse.worldtoday', certificate_sha256:[fingerprint], minimum_version_code:12,
  require_licensed:true,require_strong_integrity:false,cloud_project_number:'1234567890' };
const now=Date.now();
function verdict() { return {
  requestDetails:{requestPackageName:policy.package_name,requestHash:hash,timestampMillis:String(now)},
  appIntegrity:{appRecognitionVerdict:'PLAY_RECOGNIZED',packageName:policy.package_name,certificateSha256Digest:[Buffer.from(fingerprint,'hex').toString('base64url')],versionCode:'12'},
  deviceIntegrity:{deviceRecognitionVerdict:['MEETS_DEVICE_INTEGRITY']},accountDetails:{appLicensingVerdict:'LICENSED'}
}; }
test('actual Play Integrity validator requires exact action hash, package/cert/version, time, recognized app, physical integrity and license',()=>{
  assert.equal(integrity.validIntegrityVerdict(verdict(),policy,hash,now-1000,now),true);
  for (const mutate of [
    v=>v.requestDetails.requestHash='00'.repeat(32),v=>v.requestDetails.requestPackageName='other.package',
    v=>v.requestDetails.timestampMillis=String(now-121000),v=>v.requestDetails.timestampMillis=String(now+31000),
    v=>v.appIntegrity.appRecognitionVerdict='UNRECOGNIZED_VERSION',v=>v.appIntegrity.packageName='other.package',
    v=>v.appIntegrity.versionCode='11',v=>v.appIntegrity.versionCode='12garbage',
    v=>v.appIntegrity.certificateSha256Digest=['00'.repeat(32)],v=>v.appIntegrity.certificateSha256Digest.push('00'.repeat(32)),
    v=>v.deviceIntegrity.deviceRecognitionVerdict=['MEETS_BASIC_INTEGRITY'],v=>v.accountDetails.appLicensingVerdict='UNLICENSED'
  ]) { const v=verdict();mutate(v);assert.equal(integrity.validIntegrityVerdict(v,policy,hash,now-1000,now),false); }
  assert.equal(integrity.validIntegrityVerdict(verdict(),{...policy,require_strong_integrity:true},hash,now-1000,now),false);
  const strong=verdict();strong.deviceIntegrity.deviceRecognitionVerdict.push('MEETS_STRONG_INTEGRITY');
  assert.equal(integrity.validIntegrityVerdict(strong,{...policy,require_strong_integrity:true},hash,now-1000,now),true);
});
test('certificate normalization rejects malformed certs and accepts exact SHA256 hex/base64url only',()=>{
  assert.equal(integrity.normalizeCertificate(fingerprint.match(/../g).join(':')),fingerprint);
  assert.equal(integrity.normalizeCertificate(Buffer.from(fingerprint,'hex').toString('base64url')),fingerprint);
  assert.equal(integrity.normalizeCertificate('not-a-certificate'),null);
  assert.equal(integrity.validIntegrityVerdict(verdict(),{...policy,certificate_sha256:['bad']},hash,now-1000,now),false);
});
test('server helper rejects missing policy, action substitution, expiry, reuse and spoofed iOS; explicit dev mode alone bypasses',async()=>{
  const rows=[];let currentPolicy=policy,stored,used=false,googleCalls=0,providerFails=false;
  const admin={rpc:async(name,args)=>{
    rows.push(name);
    if(name==='get_device_attestation_server_policy')return{data:currentPolicy,error:null};
    if(name==='get_device_attestation_challenge')return{data:used?null:stored,error:null};
    if(name==='consume_device_attestation_challenge'){if(used)return{data:false,error:null};used=true;return{data:true,error:null};}
    throw new Error('Unexpected RPC');
  }};
  const credential='credential'.repeat(8),credentialHash='12'.repeat(32),deviceHash='34'.repeat(32),account='account',session='session';
  stored={credential_hash:credentialHash,device_hash:deviceHash,account_id:account,session_id:session,purpose:'vote',binding,request_hash:hash,
    created_at:new Date(now-1000).toISOString(),expires_at:new Date(now+60000).toISOString(),consumed_at:null};
  const helper=edgeModule('_shared/attestation.ts',{'./security.ts':{hash:async()=>credentialHash},'./playIntegrity.ts':{
    ...integrity,decodeGoogleIntegrity:async()=>{googleCalls++;if(providerFails)throw new Error('Provider unavailable');return verdict();}
  }},{Deno:{env:{get:()=>'{server-only-secret}'}}});
  const body={credential,deviceEvidence:{platform:'android'},attestation:{challengeId:'11111111-1111-4111-8111-111111111111',token:'provider-token'.repeat(10)}};
  await assert.rejects(helper.verifyAndroidAttestation(admin,{...body,attestation:null},'vote',binding,deviceHash,account,session));
  await assert.rejects(helper.verifyAndroidAttestation(admin,body,'upvote',binding,deviceHash,account,session));
  await assert.rejects(helper.verifyAndroidAttestation(admin,{...body,deviceEvidence:{platform:'ios'}},'vote',binding,deviceHash,account,session),/iOS App Attest/);
  assert.equal(googleCalls,0);
  await helper.verifyAndroidAttestation(admin,body,'vote',binding,deviceHash,account,session);
  assert.equal(used,true);assert.equal(googleCalls,1);
  await assert.rejects(helper.verifyAndroidAttestation(admin,body,'vote',binding,deviceHash,account,session));
  assert.equal(googleCalls,1,'replay rejected before another paid provider request');
  used=false;providerFails=true;
  await assert.rejects(helper.verifyAndroidAttestation(admin,body,'vote',binding,deviceHash,account,session),/unavailable/);
  assert.equal(used,true,'Failed provider call consumes the challenge to bound paid retries');
  await assert.rejects(helper.verifyAndroidAttestation(admin,body,'vote',binding,deviceHash,account,session));
  assert.equal(googleCalls,2,'Same failed proof cannot repeatedly spend decode quota');
  used=false;stored.expires_at=new Date(now-1000).toISOString();
  await assert.rejects(helper.verifyAndroidAttestation(admin,body,'vote',binding,deviceHash,account,session));
  currentPolicy=null;
  await assert.rejects(helper.verifyAndroidAttestation(admin,body,'vote',binding,deviceHash,account,session),/unavailable/);
  currentPolicy={android_mode:'off'};
  await helper.verifyAndroidAttestation(admin,{deviceEvidence:{platform:'ios'}},'vote',binding,deviceHash,null,null);
});
test('Google transport signs server assertion and only trusts Google decode response, not token contents',async()=>{
  const keys=await webcrypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const pem=`-----BEGIN PRIVATE KEY-----\n${Buffer.from(await webcrypto.subtle.exportKey('pkcs8',keys.privateKey)).toString('base64')}\n-----END PRIVATE KEY-----`;
  const secret=JSON.stringify({client_email:'pulse-test@project.iam.gserviceaccount.com',private_key:pem});
  const calls=[];
  const result=await integrity.decodeGoogleIntegrity('opaque-untrusted-token',policy.package_name,secret,async(url,options)=>{
    calls.push(url);
    if(url==='https://oauth2.googleapis.com/token'){
      const assertion=options.body.get('assertion').split('.');
      assert.equal(await webcrypto.subtle.verify('RSASSA-PKCS1-v1_5',keys.publicKey,Buffer.from(assertion[2],'base64url'),new TextEncoder().encode(`${assertion[0]}.${assertion[1]}`)),true);
      const claims=JSON.parse(Buffer.from(assertion[1],'base64url').toString());
      assert.equal(claims.aud,'https://oauth2.googleapis.com/token');assert.equal(claims.scope,'https://www.googleapis.com/auth/playintegrity');
      return Response.json({access_token:'server-access',expires_in:300});
    }
    assert.match(url,/^https:\/\/playintegrity.googleapis.com\/v1\/com.pulse.worldtoday:decodeIntegrityToken$/);
    assert.equal(options.headers.Authorization,'Bearer server-access');assert.deepEqual(JSON.parse(options.body),{integrity_token:'opaque-untrusted-token'});
    return Response.json({tokenPayloadExternal:verdict()});
  });
  assert.equal(result.requestDetails.requestHash,hash);assert.equal(calls.length,2);
});
