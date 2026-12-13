// Foundation research only; no PAPER state or authority changes.
const HOUR=3600000, WINDOW=7*24*HOUR;

export function currentQuote(observedAt,now=Date.now()){
  if(typeof observedAt!=="string"||!observedAt.trim()||!Number.isFinite(now))return false;
  // Date-only provider quotes deliberately use the earliest possible UTC time;
  // never infer an intraday timestamp or extend the existing 36-hour limit.
  const stamp=Date.parse(observedAt),age=now-stamp;
  return Number.isFinite(stamp)&&age>=0&&age<=36*HOUR;
}

export function admissibleQuote(price,change,observedAt,now=Date.now()){
  return Number.isFinite(price)&&price>0&&Number.isFinite(change)&&currentQuote(observedAt,now);
}

// These are listed USD funds. Never relabel a historical bar or a different
// instrument as the latest fund quote, or the fund as a spot metal price.
const researchFunds=new Set(['GLD','SLV','CPER','URA']);
export function withoutStoredFunds(rows){
  return rows.filter(row=>!researchFunds.has(String(row?.symbol??'').trim().toUpperCase()));
}

export function validateResearchFund(symbol,meta,now=Date.now()){
  if(!researchFunds.has(symbol))return;
  const time=meta?.regularMarketTime;
  if(!Number.isFinite(now)||meta?.symbol!==symbol||meta.exchangeName!=='PCX'||meta.currency!=='USD'||
    !Number.isFinite(meta.regularMarketPrice)||meta.regularMarketPrice<=0||
    !Number.isSafeInteger(time)||time<=0||time>now/1000||now-time*1000>36*HOUR)
    throw Error('RESEARCH_FUND_QUOTE_UNVERIFIED');
}

// Archive a completed regular-session close independently of live quote admission.
export function historicalYahooClose(symbol,result,now=Date.now()){
  const {meta,timestamp,indicators}=result??{};
  if(!Number.isFinite(now)||!symbol||meta?.symbol!==symbol||
    typeof meta.currency!=='string'||!/^[A-Z]{3}$/.test(meta.currency)||
    typeof meta.exchangeName!=='string'||!meta.exchangeName||
    (researchFunds.has(symbol)&&(meta.exchangeName!=='PCX'||meta.currency!=='USD')))return null;

  const periods=meta.tradingPeriods?.regular??meta.tradingPeriods;
  const sessions=[meta.currentTradingPeriod?.regular,...(Array.isArray(periods)?periods.flat():[])];
  let latest;
  for(const session of sessions){
    const {start,end}=session??{};
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<=0||
      end<=start||(end-start)*1000>18*HOUR||end*1000>now)continue;
    if(!latest||end>latest.end)latest=session;
  }
  if(!latest)return null;

  const sessionClosedAt=new Date(latest.end*1000).toISOString();
  const historical={symbol,currency:meta.currency,source:'Yahoo Finance chart fallback',
    sessionClosedAt,researchOnly:true,paperEligible:false};
  const price=meta.regularMarketPrice;
  if(meta.regularMarketTime===latest.end&&Number.isFinite(price)&&price>0){
    return {...historical,price,priceSemantics:'REGULAR_MARKET_PRICE_AT_SESSION_END',observedAt:sessionClosedAt};
  }

  // During the next session the quote is current, while the last full bar
  // of the completed session still has its original provider bucket time.
  const closes=indicators?.quote?.[0]?.close;
  if(meta.dataGranularity!=='15m'||!Array.isArray(timestamp)||!Array.isArray(closes)||
    closes.length!==timestamp.length)return null;
  const barStart=latest.end-15*60;
  if(barStart<latest.start)return null;
  const index=timestamp.indexOf(barStart),close=closes[index];
  if(index<0||index!==timestamp.lastIndexOf(barStart)||!Number.isFinite(close)||close<=0)return null;
  return {...historical,price:close,priceSemantics:'FINAL_15_MINUTE_BAR_CLOSE',barStartedAt:new Date(barStart*1000).toISOString()};
}

export function retainHistoricalClose(closes,close,now=Date.now()){
  const closedAt=Date.parse(close?.sessionClosedAt);
  if(!close?.symbol||close.researchOnly!==true||close.paperEligible!==false||
    !Number.isFinite(close.price)||close.price<=0||!Number.isFinite(closedAt)||
    !Number.isFinite(now)||closedAt>now)return;
  const prior=closes.get(close.symbol);
  const priorClosedAt=Date.parse(prior?.sessionClosedAt);
  if(!prior||closedAt>priorClosedAt||(closedAt===priorClosedAt&&close.observedAt&&!prior.observedAt)){
    closes.set(close.symbol,close);
  }
}

// Count each candidate symbol once; only complete, current quotes are fresh.
export function quoteFreshness(markets,now=Date.now()){
  const bySymbol=new Map();
  for(const row of markets){
    const symbol=String(row?.symbol||"").toUpperCase();
    if(!symbol)continue;
    const valid=admissibleQuote(row.price,row.changePercent,row.observedAt,now);
    bySymbol.set(symbol,Boolean(bySymbol.get(symbol)||valid));
  }
  const total=bySymbol.size,fresh=[...bySymbol.values()].filter(Boolean).length;
  return {fresh,total,rejected:total-fresh};
}

export function nvdResponseComplete(data){
  return Number.isInteger(data?.totalResults)&&data.totalResults>=0&&Array.isArray(data.vulnerabilities)&&data.totalResults===data.vulnerabilities.length;
}

export function templateTitle(title){
  return /^\s*formatting instructions for (?:the )?workshop\b/i.test(String(title||"").replace(/\s+/g," ").trim());
}

const arxivDiscoveryId = /^arxiv-(?:ai-)?\d+-/i;
const arxivAbstract = /^https?:\/\/(?:www\.|export\.)?arxiv\.org\/abs\/(\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})(?:v[1-9]\d*)?\/?(?:[?#].*)?$/i;

export function internetSignalKey(item) {
  // Both arXiv collectors use local IDs. Only their own records share a
  // paper identity, so discussion threads that link to a paper stay distinct.
  if (arxivDiscoveryId.test(item.id) && typeof item.url === "string") {
    const paperId = item.url.match(arxivAbstract)?.[1];
    if (paperId) return `arxiv-paper:${paperId.toLowerCase()}`;
  }
  return String(item.id || `${item.category}:${item.title}`).toLowerCase();
}

export function recentNvdUrl(endpoint,now=Date.now()){
  if(typeof endpoint!=="string"||!/^https:\/\/services\.nvd\.nist\.gov\/rest\/json\/cves\/2\.0\?resultsPerPage=\d+$/.test(endpoint)||!Number.isFinite(now))throw Error("NVD_RECENCY_ENDPOINT_INVALID");
  return endpoint.replace(/resultsPerPage=\d+$/, "resultsPerPage=2000")+"&pubStartDate="+encodeURIComponent(new Date(now-WINDOW).toISOString())+"&pubEndDate="+encodeURIComponent(new Date(now).toISOString());
}

export function recentNvdRecords(records,now=Date.now()){
  if(!Array.isArray(records)||!Number.isFinite(now))return [];
  return records.map(entry=>{
    const cve=entry?.cve,date=cve?.published;
    const stamp=typeof date==="string"?Date.parse(/T\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(date)?date+"Z":date):NaN;
    return {entry,cve,stamp};
  }).filter(({cve,stamp})=>/^CVE-\d{4}-\d+$/i.test(cve?.id||"")&&cve.vulnStatus!=="Rejected"&&Number.isFinite(stamp)&&stamp<=now&&now-stamp<=WINDOW).sort((a,b)=>b.stamp-a.stamp).slice(0,60).map(x=>x.entry);
}

export function safeStatus(fetched){
  const {ok,contentType,status,latencyMs,attempts,error}=fetched;
  const safeError=typeof error==="string"&&/^HTTP [1-5]\d{2}$/.test(error)?error:error?"SOURCE_FETCH_FAILED":undefined;
  return {ok,contentType,status,latencyMs,attempts,error:safeError};
}
