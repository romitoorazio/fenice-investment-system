import {createHash} from 'node:crypto';

const HOUR=3600000;
const DAY=24*HOUR;
const WINDOW=6*HOUR;
const MAX_FINISH_DELAY=5*60000; // Hosted research job timeout.
const FORMAT=/^[A-Z0-9]{4}:[A-Z0-9][A-Z0-9.-]{0,15}$/;
const SOURCE=/^S[1-5]$/;
export const radarReportHash=(day,hour)=>createHash('sha256').update('fenice-free-intel-v1:report:'+day+':'+hour).digest('hex');
export const radarScope=Object.freeze({researchOnly:true,brokerOrderAllowed:false,executionEvidence:false,
  liveTradingAllowed:false,brokerConnectivityAllowed:false});
const time=x=>typeof x==='string'?Date.parse(x):NaN;
const norm=x=>' '+x.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim()+' ';
const issuer=x=>norm(x).trim().replace(/(?:\s+(?:inc|incorporated|corporation|corp|limited|ltd|plc|spa|ag|sa|nv|se))+$/u,'');
export function makeRadarCatalog(instruments){
  const listings=new Map(), names=new Map();
  for(const item of instruments){
    const key=item?.exchangeMic+':'+item?.ticker;
    if(item?.assetClass!=='equity'||!FORMAT.test(key)||typeof item.name!=='string'||item.name.length>150)continue;
    if(['active','research_seed','research-only','research_only'].includes(item.status)) listings.set(key,{listing:key,ticker:item.ticker,market:item.exchangeMic});
    // Count even inactive records before accepting an unqualified issuer name.
    const full=norm(item.name).trim(),short=issuer(item.name);
    // Apple Inc is specific; the unqualified common word Apple is not.
    for(const name of new Set([full,short])){
      if(name.length<5||!name.includes(' '))continue;
      if(!names.has(name))names.set(name,new Set());
      names.get(name).add(key);
    }
  }
  return {listings,names};
}

// Only dated public discovery titles, not model prose, may identify a listing.
// Keep no title, URL, excerpt, model text or generated recommendation.
export function collectRadarLeads(evidence,catalog,now){
  if(!catalog)return [];
  const matches=new Map();
  for(const {id,title,publishedAt} of evidence){
    const published=time(publishedAt);
    if(!SOURCE.test(id)||typeof title!=='string'||!(published<=now&&published>=now-7*DAY))continue;
    const known=new Set((title.match(/(?<![A-Z0-9:.-])[A-Z0-9]{4}:[A-Z0-9][A-Z0-9.-]{0,15}(?![A-Z0-9:.-])/g)??[]).filter(key=>catalog.listings.has(key)));
    const titleWords=norm(title);
    for(const [name,keys] of catalog.names) if(keys.size===1&&titleWords.includes(' '+name+' ')){
      const [key]=keys;
      if(catalog.listings.has(key))known.add(key);
    }
    for(const listing of known){
      if(!matches.has(listing))matches.set(listing,new Set());
      matches.get(listing).add(id);
    }
  }
  return [...matches].sort(([a],[b])=>a.localeCompare(b)).slice(0,12)
    .map(([listing,sources])=>({listing,sourceIds:[...sources].sort()}));
}
export function projectRadarReports(reports,catalog,now){
  const result=new Map();
  let archivedReports=0, linkedReports=0;
  for(const {report,day,hour} of reports){
    if(report?.kind!=='FREE_INTEL_REPORT'||report.day!==day||report.hour!==hour||
      Object.entries(radarScope).some(([k,v])=>report[k]!==v)||report.analysisState!=='UNVERIFIED_ANALYSIS')continue;
    const generated=time(report.generatedAt);
    const slot=Date.parse(day+'T00:00:00.000Z')+hour*HOUR;
    if(!(generated>=slot&&generated<=slot+HOUR+MAX_FINISH_DELAY&&generated<=now&&generated>=now-WINDOW))continue;
    archivedReports++;
    if(report.radarLeadVersion!==1||!Array.isArray(report.radarLeads)||report.radarLeads.length>12||
      !Array.isArray(report.sources)||report.sources.length>5)continue;
    linkedReports++;
    const recent=new Set(report.sources.filter(s=>s?.verified===false&&SOURCE.test(s.id)
      &&time(s.publishedAt)<=generated&&time(s.publishedAt)>=generated-7*DAY).map(s=>s.id));
    for(const lead of report.radarLeads){
      const identity=catalog.listings.get(lead?.listing);
      if(!identity||!Array.isArray(lead.sourceIds)||!lead.sourceIds.length||lead.sourceIds.length>5||
         lead.sourceIds.some(id=>!recent.has(id)))continue;
      if(!result.has(identity.listing)||result.get(identity.listing).observedAt<report.generatedAt)
        result.set(identity.listing,{...identity,observedAt:new Date(generated).toISOString(),sourceCount:new Set(lead.sourceIds).size});
    }
  }
  return {...radarScope,archivedReports,linkedReports,leads:[...result.values()]
    .sort((a,b)=>b.observedAt.localeCompare(a.observedAt)||a.listing.localeCompare(b.listing)).slice(0,24)};
}
export async function readRadarReports(readSlot,now){
  const current=Math.floor(now/HOUR)*HOUR;
  const oldest=Math.floor((now-WINDOW-MAX_FINISH_DELAY)/HOUR)*HOUR;
  return Promise.all(Array.from({length:1+(current-oldest)/HOUR},async(_,index)=>{
    const date=new Date(current-index*HOUR),day=date.toISOString().slice(0,10),hour=date.getUTCHours();
    return {day,hour,report:await readSlot(day,hour)};
  }));
}
