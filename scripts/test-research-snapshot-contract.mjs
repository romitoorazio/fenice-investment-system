import {foundationConsumptionDiagnostic} from './stage-research-foundation-input.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {buildResearchSnapshot,verifyResearchSnapshot,planResearchShadowAdvance} from '../lib/intelligence/research-snapshot-contract.mjs';
const origin={producer:'foundation',commit:'a'.repeat(40),runId:123,runAttempt:1,generatedAt:'2026-12-01T19:00:00.000Z',event:'schedule'};
const files={'latest-snapshot.json':'{"a":1}','source-health.json':'{"sources":[]}', 'fundamental-research.json':'{"companies":[]}'};
const a=buildResearchSnapshot({origin,files});
assert.deepEqual(verifyResearchSnapshot({...a,files}),a.manifest);
assert.equal(buildResearchSnapshot({origin,files}).digest,a.digest);
assert.equal(a.manifest.marketProof,false);
assert.equal(a.manifest.liveTradingAllowed,false);
assert.throws(()=>buildResearchSnapshot({origin,files:{...files,'paper-ledger.json':'{}'}}),/FILE_SET/);
assert.throws(()=>buildResearchSnapshot({origin:{...origin,producer:'__proto__'},files}),/ORIGIN/);
assert.throws(()=>buildResearchSnapshot({origin:{...origin,runId:0},files}),/ORIGIN/);
assert.throws(()=>buildResearchSnapshot({origin,files:{...files,'source-health.json':'bad'}}),/JSON/);
assert.throws(()=>verifyResearchSnapshot({...a,files:{...files,'source-health.json':'{}'}}),/MANIFEST_MISMATCH/);
const body=JSON.stringify({...a.manifest,marketProof:true})+'\n';
assert.throws(()=>verifyResearchSnapshot({body,digest:createHash('sha256').update(body).digest('hex'),files}),/MANIFEST_MISMATCH/);
assert.throws(()=>verifyResearchSnapshot({...a,digest:'0'.repeat(64),files}),/MANIFEST_HASH/);
const candidate={...a,files};
const now='2026-12-01T19:10:00.000Z',maxAgeMs=900000;
const advance=(c,current=null)=>planResearchShadowAdvance({candidate:c,current,now,maxAgeMs});
assert.equal(advance(candidate).action,'ADVANCE');
assert.equal(advance(candidate).expectedVersion,null);
const current={snapshot:candidate,version:'opaque-storage-version'};
assert.equal(advance(candidate,current).action,'NOOP');
const newer={...buildResearchSnapshot({origin:{...origin,runId:124,generatedAt:'2026-12-01T19:05:00.000Z'},files}),files};
assert.equal(advance(newer,current).expectedVersion,current.version);
assert.throws(()=>advance(candidate,{snapshot:newer,version:'v2'}),/NON_MONOTONIC/);
const changed={'latest-snapshot.json':'{"a":2}', 'source-health.json':files['source-health.json'],'fundamental-research.json':files['fundamental-research.json']};
assert.throws(()=>advance({...buildResearchSnapshot({origin,files:changed}),files:changed},current),/RUN_CONFLICT/);
assert.throws(()=>advance(candidate,{snapshot:candidate,version:''}),/VERSION_INVALID/);
assert.throws(()=>planResearchShadowAdvance({candidate,now,maxAgeMs:1}),/STALE_OR_FUTURE/);
assert.throws(()=>planResearchShadowAdvance({candidate,now:'2026-12-01T18:59:00.000Z',maxAgeMs}),/STALE_OR_FUTURE/);
const terminalFiles=Object.fromEntries(['terminal-intelligence.json','terminal-alerts.json','terminal-state.json','investment-committee.json','calibration-analysis.json'].map(n=>[n,'{}']));
const upstream={runId:122,runAttempt:1,commit:'b'.repeat(40),event:'schedule',completedAt:'2026-12-01T18:58:00.000Z'};
const terminalOrigin={...origin,producer:'terminal',event:'workflow_run',runId:125,upstream};
const terminal={...buildResearchSnapshot({origin:terminalOrigin,files:terminalFiles}),files:terminalFiles};
assert.throws(()=>buildResearchSnapshot({origin:{...terminalOrigin,upstream:{...upstream,event:'push'}},files:terminalFiles}),/UPSTREAM_INVALID/);
assert.throws(()=>buildResearchSnapshot({origin:{...terminalOrigin,upstream:undefined},files:terminalFiles}),/UPSTREAM_INVALID/);
assert.equal(advance(terminal).key,'research-snapshots/v1/shadow/terminal/latest.json');
assert.throws(()=>advance(terminal,current),/PRODUCER_MISMATCH/);
console.log('Research-only snapshot contract and shadow transition: PASS');

import {createResearchShadowStore,createResearchR2Transport,createResearchRunAuthenticator} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';
const storeObjects=new Map(),writes=[];
let versionCounter=0,conflict=false,failImmutable=false;
const fakeTransport=async ({method,key,body,condition={}})=>{
  const prior=storeObjects.get(key);
  if(method==='GET')return prior?{status:200,etag:prior.etag,body:Buffer.from(prior.body)}:{status:404};
  writes.push({key,condition});
  assert.equal(method,'PUT');
  assert.equal(Object.keys(condition).length,1);
  assert.match(key,/^research-snapshots\/v1\//);
  if(conflict&&key.includes('/shadow/'))return {status:412};
  if(failImmutable&&key.includes('/objects/'))return {status:503};
  if(condition['if-none-match']==='*'&&prior)return {status:412};
  if(condition['if-match']&&condition['if-match']!==prior?.etag)return {status:412};
  storeObjects.set(key,{etag:'"v'+(++versionCounter)+'"',body:Buffer.from(body)});
  return {status:200};
};
assert.throws(()=>createResearchShadowStore({transport:fakeTransport}),/AUTHENTICATOR_REQUIRED/);
assert.throws(()=>createResearchR2Transport({}),/CONFIG_REQUIRED/);
assert.throws(()=>createResearchR2Transport({R2_RESEARCH_ENDPOINT:'https://'+ 'a'.repeat(32)+'.r2.cloudflarestorage.com',R2_RESEARCH_BUCKET_NAME:'fenice-private-storage',R2_RESEARCH_ACCESS_KEY_ID:'test',R2_RESEARCH_SECRET_ACCESS_KEY:'test'}),/ISOLATION_REQUIRED/);
const store=createResearchShadowStore({transport:fakeTransport,authenticateOrigin:async o=>o.commit===origin.commit});
const publish=(o=origin,f=files)=>store.publish({origin:o,files:f,now,maxAgeMs});
assert.equal(await store.read('foundation'),null);
await assert.rejects(()=>store.read('paper'),/PRODUCER_INVALID/);
await assert.rejects(()=>publish({...origin,event:'push'}),/ORIGIN_NOT_AUTHENTICATED/);
await assert.rejects(()=>publish({...origin,commit:'b'.repeat(40)}),/ORIGIN_NOT_AUTHENTICATED/);
assert.equal(writes.length,0);
failImmutable=true;
await assert.rejects(()=>publish(),/WRITE_AMBIGUOUS/);
assert.equal(await store.read('foundation'),null);
failImmutable=false;
assert.equal((await publish()).status,'SHADOW_PUBLISHED_VERIFIED');
const first=await store.read('foundation');
assert.equal(first.snapshot.digest,a.digest);
assert.equal(writes.at(-1).condition['if-none-match'],'*');
const nWrites=writes.length;
assert.equal((await publish()).status,'NOOP');
assert.equal(writes.length,nWrites);
const nextOrigin={...origin,runId:124,generatedAt:'2026-12-01T19:05:00.000Z'};
conflict=true;
assert.equal((await publish(nextOrigin)).status,'CAS_CONFLICT_RELOAD_REQUIRED');
assert.equal((await store.read('foundation')).snapshot.digest,a.digest);
conflict=false;
assert.equal((await publish(nextOrigin)).status,'SHADOW_PUBLISHED_VERIFIED');
assert.equal(writes.at(-1).condition['if-match'],first.version);
assert.equal((await store.read('foundation')).snapshot.digest,newer.digest);
await assert.rejects(()=>publish(),/NON_MONOTONIC/);
assert.equal(await store.read('terminal'),null);
const object=a.manifest.entries[0].key,oldObject=storeObjects.get(object);
storeObjects.set(object,{...oldObject,body:Buffer.from('{}')});
await assert.rejects(()=>store.read('foundation'),/OBJECT_MISSING_OR_CORRUPT/);
storeObjects.set(object,oldObject);
assert.equal((await store.read('foundation')).snapshot.digest,newer.digest);
console.log('Research-only R2 shadow storage, conditional CAS, readback and failure isolation (synthetic transport): PASS');

 // An authenticated downstream event is not a direct schedule or market proof.
const repo='romitoorazio/fenice-investment-system';
const record=(o,workflowPath,fields={})=>({id:o.runId,run_attempt:o.runAttempt,head_sha:o.commit,event:o.event,
  path:workflowPath,head_branch:'main',repository:{full_name:repo},head_repository:{full_name:repo},...fields});
const foundationPath='.github/workflows/autonomy.yml',terminalPath='.github/workflows/terminal.yml';
const prior=record(upstream,foundationPath,{status:'completed',conclusion:'success',updated_at:upstream.completedAt});
const currentRun=record(terminalOrigin,terminalPath,{status:'in_progress',run_started_at:'2026-12-01T18:59:00Z'});
const env={GITHUB_REPOSITORY:repo,GITHUB_REF:'refs/heads/main',GITHUB_EVENT_NAME:'workflow_run',GITHUB_RUN_ID:'125',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:terminalOrigin.commit};
const responses=new Map([[125,currentRun],[122,prior]]);
const fetchImpl=async(url,options)=>{
  assert.match(url,/^https:\/\/api\.github\.com\/repos\/romitoorazio\/fenice-investment-system\/actions\/runs\/\d+\/attempts\/1$/);
  assert.equal(options.redirect,'error');
  const id=Number(url.split('/').at(-3)),response=responses.get(id);
  return {ok:Boolean(response),json:async()=>response};
};
const eventPayload={action:'completed',workflow_run:prior};
const args={env,checkoutSha:terminalOrigin.commit,eventPayload,token:'synthetic-fixture-token',fetchImpl,clock:()=>Date.parse(now)};
const auth=createResearchRunAuthenticator(args);
assert.equal(await auth(terminalOrigin),true);
// Normal successful upstream must remain exact, even for one second of skew.
for(const delta of [-1000,1000]){
  responses.set(122,{...prior,updated_at:new Date(Date.parse(upstream.completedAt)+delta).toISOString()});
  assert.equal(await auth(terminalOrigin),false);
}
responses.set(122,prior);
assert.equal(await auth(terminalOrigin),true);
assert.equal(await createResearchRunAuthenticator({...args,checkoutSha:'c'.repeat(40)})(terminalOrigin),false);
assert.equal(await createResearchRunAuthenticator({...args,eventPayload:{...eventPayload,workflow_run:{...prior,event:'push'}}})(terminalOrigin),false);
assert.equal(await auth({...terminalOrigin,upstream:{...upstream,runAttempt:2}}),false);
responses.set(122,{...prior,conclusion:'failure'});
assert.equal(await auth(terminalOrigin),false);
responses.set(122,prior);
const failedPrior={...prior,conclusion:'failure'};
const recoveryEnv={...env,FENICE_RESEARCH_FAILED_LEGACY_SHADOW:'true',FENICE_RESEARCH_SHADOW_ENABLED:'true',FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED:'true'};
const recoveryEvent={...eventPayload,workflow_run:failedPrior};
const recoverySteps=[
  {name:'Validate generated files',number:1,status:'completed',conclusion:'success'},
  {name:'Publish foundation research snapshot to isolated R2 shadow',number:2,status:'completed',conclusion:'success'},
  {name:'Report unsuccessful research shadow publication',number:3,status:'completed',conclusion:'skipped'},
  {name:'Commit data history without touching PAPER state',number:4,status:'completed',conclusion:'failure'}
];
let recoveryJobs={total_count:1,jobs:[{name:'collect',run_id:upstream.runId,status:'completed',conclusion:'failure',steps:recoverySteps}]};
const recoveryFetch=async(url,options)=>{
  if(url.endsWith('/jobs?per_page=100')){
    assert.equal(url,'https://api.github.com/repos/'+repo+'/actions/runs/'+upstream.runId+'/attempts/'+upstream.runAttempt+'/jobs?per_page=100');
    return {ok:true,json:async()=>recoveryJobs};
  }
  return fetchImpl(url,options);
};
responses.set(122,failedPrior);
responses.set(125,{...currentRun,path:'.github/workflows/research-terminal-legacy-recovery.yml'});
const recoveryArgs={...args,env:recoveryEnv,eventPayload:recoveryEvent,fetchImpl:recoveryFetch};
const safeDenials=[];
const diagnosed=createResearchRunAuthenticator({...recoveryArgs,onDenied:code=>safeDenials.push(code)});
assert.equal(await diagnosed(terminalOrigin),true);
assert.deepEqual(safeDenials,[]);
// API shape from the real scheduled handoff: the later staging and retention
// succeeded, and only protected publication failed. No live run is replayed.
const fullSteps=[
 {name:'Collect and validate sources',number:7,status:'completed',conclusion:'success'},
 {...recoverySteps[0],number:8},{...recoverySteps[1],number:10},{...recoverySteps[2],number:11},
 {name:'Stage bounded Foundation research handoff',number:12,status:'completed',conclusion:'success'},
 {name:'Retain verified Foundation handoff before publication',number:13,status:'completed',conclusion:'success'},
 {...recoverySteps[3],number:14},
 {name:'Post Checkout repository',number:28,status:'completed',conclusion:'success'},
];
const baselineJobs=recoveryJobs;
recoveryJobs={...baselineJobs,jobs:[{...baselineJobs.jobs[0],steps:fullSteps}]};
assert.equal(await diagnosed(terminalOrigin),true);
recoveryJobs={...baselineJobs,jobs:[{...baselineJobs.jobs[0],steps:fullSteps.map(s=>s.number===11?{...s,conclusion:'success'}:s)}]};
assert.equal(await diagnosed(terminalOrigin),false);
assert.equal(safeDenials.pop(),'RESEARCH_AUTH_UPSTREAM_STEP_OUTCOME');
recoveryJobs=baselineJobs;
// Observed GitHub event/attempt reporting difference: exactly one second.
for(const delta of [-1000,1000]){
  responses.set(122,{...failedPrior,updated_at:new Date(Date.parse(upstream.completedAt)+delta).toISOString()});
  assert.equal(await diagnosed(terminalOrigin),true);
  assert.deepEqual(safeDenials,[]);
}
for(const delta of [-2000,2000,120000]){
  responses.set(122,{...failedPrior,updated_at:new Date(Date.parse(upstream.completedAt)+delta).toISOString()});
  assert.equal(await diagnosed(terminalOrigin),false);
  assert.equal(safeDenials.pop(),'RESEARCH_AUTH_UPSTREAM_ATTEMPT_CLOCK');
}
// Even within the one-second allowance, no completion after downstream start.
responses.set(125,{...currentRun,path:'.github/workflows/research-terminal-legacy-recovery.yml',run_started_at:upstream.completedAt});
responses.set(122,{...failedPrior,updated_at:new Date(Date.parse(upstream.completedAt)+1000).toISOString()});
assert.equal(await diagnosed(terminalOrigin),false);
assert.equal(safeDenials.pop(),'RESEARCH_AUTH_UPSTREAM_ATTEMPT_CLOCK');
responses.set(125,{...currentRun,path:'.github/workflows/research-terminal-legacy-recovery.yml'});
responses.set(122,failedPrior);
assert.equal(await createResearchRunAuthenticator({...recoveryArgs,fetchImpl:async()=>{throw Error('untrusted-private-response');},onDenied:code=>safeDenials.push(code)})(terminalOrigin),false);
assert.equal(safeDenials.pop(),'RESEARCH_AUTH_REQUEST_OR_RESPONSE_INVALID');
assert.equal(await createResearchRunAuthenticator(recoveryArgs)(terminalOrigin),true);
assert.equal(await createResearchRunAuthenticator({...recoveryArgs,env:{...recoveryEnv,FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED:'false'}})(terminalOrigin),false);
assert.equal(await createResearchRunAuthenticator({...args,eventPayload:recoveryEvent})(terminalOrigin),false);
const originalRecoveryJobs=recoveryJobs;
for(const steps of [
  recoverySteps.slice(0,3),
  recoverySteps.filter(s=>s.number!==3),
  recoverySteps.map(s=>s.number===2?{...s,conclusion:'failure'}:s),
  recoverySteps.map(s=>s.number===2?{...s,outcome:'failure'}:s),
  recoverySteps.map(s=>s.number===3?{...s,conclusion:'success'}:s),
  recoverySteps.map(s=>s.number===3?{...s,number:5}:s),
  [...recoverySteps,{name:'unexpected',number:5,status:'completed',conclusion:'failure'}]
]){
  recoveryJobs={...originalRecoveryJobs,jobs:[{...originalRecoveryJobs.jobs[0],steps}]};
  assert.equal(await createResearchRunAuthenticator(recoveryArgs)(terminalOrigin),false);
}
recoveryJobs=originalRecoveryJobs;
responses.set(125,currentRun);
assert.equal(await createResearchRunAuthenticator(recoveryArgs)(terminalOrigin),false);
responses.set(122,prior);
assert.equal(await createResearchRunAuthenticator(recoveryArgs)(terminalOrigin),false);
responses.set(125,{...currentRun,head_repository:{full_name:'other/repo'}});
assert.equal(await auth(terminalOrigin),false);
responses.set(125,currentRun);
const foundationRun=record(origin,foundationPath,{status:'in_progress',run_started_at:'2026-12-01T18:59:00Z'});
responses.set(123,foundationRun);
const foundationAuth=createResearchRunAuthenticator({...args,env:{...env,GITHUB_EVENT_NAME:'schedule',GITHUB_RUN_ID:'123'},checkoutSha:origin.commit});
assert.equal(await foundationAuth(origin),true);
assert.equal(await foundationAuth({...origin,event:'push'}),false);
const authenticatedStore=createResearchShadowStore({transport:fakeTransport,authenticateOrigin:auth});
await assert.rejects(()=>authenticatedStore.publish({origin:{...origin,producer:'terminal'},files:terminalFiles,now,maxAgeMs}),/ORIGIN_NOT_AUTHENTICATED/);
assert.equal((await authenticatedStore.publish({origin:terminalOrigin,files:terminalFiles,now,maxAgeMs})).status,'SHADOW_PUBLISHED_VERIFIED');
assert.deepEqual((await authenticatedStore.read('terminal')).snapshot.digest,terminal.digest);
console.log('Scheduled Foundation and authenticated downstream Terminal attempt (synthetic GitHub API): PASS');

 // An object with an extra BOM must not pass the stored-byte hash and size.
const terminalObject=terminal.manifest.entries[0].key, clean=storeObjects.get(terminalObject);
storeObjects.set(terminalObject,{...clean,body:Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),clean.body])});
await assert.rejects(()=>authenticatedStore.read('terminal'),/OBJECT_MISSING_OR_CORRUPT/);
storeObjects.set(terminalObject,clean);
const mutable={...files},laterOrigin={...origin,runId:126,generatedAt:'2026-12-01T19:07:00.000Z'};
const expected=buildResearchSnapshot({origin:laterOrigin,files:mutable});
const raceStore=createResearchShadowStore({transport:fakeTransport,authenticateOrigin:async()=>{mutable['latest-snapshot.json']='{"tampered":true}';return true;}});
assert.equal((await raceStore.publish({origin:laterOrigin,files:mutable,now,maxAgeMs})).digest,expected.digest);
assert.equal((await raceStore.read('foundation')).snapshot.files['latest-snapshot.json'],files['latest-snapshot.json']);
console.log('Byte integrity and asynchronous input mutation regression: PASS');

import {buildScheduledResearchOrigin,publishScheduledResearchSnapshot,researchShadowDiagnostic} from './run-research-shadow-publication.mjs';
assert.equal(researchShadowDiagnostic(Error('RESEARCH_R2_ORIGIN_NOT_AUTHENTICATED')),'RESEARCH_R2_ORIGIN_NOT_AUTHENTICATED');
assert.equal(researchShadowDiagnostic(Error('RESEARCH_SHADOW_RUNNER_DATA_TIMESTAMP_INVALID')),'RESEARCH_SHADOW_RUNNER_DATA_TIMESTAMP_INVALID');
assert.equal(researchShadowDiagnostic(Error('RESEARCH_FOUNDATION_INPUT_DIGEST_MISMATCH')),'RESEARCH_FOUNDATION_INPUT_DIGEST_MISMATCH');
assert.equal(researchShadowDiagnostic(Error('RESEARCH_SNAPSHOT_NON_MONOTONIC')),'RESEARCH_SNAPSHOT_NON_MONOTONIC');
assert.equal(researchShadowDiagnostic(Error('RESEARCH_SNAPSHOT_CANDIDATE_STALE_OR_FUTURE')),'RESEARCH_SNAPSHOT_CANDIDATE_STALE_OR_FUTURE');
assert.equal(researchShadowDiagnostic(Error('RESEARCH_SNAPSHOT_MANIFEST_MISMATCH')),'RESEARCH_SNAPSHOT_MANIFEST_MISMATCH');
assert.equal(researchShadowDiagnostic(Error('RESEARCH_SNAPSHOT_RUN_CONFLICT: unexpected details')),'RESEARCH_SHADOW_UNCLASSIFIED');
assert.equal(researchShadowDiagnostic(Object.assign(Error('sensitive filesystem path'),{code:'ENOENT'})),'RESEARCH_SHADOW_INPUT_MISSING');
assert.equal(researchShadowDiagnostic(Object.assign(Error('sensitive filesystem path'),{code:'EACCES'})),'RESEARCH_SHADOW_INPUT_ACCESS_DENIED');
assert.equal(researchShadowDiagnostic(Object.assign(Error('sensitive filesystem path'),{code:'EPERM'})),'RESEARCH_SHADOW_INPUT_ACCESS_DENIED');
assert.equal(researchShadowDiagnostic(Error('RESEARCH_R2_TRANSPORT_FAILED: sensitive authorization token')),'RESEARCH_SHADOW_UNCLASSIFIED');
assert.equal(researchShadowDiagnostic(Error('https://example.invalid/private/path?fixture=redacted-value')),'RESEARCH_SHADOW_UNCLASSIFIED');
assert.equal(researchShadowDiagnostic(null),'RESEARCH_SHADOW_UNCLASSIFIED');
const runnerEnv={...env,FENICE_RESEARCH_SHADOW_ENABLED:'true',GITHUB_TOKEN:'synthetic-fixture-token'};
const datedData=(body,generatedAt=origin.generatedAt)=>Buffer.from(JSON.stringify({...JSON.parse(body),generatedAt}));
const runnerArgs={producer:'terminal',env:runnerEnv,checkoutSha:terminalOrigin.commit,eventPayload,clock:()=>Date.parse(now),
  readData:async name=>datedData(terminalFiles[name]),transport:fakeTransport,fetchImpl};
assert.deepEqual(buildScheduledResearchOrigin({...runnerArgs,generatedAt:terminalOrigin.generatedAt}),terminalOrigin);
assert.deepEqual(buildScheduledResearchOrigin({...runnerArgs,env:recoveryEnv,eventPayload:recoveryEvent,generatedAt:terminalOrigin.generatedAt}),terminalOrigin);
assert.throws(()=>buildScheduledResearchOrigin({...runnerArgs,env:{...recoveryEnv,FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED:'false'},eventPayload:recoveryEvent,generatedAt:terminalOrigin.generatedAt}),/EVENT_NOT_ELIGIBLE/);
assert.throws(()=>buildScheduledResearchOrigin({...runnerArgs,generatedAt:now,checkoutSha:'c'.repeat(40)}),/RUNNER_CONTEXT_INVALID/);
assert.throws(()=>buildScheduledResearchOrigin({...runnerArgs,generatedAt:now,env:{...runnerEnv,GITHUB_EVENT_NAME:'push'}}),/EVENT_NOT_ELIGIBLE/);
assert.throws(()=>buildScheduledResearchOrigin({...runnerArgs,generatedAt:now,eventPayload:{...eventPayload,workflow_run:{...prior,conclusion:'failure'}}}),/EVENT_NOT_ELIGIBLE/);
const countBeforeRunner=writes.length;
await assert.rejects(()=>publishScheduledResearchSnapshot({...runnerArgs,env:{...runnerEnv,FENICE_RESEARCH_SHADOW_ENABLED:'false'}}),/NOT_ENABLED/);
await assert.rejects(()=>publishScheduledResearchSnapshot({...runnerArgs,readData:async()=>Buffer.from([0xc3,0x28])}),/DATA_UTF8_INVALID/);
assert.equal(writes.length,countBeforeRunner);
// Isolated fixture store for the adapter: the same run must not rewrite a different manifest.
const adapterObjects=new Map();
const adapterTransport=async({method,key,body,condition={}})=>{
  const previous=adapterObjects.get(key);
  if(method==='GET')return previous??{status:404};
  if(condition['if-none-match']==='*'&&previous)return {status:412};
  if(condition['if-match']&&condition['if-match']!==previous?.etag)return {status:412};
  adapterObjects.set(key,{status:200,etag:'"adapter'+adapterObjects.size+'"',body:Buffer.from(body)});
  return {status:200};
};
const adapterArgs={...runnerArgs,transport:adapterTransport};
await assert.rejects(()=>publishScheduledResearchSnapshot({...adapterArgs,readData:async()=>Buffer.from('{}')}),/DATA_TIMESTAMP_INVALID/);
await assert.rejects(()=>publishScheduledResearchSnapshot({...adapterArgs,readData:async()=>datedData('{}','2026-12-01T19:11:00.000Z')}),/DATA_TIMESTAMP_INVALID/);
await assert.rejects(()=>publishScheduledResearchSnapshot({...adapterArgs,readData:async()=>datedData('{}','2026-12-01T18:58:30.000Z')}),/ORIGIN_NOT_AUTHENTICATED/);
assert.equal(adapterObjects.size,0);
// A successful upstream Actions run alone does not prove its optional R2 step.
await assert.rejects(()=>publishScheduledResearchSnapshot(adapterArgs),/UPSTREAM_SHADOW_UNCONFIRMED/);
assert.equal(adapterObjects.size,0);
const upstreamStore=createResearchShadowStore({transport:adapterTransport,authenticateOrigin:async()=>true});
const upstreamOrigin={producer:'foundation',commit:upstream.commit,runId:upstream.runId,
  runAttempt:upstream.runAttempt,event:'schedule',generatedAt:'2026-12-01T18:57:00.000Z'};
assert.equal((await upstreamStore.publish({origin:upstreamOrigin,files,now,maxAgeMs})).status,'SHADOW_PUBLISHED_VERIFIED');
const outcome=await publishScheduledResearchSnapshot(adapterArgs);
assert.equal(outcome.status,'SHADOW_PUBLISHED_VERIFIED');
assert.equal(outcome.marketProof,false);
assert.equal(outcome.certificationCredit,0);
assert.equal(outcome.liveTradingAllowed,false);
assert.equal((await publishScheduledResearchSnapshot({...adapterArgs,clock:()=>Date.parse(now)+1000})).status,'NOOP');
const foundationRunnerArgs={...adapterArgs,producer:'foundation',env:{...runnerEnv,GITHUB_EVENT_NAME:'schedule',GITHUB_RUN_ID:'123'},checkoutSha:origin.commit,eventPayload:undefined,readData:async name=>datedData(files[name])};
assert.equal((await publishScheduledResearchSnapshot(foundationRunnerArgs)).status,'SHADOW_PUBLISHED_VERIFIED');
const terminalPointer='research-snapshots/v1/shadow/terminal/latest.json';
const beforeMismatch=adapterObjects.get(terminalPointer);
await assert.rejects(()=>publishScheduledResearchSnapshot(adapterArgs),/UPSTREAM_SHADOW_UNCONFIRMED/);
assert.equal(adapterObjects.get(terminalPointer),beforeMismatch);
console.log('Scheduled publication adapter, opt-in, exact checkout, strict UTF-8 and isolated provider fixture: PASS');

// End-to-end synthetic recovery: exact failed run, R2 staging, input proof and
// downstream CAS. No successful legacy push or PAPER provenance is substituted.
import {prepareFoundationInput} from './stage-research-foundation-input.mjs';
import {verifyFoundationInput,foundationInputProof,TERMINAL_FOUNDATION_FILES} from '../lib/intelligence/research-foundation-consumer.mjs';
adapterObjects.clear();
responses.set(122,failedPrior);
responses.set(125,{...currentRun,path:'.github/workflows/research-terminal-legacy-recovery.yml'});
const recoveryRunEnv={...runnerEnv,...recoveryEnv};
const recoveryRunArgs={...adapterArgs,env:recoveryRunEnv,eventPayload:recoveryEvent,fetchImpl:recoveryFetch};
await assert.rejects(()=>prepareFoundationInput(recoveryRunArgs),/SNAPSHOT_MISSING/);
const recoveryFoundationFiles={...files,'latest-snapshot.json':'{"dataQuality":87}'};
assert.equal((await upstreamStore.publish({origin:upstreamOrigin,files:recoveryFoundationFiles,now,maxAgeMs})).status,'SHADOW_PUBLISHED_VERIFIED');
const staged=await prepareFoundationInput(recoveryRunArgs);
const verifiedInput=verifyFoundationInput(staged,staged.digest,{upstream,now:Date.parse(now)});
const inputProof=foundationInputProof(verifiedInput,TERMINAL_FOUNDATION_FILES);
await assert.rejects(()=>publishScheduledResearchSnapshot(recoveryRunArgs),/CONSUMPTION_REQUIRED/);
const recoveryPublishArgs={...recoveryRunArgs,
  env:{...recoveryRunEnv,FENICE_RESEARCH_FOUNDATION_INPUT_REQUIRED:'true',FENICE_RESEARCH_FOUNDATION_DIGEST:staged.digest},
  readData:async name=>datedData(['terminal-intelligence.json','investment-committee.json'].includes(name)?JSON.stringify({foundationInput:inputProof}):'{}')};
await assert.rejects(()=>publishScheduledResearchSnapshot({...recoveryPublishArgs,readData:async()=>datedData('{}')}),/CONSUMPTION_UNCONFIRMED/);
assert.equal(await upstreamStore.read('terminal'),null);
const recovered=await publishScheduledResearchSnapshot(recoveryPublishArgs);
assert.equal(recovered.status,'SHADOW_PUBLISHED_VERIFIED');
assert.equal(recovered.marketProof,false);
assert.equal(recovered.certificationCredit,0);
assert.equal(recovered.liveTradingAllowed,false);
assert.equal((await upstreamStore.read('terminal')).snapshot.digest,recovered.digest);
responses.set(122,prior);
responses.set(125,currentRun);
console.log('Failed-legacy Research chain, staging, mandatory consumed digest and isolated CAS: PASS (synthetic)');


import {readFileSync as readWorkflow} from 'node:fs';
for(const [path,producer,legacyMarker] of [
  ['.github/workflows/autonomy.yml','foundation','Commit data history without touching PAPER state'],
  ['.github/workflows/terminal.yml','terminal','Commit terminal intelligence without touching PAPER state']
]){
  const workflow=readWorkflow(new URL('../'+path,import.meta.url),'utf8');
  const start=workflow.indexOf('- name: Publish '+producer+' research snapshot to isolated R2 shadow');
  const end=workflow.indexOf('- name: Report unsuccessful research shadow publication');
  assert.ok(start>=0&&end>start&&workflow.indexOf('- name: '+legacyMarker)>end);
  const step=workflow.slice(start,end);
  assert.ok(step.includes("vars.FENICE_RESEARCH_SHADOW_ENABLED == 'true'"));
  assert.ok(step.includes(producer==='foundation'?"github.event_name == 'schedule'":"github.event.workflow_run.event == 'schedule'"));
  assert.ok(step.includes('continue-on-error: true'));
  assert.ok(step.includes('run: node scripts/run-research-shadow-publication.mjs '+producer));
  assert.ok(step.includes('R2_RESEARCH_SECRET_ACCESS_KEY:'));
  assert.doesNotMatch(step,/secrets\.R2_(?:ACCESS_KEY_ID|SECRET_ACCESS_KEY|BACKUP_)/);
  assert.match(workflow,/ref: .*github\.sha/);
  if(producer==='foundation'){
    assert.doesNotMatch(workflow,/git push origin HEAD:(?:refs\/heads\/)?main/);
    assert.match(workflow,/git push origin "HEAD:refs\/heads\/\$branch"/);
  }else {
    assert.doesNotMatch(workflow,/git push origin HEAD:(?:refs\/heads\/)?main/);
    assert.match(workflow,/git push origin "HEAD:refs\/heads\/\$branch"/);
  }
}
console.log('Opt-in scheduled shadow wiring and legacy publication preservation: PASS');

const recoveryWorkflow=readWorkflow(new URL('../.github/workflows/research-terminal-legacy-recovery.yml',import.meta.url),'utf8');
assert.match(recoveryWorkflow,/^name: Fenice Research Terminal Legacy Recovery$/m);
assert.match(recoveryWorkflow,/workflow_run:\n\s+workflows: \["Fenice Foundation"\]/);
assert.ok(recoveryWorkflow);
for(const condition of ["vars.FENICE_RESEARCH_SHADOW_ENABLED == 'true'","vars.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED == 'true'","github.event.workflow_run.conclusion == 'failure'","github.event.workflow_run.event == 'schedule'","github.event.workflow_run.head_repository.full_name == github.repository","contents: read","persist-credentials: false","FENICE_RESEARCH_FOUNDATION_INPUT_REQUIRED: 'true'"])assert.ok(recoveryWorkflow.includes(condition));
assert.doesNotMatch(recoveryWorkflow,/git push|contents: write|Confirm scheduled Foundation Terminal publication for PAPER|run-one-global-forward-research/);
const stageIndex=recoveryWorkflow.indexOf('run: node scripts/stage-research-foundation-input.mjs');
const terminalIndex=recoveryWorkflow.indexOf('run: npm run terminal');
const publicationIndex=recoveryWorkflow.indexOf('run: node scripts/run-research-shadow-publication.mjs terminal');
assert.ok(stageIndex>=0&&terminalIndex>stageIndex&&publicationIndex>terminalIndex);
const foundationWorkflow=readWorkflow(new URL('../.github/workflows/autonomy.yml',import.meta.url),'utf8');
assert.match(foundationWorkflow,/name: Report unsuccessful research shadow publication\s+if: \$\{\{ always\(\) && steps\.research_shadow\.outcome == 'failure' \}\}/);
console.log('Legacy-only failure recovery is isolated, opt-in and not PAPER: PASS (static contract)');

import {spawnSync} from 'node:child_process';
const diagnosticStart=foundationWorkflow.indexOf('- name: Report Foundation Research shadow eligibility');
const diagnosticEnd=foundationWorkflow.indexOf('# Optional isolated shadow only',diagnosticStart);
assert.ok(diagnosticStart>=0&&diagnosticEnd>diagnosticStart);
const diagnosticBlock=foundationWorkflow.slice(diagnosticStart,diagnosticEnd);
assert.match(diagnosticBlock,/SHADOW_ENABLED:.*vars\.FENICE_RESEARCH_SHADOW_ENABLED == 'true'/);
assert.match(diagnosticBlock,/CONSUMPTION_ENABLED:.*vars\.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED == 'true'/);
assert.doesNotMatch(diagnosticBlock,/secrets\.|GITHUB_TOKEN/);
const diagnosticShell=diagnosticBlock.split('run: |\n')[1].trim();
function runEligibility(event,shadow,consumption){
  const r=spawnSync('bash',['-c',diagnosticShell],{encoding:'utf8',env:{...process.env,GITHUB_EVENT_NAME:event,SHADOW_ENABLED:shadow,CONSUMPTION_ENABLED:consumption}});
  assert.equal(r.status,0,r.stderr);
  return r.stdout;
}
assert.match(runEligibility('schedule','false','false'),/RESEARCH_SHADOW_DISABLED/);
assert.match(runEligibility('schedule','true','true'),/RESEARCH_SHADOW_ELIGIBLE/);
assert.match(runEligibility('push','true','true'),/RESEARCH_SHADOW_NOT_ELIGIBLE_EVENT/);
assert.match(runEligibility('schedule','true','false'),/RESEARCH_CONSUMPTION_SHADOW_DISABLED/);
const stagedAt=foundationWorkflow.indexOf('- name: Stage bounded Foundation research handoff');
const archivedAt=foundationWorkflow.indexOf('- name: Retain verified Foundation handoff before publication');
const publicationAt=foundationWorkflow.indexOf('- name: Commit data history without touching PAPER state');
assert.ok(stagedAt>=0&&archivedAt>stagedAt&&publicationAt>archivedAt);
const handoffShell=foundationWorkflow.slice(publicationAt);
assert.match(handoffShell,/branch="data\/foundation-handoff-\$GITHUB_RUN_ID-\$GITHUB_RUN_ATTEMPT"/);
assert.match(handoffShell,/verify-and-stage/);
assert.match(handoffShell,/FOUNDATION_PROTECTED_PUBLICATION_PENDING/);
assert.match(handoffShell,/exit 1\s*$/);
assert.doesNotMatch(handoffShell,/--force|git reset|gh pr merge|git push origin HEAD:main/);
assert.equal((handoffShell.match(/git push origin "HEAD:refs\/heads\/\$branch"/g)||[]).length,1);
const mainGuard='test "$(git ls-remote origin refs/heads/main | cut -f1)" = "$GITHUB_SHA"';
assert.equal(handoffShell.split(mainGuard).length-1,2);
assert.ok(handoffShell.indexOf(mainGuard)<handoffShell.indexOf('verify-and-stage'));
assert.ok(handoffShell.lastIndexOf(mainGuard)<handoffShell.indexOf('git push origin'));
const actualPublicationShell=handoffShell.split('run: |\n')[1].trim();
function runFoundationPublicationStub(mode){
  const sha='a'.repeat(40),next='b'.repeat(40),branch='refs/heads/data/foundation-handoff-1-1';
  const harness=String.raw`
export GITHUB_REPOSITORY=romitoorazio/fenice-investment-system GITHUB_REF=refs/heads/main
export GITHUB_RUN_ID=1 GITHUB_RUN_ATTEMPT=1 GITHUB_SHA="$BASE" RUNNER_TEMP=/tmp
if [[ "$MODE" == wrong-repo ]]; then export GITHUB_REPOSITORY=other/repo; fi
if [[ "$MODE" == invalid-run ]]; then export GITHUB_RUN_ID=bad; fi
committed=false
pushed=false
git() {
  case "$1" in
    rev-parse)
      if [[ "$2" == 'HEAD^' ]]; then printf '%s\n' "$BASE"
      elif [[ "$MODE" == wrong-checkout ]]; then printf '%s\n' "$NEXT"
      elif [[ "$committed" == true ]]; then printf '%s\n' "$NEXT"
      else printf '%s\n' "$BASE"; fi ;;
    ls-remote)
      if [[ "$3" == refs/heads/main ]]; then
        if [[ "$MODE" == stale-first || ( "$MODE" == stale-after-commit && "$committed" == true ) ]]; then printf '%s\t%s\n' "$NEXT" "$3"; else printf '%s\t%s\n' "$BASE" "$3"; fi
      elif [[ "$3" == "$BRANCH" ]]; then
        if [[ "$MODE" == lookup-failed ]]; then return 7; fi
        if [[ "$MODE" == existing ]]; then printf '%s\t%s\n' "$NEXT" "$3"
        elif [[ "$pushed" == true ]]; then
          if [[ "$MODE" == readback-mismatch ]]; then printf '%s\t%s\n' "$BASE" "$3"
          elif [[ "$MODE" != readback-missing ]]; then printf '%s\t%s\n' "$NEXT" "$3"; fi
        fi
      else return 9; fi ;;
    config) : ;;
    commit) committed=true; echo STUB_COMMIT ;;
    push)
      [[ "$#" == 3 && "$2" == origin && "$3" == "HEAD:$BRANCH" ]] || return 9
      echo STUB_PUSH
      [[ "$MODE" != push-failed ]] || return 8
      pushed=true ;;
    *) return 9 ;;
  esac
}
node(){
  [[ "$1" == scripts/foundation-protected-handoff.mjs && "$2" == verify-and-stage ]] || return 9
  echo STUB_VERIFY
  [[ "$MODE" != verify-failed ]]
}
`;
  const pilot=mode.startsWith('pilot-');
  return spawnSync('bash',['-c',harness+'\n'+actualPublicationShell],{encoding:'utf8',env:{
    ...process.env,BASE:sha,NEXT:next,BRANCH:branch,MODE:mode,
    GITHUB_EVENT_NAME:mode==='pilot-push'?'push':'schedule',
    FOUNDATION_R2_ONLY:String(pilot),
    FOUNDATION_SHADOW_ENABLED:String(mode!=='pilot-no-shadow'),
    FOUNDATION_CONSUMPTION_ENABLED:String(mode!=='pilot-no-consumption'),
    FOUNDATION_SHADOW_OUTCOME:mode==='pilot-failed'?'failure':mode==='pilot-skipped'?'skipped':'success'
  }});
}
for(const mode of ['wrong-repo','invalid-run','wrong-checkout','stale-first','existing','lookup-failed','verify-failed','stale-after-commit']){
  const result=runFoundationPublicationStub(mode);
  assert.notEqual(result.status,0,mode);
  assert.doesNotMatch(result.stdout,/STUB_PUSH|FOUNDATION_HANDOFF_BRANCH=/,mode);
}
for(const mode of ['push-failed','readback-mismatch','readback-missing','success']){
  const result=runFoundationPublicationStub(mode);
  assert.notEqual(result.status,0,mode);
  assert.match(result.stdout,/STUB_VERIFY[\s\S]*STUB_COMMIT[\s\S]*STUB_PUSH/,mode);
  if(mode==='success')assert.match(result.stdout,/FOUNDATION_HANDOFF_BRANCH=data\/foundation-handoff-1-1[\s\S]*FOUNDATION_PROTECTED_PUBLICATION_PENDING/);
  else assert.doesNotMatch(result.stdout,/FOUNDATION_HANDOFF_BRANCH=/,mode);
}
console.log('Foundation publication shell: stale refs, validation, branch collision, lookup failure and readback fail closed PASS');
const pilotGuard=handoffShell.indexOf('if [[ "${GITHUB_EVENT_NAME:-}" == schedule');
assert.ok(pilotGuard>=0&&pilotGuard<handoffShell.indexOf('verify-and-stage'));
const publisherTokenGate=foundationWorkflow.split('- name: Mint scoped Fenice Publisher token')[1].split('id: publisher-token')[0];
assert.ok(publisherTokenGate.includes("if: github.ref == 'refs/heads/main'"));
assert.ok(publisherTokenGate.includes("!(github.event_name == 'schedule' && (vars.FENICE_FOUNDATION_RESEARCH_R2_ONLY_ENABLED == 'true' || github.event.schedule == '47 1,4,7,10,13,16,19,22 * * *'))"));
assert.ok(foundationWorkflow.split('jobs:\n  collect:\n')[1].split('    permissions:')[0].includes("if: github.event_name != 'schedule' || github.event.schedule != '47 1,4,7,10,13,16,19,22 * * *' || (vars.FENICE_RESEARCH_SHADOW_ENABLED == 'true' && vars.FENICE_RESEARCH_CONSUMPTION_SHADOW_ENABLED == 'true')"));
assert.match(handoffShell,/FOUNDATION_SHADOW_OUTCOME: \$\{\{ steps\.research_shadow\.outcome \}\}/);
for(const mode of ['pilot-verified','pilot-no-shadow','pilot-no-consumption','pilot-failed','pilot-skipped']){
  const result=runFoundationPublicationStub(mode);
  assert.notEqual(result.status,0,mode); // Never signal legacy/PAPER success.
  assert.doesNotMatch(result.stdout,/STUB_VERIFY|STUB_COMMIT|STUB_PUSH|FOUNDATION_HANDOFF_BRANCH=/,mode);
  if(mode==='pilot-verified'){
    assert.match(result.stdout,/FOUNDATION_RESEARCH_R2_ONLY_VERIFIED[\s\S]*FOUNDATION_LEGACY_PUBLICATION_NOT_ATTEMPTED/);
  }else{
    assert.match(result.stdout,/FOUNDATION_R2_ONLY_UNCONFIRMED/);
    assert.doesNotMatch(result.stdout,/FOUNDATION_RESEARCH_R2_ONLY_VERIFIED/);
  }
}
const pilotPush=runFoundationPublicationStub('pilot-push');
assert.notEqual(pilotPush.status,0);
assert.match(pilotPush.stdout,/STUB_VERIFY[\s\S]*STUB_COMMIT[\s\S]*STUB_PUSH/);
assert.doesNotMatch(pilotPush.stdout,/FOUNDATION_RESEARCH_R2_ONLY_VERIFIED/);
console.log('Foundation scheduled R2-only pilot: verified publication, missing evidence, non-scheduled event, no legacy write or PAPER authority PASS');
await import('./test-foundation-protected-handoff.mjs');
console.log('Foundation protected handoff and shadow eligibility: PASS');

const incidentBytes=3_605_296;
const paddedJson=(size)=>{
  const template={generatedAt:origin.generatedAt,padding:''};
  template.padding='x'.repeat(size-Buffer.byteLength(JSON.stringify(template)));
  return JSON.stringify(template);
};
const incidentSnapshot=paddedJson(incidentBytes);
assert.equal(Buffer.byteLength(incidentSnapshot),incidentBytes);
const incidentFiles={...files,'latest-snapshot.json':incidentSnapshot};
const incidentManifest=buildResearchSnapshot({origin,files:incidentFiles});
assert.equal(verifyResearchSnapshot({...incidentManifest,files:incidentFiles}).entries[0].size,incidentBytes);
assert.throws(()=>buildResearchSnapshot({origin,files:{...files,'source-health.json':incidentSnapshot}}),/BODY_LIMIT/);
assert.throws(()=>buildResearchSnapshot({origin,files:{...files,'latest-snapshot.json':paddedJson(5_000_001)}}),/BODY_LIMIT/);
assert.throws(()=>buildResearchSnapshot({origin:terminalOrigin,files:{...terminalFiles,'terminal-intelligence.json':incidentSnapshot}}),/BODY_LIMIT/);
storeObjects.clear();
const incidentOutcome=await publishScheduledResearchSnapshot({...foundationRunnerArgs,transport:fakeTransport,readData:async name=>
  name==='latest-snapshot.json'?Buffer.from(incidentSnapshot):foundationRunnerArgs.readData(name)});
assert.equal(incidentOutcome.status,'SHADOW_PUBLISHED_VERIFIED');
const incidentReadback=await store.read('foundation');
assert.equal(incidentReadback.snapshot.files['latest-snapshot.json'],incidentSnapshot);
assert.equal(incidentOutcome.marketProof,false);
assert.equal(incidentOutcome.certificationCredit,0);
console.log('Foundation 3,605,296-byte incident regression: publish and exact readback PASS (synthetic transport)');

assert.equal(foundationConsumptionDiagnostic(Object.assign(Error('RESEARCH_FOUNDATION_CONSUMPTION_ORIGIN_UNVERIFIED'),{researchAuthCode:'RESEARCH_AUTH_UPSTREAM_ATTEMPT_CLOCK'})),'RESEARCH_AUTH_UPSTREAM_ATTEMPT_CLOCK');
assert.equal(foundationConsumptionDiagnostic(Object.assign(Error('RESEARCH_FOUNDATION_CONSUMPTION_ORIGIN_UNVERIFIED'),{researchAuthCode:'private-response'})),'RESEARCH_FOUNDATION_CONSUMPTION_ORIGIN_UNVERIFIED');
assert.equal(foundationConsumptionDiagnostic(Error('RESEARCH_R2_OBJECT_MISSING_OR_CORRUPT')),'RESEARCH_R2_OBJECT_MISSING_OR_CORRUPT');
assert.equal(foundationConsumptionDiagnostic(Error('RESEARCH_R2_TRANSPORT_FAILED: sensitive')),'RESEARCH_SHADOW_UNCLASSIFIED');
console.log('Safe Foundation recovery denial diagnostics: PASS (fixtures only)');

// Rollout accepts the original bundle and the exact expanded diagnostic set.
const expandedFiles={...files,'global-source-health.json':'{}','intelligence-quality.json':'{}'};
const expanded=buildResearchSnapshot({origin,files:expandedFiles});
assert.equal(verifyResearchSnapshot({...expanded,files:expandedFiles}).entries.length,5);
assert.throws(()=>buildResearchSnapshot({origin,files:{...files,'global-source-health.json':'{}'}}),/FILE_SET/);
assert.throws(()=>buildResearchSnapshot({origin,files:{...files,'global-source-health.json':'{}','paper-ledger.json':'{}'}}),/FILE_SET/);
const expandedObjects=new Map([[expanded.key,expanded.body],['research-snapshots/v1/shadow/foundation/latest.json',JSON.stringify({schema:1,digest:expanded.digest})+'\n']]);
for(const e of expanded.manifest.entries)expandedObjects.set(e.key,expandedFiles[e.name]);
const expandedStore=createResearchShadowStore({authenticateOrigin:async()=>false,transport:async req=>{
  assert.equal(req.method,'GET');const body=expandedObjects.get(req.key);
  return body===undefined?{status:404}:{status:200,etag:'"fixture"',body:Buffer.from(body)};
}});
assert.equal((await expandedStore.read('foundation')).snapshot.digest,expanded.digest);
console.log('PASS backward compatible exact expanded Foundation diagnostic manifest');
