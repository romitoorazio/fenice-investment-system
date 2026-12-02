import test from 'node:test';
import assert from 'node:assert/strict';
import {searchFreeMarketNews,analyzeFreeMarketNews,FREE_RESEARCH_DAILY_LIMITS} from '../lib/ai/fenice-free-intelligence-network.mjs';

const env={FENICE_FREE_INTELLIGENCE_ENABLED:'true',FENICE_TAVILY_FREE_CONFIRMED:'true',TAVILY_API_KEY:'synthetic',
  FENICE_GEMINI_FREE_CONFIRMED:'true',GEMINI_API_KEY:'synthetic',FENICE_OPENROUTER_FREE_CONFIRMED:'true',OPENROUTER_API_KEY:'synthetic'};
const archive=()=>{const keys=new Set();return {async createResearchObservation({hash}){const created=!keys.has(hash);keys.add(hash);return {created,verified:true};}};};
const base=()=>({env,region:'italy',theme:0,slot:0,archive:archive()});
const noFetch=async()=>{assert.fail('unexpected fetch');};
const evidence=[{id:'S1',title:'Public news',excerpt:'Hypothetical announcement',source:'TAVILY_DISCOVERY',verified:false}];
const reply=payload=>({ok:true,status:200,async json(){return payload;}});
test('disabled and unconfirmed accounts deny without external access',async()=>{
  for(const e of [{},{...env,FENICE_TAVILY_FREE_CONFIRMED:'false'}]){
    const result=await searchFreeMarketNews({...base(),env:e,fetchImpl:noFetch});
    assert.ok(['DISABLED','FREE_ACCOUNT_NOT_CONFIRMED'].includes(result.state));
    assert.equal(result.brokerOrderAllowed,false);
  }
});
test('unverified archive and invalid slots fail closed',async()=>{
  assert.equal((await searchFreeMarketNews({...base(),archive:{async createResearchObservation(){return {created:true,verified:false};}},fetchImpl:noFetch})).state,'ATTEMPT_NOT_RESERVED');
  assert.equal((await searchFreeMarketNews({...base(),slot:24,fetchImpl:noFetch})).state,'INVALID_SCOPE');
  assert.ok(FREE_RESEARCH_DAILY_LIMITS.tavily*31<1000);
});
test('fixed basic search, provenance, unsafe links, dedup and one attempt per slot',async()=>{
  const args=base(); let calls=0;
  const fetchImpl=async(url,options)=>{
    calls++;assert.equal(url,'https://api.tavily.com/search');
    const body=JSON.parse(options.body);assert.equal(body.search_depth,'basic');assert.equal(body.auto_parameters,false);
    assert.equal(body.include_answer,false);assert.equal(options.redirect,'error');
    return reply({results:[{url:'https://example.com/news#one',title:'Public news',content:'Text'},
      {url:'https://example.com/news#two',title:'Duplicate',content:'Text'},{url:'http://example.com',title:'Unsafe',content:'Text'}]});
  };
  const result=await searchFreeMarketNews({...args,fetchImpl});
  assert.equal(result.state,'UNVERIFIED_DISCOVERY');assert.equal(result.evidence.length,1);
  assert.equal(result.evidence[0].verified,false);assert.equal(result.executionEvidence,false);
  assert.equal((await searchFreeMarketNews({...args,fetchImpl})).state,'ATTEMPT_NOT_RESERVED');assert.equal(calls,1);
});
test('429 consumes reservation and never retries',async()=>{
  const args=base();let calls=0;
  const fetchImpl=async()=>{calls++;return {status:429,ok:false};};
  assert.equal((await searchFreeMarketNews({...args,fetchImpl})).state,'QUOTA_OR_BILLING_BLOCKED');
  assert.equal((await searchFreeMarketNews({...args,fetchImpl})).state,'ATTEMPT_NOT_RESERVED');
  assert.equal(calls,1);
});
test('only explicit free model, no tools or paid fallback, output remains unverified',async()=>{
  const result=await analyzeFreeMarketNews({env,provider:'openrouter',evidence,slot:0,archive:archive(),
    fetchImpl:async(url,options)=>{
      assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
      const body=JSON.parse(options.body);assert.equal(body.model,'openrouter/free');
      assert.equal(body.tools,undefined);assert.equal(body.models,undefined);
      return reply({choices:[{message:{content:'Ipotesi S1 da verificare'}}]});
    }});
  assert.equal(result.state,'UNVERIFIED_ANALYSIS');assert.equal(result.brokerOrderAllowed,false);
  assert.deepEqual(result.sourceIds,['S1']);
});
test('Gemini malformed output and invalid evidence fail closed',async()=>{
  const args={env,provider:'gemini',evidence,slot:0,archive:archive()};
  assert.equal((await analyzeFreeMarketNews({...args,evidence:[{...evidence[0],verified:true}],fetchImpl:noFetch})).state,'INVALID_EVIDENCE');
  const result=await analyzeFreeMarketNews({...args,fetchImpl:async(url,options)=>{
    assert.match(url,/gemini-3\.1-flash-lite:generateContent$/);
    assert.equal(JSON.parse(options.body).tools,undefined);
    return reply({candidates:[{content:{parts:{unexpected:true}}}]});
  }});
  assert.equal(result.state,'INVALID_MODEL_OUTPUT');
});
