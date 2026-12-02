// Research-only durable pending handoff. No PAPER journal or broker writes.
import {createHash} from 'node:crypto';
import {readFile,mkdir,writeFile,appendFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createResearchR2Transport} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';

export const KEY='v7-outcomes/v1/pending.json';
export const FILES=['v7-decision-outcomes.json','v7-decision-outcomes-ledger.json'];
const MAX=64*1024*1024;
const hash=x=>createHash('sha256').update(x).digest('hex');
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const tag=x=>typeof x==='string'&&/^"[A-Za-z0-9._:+/=~-]{1,254}"$/.test(x);
const fail=code=>{throw Error('V7_DURABLE_HANDOFF_'+code);};
function validate(bundle){
  const m=bundle?.manifest, files=bundle?.files;
  if(bundle?.version!==1||m?.version!==1||m.kind!=='V7_RESEARCH_PROTECTED_HANDOFF'||
    m.researchOnly!==true||m.publicationConfirmed!==false||m.certificationCredit!==0||m.liveTradingAllowed!==false||
    !/^[a-f0-9]{40}$/.test(m.baseCommit??'')||!['schedule','push','workflow_dispatch'].includes(m.event)||
    !/^[1-9]\d*$/.test(m.runId??'')||! /^[1-9]\d*$/.test(m.runAttempt??'')||
    !Array.isArray(m.files)||m.files.length!==2||!files||Object.keys(files).length!==2)fail('MANIFEST_INVALID');
  const data=FILES.map((name,i)=>{
    const entry=m.files[i],body=files[name];
    if(entry?.name!==name||typeof body!=='string'||!digest(entry.baseSha256)||entry.sha256!==hash(body)||
      entry.size!==Buffer.byteLength(body))fail('INTEGRITY_INVALID');
    let parsed;try{parsed=JSON.parse(body);}catch{fail('JSON_INVALID');}
    for(const flag of ['modifiesV6DecisionLedger','executionEligible','paperCertificationEligible','brokerSubmissionAllowed','liveTradingAllowed'])
      if(parsed?.isolation?.[flag]!==false)fail('ISOLATION_INVALID');
    return parsed;
  });
  const [report,ledger]=data;
  const edge=report.researchEdge?.isolation;
  if(edge?.researchOnly!==true||['feedsV6CalibrationPolicy','modifiesPaperEvidence','changesCommitteeDecisions','executionEligible','paperCertificationEligible','brokerSubmissionAllowed','liveTradingAllowed'].some(flag=>edge[flag]!==false))fail('EDGE_ISOLATION_INVALID');
  if(!Array.isArray(ledger.records)||ledger.recordCount!==ledger.records.length||report.ledgerRecordCount!==ledger.recordCount||
    report.methodology?.feedsV6CalibrationPolicy!==false||report.researchEdge?.hasVerifiedProfit!==false)fail('COUNT_OR_POLICY_INVALID');
  return bundle;
}
const matches=(bundle,baseline)=>bundle.manifest.files.every(x=>baseline[x.name]===x.sha256);
export function createHandoffStore(transport){
  async function read(){
    const r=await transport({method:'GET',key:KEY});
    if(r?.status===404)return null;
    if(r?.status!==200||!tag(r.etag)||!Buffer.isBuffer(r.body)||r.body.length>MAX)fail('READ_REJECTED');
    let bundle;try{bundle=JSON.parse(r.body);}catch{fail('JSON_INVALID');}
    return {bundle:validate(bundle),version:r.etag,body:r.body};
  }
  return {
    async pending(baseline){
      if(!FILES.every(n=>digest(baseline?.[n])))fail('BASELINE_INVALID');
      const current=await read();
      return current&&!matches(current.bundle,baseline)?current.bundle:null;
    },
    async persist(bundle){
      validate(bundle);
      const body=Buffer.from(JSON.stringify(bundle));
      if(body.length>MAX)fail('BODY_LIMIT');
      const baseline=Object.fromEntries(bundle.manifest.files.map(e=>[e.name,e.baseSha256]));
      const previous=await read();
      if(previous?.body.equals(body))return 'NOOP';
      if(previous&&!matches(previous.bundle,baseline))fail('PENDING_PUBLICATION');
      const condition=previous?{'if-match':previous.version}:{'if-none-match':'*'};
      const put=await transport({method:'PUT',key:KEY,body,condition});
      if(put?.status!==200)fail('CAS_OR_WRITE_RELOAD_REQUIRED');
      const confirmed=await read();
      if(!confirmed?.body.equals(body))fail('READBACK_UNCONFIRMED');
      return 'PENDING_DURABLY_STORED';
    }
  };
}
// Reject queued/re-run attempts based on an obsolete protected main.
export async function assertCurrentMain({checkout,token,fetchImpl=globalThis.fetch}={}){
  if(typeof checkout!=='string'||! /^[a-f0-9]{40}$/.test(checkout)||
    typeof token!=='string'||!token.trim())fail('MAIN_AUTH_REQUIRED');
  let res;
  try{
    res=await fetchImpl('https://api.github.com/repos/romitoorazio/fenice-investment-system/git/ref/heads/main',{
      headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'},
      redirect:'error',signal:AbortSignal.timeout(8000)});
    if(!res.ok)fail('MAIN_READ_FAILED');
    const ref=await res.json();
    if(ref?.ref!=='refs/heads/main'||ref.object?.type!=='commit'||ref.object?.sha!==checkout)fail('MAIN_STALE');
  }catch(e){
    if(['V7_DURABLE_HANDOFF_MAIN_READ_FAILED','V7_DURABLE_HANDOFF_MAIN_STALE'].includes(e?.message))throw e;
    fail('MAIN_READ_FAILED');
  }
}

async function main(){
  const env=process.env,mode=process.argv[2],archive=process.argv[3];
  const checkout=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  if(env.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'||env.GITHUB_REF!=='refs/heads/main'||
    checkout!==env.GITHUB_SHA||!['schedule','push','workflow_dispatch'].includes(env.GITHUB_EVENT_NAME)||
    !archive||!['prepare','persist'].includes(mode))fail('CONTEXT_INVALID');
  await assertCurrentMain({checkout,token:env.GITHUB_TOKEN});
  const store=createHandoffStore(createResearchR2Transport(env,{v7HandoffOnly:true}));
  if(mode==='prepare'){
    const baseline=Object.fromEntries(await Promise.all(FILES.map(async n=>[n,hash(await readFile(join('data',n)))])));
    const pending=await store.pending(baseline);
    if(pending){
      await mkdir(archive,{recursive:true});
      for(const name of FILES)await writeFile(join(archive,name),pending.files[name]);
      await writeFile(join(archive,'manifest.json'),JSON.stringify(pending.manifest,null,2)+'\n');
    }
    await appendFile(env.GITHUB_OUTPUT,'pending='+Boolean(pending)+'\n');
    console.log(pending?'V7_DURABLE_HANDOFF_PENDING_REEXPORTED':'V7_DURABLE_HANDOFF_BASELINE_CLEAR');
  }else{
    const manifest=JSON.parse(await readFile(join(archive,'manifest.json'),'utf8'));
    if(manifest.baseCommit!==checkout||manifest.runId!==env.GITHUB_RUN_ID||manifest.runAttempt!==env.GITHUB_RUN_ATTEMPT||
      manifest.event!==env.GITHUB_EVENT_NAME)fail('ORIGIN_INVALID');
    const files=Object.fromEntries(await Promise.all(FILES.map(async n=>[n,await readFile(join(archive,n),'utf8')])));
    await assertCurrentMain({checkout,token:env.GITHUB_TOKEN});
    console.log(await store.persist({version:1,manifest,files}));
  }
}

// Only exact internal codes may reach Actions logs. Never print raw errors, URLs,
// credentials, filenames or stacks. Keep the existing fail-closed exit status.
const SAFE_HANDOFF_ERRORS=new Set([
  "V7_DURABLE_HANDOFF_MANIFEST_INVALID",
  "V7_DURABLE_HANDOFF_INTEGRITY_INVALID",
  "V7_DURABLE_HANDOFF_JSON_INVALID",
  "V7_DURABLE_HANDOFF_ISOLATION_INVALID",
  "V7_DURABLE_HANDOFF_EDGE_ISOLATION_INVALID",
  "V7_DURABLE_HANDOFF_COUNT_OR_POLICY_INVALID",
  "V7_DURABLE_HANDOFF_READ_REJECTED",
  "V7_DURABLE_HANDOFF_BASELINE_INVALID",
  "V7_DURABLE_HANDOFF_BODY_LIMIT",
  "V7_DURABLE_HANDOFF_PENDING_PUBLICATION",
  "V7_DURABLE_HANDOFF_CAS_OR_WRITE_RELOAD_REQUIRED",
  "V7_DURABLE_HANDOFF_READBACK_UNCONFIRMED",
  "V7_DURABLE_HANDOFF_MAIN_AUTH_REQUIRED",
  "V7_DURABLE_HANDOFF_MAIN_READ_FAILED",
  "V7_DURABLE_HANDOFF_MAIN_STALE",
  "V7_DURABLE_HANDOFF_CONTEXT_INVALID",
  "V7_DURABLE_HANDOFF_ORIGIN_INVALID",
  "RESEARCH_R2_CONFIG_REQUIRED",
  "RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ENDPOINT_PROTOCOL",
  "RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ENDPOINT_HOST",
  "RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ENDPOINT_COMPONENTS",
  "RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_BUCKET",
  "RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_ACCESS_KEY",
  "RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_SECRET_KEY",
  "RESEARCH_R2_CONFIG_ISOLATION_REQUIRED_SHARED_CREDENTIAL",
  "RESEARCH_R2_SCOPE_CONFLICT",
  "RESEARCH_R2_V7_HANDOFF_KEY_REQUIRED",
  "RESEARCH_R2_REQUEST_INVALID",
  "RESEARCH_R2_TRANSPORT_FAILED"
]);
export function safeHandoffDiagnostic(error){
  if(error instanceof Error&&SAFE_HANDOFF_ERRORS.has(error.message))return error.message;
  if(error instanceof Error&&error.code==='ENOENT')return 'V7_DURABLE_HANDOFF_FILE_MISSING';
  if(error instanceof Error&&['EACCES','EPERM'].includes(error.code))return 'V7_DURABLE_HANDOFF_FILE_PERMISSION';
  return 'V7_DURABLE_HANDOFF_UNCLASSIFIED';
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(error=>{console.error(safeHandoffDiagnostic(error));console.error('V7_DURABLE_HANDOFF_FAILED_CLOSED');process.exitCode=1;});
}
