// Owner-only runtime diagnostic; no global flag changes, writes, broker or PAPER.
import {readResearchDisplayBundle} from './research-r2-display.mjs';
const safeReasons=new Set(['VERIFIED','CONFIG_REQUIRED','CONFIG_NOT_ISOLATED','MISSING','STALE_OR_FUTURE','FILE_TIME_INVALID','ORIGIN_INVALID','CONSUMPTION_UNVERIFIED','UNAVAILABLE','DISABLED','INVALID_REQUEST']);
const verifiedReadback=new Set(['VERIFIED','STALE_OR_FUTURE','FILE_TIME_INVALID','ORIGIN_INVALID','CONSUMPTION_UNVERIFIED']);
const locks={researchOnly:true,marketProof:false,certificationCredit:0,liveTradingAllowed:false,brokerOrderSubmissionEnabled:false,journalMutationAllowed:false};
export async function probeResearchR2Runtime({env=process.env,reader=readResearchDisplayBundle,nowMs=Date.now()}={}){
  if(env.VERCEL_ENV!=='production')return {state:'PRODUCTION_RUNTIME_REQUIRED',...locks};
  // This enables only this invocation of the already bounded read-only reader.
  // Never mutate process.env, expose payloads, or change deployment configuration.
  const scoped={...env,FENICE_RESEARCH_VIEW_R2_ENABLED:'true'};
  const read=async producer=>{
    try{
      const bundle=await reader(producer,{env:scoped,nowMs});
      const reason=safeReasons.has(bundle?.reason)?bundle.reason:'UNAVAILABLE';
      const current=bundle?.source==='R2_RESEARCH'&&reason==='VERIFIED';
      return {reason:reason==='VERIFIED'&&!current?'UNAVAILABLE':reason,
        verifiedReadback:current||(reason!=='VERIFIED'&&verifiedReadback.has(reason)),
        current,
        ...(current&&typeof bundle.generatedAt==='string'&&Number.isFinite(Date.parse(bundle.generatedAt))?{generatedAt:new Date(bundle.generatedAt).toISOString()}:{}),
        ...(current&&typeof bundle.digest==='string'&&/^[a-f0-9]{64}$/.test(bundle.digest)?{digest:bundle.digest}:{}),
        ...(producer==='terminal'&&current&&typeof bundle.foundationDigest==='string'&&/^[a-f0-9]{64}$/.test(bundle.foundationDigest)?{foundationDigest:bundle.foundationDigest}:{})
      };
    }catch{return {reason:'UNAVAILABLE',verifiedReadback:false,current:false};}
  };
  const [foundation,terminal]=await Promise.all([read('foundation'),read('terminal')]);
  const matched=foundation.current&&terminal.current&&!!foundation.digest&&foundation.digest===terminal.foundationDigest;
  const connected=foundation.verifiedReadback&&terminal.verifiedReadback;
  return {state:matched?'RESEARCH_R2_RUNTIME_MATCHED':connected?'RESEARCH_R2_RUNTIME_CONNECTED_NOT_CURRENT':'RESEARCH_R2_RUNTIME_UNCONFIRMED',
    connected,matched,foundation,terminal,...locks};
}
