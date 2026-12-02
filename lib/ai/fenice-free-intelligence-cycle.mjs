import {createHash} from 'node:crypto';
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
// The six reserved Groq fallback slots (6..11) never overlap primary slots
// (0..5). Only a confirmed invalid final output from OpenRouter qualifies;
// billing, quota, ambiguous reservation and network errors do not.
export async function analyzeFreeIntelligenceSlot({env,archive,slot,evidence,now,fetchImpl,analyze=analyzeFreeMarketNews}){
  const primary=await analyze({env,archive,provider:slot.provider,evidence,slot:slot.analysisSlot,now,fetchImpl});
  let final=primary, fallbackAttempted=false;
  if(slot.provider==='openrouter'&&primary.state==='INVALID_MODEL_OUTPUT'&&
    freeResearchAvailability('groq',env)==='READY'&&Number.isInteger(slot.analysisSlot)&&slot.analysisSlot>=0&&slot.analysisSlot<6){
    fallbackAttempted=true;
    final=await analyze({env,archive,provider:'groq',evidence,slot:6+slot.analysisSlot,now,fetchImpl});
  }
  return {primary,final,fallbackAttempted,provider:fallbackAttempted?'groq':slot.provider};
}
export async function runFreeIntelligenceCycle({env,archive,now=Date.now(),fetchImpl=fetch}){
  if(env.FENICE_FREE_INTELLIGENCE_ENABLED!=='true')return state('DISABLED');
  if(env.FENICE_FREE_INTELLIGENCE_RETENTION_CONFIRMED!=='true')return state('RETENTION_NOT_CONFIRMED');
  if(!archive||archive.privateAccess!==true||archive.durable!==true||archive.atomicCompareAndSwap!==true||
    typeof archive.createResearchObservation!=='function')return state('PRIVATE_ARCHIVE_REQUIRED');
  const slot=freeIntelligenceHour(now);
  if(!slot||Math.abs(Date.now()-now)>60_000)return state('INVALID_CLOCK');
  if(freeResearchAvailability('tavily',env)!=='READY'||freeResearchAvailability(slot.provider,env)!=='READY')return state('FREE_ACCOUNT_NOT_CONFIRMED');
  const search=await searchFreeMarketNews({env,archive,region:slot.region,theme:slot.theme,slot:slot.searchSlot,now,fetchImpl});
  if(search.state!=='UNVERIFIED_DISCOVERY')return state(search.state);
  const {primary,final:analysis,fallbackAttempted,provider}=await analyzeFreeIntelligenceSlot({env,archive,slot,evidence:search.evidence,now,fetchImpl});
  // Store source references and unverified analysis only; no raw vendor snippets.
  const report={kind:'FREE_INTEL_REPORT',...scope,day:slot.day,hour:slot.hour,region:slot.region,theme:slot.theme,provider,primaryProvider:slot.provider,primaryAnalysisState:primary.state,fallbackAttempted,primaryOutputIssue:primary.outputIssue??null,
    generatedAt:new Date().toISOString(),analysisState:analysis.state,analysis:analysis.state==='UNVERIFIED_ANALYSIS'?analysis.analysis:null,
    sources:search.evidence.map(e=>({id:e.id,url:e.url,publishedAt:e.publishedAt,retrievedAt:e.retrievedAt,verified:false}))};
  const hash=createHash('sha256').update('fenice-free-intel-v1:report:'+slot.day+':'+slot.hour).digest('hex');
  try{
    const saved=await archive.createResearchObservation({hash,body:JSON.stringify(report)});
    if(saved?.created!==true||saved?.verified!==true)return state('REPORT_NOT_COMMITTED');
    return state('RESEARCH_REPORT_ARCHIVED',{region:slot.region,provider,primaryProvider:slot.provider,primaryAnalysisState:primary.state,fallbackAttempted,primaryOutputIssue:primary.outputIssue??null,analysisState:analysis.state,sourceCount:report.sources.length});
  }catch{return state('REPORT_NOT_COMMITTED');}
}
