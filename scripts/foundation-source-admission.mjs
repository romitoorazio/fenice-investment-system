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

export function templateTitle(title){
  return /^\s*formatting instructions for (?:the )?workshop\b/i.test(String(title||"").replace(/\s+/g," ").trim());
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
