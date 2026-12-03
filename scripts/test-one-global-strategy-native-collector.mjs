import assert from 'node:assert/strict';
import {createNativeStrategyCollector} from '../lib/market/one-global-strategy-native-collector.mjs';
import {normalizeStrategyCaptures} from '../lib/trading/one-global-strategy-execution-receipts.mjs';
import {runWorldPaperV7} from '../lib/trading/world-paper-v7.mjs';
const now='2026-12-03T19:00:00.000Z',clock=()=>now,validUntil='2027-01-02T00:00:00.000Z';
const epoch=Date.parse(now)/1000-5;
const env={APCA_API_KEY_ID:['fixture','key'].join('-'),APCA_API_SECRET_KEY:['fixture','secret'].join('-'),
  TWELVE_DATA_API_KEY:['fixture','twelve'].join('-')};
const target=ticker=>({ticker,exchangeMic:'XNAS',currency:'USD',status:'active',assetClass:'equity',region:'US',country:'US'});
const instruments=[target('NVDA'),target('MSFT')];
const rights={exchangeMic:'XNAS',currency:'USD',usageScope:'NON_DISPLAY_INTERNAL',automatedUseAllowed:true,
  realtimeEntitled:true,dualControlVerified:true,evidenceRef:'fixture://existing-permission',evidenceSha256:'c'.repeat(64),validUntil};
const entitlements={sources:[{...rights,provider:'alpaca',sourceFamily:'fixture-a',feed:'sip'},
  {...rights,provider:'twelve-data',sourceFamily:'fixture-t'}],
  sessions:[{exchangeMic:'XNAS',source:'alpaca-market-clock-v3',marketStateEntitled:true,validUntil}],
  fx:[{provider:'twelve-data',sourceFamily:'fixture-fx',from:'USD',to:'EUR',paperUseAllowed:true,realtimeEntitled:true,validUntil}]};
const counts={session:0,fx:0,alpaca:0,twelve:0};
const fetcher=async url=>{
  if(url.hostname==='paper-api.alpaca.markets'){
    counts.session++;assert.equal(url.searchParams.get('markets'),'XNAS');
    return Response.json({clocks:[{market:{mic:'XNAS'},timestamp:'2026-12-03T18:59:55Z',
      is_market_day:true,phase:'core',phase_until:'2026-12-03T21:00:00Z',
      next_market_close:'2026-12-03T21:00:00Z',next_market_open:'2026-12-04T14:30:00Z'}]});
  }
  if(url.hostname==='data.alpaca.markets'){
    counts.alpaca++;const symbol=url.pathname.split('/')[3];
    return Response.json({symbol,quote:{bp:100,ap:100.2,bs:100,as:100,bx:'Q',ax:'Q',c:['R'],z:'C',t:'2026-12-03T18:59:55Z'}});
  }
  assert.equal(url.hostname,'api.twelvedata.com');
  if(url.pathname==='/exchange_rate'){counts.fx++;return Response.json({symbol:'USD/EUR',rate:'.92'.replace(/^\./,'0.'),timestamp:epoch});}
  counts.twelve++;const symbol=url.searchParams.get('symbol');
  if(symbol==='MSFT')return new Response('',{status:429});
  return Response.json({symbol,mic_code:'XNAS',currency:'USD',close:'100.10',last_quote_at:epoch});
};
const collect=createNativeStrategyCollector({entitlements,env,fetcher,clock});
const result=await collect({targets:instruments});
assert.deepEqual(counts,{session:1,fx:1,alpaca:2,twelve:2});
const observations=normalizeStrategyCaptures(result.captures,now,{nativeOnly:true});
assert.equal(observations.sessions.length,1);assert.equal(observations.fx.length,1);
assert.deepEqual(observations.quotes.map(q=>q.symbol),['NVDA','NVDA']);
const proof=runWorldPaperV7({instruments,...observations,entitlements:result.entitlements,nowIso:now});
assert.equal(proof.listings.find(x=>x.key==='XNAS:NVDA').ready,true);
assert.equal(proof.listings.find(x=>x.key==='XNAS:MSFT').ready,false);
await assert.rejects(collect({targets:[instruments[0],instruments[0]]}),/STRATEGY_COLLECTOR_AMBIGUOUS_LISTING/);
const before={...counts};
const empty=await createNativeStrategyCollector({entitlements:{...entitlements,sources:[entitlements.sources[0]]},env,fetcher,clock})({targets:instruments});
assert.deepEqual(empty.captures,[]);assert.deepEqual(counts,before);
assert.throws(()=>createNativeStrategyCollector({entitlements:{...entitlements,fx:[null]}}),/STRATEGY_COLLECTOR_REGISTRY_INVALID/);
console.log('PASS native strategy collector: deduplicated market/FX calls, independent two-source proof, isolated provider failure (synthetic transport only).');
