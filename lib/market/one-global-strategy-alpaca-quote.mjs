/** Second native PAPER quote adapter, existing Alpaca market-data credentials only.
 * https://docs.alpaca.markets/us/reference/stocklatestquotesingle-1
 * Never promote IEX prices to the primary Nasdaq/NYSE venue. SIP is queried
 * only when the private registry explicitly identifies that existing feed.
 * No brokerage endpoints, orders, delayed fallback or subscription changes.
 */
const profiles=Object.freeze({
  XNAS:Object.freeze({feed:'sip',exchange:'Q',tape:'C'}),
  XNYS:Object.freeze({feed:'sip',exchange:'N',tape:'A'}),
  IEXG:Object.freeze({feed:'iex',exchange:'V',tape:'B'}),
});
const fail=()=>{throw Error('STRATEGY_ALPACA_QUOTE_INVALID');};
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
const positive=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const symbolOk=x=>typeof x==='string'&&/^[A-Z0-9][A-Z0-9._-]{0,23}$/.test(x);
const fresh=(at,now)=>iso(at)&&iso(now)&&Date.parse(now)-Date.parse(at)>=0&&Date.parse(now)-Date.parse(at)<=120000;
const profileFor=mic=>typeof mic==='string'&&Object.hasOwn(profiles,mic)?profiles[mic]:null;
const credential=(primary,alias)=>{
  const value=typeof primary==='string'&&primary.trim()?primary:alias;
  return typeof value==='string'?value.trim():'';
};
export function alpacaNativeQuoteEntryAllowed(entry,{exchangeMic,currency}={},now){
  const profile=profileFor(exchangeMic);
  return !!profile&&currency==='USD'&&entry?.provider==='alpaca'&&entry.feed===profile.feed
    &&entry.exchangeMic===exchangeMic&&entry.currency===currency
    &&typeof entry.sourceFamily==='string'&&/^[a-z0-9][a-z0-9._-]{0,63}$/.test(entry.sourceFamily)
    &&entry.usageScope==='NON_DISPLAY_INTERNAL'&&entry.automatedUseAllowed===true
    &&entry.realtimeEntitled===true&&entry.dualControlVerified===true
    &&typeof entry.evidenceRef==='string'&&entry.evidenceRef.trim().length>0&&entry.evidenceRef.length<=256
    &&/^[a-f0-9]{64}$/.test(entry.evidenceSha256||'')&&iso(now)&&iso(entry.validUntil)
    &&entry.validUntil>now&&Date.parse(entry.validUntil)-Date.parse(now)<=366*86400000;
}
export function parseAlpacaNativeQuote(payload,{symbol,exchangeMic,currency,receivedAt}={}){
  const profile=profileFor(exchangeMic);
  const q=payload?.quote;
  if(!profile||!symbolOk(symbol)||currency!=='USD'||payload?.symbol!==symbol
    ||(payload.currency!==undefined&&payload.currency!==currency)||!q
    ||q.bx!==profile.exchange||q.ax!==profile.exchange||q.z!==profile.tape
    ||!positive(q.bp)||!positive(q.ap)||q.ap<q.bp
    ||!Number.isSafeInteger(q.bs)||q.bs<=0||!Number.isSafeInteger(q.as)||q.as<=0
    ||!Array.isArray(q.c)||![1,2].includes(q.c.length)||Array.from(q.c).some(x=>x!=='R')
    ||typeof q.t!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z$/.test(q.t))fail();
  const t=Date.parse(q.t);
  if(!Number.isFinite(t))fail();
  const observedAt=new Date(t).toISOString();
  const price=q.bp+(q.ap-q.bp)/2;
  if(!fresh(observedAt,receivedAt)||!positive(price)||(q.ap-q.bp)/price>0.005)fail();
  return {price,observedAt};
}
export async function collectAlpacaStrategyQuote({instrument,entry,env=process.env,fetcher=fetch,
  clock=()=>new Date().toISOString()}={}){
  if(!instrument||instrument.status!=='active'||instrument.paperExecutionAllowed===false
    ||!['equity','etf'].includes(instrument.assetClass)||!symbolOk(instrument.ticker)
    ||!alpacaNativeQuoteEntryAllowed(entry,instrument,clock()))fail();
  const key=credential(env?.APCA_API_KEY_ID,env?.ALPACA_API_KEY),
    secret=credential(env?.APCA_API_SECRET_KEY,env?.ALPACA_API_SECRET);
  if(!key||!secret)fail();
  const identity={symbol:instrument.ticker,exchangeMic:instrument.exchangeMic,currency:instrument.currency};
  const url=new URL('https://data.alpaca.markets/v2/stocks/'+encodeURIComponent(identity.symbol)+'/quotes/latest');
  url.searchParams.set('feed',profileFor(identity.exchangeMic).feed);
  url.searchParams.set('currency','USD');
  try{
    const response=await fetcher(url,{method:'GET',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(8000),headers:{accept:'application/json',
        'APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':secret}});
    if(!response?.ok||!response.body)fail();
    const length=response.headers?.get('content-length');
    if(length!==null&&length!==undefined&&(!/^\d+$/.test(length)||Number(length)>200000))fail();
    const reader=response.body.getReader(),chunks=[];let size=0;
    try{
      while(true){const {done,value}=await reader.read();if(done)break;
        size+=value.byteLength;if(size>200000){await reader.cancel();fail();}
        chunks.push(Buffer.from(value));}
    }finally{reader.releaseLock();}
    const rawBody=Buffer.concat(chunks,size),receivedAt=clock();
    if(rawBody.length<2||!alpacaNativeQuoteEntryAllowed(entry,instrument,receivedAt))fail();
    const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(rawBody));
    const values=parseAlpacaNativeQuote(payload,{...identity,receivedAt});
    return {kind:'quotes',nativeProfile:'ALPACA_QUOTE_V2',rawBody,receivedAt,
      observation:{...identity,...values,provider:'alpaca',sourceFamily:entry.sourceFamily,
        realtime:true,provenanceVerified:true,exactVenueVerified:true,entitlement:{
          status:'VERIFIED',usageScope:entry.usageScope,automatedUseAllowed:true,dualControlVerified:true,
          evidenceRef:entry.evidenceRef,evidenceSha256:entry.evidenceSha256,validUntil:entry.validUntil}}};
  }catch{fail();}
}
