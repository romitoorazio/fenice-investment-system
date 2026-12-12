// Explicit, production-only research display. Never used for PAPER eligibility.
import {createResearchR2Transport,createResearchShadowStore} from '../intelligence/research-snapshot-r2-shadow.mjs';
import {verifyResearchSnapshot} from '../intelligence/research-snapshot-contract.mjs';
import {verifyFoundationInput,requireFoundationInputProof,TERMINAL_FOUNDATION_FILES} from '../intelligence/research-foundation-consumer.mjs';
export const researchDisplayEnabled=(env=process.env)=>env.VERCEL_ENV==='production'&&env.FENICE_RESEARCH_VIEW_R2_ENABLED==='true';
const MAX_AGE=4*60*60*1000;
const time=x=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&new Date(Date.parse(x)).toISOString()===x?Date.parse(x):NaN;
const fallback=reason=>({source:'BUNDLED',reason,researchOnly:true,marketProof:false,certificationCredit:0,liveTradingAllowed:false});
export function createResearchDisplayTransport(env=process.env,signal){
  if(!researchDisplayEnabled(env))throw Error('RESEARCH_VIEW_DISABLED');
  const endpoint=env.R2_RESEARCH_VIEW_ENDPOINT,bucket=env.R2_RESEARCH_VIEW_BUCKET_NAME;
  const access=env.R2_RESEARCH_VIEW_ACCESS_KEY_ID,secret=env.R2_RESEARCH_VIEW_SECRET_ACCESS_KEY;
  if(![endpoint,bucket,access,secret].every(x=>typeof x==='string'&&x.trim()))throw Error('RESEARCH_VIEW_CONFIG_REQUIRED');
  if([env.R2_RESEARCH_ACCESS_KEY_ID,env.R2_ACCESS_KEY_ID,env.R2_BACKUP_ACCESS_KEY_ID,env.R2_FREE_RADAR_ACCESS_KEY_ID].includes(access)||
     [env.R2_RESEARCH_SECRET_ACCESS_KEY,env.R2_SECRET_ACCESS_KEY,env.R2_BACKUP_SECRET_ACCESS_KEY,env.R2_FREE_RADAR_SECRET_ACCESS_KEY].includes(secret))
    throw Error('RESEARCH_VIEW_CONFIG_NOT_ISOLATED');
  return createResearchR2Transport({...env,R2_RESEARCH_ENDPOINT:endpoint,R2_RESEARCH_BUCKET_NAME:bucket,
    R2_RESEARCH_ACCESS_KEY_ID:access,R2_RESEARCH_SECRET_ACCESS_KEY:secret},{snapshotReadOnly:true,readOnly:true,signal});
}
async function readBundle(producer,{env=process.env,transport,nowMs=Date.now()}={}){
  if(!researchDisplayEnabled(env))return fallback('DISABLED');
  if(!['foundation','terminal'].includes(producer)||!Number.isFinite(nowMs))return fallback('INVALID_REQUEST');
  try{
    const signal=AbortSignal.timeout(4500),send=transport??createResearchDisplayTransport(env,signal);
    const store=createResearchShadowStore({authenticateOrigin:async()=>false,transport:async req=>{
      if(req.method!=='GET'||signal.aborted)throw Error('RESEARCH_VIEW_READ_DENIED');
      return send(req);
    }});
    const result=await store.read(producer);
    if(!result)return fallback('MISSING');
    const manifest=verifyResearchSnapshot(result.snapshot),origin=manifest.origin,age=nowMs-time(origin.generatedAt);
    if(!Number.isFinite(age)||age<0||age>MAX_AGE)return fallback('STALE_OR_FUTURE');
    if(origin.producer!==producer||origin.event!==(producer==='foundation'?'schedule':'workflow_run'))return fallback('ORIGIN_INVALID');
    const data=Object.fromEntries(Object.entries(result.snapshot.files).map(([name,value])=>[name,JSON.parse(value)]));
    let foundationDigest;
    for(const value of Object.values(data)){
      const stamp=time(value.generatedAt);
      if(!Number.isFinite(stamp)||stamp>nowMs||stamp<time(origin.generatedAt)||nowMs-stamp>MAX_AGE)return fallback('FILE_TIME_INVALID');
    }
    if(producer==='terminal'){
      const u=origin.upstream,t=data['terminal-intelligence.json']?.foundationInput,c=data['investment-committee.json']?.foundationInput;
      // Verify exact upstream bytes, never accept matching claims alone.
      // During pointer rollover fail closed until the matching Terminal is published.
      try{
        const foundation=await store.read('foundation');
        if(!foundation||!u||!t||!c)throw Error('MISSING_PROOF');
        const input=verifyFoundationInput(foundation.snapshot,t.digest,{upstream:u,now:time(origin.generatedAt)});
        requireFoundationInputProof(t,input,TERMINAL_FOUNDATION_FILES);
        requireFoundationInputProof(c,input,TERMINAL_FOUNDATION_FILES);
        foundationDigest=input.digest;
      }catch{return fallback('CONSUMPTION_UNVERIFIED');}
    }
    return {source:'R2_RESEARCH',reason:'VERIFIED',data,digest:result.snapshot.digest,...(foundationDigest?{foundationDigest}:{}),generatedAt:origin.generatedAt,researchOnly:true,marketProof:false,certificationCredit:0,liveTradingAllowed:false};
  }catch(error){
    const code=error?.message;
    return fallback(code==='RESEARCH_VIEW_CONFIG_REQUIRED'?'CONFIG_REQUIRED':code==='RESEARCH_VIEW_CONFIG_NOT_ISOLATED'?'CONFIG_NOT_ISOLATED':'UNAVAILABLE');
  }
}
// Trust boundary: isolated Research bucket writer and its authenticated workflow.
// This display reader verifies bytes, not GitHub identity independently. Never PAPER evidence.
// Isolate each reader's short-lived in-memory cache; inject a clock/reader for deterministic tests.
export function createCachedResearchDisplayReader({read=readBundle,clock=Date.now,enabled=researchDisplayEnabled}={}){
  const cache=new Map();
  return async function readCached(producer,options){
    if(options!==undefined||!enabled()||!['foundation','terminal'].includes(producer))return read(producer,options);
    const now=clock(),existing=cache.get(producer);
    if(existing&&existing.until>now)return structuredClone(await existing.promise);
    const entry={until:now+5000,promise:Promise.resolve().then(()=>read(producer,{nowMs:now}))};
    cache.set(producer,entry);
    try{
      const result=await entry.promise;
      if(cache.get(producer)===entry)entry.until=Math.min(clock()+(result.source==='R2_RESEARCH'?15000:10000),result.source==='R2_RESEARCH'?time(result.generatedAt)+MAX_AGE:Number.POSITIVE_INFINITY);
      return structuredClone(result);
    }catch(error){
      if(cache.get(producer)===entry)cache.delete(producer);
      throw error;
    }
  };
}
export const readResearchDisplayBundle=createCachedResearchDisplayReader();
export function selectResearchDisplayFile(bundle,name,baseline,validate){
  const value=bundle?.source==='R2_RESEARCH'?bundle.data?.[name]:undefined;
  const selectedAt=time(value?.generatedAt),baselineAt=time(baseline?.generatedAt);
  try{
    if(value&&Number.isFinite(selectedAt)&&(!Number.isFinite(baselineAt)||selectedAt>=baselineAt)&&validate(value))
      return {value,source:'R2_RESEARCH'};
  }catch{}
  return {value:baseline,source:'BUNDLED'};
}
