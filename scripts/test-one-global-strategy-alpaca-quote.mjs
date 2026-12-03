import assert from 'node:assert/strict';
import {collectAlpacaStrategyQuote} from '../lib/market/one-global-strategy-alpaca-quote.mjs';
import {captureStrategyObservation,normalizeStrategyCaptures} from '../lib/trading/one-global-strategy-execution-receipts.mjs';
const now='2026-12-03T19:00:00.000Z',clock=()=>now;
const env={APCA_API_KEY_ID:['fixture','key'].join('-'),APCA_API_SECRET_KEY:['fixture','secret'].join('-')};
const instrument={ticker:'NVDA',exchangeMic:'XNAS',currency:'USD',status:'active',assetClass:'equity'};
const entry={provider:'alpaca',feed:'sip',sourceFamily:'fixture-alpaca',exchangeMic:'XNAS',currency:'USD',
  usageScope:'NON_DISPLAY_INTERNAL',automatedUseAllowed:true,realtimeEntitled:true,dualControlVerified:true,
  evidenceRef:'fixture://existing-permission',evidenceSha256:'b'.repeat(64),validUntil:'2027-01-02T00:00:00.000Z'};
const q={bp:100,ap:100.2,bs:100,as:100,bx:'Q',ax:'Q',c:['R'],z:'C',t:'2026-12-03T18:59:55.123456789Z'};
const payload={symbol:'NVDA',quote:q};
const original=Buffer.from(JSON.stringify(payload,null,2)+'\r\n');
let calls=0;
const fetcher=async(url,opt)=>{
  calls++;assert.equal(url.origin,'https://data.alpaca.markets');assert.equal(url.pathname,'/v2/stocks/NVDA/quotes/latest');
  assert.equal(url.searchParams.get('feed'),'sip');assert.equal(url.searchParams.get('currency'),'USD');
  assert.equal(opt.method,'GET');assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
  assert.equal(opt.headers['accept-encoding'],'identity');
  assert.equal(opt.headers['APCA-API-KEY-ID'],env.APCA_API_KEY_ID);
  assert.equal(opt.headers['APCA-API-SECRET-KEY'],env.APCA_API_SECRET_KEY);
  return new Response(original,{headers:{'content-type':'application/json'}});
};
const args={instrument,entry,env,clock,fetcher};
for(const bad of [{...entry,feed:'iex'},{...entry,feed:'delayed_sip'},{...entry,realtimeEntitled:false},
  {...entry,exchangeMic:'XNYS'},{...entry,validUntil:now},null]){
  await assert.rejects(collectAlpacaStrategyQuote({...args,entry:bad}),/^Error: STRATEGY_ALPACA_QUOTE_INVALID$/);
}
assert.equal(calls,0);
const native=await collectAlpacaStrategyQuote(args);
assert.equal(calls,1);assert.equal(native.observation.price,100.1);assert.deepEqual(native.rawBody,original);
assert.equal(native.observation.observedAt,'2026-12-03T18:59:55.123Z');
const capture=captureStrategyObservation(native);
assert.deepEqual(normalizeStrategyCaptures([capture],now,{nativeOnly:true}).quotes,[native.observation]);
for(const bad of [{...payload,symbol:'AAPL'},{...payload,currency:'EUR'},
  ...[{bx:'V',ax:'V'},{bx:'N'},{z:'B'},{bp:0},{ap:99},{bs:0},{ap:102},
    {c:['H']},{c:[]},{t:'2026-12-03T18:50:00Z'},{t:'2026-12-03T19:00:10Z'}].map(patch=>({...payload,quote:{...q,...patch}}))]){
  await assert.rejects(collectAlpacaStrategyQuote({...args,fetcher:async()=>Response.json(bad)}),
    /^Error: STRATEGY_ALPACA_QUOTE_INVALID$/);
}
await assert.rejects(collectAlpacaStrategyQuote({...args,fetcher:async()=>new Response('',{status:403})}),
  /^Error: STRATEGY_ALPACA_QUOTE_INVALID$/);
const iex=await collectAlpacaStrategyQuote({...args,instrument:{...instrument,exchangeMic:'IEXG'},
  entry:{...entry,exchangeMic:'IEXG',feed:'iex'},fetcher:async url=>{
    assert.equal(url.searchParams.get('feed'),'iex');
    return Response.json({...payload,quote:{...q,bx:'V',ax:'V',z:'B'}});
  }});
assert.equal(iex.observation.exchangeMic,'IEXG');
assert.equal(iex.observation.price,100.1);
assert.deepEqual(normalizeStrategyCaptures([captureStrategyObservation(iex)],now,{nativeOnly:true}).quotes,[iex.observation]);
for(const makeResponse of [
  ()=>new Response('x'.repeat(200001)),
  ()=>new Response(original,{headers:{'content-length':'200001'}}),
  ()=>new Response(original,{headers:{'content-length':'invalid'}}),
  ()=>new Response(Uint8Array.from([0xff,0xff])),
  ()=>new Response('{bad'),
  ()=>new Response(original,{headers:{'content-encoding':'gzip'}}),
  ()=>new Response(original,{headers:{'content-encoding':'br'}}),
  ()=>Response.redirect('https://example.invalid/',302),
  ()=>{const res=new Response(original);Object.defineProperty(res,'redirected',{value:true});return res;}
]){
  await assert.rejects(collectAlpacaStrategyQuote({...args,fetcher:async()=>makeResponse()}),
    /^Error: STRATEGY_ALPACA_QUOTE_INVALID$/);
}
const changedBytes=structuredClone(capture);
changedBytes.bodyBase64=Buffer.from(JSON.stringify({...payload,quote:{...q,bp:99}})).toString('base64');
assert.throws(()=>normalizeStrategyCaptures([changedBytes],now,{nativeOnly:true}),/STRATEGY_EXECUTION_RECEIPT_INVALID/);
const tampered=structuredClone(capture);tampered.observation.price=99;
assert.throws(()=>normalizeStrategyCaptures([tampered],now,{nativeOnly:true}),/STRATEGY_EXECUTION_RECEIPT_INVALID/);
assert(!JSON.stringify(capture).includes(env.APCA_API_SECRET_KEY));
console.log('PASS native Alpaca quote exact venue and entitled feed, raw byte preservation and replay (synthetic transport only).');
