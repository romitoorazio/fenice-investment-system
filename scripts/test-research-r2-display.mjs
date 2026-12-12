import assert from 'node:assert/strict';
import {buildResearchSnapshot} from '../lib/intelligence/research-snapshot-contract.mjs';
import {verifyFoundationInput,foundationInputProof,TERMINAL_FOUNDATION_FILES} from '../lib/intelligence/research-foundation-consumer.mjs';
import {readResearchDisplayBundle,selectResearchDisplayFile,createResearchDisplayTransport,createCachedResearchDisplayReader} from '../lib/ui/research-r2-display.mjs';
import {readLatestPublicMissionSnapshot} from '../lib/ui/public-mission-snapshot-runtime.mjs';
const nowMs=Date.parse('2026-12-12T00:00:00.000Z'), generatedAt='2026-12-11T23:45:00.000Z';
const env={VERCEL_ENV:'production',FENICE_RESEARCH_VIEW_R2_ENABLED:'true'};
const latest={generatedAt,dataQuality:87,mode:'live',headline:'Research R2',pulse:{opportunity:50,risk:30},markets:[],providers:[],macro:[],discoveries:[],warnings:[]};
const fallback={...latest,generatedAt:'2026-12-11T19:00:00.000Z',headline:'Bundled'};
const origin={producer:'foundation',commit:'a'.repeat(40),runId:123,runAttempt:1,event:'schedule',generatedAt};
function fixture(stamp=generatedAt){
  const files={'latest-snapshot.json':JSON.stringify({...latest,generatedAt:stamp}),'source-health.json':JSON.stringify({generatedAt:stamp,sources:[]}),'fundamental-research.json':JSON.stringify({generatedAt:stamp,companies:[]})};
  const b=buildResearchSnapshot({origin:{...origin,generatedAt:stamp},files});
  const map=new Map([[b.key,b.body],['research-snapshots/v1/shadow/foundation/latest.json',JSON.stringify({schema:1,digest:b.digest})+'\n']]);
  for(const entry of b.manifest.entries)map.set(entry.key,files[entry.name]);
  return {b,map,send:async req=>{assert.equal(req.method,'GET');const body=map.get(req.key);return body===undefined?{status:404}:{status:200,etag:'"fixture"',body:Buffer.from(body)};}};
}
let f=fixture();
const good=await readResearchDisplayBundle('foundation',{env,nowMs,transport:f.send});
assert.equal(good.source,'R2_RESEARCH');
assert.equal(good.certificationCredit,0);assert.equal(good.liveTradingAllowed,false);assert.equal(good.marketProof,false);
assert.equal(selectResearchDisplayFile(good,'latest-snapshot.json',fallback,()=>true).value.headline,'Research R2');
assert.equal(selectResearchDisplayFile(good,'latest-snapshot.json',{...fallback,generatedAt:'2026-12-11T23:50:00.000Z'},()=>true).source,'BUNDLED');
assert.equal(selectResearchDisplayFile(good,'latest-snapshot.json',fallback,()=>false).source,'BUNDLED');
assert.equal((await readResearchDisplayBundle('foundation',{env:{...env,VERCEL_ENV:'preview'},nowMs,transport:()=>{throw Error('never');}})).reason,'DISABLED');
assert.equal((await readResearchDisplayBundle('foundation',{env,nowMs,transport:fixture('2026-12-11T19:00:00.000Z').send})).reason,'STALE_OR_FUTURE');
assert.equal((await readResearchDisplayBundle('foundation',{env,nowMs,transport:fixture('2026-12-12T01:00:00.000Z').send})).reason,'STALE_OR_FUTURE');
f.map.set(f.b.manifest.entries[0].key,'{}');
assert.equal((await readResearchDisplayBundle('foundation',{env,nowMs,transport:f.send})).source,'BUNDLED');
assert.equal((await readResearchDisplayBundle('foundation',{env,nowMs,transport:async()=>{throw Error('private data');}})).reason,'UNAVAILABLE');
assert.throws(()=>createResearchDisplayTransport(env),/CONFIG_REQUIRED/);
const cfg={...env,R2_RESEARCH_VIEW_ENDPOINT:'https://'+('a'.repeat(32))+'.r2.cloudflarestorage.com',R2_RESEARCH_VIEW_BUCKET_NAME:'fenice-research',R2_RESEARCH_VIEW_ACCESS_KEY_ID:'view',R2_RESEARCH_VIEW_SECRET_ACCESS_KEY:'view-secret'};
for(const prefix of ['R2','R2_BACKUP','R2_RESEARCH','R2_FREE_RADAR']){
  assert.throws(()=>createResearchDisplayTransport({...cfg,[prefix+'_ACCESS_KEY_ID']:'view'}),/NOT_ISOLATED/);
  assert.throws(()=>createResearchDisplayTransport({...cfg,[prefix+'_SECRET_ACCESS_KEY']:'view-secret'}),/NOT_ISOLATED/);
}
assert.equal((await readResearchDisplayBundle('foundation',{env,nowMs})).reason,'CONFIG_REQUIRED');
assert.equal((await readResearchDisplayBundle('foundation',{env:{...cfg,R2_ACCESS_KEY_ID:'view'},nowMs})).reason,'CONFIG_NOT_ISOLATED');
const upstream={runId:123,runAttempt:1,commit:origin.commit,event:'schedule',completedAt:'2026-12-11T23:47:00.000Z'};
const terminalAt='2026-12-11T23:50:00.000Z';
const foundation=fixture();
const foundationFiles=Object.fromEntries(foundation.b.manifest.entries.map(e=>[e.name,foundation.map.get(e.key)]));
const proof=foundationInputProof(verifyFoundationInput({...foundation.b,files:foundationFiles},foundation.b.digest,{upstream,now:Date.parse(terminalAt)}),TERMINAL_FOUNDATION_FILES);
async function terminalFixture(terminalProof=proof,committeeProof=proof,event='workflow_run'){
  const f=fixture();
  const names=['terminal-intelligence.json','terminal-alerts.json','terminal-state.json','investment-committee.json','calibration-analysis.json'];
  const files=Object.fromEntries(names.map(name=>[name,JSON.stringify({generatedAt:terminalAt,...(name===names[0]?{foundationInput:terminalProof}:name===names[3]?{foundationInput:committeeProof}:{})})]));
  const b=buildResearchSnapshot({origin:{producer:'terminal',commit:'b'.repeat(40),runId:124,runAttempt:1,event,generatedAt:terminalAt,...(event==='workflow_run'?{upstream}:{})},files});
  f.map.set(b.key,b.body);
  f.map.set('research-snapshots/v1/shadow/terminal/latest.json',JSON.stringify({schema:1,digest:b.digest})+'\n');
  for(const entry of b.manifest.entries)f.map.set(entry.key,files[entry.name]);
  return readResearchDisplayBundle('terminal',{env,nowMs,transport:f.send});
}
const verifiedTerminal=await terminalFixture();
assert.equal(verifiedTerminal.source,'R2_RESEARCH');
assert.equal(verifiedTerminal.foundationDigest,foundation.b.digest);
for(const wrong of [{...proof,digest:'c'.repeat(64)},{...proof,schema:2},{...proof,entries:[]},{...proof,generatedAt:terminalAt}]){
  assert.equal((await terminalFixture(wrong,wrong)).reason,'CONSUMPTION_UNVERIFIED');
}
assert.equal((await terminalFixture(proof,{...proof,entries:[]})).reason,'CONSUMPTION_UNVERIFIED');
assert.equal((await terminalFixture(proof,proof,'schedule')).reason,'ORIGIN_INVALID');
const send=createResearchDisplayTransport(cfg);
await assert.rejects(send({method:'PUT',key:'research-snapshots/v1/shadow/foundation/latest.json'}),/READ_ONLY_METHOD_REQUIRED/);
await assert.rejects(send({method:'GET',key:'economic-lab/v1/ledger.json'}),/KEY_INVALID/);
await assert.rejects(send({method:'GET',key:'free-intelligence/v1/'+'a'.repeat(64)+'.json'}),/KEY_INVALID/);
const read=await readLatestPublicMissionSnapshot({fallback,env,nowMs,researchReader:async()=>good,fetcher:()=>{throw Error('GitHub must not be used');}});
assert.equal(read.source,'R2_RESEARCH');
let githubCalled=false;
const bad=await readLatestPublicMissionSnapshot({fallback,env,nowMs,researchReader:async()=>({source:'BUNDLED'}),fetcher:()=>{githubCalled=true;throw Error('GitHub must not be used');}});
assert.equal(bad.source,'BUNDLED');assert.equal(githubCalled,false);
console.log('PASS research display verified immutable readback, freshness, explicit fallback, read-only isolated credentials and no PAPER authority');

// Exercise the exact production cache factory with deterministic time, no network.
let cacheClock=nowMs,cacheCalls=0,cacheEnabled=true,cacheFail=false;
const cached=createCachedResearchDisplayReader({clock:()=>cacheClock,enabled:()=>cacheEnabled,
  read:async()=>{cacheCalls++;return cacheFail?{source:'BUNDLED',reason:'UNAVAILABLE'}:structuredClone(good);}});
const [first,second]=await Promise.all([cached('foundation'),cached('foundation')]);
assert.equal(cacheCalls,1);assert.deepEqual(first,second);
first.data['latest-snapshot.json'].headline='changed';
assert.equal((await cached('foundation')).data['latest-snapshot.json'].headline,good.data['latest-snapshot.json'].headline);
assert.equal(cacheCalls,1);
cacheClock+=15001;await cached('foundation');assert.equal(cacheCalls,2);
await cached('terminal');assert.equal(cacheCalls,3);
cacheClock+=15001;cacheFail=true;assert.equal((await cached('foundation')).source,'BUNDLED');
assert.equal((await cached('foundation')).source,'BUNDLED');assert.equal(cacheCalls,4);
cacheClock+=10001;await cached('foundation');assert.equal(cacheCalls,5);
await cached('foundation',{env});assert.equal(cacheCalls,6);
cacheEnabled=false;await cached('foundation');assert.equal(cacheCalls,7);
console.log('PASS research cache: concurrent reuse, clone isolation, expiry, negative cache, producer isolation and explicit bypass');

// Committee reads only a matched verified Foundation/Terminal pair in R2 mode.
const {readCurrentPublicCommitteeContext}=await import('../lib/ui/fenice-analyst-context-runtime.mjs');
const diagnosticFoundation={source:'R2_RESEARCH',digest:foundation.b.digest,data:{
  'intelligence-quality.json':{generatedAt,intelligenceConfidence:86},
  'global-source-health.json':{generatedAt,totalSources:1,critical:{gate:'GREEN',ready:1,total:1},summary:{healthy:1}}
}};
const diagnosticTerminal={source:'R2_RESEARCH',foundationDigest:foundation.b.digest,data:{
  'investment-committee.json':{generatedAt:terminalAt,executionGate:'WAIT',sourceGate:'GREEN',marketRegime:'TEST',buyCandidateCount:0,allDecisions:[]}
}};
const contextOptions={nowMs,env,fetcher:()=>{throw Error('GitHub must not be used');},researchReader:async p=>p==='foundation'?diagnosticFoundation:diagnosticTerminal};
const context=await readCurrentPublicCommitteeContext(contextOptions);
assert.equal(context.quality.intelligenceConfidence,86);
assert.equal(context.committee.executionGate,'WAIT');
assert.equal(context.sources.critical.ready,1);
assert.deepEqual(await readCurrentPublicCommitteeContext({...contextOptions,researchReader:async p=>p==='foundation'?diagnosticFoundation:{...diagnosticTerminal,foundationDigest:'b'.repeat(64)}}),{committee:{},quality:{},sources:{}});
console.log('PASS matched R2 Committee/Quality context and fail-closed mismatch');
