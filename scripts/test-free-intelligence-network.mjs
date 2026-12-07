import test,{mock} from 'node:test';
mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,2,12)});
import assert from 'node:assert/strict';
import {searchFreeMarketNews,analyzeFreeMarketNews,FREE_RESEARCH_DAILY_LIMITS} from '../lib/ai/fenice-free-intelligence-network.mjs';

const env={FENICE_FREE_INTELLIGENCE_ENABLED:'true',FENICE_TAVILY_FREE_CONFIRMED:'true',TAVILY_API_KEY:'synthetic',
  FENICE_GEMINI_FREE_CONFIRMED:'true',GEMINI_API_KEY:'synthetic',FENICE_OPENROUTER_FREE_CONFIRMED:'true',OPENROUTER_API_KEY:'synthetic',FENICE_GROQ_FREE_CONFIRMED:'true',GROQ_API_KEY:'synthetic',FENICE_CLOUDFLARE_FREE_CONFIRMED:'true',CLOUDFLARE_AI_API_TOKEN:'synthetic',CLOUDFLARE_ACCOUNT_ID:'a'.repeat(32)};
const archive=()=>{const keys=new Set();return {async createResearchObservation({hash}){const created=!keys.has(hash);keys.add(hash);return {created,verified:true};}};};
const base=()=>({env,region:'italy',theme:0,slot:0,archive:archive()});
const noFetch=async()=>{assert.fail('unexpected fetch');};
const reply=payload=>({ok:true,status:200,async json(){return payload;}});
const evidence=(await searchFreeMarketNews({...base(),fetchImpl:async()=>reply({usage:{credits:1},results:[{url:'https://example.com/news',title:'Public news',content:'Hypothetical company announcement describes an extraordinary increase in projected annual earnings'}]})})).evidence;
test('disabled and unconfirmed accounts deny without external access',async()=>{
  for(const e of [{},{...env,FENICE_TAVILY_FREE_CONFIRMED:'false'}]){
    const result=await searchFreeMarketNews({...base(),env:e,fetchImpl:noFetch});
    assert.ok(['DISABLED','FREE_ACCOUNT_NOT_CONFIRMED'].includes(result.state));
    assert.equal(result.brokerOrderAllowed,false);
  }
});
test('unverified archive and invalid slots fail closed',async()=>{
  assert.equal((await searchFreeMarketNews({...base(),archive:{async createResearchObservation(){return {created:true,verified:false};}},fetchImpl:noFetch})).state,'ATTEMPT_RESERVATION_FAILED');
  assert.equal((await searchFreeMarketNews({...base(),slot:24,fetchImpl:noFetch})).state,'INVALID_SCOPE');
  assert.ok(FREE_RESEARCH_DAILY_LIMITS.tavily*31<1000);
});
test('fixed basic search, provenance, unsafe links, dedup and one attempt per slot',async()=>{
  const args=base(); let calls=0;
  const fetchImpl=async(url,options)=>{
    calls++;assert.equal(url,'https://api.tavily.com/search');
    const body=JSON.parse(options.body);assert.equal(body.search_depth,'basic');assert.equal(body.auto_parameters,false);
    assert.equal(body.include_answer,false);assert.equal(options.redirect,'error');
    return reply({usage:{credits:1},results:[{url:'https://example.com/news#one',title:'Public news',content:'Text'},
      {url:'https://example.com/news#two',title:'Duplicate',content:'Text'},{url:'http://example.com',title:'Unsafe',content:'Text'}]});
  };
  const result=await searchFreeMarketNews({...args,fetchImpl});
  assert.equal(result.state,'UNVERIFIED_DISCOVERY');assert.equal(result.evidence.length,1);
  assert.equal(result.evidence[0].verified,false);assert.equal(result.executionEvidence,false);
  assert.equal((await searchFreeMarketNews({...args,fetchImpl} )).state,'ATTEMPT_ALREADY_CLAIMED');assert.equal(calls,1);
});
test('429 consumes reservation and never retries',async()=>{
  const args=base();let calls=0;
  const fetchImpl=async()=>{calls++;return {status:429,ok:false};};
  assert.equal((await searchFreeMarketNews({...args,fetchImpl})).state,'QUOTA_OR_BILLING_BLOCKED');
  assert.equal((await searchFreeMarketNews({...args,fetchImpl} )).state,'ATTEMPT_ALREADY_CLAIMED');
  assert.equal(calls,1);
});
test('only explicit free model, no tools or paid fallback, output remains unverified',async()=>{
  const result=await analyzeFreeMarketNews({env,provider:'openrouter',evidence,slot:0,archive:archive(),
    fetchImpl:async(url,options)=>{
      if(url==='https://openrouter.ai/api/v1/key')return reply({data:{is_free_tier:true}});
      assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
      const body=JSON.parse(options.body);assert.equal(body.model,'openrouter/free');
      assert.equal(body.tools,undefined);assert.equal(body.models,undefined);
      assert.equal(body.max_tokens,1024);assert.match(body.messages[0].content,/45 parole totali/);
      return reply({usage:{cost:0},choices:[{message:{content:'Ipotesi S1 da verificare'}}]});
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

test('paid OpenRouter keys never reach inference',async()=>{
  let calls=0;
  const r=await analyzeFreeMarketNews({env,provider:'openrouter',evidence,slot:0,archive:archive(),fetchImpl:async(url)=>{calls++;assert.equal(url,'https://openrouter.ai/api/v1/key');return reply({data:{is_free_tier:false}});}});
  assert.equal(r.state,'FREE_ACCOUNT_NOT_CONFIRMED');assert.equal(calls,1);
});
test('Groq and Workers AI use bounded named models and no tools',async()=>{
  for(const provider of ['groq','cloudflare']){
    const result=await analyzeFreeMarketNews({env,provider,evidence,slot:0,archive:archive(),fetchImpl:async(url,opts)=>{
      const body=JSON.parse(opts.body);assert.equal(body.tools,undefined);assert.equal(opts.redirect,'error');
      assert.match(body.messages[0].content,/45 parole totali/);
      if(provider==='groq'){assert.equal(url,'https://api.groq.com/openai/v1/chat/completions');assert.equal(body.model,'openai/gpt-oss-20b');assert.equal(body.max_completion_tokens,1024);assert.equal(body.reasoning_effort,'low');assert.equal(body.include_reasoning,false);return reply({choices:[{message:{content:'S1 da verificare'}}]});}
      assert.match(url,/\/ai\/run\/@cf\/meta\/llama-3\.1-8b-instruct$/);assert.equal(body.max_tokens,256);return reply({success:true,result:{response:'S1 da verificare',usage:{completion_tokens:12}}});
    }});
    assert.equal(result.state,'UNVERIFIED_ANALYSIS');assert.equal(result.liveTradingAllowed,false);assert.equal(result.executionEvidence,false);
  }
});
test('Tavily unexpected credits and OpenRouter unexpected cost reject results',async()=>{
  const r=await searchFreeMarketNews({...base(),fetchImpl:async()=>reply({usage:{credits:2},results:[]})});assert.equal(r.state,'BASIC_CREDIT_NOT_CONFIRMED');
  const a=await analyzeFreeMarketNews({env,provider:'openrouter',evidence,slot:0,archive:archive(),fetchImpl:async url=>url.endsWith('/key')?reply({data:{is_free_tier:true}}):reply({usage:{cost:1},choices:[{message:{content:'S1'}}]})});
  assert.equal(a.state,'ZERO_COST_NOT_CONFIRMED');
});

test('forged or copied discovery cannot reach inference',async()=>{
  for(const forged of [[...evidence],evidence.map(e=>({...e,excerpt:'Private text'}))]){
    const result=await analyzeFreeMarketNews({env,provider:'groq',evidence:forged,slot:0,archive:archive(),fetchImpl:noFetch});
    assert.equal(result.state,'INVALID_EVIDENCE');
  }
  assert.ok(Object.isFrozen(evidence));assert.ok(Object.isFrozen(evidence[0]));
});
test('substantial copied excerpt is rejected',async()=>{
  const result=await analyzeFreeMarketNews({env,provider:'groq',evidence,slot:0,archive:archive(),fetchImpl:async()=>reply({choices:[{message:{content:evidence[0].excerpt}}]})});
  assert.equal(result.state,'INVALID_MODEL_OUTPUT');assert.equal(result.outputIssue,'VERBATIM_EXCERPT_REJECTED');
});

test('reasoning-only or truncated completion is never accepted',async()=>{
 for(const choice of [{finish_reason:'length',message:{content:'partial'}},{message:{content:null,reasoning:'hidden reasoning'}}]){
  const out=await analyzeFreeMarketNews({env,provider:'groq',evidence,slot:0,archive:archive(),fetchImpl:async()=>reply({choices:[choice]})});
  assert.equal(out.state,'INVALID_MODEL_OUTPUT');assert.equal(out.analysis,undefined);
 }
});

test('word limit and Cloudflare completion usage are enforced',async()=>{
  for(const [provider,payload,expected] of [
    ['groq',{choices:[{message:{content:Array(101).fill('parola').join(' ')}}]},'FINAL_TEXT_TOO_LONG'],
    ['cloudflare',{success:true,result:{response:'S1'}},'FINAL_TEXT_COMPLETION_USAGE_UNCONFIRMED'],
    ['cloudflare',{success:true,result:{response:'S1',usage:{completion_tokens:256}}},'FINAL_TEXT_TOKEN_LIMIT']
  ]){
    const out=await analyzeFreeMarketNews({env,provider,evidence,slot:0,archive:archive(),fetchImpl:async()=>reply(payload)});
    assert.equal(out.state,'INVALID_MODEL_OUTPUT');assert.equal(out.outputIssue,expected);
  }
  const bad=await analyzeFreeMarketNews({env,provider:'cloudflare',evidence,slot:0,archive:archive(),fetchImpl:async()=>reply({success:false})});
  assert.equal(bad.state,'PROVIDER_UNAVAILABLE');
});

test('OpenRouter token-limit and overlong final text remain rejected even with free budget',async()=>{
 for(const [choice,issue] of [[{finish_reason:'length',message:{content:'partial'}},'FINAL_TEXT_TOKEN_LIMIT'],[{message:{content:Array(101).fill('parola').join(' ')}},'FINAL_TEXT_TOO_LONG']]){
  const result=await analyzeFreeMarketNews({env,provider:'openrouter',evidence,slot:0,archive:archive(),fetchImpl:async(url)=>url.endsWith('/key')?reply({data:{is_free_tier:true}}):reply({usage:{cost:0},choices:[choice]})});
  assert.equal(result.state,'INVALID_MODEL_OUTPUT');assert.equal(result.outputIssue,issue);assert.equal(result.analysis,undefined);
 }
});

test('provider failures carry bounded codes without retry or private vendor text',async()=>{
  for(const [failure,expected] of [
    [async()=>({ok:false,status:503}),'HTTP_503'],
    [async()=>{throw Object.assign(new Error('private vendor text'),{name:'TimeoutError'});},'TIMEOUT_OR_ABORT'],
    [async()=>({ok:true,status:200,async json(){throw new SyntaxError('private response');}}),'INVALID_JSON'],
    [async()=>({ok:true,status:200,async json(){throw Error('private response');}}),'TRANSPORT_ERROR'],
    [async()=>({ok:true,status:200,async json(){throw Object.assign(new Error('private response'),{name:'AbortError'});}}),'TIMEOUT_OR_ABORT'],
  ]){
    let calls=0;
    const out=await analyzeFreeMarketNews({env,provider:'openrouter',evidence,slot:0,archive:archive(),fetchImpl:async url=>{
      calls++;return url.endsWith('/key')?reply({data:{is_free_tier:true}}):failure();
    }});
    assert.equal(out.state,'PROVIDER_UNAVAILABLE');assert.equal(out.providerIssue,expected);
    assert.equal(calls,2);assert.doesNotMatch(JSON.stringify(out),/private vendor text|private response/);
  }
});

test('OpenRouter free key metadata distinguishes syntax and transport failures',async()=>{
  for(const [error,expected] of [[new SyntaxError('private response'),'FREE_KEY_CHECK_INVALID_JSON'],[new Error('private response'),'FREE_KEY_CHECK_TRANSPORT_ERROR']]){
    let calls=0;
    const out=await analyzeFreeMarketNews({env,provider:'openrouter',evidence,slot:0,archive:archive(),fetchImpl:async()=>{calls++;return {ok:true,status:200,async json(){throw error;}};}});
    assert.equal(out.state,'PROVIDER_UNAVAILABLE');assert.equal(out.providerIssue,expected);assert.equal(calls,1);assert.doesNotMatch(JSON.stringify(out),/private response/);
  }
});
