import assert from 'node:assert/strict';
import {collectTwelveDataStrategyQuote,collectTwelveDataStrategyFx} from '../lib/market/one-global-strategy-twelve-data.mjs';
import {captureStrategyObservation,normalizeStrategyCaptures} from '../lib/trading/one-global-strategy-execution-receipts.mjs';
const now='2026-12-03T19:00:00.000Z',clock=()=>now,observedAt='2026-12-03T18:59:50.000Z';
const epoch=Date.parse(observedAt)/1000,validUntil='2027-01-02T00:00:00.000Z';
const instrument={ticker:'NVDA',exchangeMic:'XNAS',currency:'USD',status:'active',assetClass:'equity'};
const entry={provider:'twelve-data',sourceFamily:'fixture-twelve',exchangeMic:'XNAS',currency:'USD',
  usageScope:'NON_DISPLAY_INTERNAL',automatedUseAllowed:true,realtimeEntitled:true,dualControlVerified:true,
  evidenceRef:'fixture://existing-permission',evidenceSha256:'a'.repeat(64),validUntil};
const fxEntry={provider:'twelve-data',sourceFamily:'fixture-twelve-fx',from:'USD',to:'EUR',
  paperUseAllowed:true,realtimeEntitled:true,validUntil};
const quote={symbol:'NVDA',mic_code:'XNAS',currency:'USD',close:'100.10',last_quote_at:epoch};
const fx={symbol:'USD/EUR',rate:'0.92',timestamp:epoch};
const env={TWELVE_DATA_API_KEY:['synthetic','test','only'].join('-')};
const quoteBytes=Buffer.from(JSON.stringify(quote,null,2)+'\n'),fxBytes=Buffer.from(JSON.stringify(fx,null,4)+'\r\n');
let calls=0;
const fetcher=async(url,opt)=>{
  calls++;assert.equal(url.origin,'https://api.twelvedata.com');assert.equal(opt.method,'GET');
  assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
  assert.equal(opt.headers['accept-encoding'],'identity');
  assert.equal(url.searchParams.get('apikey'),env.TWELVE_DATA_API_KEY);
  if(url.pathname==='/quote'){
    assert.equal(url.searchParams.get('symbol'),'NVDA');assert.equal(url.searchParams.get('mic_code'),'XNAS');
    assert.equal(url.searchParams.get('interval'),'1min');
    return new Response(quoteBytes,{headers:{'content-type':'application/json'}});
  }
  assert.equal(url.pathname,'/exchange_rate');assert.equal(url.searchParams.get('symbol'),'USD/EUR');
  return new Response(fxBytes,{headers:{'content-type':'application/json'}});
};
const args={instrument,entry,env,fetcher,clock};
await assert.rejects(collectTwelveDataStrategyQuote({...args,entry:{...entry,realtimeEntitled:false}}));
await assert.rejects(collectTwelveDataStrategyQuote({...args,entry:{...entry,exchangeMic:'XNYS'}}));
await assert.rejects(collectTwelveDataStrategyQuote({...args,entry:{...entry,dualControlVerified:false}}));
assert.equal(calls,0);
const nativeQuote=await collectTwelveDataStrategyQuote(args);
const nativeFx=await collectTwelveDataStrategyFx({from:'USD',entry:fxEntry,env,fetcher,clock});
assert.equal(calls,2);
assert.equal(nativeQuote.observation.price,100.1);assert.equal(nativeQuote.observation.observedAt,observedAt);
assert.equal(nativeFx.observation.rate,.92);
assert.deepEqual(nativeQuote.rawBody,quoteBytes);
assert.deepEqual(nativeFx.rawBody,fxBytes);
const captured=[nativeQuote,nativeFx].map(captureStrategyObservation);
const replay=normalizeStrategyCaptures(captured,now,{nativeOnly:true});
assert.deepEqual(replay.quotes,[nativeQuote.observation]);assert.deepEqual(replay.fx,[nativeFx.observation]);
assert(!JSON.stringify(captured).includes(env.TWELVE_DATA_API_KEY));
for(const payload of [{...quote,symbol:'AAPL'},{...quote,mic_code:'XNYS'},
  {...quote,currency:'EUR'},{...quote,last_quote_at:epoch-121},{...quote,last_quote_at:epoch+20},
  {...quote,close:'0'},{...quote,status:'error'}]){
  await assert.rejects(collectTwelveDataStrategyQuote({...args,fetcher:async()=>Response.json(payload)}),
    /STRATEGY_TWELVE_DATA_EVIDENCE_INVALID/);
}
await assert.rejects(collectTwelveDataStrategyFx({from:'USD',entry:fxEntry,env,clock,
  fetcher:async()=>Response.json({...fx,symbol:'EUR/USD'})}),/STRATEGY_TWELVE_DATA_EVIDENCE_INVALID/);
await assert.rejects(collectTwelveDataStrategyFx({from:'USD',entry:fxEntry,env,clock,
  fetcher:async()=>Response.json({...fx,rate:'999999'})}),/STRATEGY_TWELVE_DATA_EVIDENCE_INVALID/);
await assert.rejects(collectTwelveDataStrategyQuote({...args,fetcher:async()=>{throw Error('do-not-print-fixture');}}),
  /^Error: STRATEGY_TWELVE_DATA_EVIDENCE_INVALID$/);
const tampered=structuredClone(captured);tampered[0].observation.price=99;
assert.throws(()=>normalizeStrategyCaptures(tampered,now,{nativeOnly:true}),/STRATEGY_EXECUTION_RECEIPT_INVALID/);
const normalized=captureStrategyObservation({kind:'quotes',observation:nativeQuote.observation,
  rawBody:Buffer.from(JSON.stringify(nativeQuote.observation)),receivedAt:now});
assert.throws(()=>normalizeStrategyCaptures([normalized],now,{nativeOnly:true}),/STRATEGY_EXECUTION_RECEIPT_INVALID/);
console.log('PASS native Twelve Data quote/FX parser: exact listing and pair, bounded fixed requests, native body replay, fixture rejection in production (synthetic transport only).');
