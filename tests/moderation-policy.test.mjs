import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edgeModule } from './helpers/edge.mjs';
const { automaticModerationPass: pass } = edgeModule('_shared/moderationPolicy.ts', {});
test('automatic publication requires complete low-risk scores and no flags; malformed or uncertain results stay private', () => {
 assert.equal(pass({ flagged:false, categories:{hate:false}, category_scores:{hate:0.001} }),true);
 for(const value of [null,{}, {flagged:false, categories:{},category_scores:{}},
  {flagged:true,categories:{hate:false},category_scores:{hate:0}},
  {flagged:false,categories:{hate:true},category_scores:{hate:0}},
  {flagged:false,categories:{hate:false},category_scores:{hate:0.051}},
  {flagged:false,categories:{hate:false},category_scores:{hate:-1}},
  {flagged:false,categories:{hate:false},category_scores:{hate:NaN}},
  {flagged:false,categories:{hate:false},category_scores:{hate:'0'}}]) assert.equal(pass(value),false);
});
test('worker publishes low-risk jobs, holds uncertain jobs and retries provider outages without logging question text', async () => {
 let handler; const decisions=[]; let calls=0;
 const secret='a'.repeat(64);
 edgeModule('moderate-submissions/index.ts',{
  '../_shared/moderationPolicy.ts':{automaticModerationPass:pass},
  '../_shared/security.ts':{
   payload:r=>r.json(), json:(data,status=200)=>Response.json(data,{status}),
   clients:()=>({admin:{rpc:async(name,args)=> name==='claim_moderation_jobs'
    ? {data:[1,2,3].map(n=>({id:String(n),revision:1,lease:'lease',text:'Private pending question?'})),error:null}
    : (decisions.push(args.p_outcome),{data:args.p_outcome==='pass',error:null})}})
  }
 },{Deno:{serve:fn=>{handler=fn;},env:{get:name=>name==='MODERATION_WORKER_SECRET'?secret:'provider-key'}},
 fetch:async()=>{calls++;return calls===3?new Response('',{status:429}):Response.json({results:[{flagged:false,categories:{hate:false},category_scores:{hate:calls===1?0:0.2}}]});}});
 const response=await handler(new Request('https://test.invalid',{method:'POST',headers:{Authorization:`Bearer ${secret}`},body:'{}'}));
 assert.deepEqual(decisions,['pass','human','retry']);
 assert.deepEqual(await response.json(),{status:'PROCESSED',processed:3,published:1});
});
