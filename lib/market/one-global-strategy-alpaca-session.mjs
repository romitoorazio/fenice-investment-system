/** Exact-market Alpaca PAPER clock v3; read-only, no order endpoint.
 * Schema: https://docs.alpaca.markets/us/reference/clock-1
 * The pre-existing registry must specifically authorize this session source.
 */
const SOURCE='alpaca-market-clock-v3';
// The provider lists MTAA, not XMIL. Do not equate market codes: XMIL needs a separate exact-market session source or a reviewed identity mapping.
const mics=new Set(['IEXG','XNAS','XNYS','CEUX','CHIX','MTAA','XAMS','XBRU','XDUB','XETR','XLIS','XLON','XPAR','XHKG','XSAU','XTKS']);
const fail=()=>{throw Error('STRATEGY_ALPACA_SESSION_INVALID');};
const iso=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x;
function timestamp(x){
  if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(x))fail();
  const t=Date.parse(x);if(!Number.isFinite(t))fail();
  return new Date(t).toISOString();
}
function entitled(entry,mic,now){
  return entry?.exchangeMic===mic&&entry.source===SOURCE&&entry.marketStateEntitled===true
    &&iso(now)&&iso(entry.validUntil)&&entry.validUntil>now
    &&Date.parse(entry.validUntil)-Date.parse(now)<=366*86400000;
}
export function parseAlpacaNativeSession(payload,{exchangeMic,receivedAt,executedAt=receivedAt}={}){
  if(!mics.has(exchangeMic)||!iso(receivedAt)||!iso(executedAt)||executedAt<receivedAt||!Array.isArray(payload?.clocks)||payload.clocks.length!==1)fail();
  const row=payload.clocks[0];
  if(row?.market?.mic!==exchangeMic||typeof row.is_market_day!=='boolean'
    ||!['closed','pre','core','lunch','post'].includes(row.phase))fail();
  const observedAt=timestamp(row.timestamp),until=timestamp(row.phase_until);
  timestamp(row.next_market_open);
  const nextClose=timestamp(row.next_market_close);
  const age=Date.parse(receivedAt)-Date.parse(observedAt);
  if(age<0||age>60000||until<=receivedAt||until<=observedAt)fail();
  const open=row.phase==='core';
  if(open&&(!row.is_market_day||until<=executedAt||nextClose<=executedAt))fail();
  return {exchangeMic,source:SOURCE,state:open?'OPEN':'CLOSED',authoritative:true,observedAt};
}
export async function collectAlpacaStrategySession({exchangeMic,entry,env=process.env,fetcher=fetch,
  clock=()=>new Date().toISOString()}={}){
  const credential=(primary,alias)=>{
    const value=typeof primary==='string'&&primary.trim()?primary:alias;
    return typeof value==='string'?value.trim():undefined;
  };
  const key=credential(env?.APCA_API_KEY_ID,env?.ALPACA_API_KEY),
    secret=credential(env?.APCA_API_SECRET_KEY,env?.ALPACA_API_SECRET);
  if(!mics.has(exchangeMic)||!entitled(entry,exchangeMic,clock())
    ||typeof key!=='string'||!key.trim()||typeof secret!=='string'||!secret.trim())fail();
  const url=new URL('https://paper-api.alpaca.markets/v3/clock');
  url.searchParams.set('markets',exchangeMic);
  // No `time` override: never request historical or hypothetical sessions.
  try{
    const response=await fetcher(url,{method:'GET',cache:'no-store',redirect:'error',
      signal:AbortSignal.timeout(8000),headers:{accept:'application/json',
        'APCA-API-KEY-ID':key.trim(),'APCA-API-SECRET-KEY':secret.trim()}});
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
    if(rawBody.length<2||!entitled(entry,exchangeMic,receivedAt))fail();
    const payload=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(rawBody));
    const observation=parseAlpacaNativeSession(payload,{exchangeMic,receivedAt});
    return {kind:'sessions',nativeProfile:'ALPACA_CLOCK_V3',rawBody,receivedAt,observation};
  }catch{fail();}
}
