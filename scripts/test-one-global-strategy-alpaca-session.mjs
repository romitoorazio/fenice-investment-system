import assert from 'node:assert/strict';
import {collectAlpacaStrategySession} from '../lib/market/one-global-strategy-alpaca-session.mjs';
import {captureStrategyObservation,normalizeStrategyCaptures} from '../lib/trading/one-global-strategy-execution-receipts.mjs';
const now='2026-12-03T19:00:00.000Z',clock=()=>now;
const env={APCA_API_KEY_ID:['fixture','key'].join('-'),APCA_API_SECRET_KEY:['fixture','secret'].join('-')};
const entry={exchangeMic:'XNAS',source:'alpaca-market-clock-v3',marketStateEntitled:true,validUntil:'2027-01-02T00:00:00.000Z'};
const row={market:{mic:'XNAS',name:'Nasdaq',acronym:'NASDAQ',timezone:'America/New_York'},
  timestamp:'2026-12-03T13:59:55-05:00',is_market_day:true,phase:'core',
  phase_until:'2026-12-03T16:00:00-05:00',next_market_close:'2026-12-03T16:00:00-05:00',
  next_market_open:'2026-12-04T09:30:00-05:00'};
const payload={clocks:[row]};
const originalBytes=Buffer.from(JSON.stringify(payload,null,2)+'\r\n');
let requests=0;
const fetcher=async(url,opt)=>{
  requests++;assert.equal(url.origin,'https://paper-api.alpaca.markets');
  assert.equal(url.pathname,'/v3/clock');assert.equal(url.searchParams.get('markets'),'XNAS');
  assert.equal(url.searchParams.has('time'),false);assert.equal(opt.method,'GET');
  assert.equal(opt.redirect,'error');assert.equal(opt.cache,'no-store');
  assert.equal(opt.headers['accept-encoding'],'identity');
  assert.equal(opt.headers['APCA-API-KEY-ID'],env.APCA_API_KEY_ID);
  assert.equal(opt.headers['APCA-API-SECRET-KEY'],env.APCA_API_SECRET_KEY);
  return new Response(originalBytes,{headers:{'content-type':'application/json'}});
};
const args={exchangeMic:'XNAS',entry,env,clock,fetcher};
await assert.rejects(collectAlpacaStrategySession({...args,entry:{...entry,marketStateEntitled:false}}));
await assert.rejects(collectAlpacaStrategySession({...args,exchangeMic:'XMIL'}));
assert.equal(requests,0);
const native=await collectAlpacaStrategySession(args);
assert.equal(requests,1);assert.equal(native.observation.state,'OPEN');
assert.equal(native.observation.observedAt,'2026-12-03T18:59:55.000Z');
assert.deepEqual(native.rawBody,originalBytes);
const aliasNative=await collectAlpacaStrategySession({...args,env:{ALPACA_API_KEY:env.APCA_API_KEY_ID,ALPACA_API_SECRET:env.APCA_API_SECRET_KEY}});
assert.deepEqual(aliasNative.rawBody,originalBytes);
const beforeXmil=requests;
await assert.rejects(collectAlpacaStrategySession({...args,exchangeMic:'XMIL',entry:{...entry,exchangeMic:'XMIL'}}),/STRATEGY_ALPACA_SESSION_INVALID/);
assert.equal(requests,beforeXmil);
for(const badEnv of [null,{APCA_API_KEY_ID:123,APCA_API_SECRET_KEY:{}},{APCA_API_KEY_ID:'fixture',APCA_API_SECRET_KEY:123}]){
  await assert.rejects(collectAlpacaStrategySession({...args,env:badEnv}),/^Error: STRATEGY_ALPACA_SESSION_INVALID$/);
}
assert.equal(requests,beforeXmil);
const capture=captureStrategyObservation(native);
assert.deepEqual(normalizeStrategyCaptures([capture],now,{nativeOnly:true}).sessions,[native.observation]);
for(const phase of ['closed','pre','post','lunch']){
  const closed=await collectAlpacaStrategySession({...args,fetcher:async()=>Response.json({clocks:[{...row,phase}]})});
  assert.equal(closed.observation.state,'CLOSED');
}
for(const bad of [{clocks:[{...row,market:{mic:'XNYS'}}]},{clocks:[row,row]},
 {clocks:[{...row,is_market_day:false}]},{clocks:[{...row,timestamp:'2026-12-03T18:58:00Z'}]},
 {clocks:[{...row,timestamp:'2026-12-03T19:00:10Z'}]},{clocks:[{...row,phase_until:now}]},
 {clocks:[{...row,next_market_close:now}]},{clocks:[{...row,next_market_open:undefined}]},{clocks:[{...row,next_market_close:undefined}]}]){
  await assert.rejects(collectAlpacaStrategySession({...args,fetcher:async()=>Response.json(bad)}),
    /STRATEGY_ALPACA_SESSION_INVALID/);
}
const nearClose=await collectAlpacaStrategySession({...args,fetcher:async()=>Response.json({clocks:[{
  ...row,phase_until:'2026-12-03T19:00:01.000Z',next_market_close:'2026-12-03T19:00:01.000Z'}]})});
const nearCloseCapture=captureStrategyObservation(nearClose);
assert.throws(()=>normalizeStrategyCaptures([nearCloseCapture],'2026-12-03T19:00:02.000Z',{nativeOnly:true}),/STRATEGY_EXECUTION_RECEIPT_INVALID/);
const changed=structuredClone(capture);changed.observation.exchangeMic='XNYS';
assert.throws(()=>normalizeStrategyCaptures([changed],now,{nativeOnly:true}),/STRATEGY_EXECUTION_RECEIPT_INVALID/);
assert(!JSON.stringify(capture).includes(env.APCA_API_SECRET_KEY));
console.log('PASS native Alpaca market clock v3 exact MIC, core-only session and raw replay (synthetic transport only).');
