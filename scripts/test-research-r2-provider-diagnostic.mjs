import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {runResearchR2ProviderDiagnostic} from './run-research-r2-provider-diagnostic.mjs';
import {createResearchR2Transport} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';
const id='a'.repeat(32);
const digest=b=>createHash('sha256').update(b).digest('hex');
function fake({allowDouble=false,corrupt=false}={}){
  let state=null,tag=null,calls=0;
  const request=async ({method,key,body,condition})=>{
    calls++;
    assert.equal(key,'research-snapshots/v1/diagnostics/'+id+'.json');
    if(method==='GET')return state===null?{status:404}:{status:200,etag:tag,body:Buffer.from(corrupt?'bad':state)};
    assert.equal(method,'PUT');
    if(!allowDouble&&((condition['if-none-match']==='*'&&state!==null)||(condition['if-match']&&condition['if-match']!==tag)))return {status:412};
    state=body;tag='"'+digest(body).slice(0,32)+'"';
    return {status:200};
  };
  return {request,calls:()=>calls};
}
const good=fake(), result=await runResearchR2ProviderDiagnostic({request:good.request,id});
assert.equal(result.state,'RESEARCH_R2_PROVIDER_DIAGNOSTIC_PASS');
assert.equal(result.marketProof,false);
assert.equal(result.certificationCredit,0);
assert.equal(result.liveTradingAllowed,false);
assert.equal(good.calls(),10);
assert.equal(result.requestCount,10);
await assert.rejects(()=>runResearchR2ProviderDiagnostic({request:fake({allowDouble:true}).request,id}),/ATOMIC_CONDITION/);
await assert.rejects(()=>runResearchR2ProviderDiagnostic({request:fake({corrupt:true}).request,id}),/SHA256_READBACK/);
await assert.rejects(()=>runResearchR2ProviderDiagnostic({request:async()=>({status:200}),id}),/NEW_KEY_NOT_ABSENT/);
await assert.rejects(()=>runResearchR2ProviderDiagnostic({request:async()=>({status:404}),id:'../../paper'}),/INPUT/);
assert.throws(()=>createResearchR2Transport({},{allowDiagnosticProbe:true}),/CONFIG_REQUIRED/);
const env={R2_RESEARCH_ENDPOINT:'https://'+'a'.repeat(32)+'.r2.cloudflarestorage.com',R2_RESEARCH_BUCKET_NAME:'fenice-research-test',R2_RESEARCH_ACCESS_KEY_ID:'fixture-access',R2_RESEARCH_SECRET_ACCESS_KEY:'fixture-secret'};
// Fixed diagnostic codes distinguish invalid fields without disclosing their values.
for(const [override,code] of [
  [{R2_RESEARCH_ENDPOINT:'http://'+ 'a'.repeat(32)+'.r2.cloudflarestorage.com'},'ENDPOINT_PROTOCOL'],
  [{R2_RESEARCH_ENDPOINT:'https://example.invalid'},'ENDPOINT_HOST'],
  [{R2_RESEARCH_ENDPOINT:env.R2_RESEARCH_ENDPOINT+'/fenice-research'},'ENDPOINT_COMPONENTS'],
  [{R2_RESEARCH_ENDPOINT:env.R2_RESEARCH_ENDPOINT+'?x=fixture'},'ENDPOINT_COMPONENTS'],
  [{R2_RESEARCH_BUCKET_NAME:'fenice-research '},'BUCKET'],
  [{R2_RESEARCH_ACCESS_KEY_ID:' '},'ACCESS_KEY'],
  [{R2_RESEARCH_SECRET_ACCESS_KEY:''},'SECRET_KEY'],
  [{R2_ACCESS_KEY_ID:env.R2_RESEARCH_ACCESS_KEY_ID},'SHARED_CREDENTIAL'],
  [{R2_BACKUP_SECRET_ACCESS_KEY:env.R2_RESEARCH_SECRET_ACCESS_KEY},'SHARED_CREDENTIAL'],
]){
  for(const allowDiagnosticProbe of [false,true]){
    assert.throws(()=>createResearchR2Transport({...env,...override},{allowDiagnosticProbe}),
      error=>error.message==='RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_'+code);
  }
}
const normal=createResearchR2Transport(env), diagnostic=createResearchR2Transport(env,{allowDiagnosticProbe:true});
await assert.rejects(()=>normal({method:'GET',key:'research-snapshots/v1/diagnostics/'+id+'.json'}),/KEY_INVALID/);
await assert.rejects(()=>diagnostic({method:'GET',key:'research-snapshots/v1/shadow/foundation/latest.json'}),/DIAGNOSTIC_KEY_REQUIRED/);
await assert.rejects(()=>diagnostic({method:'DELETE',key:'research-snapshots/v1/diagnostics/'+id+'.json'}),/REQUEST_INVALID/);
// Guard against reintroducing a commit-message trigger or push execution.
const workflow=readFileSync(new URL('../.github/workflows/terminal-research-safety.yml',import.meta.url),'utf8');
const probe=workflow.split('\n  real-research-r2-probe:\n')[1];
assert.ok(probe,'real probe job required');
const gate=probe.split('    runs-on:')[0];
assert.match(gate,/github\.ref == 'refs\/heads\/main'/);
assert.match(gate,/github\.event_name == 'workflow_dispatch' && inputs\.research_r2_probe == true/);
assert.doesNotMatch(gate,/head_commit|github\.event_name == 'push'|\|\|/);
const runner=readFileSync(new URL('./run-research-r2-provider-diagnostic.mjs',import.meta.url),'utf8');
assert.match(runner,/env\.GITHUB_EVENT_NAME!=='workflow_dispatch'/);
console.log('PASS synthetic Research R2 provider diagnostic; no provider or PAPER evidence');
