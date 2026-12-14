import {collectRadarLeads,radarReportHash} from './fenice-free-intelligence-radar.mjs';
import {searchFreeMarketNews,analyzeFreeMarketNews,freeResearchAvailability} from './fenice-free-intelligence-network.mjs';

const regions=['italy','europe','northAmerica','asia','oceania','emerging'];
const providers=['gemini','openrouter','groq','cloudflare'];
const scope={researchOnly:true,brokerOrderAllowed:false,executionEvidence:false,liveTradingAllowed:false,brokerConnectivityAllowed:false};
const state=(s,extra={})=>({...scope,state:s,...extra});
export function freeIntelligenceHour(now){
  if(!Number.isFinite(now))return null;
  const d=new Date(now),hour=d.getUTCHours();
  if(!Number.isFinite(hour))return null;
  // Interleave regions through the day; each region receives four themes.
  const regionIndex=hour%6,theme=Math.floor(hour/6);
  return {day:d.toISOString().slice(0,10),hour,region:regions[regionIndex],theme,searchSlot:regionIndex*4+theme,provider:providers[(hour+Math.floor(now/86400000))%4],analysisSlot:Math.floor(hour/4)};
}
// Each fallback has a separate, non-overlapping reservation. Preserve all
// daily provider caps. A timeout may use one confirmed alternative.
// Quota, billing and R2 reservation failures stop the slot.
export function freeIntelligenceFallback(provider,slot){
  if(!Number.isInteger(slot)||slot<0||slot>=6)return null;
  switch(provider){
    case 'openrouter':return {provider:'groq',slot:6+slot};
    case 'groq':return slot<4?{provider:'gemini',slot:6+slot}:{provider:'openrouter',slot:6+slot-4};
    case 'gemini':return {provider:'openrouter',slot:8+slot};
    case 'cloudflare':return {provider:'openrouter',slot:14+slot};
    default:return null;
  }
}
export async function analyzeFreeIntelligenceSlot({env,archive,slot,evidence,now,fetchImpl,analyze=analyzeFreeMarketNews}){
  const primary=await analyze({env,archive,provider:slot.provider,evidence,slot:slot.analysisSlot,now,fetchImpl});
  let final=primary, fallbackAttempted=false, provider=slot.provider;
  const alternative=freeIntelligenceFallback(slot.provider,slot.analysisSlot);
  const invalidOutput=primary.state==='INVALID_MODEL_OUTPUT'&&typeof primary.outputIssue==='string';
  const timedOut=primary.state==='PROVIDER_UNAVAILABLE'&&primary.providerIssue==='TIMEOUT_OR_ABORT';
  const geminiUnavailable=slot.provider==='gemini'&&primary.state==='PROVIDER_UNAVAILABLE'&&primary.providerIssue==='HTTP_503';
  if((invalidOutput||timedOut||geminiUnavailable)&&alternative&&freeResearchAvailability(alternative.provider,env)==='READY'){
    fallbackAttempted=true;
    provider=alternative.provider;
    final=await analyze({env,archive,provider, evidence,slot:alternative.slot,now,fetchImpl});
  }
  return {primary,final,fallbackAttempted,provider};
}
export async function runFreeIntelligenceCycle({env,archive,now=Date.now(),fetchImpl=fetch,radarCatalog}){
  if(env.FENICE_FREE_INTELLIGENCE_ENABLED!=='true')return state('DISABLED');
  if(env.FENICE_FREE_INTELLIGENCE_RETENTION_CONFIRMED!=='true')return state('RETENTION_NOT_CONFIRMED');
  if(!archive||archive.privateAccess!==true||archive.durable!==true||archive.atomicCompareAndSwap!==true||
    typeof archive.createResearchObservation!=='function')return state('PRIVATE_ARCHIVE_REQUIRED');
  const slot=freeIntelligenceHour(now);
  if(!slot||Math.abs(Date.now()-now)>60_000)return state('INVALID_CLOCK');
  if(freeResearchAvailability('tavily',env)!=='READY'||freeResearchAvailability(slot.provider,env)!=='READY')return state('FREE_ACCOUNT_NOT_CONFIRMED');
  const search=await searchFreeMarketNews({env,archive,region:slot.region,theme:slot.theme,slot:slot.searchSlot,now,fetchImpl});
  if(search.state!=='UNVERIFIED_DISCOVERY')return state(search.state,{searchProvider:'tavily',providerIssue:search.providerIssue??null});
  const {primary,final:analysis,fallbackAttempted,provider}=await analyzeFreeIntelligenceSlot({env,archive,slot,evidence:search.evidence,now,fetchImpl});
  // Store source references and unverified analysis only; no raw vendor snippets.
  const report={kind:'FREE_INTEL_REPORT',...scope,day:slot.day,hour:slot.hour,region:slot.region,theme:slot.theme,provider,primaryProvider:slot.provider,primaryAnalysisState:primary.state,fallbackAttempted,primaryOutputIssue:primary.outputIssue??null,finalOutputIssue:analysis.outputIssue??null,primaryProviderIssue:primary.providerIssue??null,finalProviderIssue:analysis.providerIssue??null,
    generatedAt:new Date().toISOString(),analysisState:analysis.state,analysis:analysis.state==='UNVERIFIED_ANALYSIS'?analysis.analysis:null,
    sources:search.evidence.map(e=>({id:e.id,url:e.url,publishedAt:e.publishedAt,retrievedAt:e.retrievedAt,verified:false}))};
  if(radarCatalog&&analysis.state==='UNVERIFIED_ANALYSIS'){
    report.radarLeadVersion=1;
    report.radarLeads=collectRadarLeads(search.evidence,radarCatalog,Date.parse(report.generatedAt));
  }
  const hash=radarReportHash(slot.day,slot.hour);
  try{
    const saved=await archive.createResearchObservation({hash,body:JSON.stringify(report)});
    if(saved?.created!==true||saved?.verified!==true)return state('REPORT_NOT_COMMITTED');
    return state('RESEARCH_REPORT_ARCHIVED',{region:slot.region,provider,primaryProvider:slot.provider,primaryAnalysisState:primary.state,fallbackAttempted,primaryOutputIssue:primary.outputIssue??null,finalOutputIssue:analysis.outputIssue??null,analysisState:analysis.state,primaryProviderIssue:primary.providerIssue??null,finalProviderIssue:analysis.providerIssue??null,sourceCount:report.sources.length,...(report.radarLeads?{radarLeadCount:report.radarLeads.length}:{})});
  }catch{return state('REPORT_NOT_COMMITTED');}
}


// Bind the isolated probe to the immutable checkout SHA without changing the
// global provider/day/slot keys. The checks narrow the cross-service race;
// an already-dispatched HTTP request cannot be atomically recalled.
export function bindFreeIntelligenceProbe({archive,expectedSha,readHead,fetchImpl=fetch}){
  if(!/^[a-f0-9]{40}$/.test(expectedSha??'')||typeof readHead!=='function')throw Error('E2E_CONTEXT_INVALID');
  const assertCurrent=async()=>{if(await readHead()!==expectedSha)throw Error('E2E_STALE_HEAD');};
  return {
    archive:{...archive,async createResearchObservation({hash,body}){
      await assertCurrent();
      const p=JSON.parse(body);
      const result=await archive.createResearchObservation({hash,body:JSON.stringify({...p,sourceCommit:expectedSha})});
      await assertCurrent();
      return result;
    }},
    async fetchImpl(...args){await assertCurrent();return fetchImpl(...args);},
    assertCurrent
  };
}
