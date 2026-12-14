import test,{mock} from 'node:test';
mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,2,12)});
import assert from 'node:assert/strict';
import {searchFreeMarketNews} from '../lib/ai/fenice-free-intelligence-network.mjs';
import {createHash} from 'node:crypto';
import {freeIntelligenceHour,runFreeIntelligenceCycle,analyzeFreeIntelligenceSlot,bindFreeIntelligenceProbe} from '../lib/ai/fenice-free-intelligence-cycle.mjs';
import {makeRadarCatalog,projectRadarReports} from '../lib/ai/fenice-free-intelligence-radar.mjs';
import {createFreeIntelligenceR2Archive} from '../lib/ai/fenice-free-intelligence-r2.mjs';
import {createResearchR2Transport} from '../lib/intelligence/research-snapshot-r2-shadow.mjs';

const env={FENICE_FREE_INTELLIGENCE_ENABLED:'true',FENICE_FREE_INTELLIGENCE_RETENTION_CONFIRMED:'true',
  FENICE_TAVILY_FREE_CONFIRMED:'true',TAVILY_API_KEY:'synthetic',FENICE_GEMINI_FREE_CONFIRMED:'true',GEMINI_API_KEY:'synthetic',
  FENICE_OPENROUTER_FREE_CONFIRMED:'true',OPENROUTER_API_KEY:'synthetic',FENICE_GROQ_FREE_CONFIRMED:'true',GROQ_API_KEY:'synthetic',
  FENICE_CLOUDFLARE_FREE_CONFIRMED:'true',CLOUDFLARE_AI_API_TOKEN:'synthetic',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32)};
const sha=s=>createHash('sha256').update(s).digest('hex');
const scope={researchOnly:true,brokerOrderAllowed:false,executionEvidence:false,liveTradingAllowed:false,brokerConnectivityAllowed:false};
const memory=()=>{
  const values=new Map();
  const transport=async({method,key,body,condition})=>{
    if(method==='PUT'){
      assert.deepEqual(condition,{'if-none-match':'*'});
      if(values.has(key))return {status:412};
      values.set(key,Buffer.from(body));return {status:200};
    }
    return {status:values.has(key)?200:404,body:values.get(key)};
  };
  return {values,archive:createFreeIntelligenceR2Archive({transport})};
};
const reply=p=>({ok:true,status:200,async json(){return p;}});
test('all 24 hours map to distinct search slots and six attempts per model',()=>{
  const slots=Array.from({length:24},(_,h)=>freeIntelligenceHour(Date.UTC(2026,11,2,h)));
  assert.equal(new Set(slots.map(s=>s.searchSlot)).size,24);
  assert.equal(new Set(slots.map(s=>s.region)).size,6);
  assert.equal(new Set(slots.map(s=>s.provider+':'+s.analysisSlot)).size,24);
  for(const p of ['gemini','openrouter','groq','cloudflare'])assert.equal(slots.filter(s=>s.provider===p).length,6);
});
test('archive binds key, kind and safety flags and requires identical readback',async()=>{
  const {archive,values}=memory(),day='2026-12-02',provider='tavily',slot=0;
  const hash=sha('fenice-free-intel-v1:'+provider+':'+day+':'+slot);
  const body=JSON.stringify({kind:'FREE_INTEL_ATTEMPT',provider,day,slot,...scope});
  assert.deepEqual(await archive.createResearchObservation({hash,body}),{created:true,verified:true});
  assert.deepEqual(await archive.createResearchObservation({hash,body}),{created:false,verified:true});
  await assert.rejects(archive.createResearchObservation({hash:'a'.repeat(64),body}),/ARCHIVE_HASH/);
  await assert.rejects(archive.createResearchObservation({hash,body:JSON.stringify({kind:'FREE_INTEL_ATTEMPT',provider,day,slot,...scope,liveTradingAllowed:true})}),/ARCHIVE_SCOPE/);
  assert.equal(values.size,1);
  await assert.rejects(archive.createResearchObservation({hash,body:JSON.stringify({kind:'FREE_INTEL_ATTEMPT',provider,day,slot,...scope,extra:'conflict'})}),/ARCHIVE_READBACK/);
  assert.equal(values.get('free-intelligence/v1/'+hash+'.json').toString(),body);
  values.set('free-intelligence/v1/'+hash+'.json',Buffer.from('corrupt'));
  await assert.rejects(archive.createResearchObservation({hash,body}),/ARCHIVE_READBACK/);
});
test('transport scope cannot access PAPER or snapshot keys',async()=>{
  const e={R2_RESEARCH_ENDPOINT:'https://'+('a'.repeat(32))+'.r2.cloudflarestorage.com',R2_RESEARCH_BUCKET_NAME:'fenice-research',
    R2_RESEARCH_ACCESS_KEY_ID:'fake-research-key',R2_RESEARCH_SECRET_ACCESS_KEY:'fake-research-secret'};
  const send=createResearchR2Transport(e,{freeIntelligenceOnly:true});
  await assert.rejects(send({method:'GET',key:'economic-lab/v1/ledger.json'}),/FREE_INTELLIGENCE_KEY_REQUIRED/);
  await assert.rejects(send({method:'GET',key:'research-snapshots/v1/shadow/foundation/latest.json'}),/FREE_INTELLIGENCE_KEY_REQUIRED/);
  await assert.rejects(send({method:'PUT',key:'free-intelligence/v1/'+('a'.repeat(64))+'.json',body:'{}',condition:{'if-match':'"tag"'}}),/REQUEST_INVALID/);
  assert.throws(()=>createResearchR2Transport(e,{freeIntelligenceOnly:true,economicLabOnly:true}),/SCOPE_CONFLICT/);
});
test('cycle disabled or retention unconfirmed never calls providers',async()=>{
  const {archive}=memory();const fetchImpl=async()=>assert.fail('provider called');
  assert.equal((await runFreeIntelligenceCycle({env:{},archive,fetchImpl})).state,'DISABLED');
  assert.equal((await runFreeIntelligenceCycle({env:{...env,FENICE_FREE_INTELLIGENCE_RETENTION_CONFIRMED:'false'},archive,fetchImpl})).state,'RETENTION_NOT_CONFIRMED');
  assert.equal((await runFreeIntelligenceCycle({env,archive:{},fetchImpl})).state,'PRIVATE_ARCHIVE_REQUIRED');
});
test('cycle archives research only, does not repeat hourly calls, drops raw snippets',async()=>{
  const {archive,values}=memory();let calls=0;
  const fetchImpl=async(url)=>{
    calls++;
    if(url==='https://api.tavily.com/search')return reply({usage:{credits:1},results:[{url:'https://example.com/filing',title:'XNAS:TEST earnings update',content:'RAW_PRIVATE_TEST_MARKER',published_date:new Date(Date.now()-60000).toISOString()}]});
    if(url==='https://openrouter.ai/api/v1/key')return reply({data:{is_free_tier:true}});
    if(url.includes('generativelanguage.googleapis.com'))return reply({candidates:[{content:{parts:[{text:'S1 da verificare'}]}}]});
    if(url.includes('cloudflare.com'))return reply({success:true,result:{response:'S1 da verificare',usage:{completion_tokens:12}}});
    return reply({usage:{cost:0},choices:[{message:{content:'S1 da verificare'}}]});
  };
  const now=Date.now();const radarCatalog=makeRadarCatalog([{name:'Synthetic Company',ticker:'TEST',exchangeMic:'XNAS',status:'active',assetClass:'equity'}]);
  const result=await runFreeIntelligenceCycle({env,archive,fetchImpl,now,radarCatalog});
  assert.equal(result.state,'RESEARCH_REPORT_ARCHIVED');assert.equal(result.analysisState,'UNVERIFIED_ANALYSIS');assert.equal(result.brokerOrderAllowed,false);
  const records=[...values.values()].map(x=>JSON.parse(x.toString()));
  const report=records.find(x=>x.kind==='FREE_INTEL_REPORT');
  assert.equal(report.sources[0].verified,false);assert.equal(report.sources[0].url,'https://example.com/filing');
  assert.ok(!JSON.stringify(records).includes('RAW_PRIVATE_TEST_MARKER'));
  assert.equal(result.radarLeadCount,1);
  assert.ok(!JSON.stringify(result).includes('XNAS:TEST'));
  const {day,hour}=freeIntelligenceHour(now);
  const view=projectRadarReports([{report,day,hour}],radarCatalog,now);
  assert.equal(view.leads[0].listing,'XNAS:TEST');
  assert.ok(!JSON.stringify(report).includes('earnings update'));
  const prior=calls;assert.equal((await runFreeIntelligenceCycle({env,archive,fetchImpl,now})).state,'ATTEMPT_ALREADY_CLAIMED');assert.equal(calls,prior);
});

test('invalid OpenRouter final output falls back once to distinct Groq slot',async()=>{
  const {archive,values}=memory(),calls=[],now=Date.now();
  const evidence=(await searchFreeMarketNews({env,region:'italy',theme:0,slot:0,archive:memory().archive,now,fetchImpl:async()=>reply({usage:{credits:1},results:[{url:'https://example.com/news',title:'Public news',content:'Synthetic financial disclosure'}]})})).evidence;
  const fetchImpl=async(url,opts)=>{
    calls.push(url);
    if(url.endsWith('/key'))return reply({data:{is_free_tier:true}});
    if(url.includes('openrouter.ai'))return reply({usage:{cost:0},choices:[{message:{content:''}}]});
    assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');
    assert.equal(JSON.parse(opts.body).model,'openai/gpt-oss-20b');
    return reply({choices:[{message:{content:'S1 ipotesi da verificare'}}]});
  };
  const out=await analyzeFreeIntelligenceSlot({env,archive,slot:{provider:'openrouter',analysisSlot:2},evidence,now,fetchImpl});
  assert.equal(out.primary.state,'INVALID_MODEL_OUTPUT');assert.equal(out.primary.outputIssue,'FINAL_TEXT_EMPTY');
  assert.equal(out.final.state,'UNVERIFIED_ANALYSIS');assert.equal(out.provider,'groq');assert.equal(out.fallbackAttempted,true);
  assert.equal(calls.length,3);
  const claims=[...values.values()].map(b=>JSON.parse(b.toString()));
  assert.deepEqual(claims.map(x=>[x.provider,x.slot]),[['openrouter',2],['groq',8]]);
  const repeat=await analyzeFreeIntelligenceSlot({env,archive,slot:{provider:'openrouter',analysisSlot:2},evidence,now,fetchImpl});
  assert.equal(repeat.final.state,'ATTEMPT_ALREADY_CLAIMED');assert.equal(calls.length,3);
});
test('Gemini HTTP 503 uses the existing zero-cost OpenRouter fallback once',async()=>{
  const {archive,values}=memory(),calls=[],now=Date.now();
  const evidence=(await searchFreeMarketNews({env,region:'italy',theme:0,slot:0,archive:memory().archive,now,fetchImpl:async()=>reply({usage:{credits:1},results:[{url:'https://example.com/news',title:'Public news',content:'Synthetic financial disclosure'}]})})).evidence;
  const args={env,archive,slot:{provider:'gemini',analysisSlot:2},evidence,now,fetchImpl:async(url,opts)=>{
    calls.push(url);
    if(url.includes('generativelanguage.googleapis.com'))return {ok:false,status:503};
    if(url==='https://openrouter.ai/api/v1/key')return reply({data:{is_free_tier:true}});
    assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
    assert.equal(JSON.parse(opts.body).model,'openrouter/free');
    return reply({usage:{cost:0},choices:[{message:{content:'S1 ipotesi da verificare'}}]});
  }};
  const out=await analyzeFreeIntelligenceSlot(args);
  assert.equal(out.primary.providerIssue,'HTTP_503');
  assert.equal(out.final.state,'UNVERIFIED_ANALYSIS');
  assert.equal(out.provider,'openrouter');
  assert.equal(out.fallbackAttempted,true);
  const claims=[...values.values()].map(b=>JSON.parse(b.toString()));
  assert.deepEqual(claims.map(x=>[x.provider,x.slot]),[['gemini',2],['openrouter',10]]);
  assert.equal((await analyzeFreeIntelligenceSlot(args)).final.state,'ATTEMPT_ALREADY_CLAIMED');
  assert.equal(calls.length,3);
});

test('Gemini does not use a disabled fallback or fall back on an unrelated provider error',async()=>{
  for(const [settings,providerIssue] of [[{...env,FENICE_OPENROUTER_FREE_CONFIRMED:'false'},'HTTP_503'],[env,'HTTP_403'],[env,'TIMEOUT']]){
    let calls=0;
    const out=await analyzeFreeIntelligenceSlot({env:settings,slot:{provider:'gemini',analysisSlot:2},analyze:async()=>{
      calls++;
      return {state:'PROVIDER_UNAVAILABLE',providerIssue};
    }});
    assert.equal(out.final.providerIssue,providerIssue);
    assert.equal(out.fallbackAttempted,false);
    assert.equal(calls,1);
  }
});

test('analysis timeout uses one separately reserved confirmed provider',async()=>{
  const calls=[];
  const out=await analyzeFreeIntelligenceSlot({env,slot:{provider:'openrouter',analysisSlot:2},analyze:async({provider,slot})=>{
    calls.push([provider,slot]);
    return {state:'PROVIDER_UNAVAILABLE',providerIssue:'TIMEOUT_OR_ABORT'};
  }});
  assert.equal(out.fallbackAttempted,true);
  assert.equal(out.final.providerIssue,'TIMEOUT_OR_ABORT');
  assert.deepEqual(calls,[['openrouter',2],['groq',8]]);
});

test('billing, quota, unclassified transport and reservation errors never trigger fallback',async()=>{
  for(const s of ['ZERO_COST_NOT_CONFIRMED','QUOTA_OR_BILLING_BLOCKED','PROVIDER_UNAVAILABLE','ATTEMPT_ALREADY_CLAIMED','ATTEMPT_RESERVATION_FAILED','FREE_ACCOUNT_NOT_CONFIRMED','UNVERIFIED_ANALYSIS']){
    let calls=0;
    const out=await analyzeFreeIntelligenceSlot({env,slot:{provider:'openrouter',analysisSlot:1},analyze:async()=>{calls++;return {state:s};}});
    assert.equal(out.final.state,s);assert.equal(out.fallbackAttempted,false);assert.equal(calls,1);
  }
});

test('all primary providers have distinct fallback reservations within the daily caps',async()=>{
 const {freeIntelligenceFallback}=await import('../lib/ai/fenice-free-intelligence-cycle.mjs');
 const {FREE_RESEARCH_DAILY_LIMITS:limits}=await import('../lib/ai/fenice-free-intelligence-network.mjs');
 const seen=new Set();
 for(const provider of ['gemini','openrouter','groq','cloudflare'])for(let slot=0;slot<6;slot++){
  const alternate=freeIntelligenceFallback(provider,slot);assert.ok(alternate);assert.notEqual(alternate.provider,provider);
  assert.ok(alternate.slot>=6&&alternate.slot<limits[alternate.provider]);
  const key=alternate.provider+':'+alternate.slot;assert.ok(!seen.has(key));seen.add(key);
  const calls=[];
  const out=await analyzeFreeIntelligenceSlot({env,slot:{provider,analysisSlot:slot},analyze:async args=>{calls.push([args.provider,args.slot]);return calls.length===1?{state:'INVALID_MODEL_OUTPUT',outputIssue:'FINAL_TEXT_EMPTY'}:{state:'UNVERIFIED_ANALYSIS'};}});
  assert.equal(out.final.state,'UNVERIFIED_ANALYSIS');assert.equal(out.provider,alternate.provider);assert.equal(calls.length,2);
  assert.deepEqual(calls[1],[alternate.provider,alternate.slot]);
 }
 assert.equal(seen.size,24);
});

test('invalid output without a concrete issue never triggers alternate inference',async()=>{
 let calls=0;
 const out=await analyzeFreeIntelligenceSlot({env,slot:{provider:'cloudflare',analysisSlot:0},analyze:async()=>{calls++;return {state:'INVALID_MODEL_OUTPUT'};}});
 assert.equal(out.fallbackAttempted,false);assert.equal(calls,1);
});


test('research transport scopes stay mutually exclusive after V7 handoff integration',async()=>{
 const e={R2_RESEARCH_ENDPOINT:'https://'+('a'.repeat(32))+'.r2.cloudflarestorage.com',R2_RESEARCH_BUCKET_NAME:'fenice-research',
   R2_RESEARCH_ACCESS_KEY_ID:'fake-research-key',R2_RESEARCH_SECRET_ACCESS_KEY:'fake-research-secret'};
 const scopes=['allowDiagnosticProbe','economicLabOnly','v7HandoffOnly','freeIntelligenceOnly'];
 for(let i=0;i<scopes.length;i++)for(let j=i+1;j<scopes.length;j++)
   assert.throws(()=>createResearchR2Transport(e,{[scopes[i]]:true,[scopes[j]]:true}),/SCOPE_CONFLICT/);
 const intel=createResearchR2Transport(e,{freeIntelligenceOnly:true});
 const v7=createResearchR2Transport(e,{v7HandoffOnly:true});
 const freeKey='free-intelligence/v1/'+('a'.repeat(64))+'.json';
 await assert.rejects(intel({method:'GET',key:'v7-outcomes/v1/pending.json'}),/FREE_INTELLIGENCE_KEY_REQUIRED/);
 await assert.rejects(v7({method:'GET',key:freeKey}),/V7_HANDOFF_KEY_REQUIRED/);
 await assert.rejects(intel({method:'PUT',key:freeKey,body:'{}',condition:{'if-match':'"etag"'}}),/REQUEST_INVALID/);
 await assert.rejects(intel({method:'PUT',key:freeKey,body:'a'.repeat(32769),condition:{'if-none-match':'*'}}),/REQUEST_INVALID/);
});

test('isolated probe binds immutable slot body to checkout SHA, not the quota key',async()=>{
 const {archive,values}=memory(),expectedSha='a'.repeat(40);
 let current=expectedSha,calls=0;
 const probe=bindFreeIntelligenceProbe({archive,expectedSha,readHead:async()=>current,fetchImpl:async()=>{calls++;return reply({});}});
 const provider='tavily',day='2026-12-02',slot=0,hash=sha('fenice-free-intel-v1:'+provider+':'+day+':'+slot);
 const body=JSON.stringify({kind:'FREE_INTEL_ATTEMPT',provider,day,slot,...scope});
 assert.deepEqual(await probe.archive.createResearchObservation({hash,body}),{created:true,verified:true});
 assert.equal(JSON.parse([...values.values()][0].toString()).sourceCommit,expectedSha);
 current='b'.repeat(40);
 await assert.rejects(probe.fetchImpl('https://example.invalid'),/E2E_STALE_HEAD/);
 await assert.rejects(probe.archive.createResearchObservation({hash,body}),/E2E_STALE_HEAD/);
 const other=bindFreeIntelligenceProbe({archive,expectedSha:current,readHead:async()=>current});
 await assert.rejects(other.archive.createResearchObservation({hash,body}),/ARCHIVE_READBACK/);
 assert.equal(values.size,1);assert.equal(calls,0);
});
test('probe detects branch advance during R2 reservation before provider dispatch',async()=>{
 const {archive}=memory(),expectedSha='a'.repeat(40);
 let reads=0,calls=0;
 const probe=bindFreeIntelligenceProbe({archive,expectedSha,readHead:async()=>++reads===1?expectedSha:'b'.repeat(40),fetchImpl:async()=>{calls++;}});
 const day='2026-12-02',provider='tavily',slot=0;
 await assert.rejects(probe.archive.createResearchObservation({hash:sha('fenice-free-intel-v1:'+provider+':'+day+':'+slot),body:JSON.stringify({kind:'FREE_INTEL_ATTEMPT',provider,day,slot,...scope})}),/E2E_STALE_HEAD/);
 await assert.rejects(probe.fetchImpl('https://example.invalid'),/E2E_STALE_HEAD/);
 assert.equal(calls,0);
});
