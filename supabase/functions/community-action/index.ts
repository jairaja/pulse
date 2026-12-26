import { clients,countGraphemes,device,identity,json,payload,verifyAction } from '../_shared/security.ts';
import { AttestationError, verifyAndroidAttestation } from '../_shared/attestation.ts';

const safe=new Set(['SESSION_REPLACED','This submission request conflicts with an earlier request.','You already used your upvote today. Try again at 00:00 UTC.',
  'This device already used its upvote today. Try again at 00:00 UTC.','You cannot upvote your own question.',
  'This question is not available for upvotes.','You already submitted a question today. Try again at 00:00 UTC.',
  'This question is already in Brewing.','Only your pending question can be edited.','Refresh the question list to continue.',
  'Accept the current community rules before submitting.','This contributor is blocked. Unblock them before upvoting.',
  'Only your archived, previously published question can be reactivated. Removed questions cannot be reactivated.',
  'This reactivation request conflicts with an earlier request.']);
Deno.serve(async request=>{
  try {
    const body=await payload(request); const who=await identity(request); const d=await device(body);
    const {admin}=clients();
    const args={p_account:who.account,p_session:who.session,p_credential:d.credential,p_device_hash:d.deviceHash};
    if (body.operation==='allowance') {
      const {data,error}=await admin.rpc('get_brewing_device_allowance',args);
      return error?json({error:'Could not check your daily allowance.'},403):json(data);
    }
    if (!['upvote','submit','reactivate'].includes(String(body.operation))) return json({error:'Invalid request.'},400);
    if (body.operation==='submit') {
      if (typeof body.text!=='string') return json({error:'Enter your question.'},400);
      body.text=body.text.trim().normalize('NFC');
      const count=countGraphemes(body.text as string);
      if (count<1 || count>180 || new TextEncoder().encode(body.text as string).length>4096) return json({error:'Keep your question to 180 characters.'},400);
    }
    const purpose=body.operation==='reactivate'?'submit':String(body.operation);
    const target=body.operation==='reactivate'?['reactivate',body.id,'reactivation-v1']:body.operation==='upvote'?body.id:[body.text,body.editId??null];
    if (!await verifyAction(body,who.session,purpose,target)) return json({error:'Human verification failed. Please retry.'},403);
    await verifyAndroidAttestation(admin,body,purpose,String(body.captchaBinding),d.deviceHash,who.account,who.session);
    const {data,error}=body.operation==='reactivate'
      ? await admin.rpc('reactivate_brewing_question',{...args,p_id:body.id,p_request:body.requestId})
      : body.operation==='upvote'
      ? await admin.rpc('accept_brewing_upvote',{...args,p_submission:body.id})
      : await admin.rpc('accept_brewing_submission',{...args,p_text:body.text,p_request:body.requestId,p_edit:body.editId??null});
    if (error) return json({error:safe.has(error.message)?error.message:'Could not complete this action.'},400);
    if (body.operation==='submit') {
      const workerSecret=Deno.env.get('MODERATION_WORKER_SECRET');
      if (workerSecret) {
        // Worker outages never lose an accepted submission or make it public without review.
        await admin.functions.invoke('moderate-submissions',{body:{id:data},headers:{Authorization:`Bearer ${workerSecret}`}}).catch(()=>undefined);
      }
    }
    return json(body.operation==='reactivate'?{id:data,status:'REACTIVATED'}:body.operation==='submit'?{id:data,status:'PENDING'}:data);
  } catch (error) {
    if (error instanceof AttestationError) return json({error:error.message,code:error.code},error.status);
    return json({error:'Verification is unavailable. Please try again.'},503);
  }
});
