// Real provider diagnostic, not market evidence or a production shadow publication.
// Only one tiny disposable diagnostic object per explicitly authorized invocation.
import {createHash,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createResearchR2Transport} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const fail=code=>{throw Error('RESEARCH_R2_DIAGNOSTIC_'+code);};
const validTag=tag=>typeof tag==='string'&&/^"[A-Za-z0-9._:+/=~-]{1,254}"$/.test(tag);
export async function runResearchR2ProviderDiagnostic({request,id=randomBytes(16).toString('hex')}={}){
  if(typeof request!=='function'||typeof id!=='string'||!/^[a-f0-9]{32}$/.test(id))fail('INPUT');
  const key='research-snapshots/v1/diagnostics/'+id+'.json';
  const get=()=>request({method:'GET',key});
  const put=(body,condition)=>request({method:'PUT',key,body,condition});
  const body=(phase,writer)=>JSON.stringify({schema:1,kind:'FENICE_RESEARCH_R2_DIAGNOSTIC',id,phase,writer,marketProof:false,certificationCredit:0})+'\n';
  const read=async expected=>{
    const found=await get();
    if(found?.status!==200||!validTag(found.etag)||!Buffer.isBuffer(found.body)||found.body.length>1024||
      found.body.length!==Buffer.byteLength(expected)||hash(found.body)!==hash(expected))fail('SHA256_READBACK');
    return found;
  };
  const race=async (bodies,condition)=>{
    const results=await Promise.all(bodies.map(b=>put(b,condition)));
    const statuses=results.map(r=>r?.status);
    if(statuses.filter(x=>x===200).length!==1||statuses.filter(x=>x===412).length!==1)fail('ATOMIC_CONDITION');
    return bodies[statuses.indexOf(200)];
  };
  if((await get())?.status!==404)fail('NEW_KEY_NOT_ABSENT');
  const first=await race([body(1,'A'),body(1,'B')],{'if-none-match':'*'});
  const initial=await read(first);
  if((await put(first,{'if-none-match':'*'}))?.status!==412)fail('REPLAY_NOT_REJECTED');
  const second=await race([body(2,'A'),body(2,'B')],{'if-match':initial.etag});
  const updated=await read(second);
  if(updated.etag===initial.etag)fail('VERSION_NOT_ADVANCED');
  if((await put(body(3,'stale'),{'if-match':initial.etag}))?.status!==412)fail('STALE_CAS_NOT_REJECTED');
  const final=await read(second);
  if(final.etag!==updated.etag)fail('FINAL_VERSION_CHANGED');
  return {state:'RESEARCH_R2_PROVIDER_DIAGNOSTIC_PASS',sha256:hash(final.body),readback:true,
    atomicCreate:true,atomicCas:true,replayRejected:true,staleCasRejected:true,
    requestCount:10,researchOnly:true,marketProof:false,certificationCredit:0,liveTradingAllowed:false};
}

async function main(){
  const env=process.env;
  const checkout=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  if(env.FENICE_RESEARCH_R2_DIAGNOSTIC_RUN!=='true'||env.GITHUB_ACTIONS!=='true'||
    env.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'||env.GITHUB_REF!=='refs/heads/main'||
    !['push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)||checkout!==env.GITHUB_SHA||
    !/^[a-f0-9]{40}$/.test(checkout))fail('UNTRUSTED_RUNNER');
  const request=createResearchR2Transport(env,{allowDiagnosticProbe:true});
  console.log(JSON.stringify(await runResearchR2ProviderDiagnostic({request})));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(error=>{
    const message=String(error?.message??'');
    // Only fixed diagnostic codes, never provider payloads or credentials.
    console.error(/^RESEARCH_R2_[A-Z0-9_]+$/.test(message)?message:'RESEARCH_R2_DIAGNOSTIC_FAILED');
    process.exitCode=1;
  });
}
