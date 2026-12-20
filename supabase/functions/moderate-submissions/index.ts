import { clients,json,payload } from '../_shared/security.ts';
import { automaticModerationPass } from '../_shared/moderationPolicy.ts';
Deno.serve(async request=>{
 const secret=Deno.env.get('MODERATION_WORKER_SECRET');
 if(!secret || secret.length<32 || request.headers.get('Authorization')!==`Bearer ${secret}`) return json({error:'Unauthorized'},401);
 try {
  const body=await payload(request), apiKey=Deno.env.get('OPENAI_API_KEY');
  if(!apiKey) return json({status:'PENDING',processed:0},503);
  if(body.id!==undefined && (typeof body.id!=='string' || !/^[a-f0-9-]{36}$/.test(body.id))) return json({error:'Invalid request'},400);
  const {admin}=clients();
  const claimed=await admin.rpc('claim_moderation_jobs',{p_id:body.id??null});
  if(claimed.error || !Array.isArray(claimed.data)) return json({error:'Queue unavailable'},503);
  let published=0;
  for(const job of claimed.data){
   let outcome='retry';
   try{
    const response=await fetch('https://api.openai.com/v1/moderations',{method:'POST',headers:{Authorization:`Bearer ${apiKey}`,'Content-Type':'application/json'},
     body:JSON.stringify({model:'omni-moderation-latest',input:job.text}),signal:AbortSignal.timeout(8000)});
    if(response.ok) outcome=automaticModerationPass((await response.json()).results?.[0])?'pass':'human';
   }catch{ /* Retry with a lease and bounded attempts; never publish on provider failure. */ }
   const done=await admin.rpc('finish_moderation_job',{p_id:job.id,p_revision:job.revision,p_lease:job.lease,p_outcome:outcome});
   if(done.error) return json({error:'Queue completion unavailable'},503);
   if(done.data===true) published++;
  }
  return json({status:'PROCESSED',processed:claimed.data.length,published});
 }catch{return json({error:'Moderation unavailable'},503);}
});
