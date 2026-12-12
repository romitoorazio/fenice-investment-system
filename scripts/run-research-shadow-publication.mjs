import {verifyFoundationInput,requireFoundationInputProof,TERMINAL_FOUNDATION_FILES} from '../lib/intelligence/research-foundation-consumer.mjs';
// Explicit, research-only adapter for future protected scheduled workflow steps.
// No execution on import, no fallback to PAPER storage, no GitHub writes.
import {readFile,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {createResearchRunAuthenticator,createResearchShadowStore} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';

import {researchSnapshotFileMaxBytes,FOUNDATION_DIAGNOSTIC_FILES} from '../lib/intelligence/research-snapshot-contract.mjs';

const NAMES=Object.freeze({
  foundation:Object.freeze(['latest-snapshot.json','source-health.json','fundamental-research.json']),
  terminal:Object.freeze(['terminal-intelligence.json','terminal-alerts.json','terminal-state.json','investment-committee.json','calibration-analysis.json'])
});
const fail=code=>{throw Error('RESEARCH_SHADOW_RUNNER_'+code);};
const id=value=>{const n=Number(value);if(!Number.isSafeInteger(n)||n<=0||String(n)!==String(value))fail('RUN_ID_INVALID');return n;};
const iso=value=>{if(typeof value!=='string'||!Number.isFinite(Date.parse(value)))fail('TIMESTAMP_INVALID');return new Date(value).toISOString();};
const sha=value=>{if(typeof value!=='string'||!/^[a-f0-9]{40}$/.test(value))fail('SHA_INVALID');return value;};

export function buildScheduledResearchOrigin({producer,env,eventPayload,checkoutSha,generatedAt}={}){
  if(!Object.hasOwn(NAMES,producer)||env?.GITHUB_REPOSITORY!=='romitoorazio/fenice-investment-system'
    ||env.GITHUB_REF!=='refs/heads/main'||sha(checkoutSha)!==sha(env.GITHUB_SHA))fail('RUNNER_CONTEXT_INVALID');
  const event=env.GITHUB_EVENT_NAME;
  const origin={producer,commit:checkoutSha,runId:id(env.GITHUB_RUN_ID),runAttempt:id(env.GITHUB_RUN_ATTEMPT),generatedAt:iso(generatedAt),event};
  if(producer==='foundation'){
    if(event!=='schedule')fail('EVENT_NOT_ELIGIBLE');
  }else{
    const p=eventPayload?.workflow_run;
    const legacyRecovery=env.FENICE_RESEARCH_FAILED_LEGACY_SHADOW==='true'&&
      env.FENICE_RESEARCH_SHADOW_ENABLED==='true'&&env.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED==='true';
    if(event!=='workflow_run'||eventPayload?.action!=='completed'||p?.event!=='schedule'
      ||p?.status!=='completed'||p?.conclusion!==(legacyRecovery?'failure':'success'))fail('EVENT_NOT_ELIGIBLE');
    origin.upstream={runId:id(p.id),runAttempt:id(p.run_attempt),commit:sha(p.head_sha),event:'schedule',completedAt:iso(p.updated_at)};
  }
  return origin;
}

export async function publishScheduledResearchSnapshot({producer,env=process.env,checkoutSha,eventPayload,clock=()=>Date.now(),readData,transport,fetchImpl}={}){
  if(env.FENICE_RESEARCH_SHADOW_ENABLED!=='true')fail('NOT_ENABLED');
  if(typeof env.GITHUB_TOKEN!=='string'||!env.GITHUB_TOKEN.trim())fail('ACTIONS_TOKEN_REQUIRED');
  const startedReading=clock();
  const origin=buildScheduledResearchOrigin({producer,env,eventPayload,checkoutSha,generatedAt:new Date(startedReading).toISOString()});
  const files=Object.create(null);
  let earliest=Infinity;
  const names=producer==='foundation'&&env.FENICE_RESEARCH_FOUNDATION_DIAGNOSTICS_ENABLED==='true'
    ?[...NAMES.foundation,...FOUNDATION_DIAGNOSTIC_FILES]:NAMES[producer];
  for(const name of names){
    const bytes=await readData(name);
    if(!Buffer.isBuffer(bytes)||bytes.length<2||bytes.length>researchSnapshotFileMaxBytes(name))fail('DATA_SIZE_INVALID');
    try{files[name]=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{fail('DATA_UTF8_INVALID');}
    let payload;try{payload=JSON.parse(files[name]);}catch{fail('DATA_JSON_INVALID');}
    const timestamp=payload?.generatedAt;
    if(typeof timestamp!=='string'||!Number.isFinite(Date.parse(timestamp))||Date.parse(timestamp)>clock())fail('DATA_TIMESTAMP_INVALID');
    earliest=Math.min(earliest,Date.parse(timestamp));
  }
  // The oldest produced file is the conservative timestamp for the bundle.
  // The Actions authenticator rejects it if it predates the current run.
  // Retrying identical data in the same attempt preserves the manifest digest.
  origin.generatedAt=new Date(earliest).toISOString();
  const authenticateRun=createResearchRunAuthenticator({env,checkoutSha,eventPayload,token:env.GITHUB_TOKEN,fetchImpl,clock});
  // A green Foundation workflow may have a failed optional shadow step.
  // Never publish downstream shadow evidence without the exact upstream R2
  // manifest and all its objects having passed integrity readback.
  const store=createResearchShadowStore({env,transport,authenticateOrigin:async claim=>{
    if(await authenticateRun(claim)!==true)return false;
    if(claim.producer==='terminal'){
      const foundation=await store.read('foundation');
      const actual=foundation&&JSON.parse(foundation.snapshot.body).origin;
      const upstream=claim.upstream;
      if(!actual||actual.runId!==upstream.runId||actual.runAttempt!==upstream.runAttempt
        ||actual.commit!==upstream.commit||actual.event!=='schedule'
        ||Date.parse(actual.generatedAt)>Date.parse(upstream.completedAt))
        fail('UPSTREAM_SHADOW_UNCONFIRMED');
      // When the independent consumer experiment is selected, presence alone is insufficient.
      const expected=env.FENICE_RESEARCH_FOUNDATION_DIGEST;
      if(env.FENICE_RESEARCH_FAILED_LEGACY_SHADOW==='true'&&(!expected||env.FENICE_RESEARCH_FOUNDATION_INPUT_REQUIRED!=='true'))fail('CONSUMPTION_REQUIRED');
      if(env.FENICE_RESEARCH_FOUNDATION_INPUT_REQUIRED==='true'||expected){
        const input=verifyFoundationInput(foundation.snapshot,expected,{upstream,now:clock()});
        for(const name of ['terminal-intelligence.json','investment-committee.json'])
          requireFoundationInputProof(JSON.parse(files[name]).foundationInput,input,TERMINAL_FOUNDATION_FILES);
      }
    }
    return true;
  }});
  const result=await store.publish({origin,files,now:new Date(clock()).toISOString(),maxAgeMs:(producer==='foundation'?45:25)*60*1000});
  if(!['SHADOW_PUBLISHED_VERIFIED','NOOP'].includes(result.status))fail('PUBLICATION_NOT_CONFIRMED');
  return {status:result.status,digest:result.digest,producer,marketProof:false,certificationCredit:0,liveTradingAllowed:false};
}

// Diagnostics must never print exception text, URLs, paths, headers, or credentials.
const SAFE_DIAGNOSTIC_CODES=new Set([
  ...['RUN_ID_INVALID','TIMESTAMP_INVALID','SHA_INVALID','RUNNER_CONTEXT_INVALID','EVENT_NOT_ELIGIBLE',
    'NOT_ENABLED','ACTIONS_TOKEN_REQUIRED','DATA_SIZE_INVALID','DATA_UTF8_INVALID','DATA_JSON_INVALID',
    'DATA_TIMESTAMP_INVALID','UPSTREAM_SHADOW_UNCONFIRMED','CONSUMPTION_REQUIRED','PUBLICATION_NOT_CONFIRMED',
    'FILE_INVALID','PRODUCER_INVALID'].map(code=>'RESEARCH_SHADOW_RUNNER_'+code),
  ...['PRODUCER_INVALID','DIGEST_INVALID','DIAGNOSTIC_KEY_REQUIRED','KEY_INVALID','UTF8_INVALID','JSON_INVALID',
    'SCOPE_CONFLICT','CONFIG_REQUIRED','CONFIG_ISOLATION_REQUIRED_ENDPOINT_PROTOCOL',
    'CONFIG_ISOLATION_REQUIRED_ENDPOINT_HOST','CONFIG_ISOLATION_REQUIRED_ENDPOINT_COMPONENTS',
    'CONFIG_ISOLATION_REQUIRED_BUCKET','CONFIG_ISOLATION_REQUIRED_ACCESS_KEY','CONFIG_ISOLATION_REQUIRED_SECRET_KEY',
    'CONFIG_ISOLATION_REQUIRED_SHARED_CREDENTIAL','ECONOMIC_LAB_KEY_REQUIRED','REQUEST_INVALID','TRANSPORT_FAILED',
    'AUTHENTICATOR_REQUIRED','READ_REJECTED','BODY_LIMIT','WRITE_AMBIGUOUS_RELOAD_REQUIRED',
    'IMMUTABLE_READBACK_MISMATCH','POINTER_INVALID','MANIFEST_MISSING_OR_CORRUPT','MANIFEST_SCOPE_INVALID',
    'ENTRY_INVALID','OBJECT_MISSING_OR_CORRUPT','FILE_SET_INVALID','ORIGIN_NOT_AUTHENTICATED',
    'POINTER_READBACK_UNCONFIRMED'].map(code=>'RESEARCH_R2_'+code),
  ...['ORIGIN_INVALID','UPSTREAM_INVALID','BODY_LIMIT','JSON_INVALID','JSON_SHAPE','FILE_SET_INVALID',
    'MANIFEST_HASH','MANIFEST_JSON','MANIFEST_MISMATCH','CLOCK_INVALID','CANDIDATE_STALE_OR_FUTURE',
    'VERSION_INVALID','PRODUCER_MISMATCH','RUN_CONFLICT','NON_MONOTONIC'].map(code=>'RESEARCH_SNAPSHOT_'+code),
  ...['DIGEST_MISMATCH','ORIGIN_INVALID','UPSTREAM_MISMATCH','STALE_OR_FUTURE','SHAPE_INVALID',
    'PROOF_INVALID','PROOF_FILE_INVALID','CONSUMPTION_UNCONFIRMED','CONFIG_INCOMPLETE','BUNDLE_SIZE']
    .map(code=>'RESEARCH_FOUNDATION_INPUT_'+code)
]);
export function researchShadowDiagnostic(error){
  if(typeof error?.message==='string'&&SAFE_DIAGNOSTIC_CODES.has(error.message))return error.message;
  if(error?.code==='ENOENT')return 'RESEARCH_SHADOW_INPUT_MISSING';
  if(error?.code==='EACCES'||error?.code==='EPERM')return 'RESEARCH_SHADOW_INPUT_ACCESS_DENIED';
  return 'RESEARCH_SHADOW_UNCLASSIFIED';
}

async function boundedRead(url,max){
  const info=await stat(url);
  if(!info.isFile()||info.size>max)fail('FILE_INVALID');
  const bytes=await readFile(url);
  if(bytes.length>max)fail('FILE_INVALID');
  return bytes;
}
async function main(){
  const producer=process.argv[2];
  if(process.argv.length!==3||!Object.hasOwn(NAMES,producer))fail('PRODUCER_INVALID');
  const checkoutSha=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8',cwd:new URL('../',import.meta.url),stdio:['ignore','pipe','ignore']}).trim();
  const eventPayload=producer==='terminal'?JSON.parse(await boundedRead(process.env.GITHUB_EVENT_PATH,1_000_000)):undefined;
  const result=await publishScheduledResearchSnapshot({producer,checkoutSha,eventPayload,
    readData:name=>boundedRead(new URL('../data/'+name,import.meta.url),researchSnapshotFileMaxBytes(name))});
  console.log(JSON.stringify(result));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  main().catch(error=>{console.error('RESEARCH_SHADOW_RUNNER_FAILED (no publication confirmation)');console.error('RESEARCH_SHADOW_DIAGNOSTIC '+researchShadowDiagnostic(error));process.exitCode=1;});
}
