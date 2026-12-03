/** Internal bounded market collector; no HTTP endpoint or broker integration.
 * The caller must load the trusted existing private entitlement registry.
 * All prices and sessions are obtained from fixed native adapters.
 */
import {collectAlpacaStrategyQuote,alpacaNativeQuoteEntryAllowed} from './one-global-strategy-alpaca-quote.mjs';
import {collectAlpacaStrategySession} from './one-global-strategy-alpaca-session.mjs';
import {collectTwelveDataStrategyQuote,collectTwelveDataStrategyFx} from './one-global-strategy-twelve-data.mjs';
import {captureStrategyObservation,normalizeStrategyCaptures} from '../trading/one-global-strategy-execution-receipts.mjs';
const fail=code=>{throw Error('STRATEGY_COLLECTOR_'+code);};
const unique=(rows,predicate)=>{const a=rows.filter(predicate);return a.length===1?a[0]:null;};
const validRows=x=>Array.isArray(x)&&x.length<=10000&&Array.from(x).every(r=>r&&typeof r==='object'&&!Array.isArray(r));
const key=i=>i.exchangeMic+':'+i.ticker;
async function bounded(items,fn,concurrency=4){
  const out=[];
  for(let i=0;i<items.length;i+=concurrency)out.push(...await Promise.all(items.slice(i,i+concurrency).map(fn)));
  return out;
}
export function createNativeStrategyCollector({entitlements,env=process.env,fetcher=fetch,
  clock=()=>new Date().toISOString()}={}){
  if(!['sources','sessions','fx'].every(k=>validRows(entitlements?.[k])))fail('REGISTRY_INVALID');
  const registry=structuredClone(entitlements);
  // Only adapter-defined denials are isolated; programming errors must surface.
  const safe=async(fn,args,expected)=>{
    try{return captureStrategyObservation(await fn({...args,env,fetcher,clock}));}
    catch(e){if(e?.message===expected||e?.message==='STRATEGY_EXECUTION_RECEIPT_INVALID')return null;throw e;}
  };
  return async({targets}={})=>{
    if(!Array.isArray(targets)||targets.length>60||Array.from(targets).some(i=>!i||typeof i!=='object'
      ||typeof i.ticker!=='string'||typeof i.exchangeMic!=='string'||typeof i.currency!=='string'))fail('TARGETS_INVALID');
    if(new Set(targets.map(key)).size!==targets.length)fail('AMBIGUOUS_LISTING');
    const eligible=[];
    for(const instrument of targets){
      if(instrument.status!=='active'||instrument.paperExecutionAllowed===false||!['equity','etf'].includes(instrument.assetClass))continue;
      const match=x=>x.exchangeMic===instrument.exchangeMic&&x.currency===instrument.currency;
      const alpaca=unique(registry.sources,x=>match(x)&&x.provider==='alpaca'&&alpacaNativeQuoteEntryAllowed(x,instrument,clock()));
      const twelve=unique(registry.sources,x=>match(x)&&x.provider==='twelve-data');
      const session=unique(registry.sessions,x=>x.exchangeMic===instrument.exchangeMic&&x.source==='alpaca-market-clock-v3');
      const fx=instrument.currency==='EUR'?null:unique(registry.fx,x=>x.provider==='twelve-data'&&x.from===instrument.currency&&x.to==='EUR');
      if(!alpaca||!twelve||!session||(instrument.currency!=='EUR'&&!fx)
        ||typeof twelve.sourceFamily!=='string'||alpaca.sourceFamily.toLowerCase()===twelve.sourceFamily.toLowerCase())continue;
      eligible.push({instrument,alpaca,twelve,session,fx});
    }
    const sessionEntries=[...new Map(eligible.map(x=>[x.instrument.exchangeMic,x.session])).entries()];
    const sessions=new Map(await bounded(sessionEntries,async([exchangeMic,entry])=>[exchangeMic,
      await safe(collectAlpacaStrategySession,{exchangeMic,entry},'STRATEGY_ALPACA_SESSION_INVALID')]));
    const open=eligible.filter(x=>sessions.get(x.instrument.exchangeMic)?.observation.state==='OPEN');
    const fxEntries=[...new Map(open.filter(x=>x.fx).map(x=>[x.instrument.currency,x.fx])).entries()];
    const rates=new Map(await bounded(fxEntries,async([from,entry])=>[from,
      await safe(collectTwelveDataStrategyFx,{from,entry},'STRATEGY_TWELVE_DATA_EVIDENCE_INVALID')]));
    const available=open.filter(x=>x.instrument.currency==='EUR'||rates.get(x.instrument.currency));
    const pairs=await bounded(available,async({instrument,alpaca,twelve})=>{
      const [a,t]=await Promise.all([
        safe(collectAlpacaStrategyQuote,{instrument,entry:alpaca},'STRATEGY_ALPACA_QUOTE_INVALID'),
        safe(collectTwelveDataStrategyQuote,{instrument,entry:twelve},'STRATEGY_TWELVE_DATA_EVIDENCE_INVALID')]);
      return {instrument,a,t};
    });
    const now=clock();
    const usable=c=>{
      if(!c)return false;
      const max=c.kind==='sessions'?60000:120000;
      const age=Date.parse(now)-Date.parse(c.observation.observedAt);
      if(!Number.isFinite(age)||age<0||age>max)return false;
      try{normalizeStrategyCaptures([c],now,{nativeOnly:true});return true;}
      catch(e){if(e?.message==='STRATEGY_EXECUTION_RECEIPT_INVALID')return false;throw e;}
    };
    const accepted=pairs.filter(({instrument,a,t})=>usable(a)&&usable(t)
      &&usable(sessions.get(instrument.exchangeMic))&&(instrument.currency==='EUR'||usable(rates.get(instrument.currency))));
    const captures=[...new Map(accepted.map(x=>[x.instrument.exchangeMic,sessions.get(x.instrument.exchangeMic)])).values(),
      ...new Map(accepted.filter(x=>x.instrument.currency!=='EUR').map(x=>[x.instrument.currency,rates.get(x.instrument.currency)])).values(),
      ...accepted.flatMap(x=>[x.a,x.t])];
    return {captures,entitlements:structuredClone(registry)};
  };
}
