import { clients,device,hash,identity,json,payload } from '../_shared/security.ts';
import { AttestationError, attestationPolicy } from '../_shared/attestation.ts';
Deno.serve(async request=>{
  try {
    const body=await payload(request), d=await device(body), {admin}=clients();
    if ((body.deviceEvidence as {platform?: string})?.platform!=='android' || body.operation!=='challenge' ||
      !['vote','submit','upvote','login','delete-account'].includes(String(body.purpose)) || typeof body.binding!=='string' || !/^[a-f0-9]{64}$/.test(body.binding))
      return json({error:'Invalid device verification request.'},400);
    const policy=await attestationPolicy(admin);
    if (policy.android_mode==='off') return json({mode:'off'});
    let account: string|null=null, session: string|null=null;
    const bearer=request.headers.get('Authorization')?.replace(/^Bearer /,'');
    if (bearer?.split('.').length===3) { const who=await identity(request); account=who.account;session=who.session; }
    const id=crypto.randomUUID(), credentialHash=await hash(d.credential);
    const requestHash=await hash(JSON.stringify([id,credentialHash,d.deviceHash,account,session,body.purpose,body.binding]));
    const {data,error}=await admin.rpc('issue_device_attestation_challenge',{p_id:id,p_credential_hash:credentialHash,p_device_hash:d.deviceHash,
      p_account:account,p_session:session,p_purpose:body.purpose,p_binding:body.binding,p_request_hash:requestHash});
    if (error) return json({error:'Device check could not start. Wait a moment and try again.'},403);
    return json({...data,cloud_project_number:policy.cloud_project_number,mode:'required'});
  } catch (error) {
    return error instanceof AttestationError ? json({error:error.message,code:error.code},error.status) : json({error:'Device verification is unavailable. Please try again.'},503);
  }
});
