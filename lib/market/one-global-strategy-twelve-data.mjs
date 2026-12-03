/** Native Twelve Data read-only capture, independent of the order engine.
 * Existing reviewed permissions are an input, never inferred from API success.
 * No acquisition, subscription, brokerage, or public disclosure.
 */
import {parseTwelveDataQuoteTime} from '../trading/twelve-data-batch.mjs';
const fail=()=>{throw Error('STRATEGY_TWELVE_DATA_EVIDENCE_INVALID');};
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const fresh=(at,now,max=120000)=>iso(at)&&iso(now)&&Date.parse(now)-Date.parse(at)>=0&&Date.parse(now)-Date.parse(at)<=max;
const label=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9._-]{0,63}$/.test(x);
const positive=x=>(typeof x==='number'||typeof x==='string'&&/^\d+(?:\.\d+)?$/.test(x))&&Number.isFinite(Number(x))&&Number(x)>0;
const validUntil=(x,now)=>iso(x)&&iso(now)&&x>now&&Date.parse(x)-Date.parse(now)<=366*86400000;
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x)&&x.status!=='error'&&!x.code;
export function parseTwelveDataNativeQuote(payload,{symbol,exchangeMic,currency,receivedAt}={}){
  if(!object(payload)||typeof symbol!=='string'||!/^[A-Z0-9][A-Z0-9._-]{0,23}$/.test(symbol)
    ||! /^[A-Z0-9]{4}$/.test(exchangeMic||'')||! /^[A-Z]{3}$/.test(currency||'')
    ||payload.symbol!==symbol||payload.mic_code!==exchangeMic||payload.currency!==currency
    ||(payload.exchange_mic!==undefined&&payload.exchange_mic!==exchangeMic)
    ||(payload.mic!==undefined&&payload.mic!==exchangeMic)||!positive(payload.close))fail();
  const t=parseTwelveDataQuoteTime(payload);
  if(t.paperTimestampVerified!==true||!fresh(t.observedAt,receivedAt))fail();
  return {price:Number(payload.close),observedAt:t.observedAt};
}
export function parseTwelveDataNativeFx(payload,{from,to,receivedAt}={}){
  if(!object(payload)||! /^[A-Z]{3}$/.test(from||'')||from==='EUR'||to!=='EUR'
    ||payload.symbol!==from+'/EUR'||!positive(payload.rate)||Number(payload.rate)>5||!positive(payload.timestamp))fail();
  const timestamp=Number(payload.timestamp)*1000;
  if(!Number.isSafeInteger(timestamp)||timestamp>8640000000000000)fail();
  const observedAt=new Date(timestamp).toISOString();
  if(!fresh(observedAt,receivedAt))fail();
  return {rate:Number(payload.rate),observedAt};
}
function verifiedQuoteEntry(entry,instrument,now){
  return entry?.provider==='twelve-data'&&label(entry.sourceFamily)
    &&entry.exchangeMic===instrument.exchangeMic&&entry.currency===instrument.currency
    &&entry.usageScope==='NON_DISPLAY_INTERNAL'&&entry.automatedUseAllowed===true
    &&entry.realtimeEntitled===true&&entry.dualControlVerified===true
    &&typeof entry.evidenceRef==='string'&&entry.evidenceRef.length>0&&entry.evidenceRef.length<=256
    &&/^[a-f0-9]{64}$/.test(entry.evidenceSha256||'')&&validUntil(entry.validUntil,now);
}
function verifiedFxEntry(entry,from,now){
  return entry?.provider==='twelve-data'&&label(entry.sourceFamily)
    &&entry.from===from&&entry.to==='EUR'&&entry.paperUseAllowed===true
    &&entry.realtimeEntitled===true&&validUntil(entry.validUntil,now);
}
async function requestOriginal({endpoint,params,env,fetcher,clock}){
  const key=env.TWELVE_DATA_API_KEY;
  if(typeof key!=='string'||!key.trim())fail();
  const url=new URL('https://api.twelvedata.com/'+endpoint);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  // Same configured key/endpoint as existing Fenice market probes; no new plan.
  url.searchParams.set('apikey',key.trim());
  try{
    const response=await fetcher(url,{method:'GET',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(8000),headers:{accept:'application/json'}});
    if(!response?.ok||!response.body)fail();
    const length=response.headers?.get('content-length');
    if(length!==null&&length!==undefined&&(!/^\d+$/.test(length)||Number(length)>200000))fail();
    const reader=response.body.getReader(),chunks=[];
    let size=0;
    try{
      while(true){
        const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;if(size>200000){await reader.cancel();fail();}
        chunks.push(Buffer.from(value));
      }
    }finally{reader.releaseLock();}
    const rawBody=Buffer.concat(chunks,size),receivedAt=clock();
    if(rawBody.length<2||!iso(receivedAt))fail();
    const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(rawBody));
    return {rawBody,payload,receivedAt};
  }catch{fail();} // no URL, key, response text or provider exception in logs
}
export async function collectTwelveDataStrategyQuote({instrument,entry,env=process.env,fetcher=fetch,
  clock=()=>new Date().toISOString()}={}){
  if(!instrument||!verifiedQuoteEntry(entry,instrument,clock())||instrument.status!=='active'
    ||instrument.paperExecutionAllowed===false||!['equity','etf'].includes(instrument.assetClass)
    ||! /^[A-Z0-9][A-Z0-9._-]{0,23}$/.test(instrument.ticker||'')
    ||! /^[A-Z0-9]{4}$/.test(instrument.exchangeMic||'')||! /^[A-Z]{3}$/.test(instrument.currency||''))fail();
  const identity={symbol:instrument.ticker,exchangeMic:instrument.exchangeMic,currency:instrument.currency};
  const {payload,rawBody,receivedAt}=await requestOriginal({endpoint:'quote',
    params:{symbol:identity.symbol,mic_code:identity.exchangeMic,interval:'1min'},env,fetcher,clock});
  if(!verifiedQuoteEntry(entry,instrument,receivedAt))fail();
  const values=parseTwelveDataNativeQuote(payload,{...identity,receivedAt});
  return {kind:'quotes',nativeProfile:'TWELVE_DATA_QUOTE_V1',rawBody,receivedAt,observation:{...identity,...values,
    sourceFamily:entry.sourceFamily,provider:'twelve-data',realtime:true,
    provenanceVerified:true,exactVenueVerified:true,entitlement:{status:'VERIFIED',
      usageScope:entry.usageScope,automatedUseAllowed:true,dualControlVerified:true,
      evidenceRef:entry.evidenceRef,evidenceSha256:entry.evidenceSha256,validUntil:entry.validUntil}}};
}
export async function collectTwelveDataStrategyFx({from,entry,env=process.env,fetcher=fetch,
  clock=()=>new Date().toISOString()}={}){
  if(! /^[A-Z]{3}$/.test(from||'')||from==='EUR'||!verifiedFxEntry(entry,from,clock()))fail();
  const {payload,rawBody,receivedAt}=await requestOriginal({endpoint:'exchange_rate',
    params:{symbol:from+'/EUR',timezone:'UTC'},env,fetcher,clock});
  if(!verifiedFxEntry(entry,from,receivedAt))fail();
  const values=parseTwelveDataNativeFx(payload,{from,to:'EUR',receivedAt});
  return {kind:'fx',nativeProfile:'TWELVE_DATA_FX_V1',rawBody,receivedAt,observation:{from,to:'EUR',...values,
    sourceFamily:entry.sourceFamily,provenanceVerified:true,realtime:true}};
}
