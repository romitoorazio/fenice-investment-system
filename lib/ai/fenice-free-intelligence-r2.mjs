import {createHash} from 'node:crypto';
import {createResearchR2Transport} from '../intelligence/research-snapshot-r2-shadow.mjs';
import {radarReportHash} from './fenice-free-intelligence-radar.mjs';
import {FREE_RESEARCH_DAILY_LIMITS} from './fenice-free-intelligence-network.mjs';

const digest=s=>createHash('sha256').update(s).digest('hex');
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const researchScope=p=>p?.researchOnly===true&&p.brokerOrderAllowed===false&&p.executionEvidence===false&&p.liveTradingAllowed===false&&p.brokerConnectivityAllowed===false;
function expectedHash(p){
  if(!researchScope(p)||!validDay(p.day))throw Error('FREE_INTEL_ARCHIVE_SCOPE');
  if(p.kind==='FREE_INTEL_ATTEMPT'&&Object.hasOwn(FREE_RESEARCH_DAILY_LIMITS,p.provider)&&Number.isSafeInteger(p.slot)&&p.slot>=0&&p.slot<FREE_RESEARCH_DAILY_LIMITS[p.provider])
    return digest('fenice-free-intel-v1:'+p.provider+':'+p.day+':'+p.slot);
  if(p.kind==='FREE_INTEL_REPORT'&&Number.isSafeInteger(p.hour)&&p.hour>=0&&p.hour<24)
    return radarReportHash(p.day,p.hour);
  throw Error('FREE_INTEL_ARCHIVE_KIND');
}
export function createFreeIntelligenceR2Archive({env=process.env,transport}={}){
  const send=transport??createResearchR2Transport(env,{freeIntelligenceOnly:true});
  return {privateAccess:true,durable:true,atomicCompareAndSwap:true,
    async createResearchObservation({hash,body}){
      if(typeof body!=='string'||Buffer.byteLength(body)>32768)throw Error('FREE_INTEL_ARCHIVE_SIZE');
      const p=JSON.parse(body);
      if(hash!==expectedHash(p))throw Error('FREE_INTEL_ARCHIVE_HASH');
      const key='free-intelligence/v1/'+hash+'.json';
      const out=await send({method:'PUT',key,body,condition:{'if-none-match':'*'}});
      if(out?.status!==200&&out?.status!==412)throw Error('FREE_INTEL_ARCHIVE_WRITE');
      const found=await send({method:'GET',key});
      if(found?.status!==200||!Buffer.isBuffer(found.body)||!found.body.equals(Buffer.from(body)))throw Error('FREE_INTEL_ARCHIVE_READBACK');
      return {created:out.status===200,verified:true};
    }
  };
}


// Deliberately separate read-only facade for the private radar.
export function createFreeIntelligenceRadarReader({env=process.env,transport}={}){
  const send=transport??createResearchR2Transport(env,{freeIntelligenceOnly:true,readOnly:true});
  return async (day,hour)=>{
    if(!validDay(day)||!Number.isInteger(hour)||hour<0||hour>=24)throw Error('FREE_RADAR_SLOT_INVALID');
    const key='free-intelligence/v1/'+radarReportHash(day,hour)+'.json';
    const out=await send({method:'GET',key});
    if(out?.status===404&&Buffer.isBuffer(out.body)&&out.body.length<=32768&&
       /<Code>NoSuchKey<\/Code>/.test(out.body.toString('utf8')))return null;
    if(out?.status!==200||!Buffer.isBuffer(out.body)||out.body.length>32768)throw Error('FREE_RADAR_READ_FAILED');
    let report;
    try{report=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(out.body));}
    catch{throw Error('FREE_RADAR_SLOT_INVALID');}
    if(report?.kind!=='FREE_INTEL_REPORT'||report.day!==day||report.hour!==hour)throw Error('FREE_RADAR_SLOT_MISMATCH');
    return report;
  };
}

// Vercel may only use the dedicated bucket-scoped Object Read Only credentials.
// The GitHub archive readback uses the explicit workflow archive context instead.
export function createProductionFreeIntelligenceRadarReader(env=process.env){
  const access=env.R2_FREE_RADAR_ACCESS_KEY_ID,secret=env.R2_FREE_RADAR_SECRET_ACCESS_KEY;
  if(![access,secret,env.R2_FREE_RADAR_ENDPOINT,env.R2_FREE_RADAR_BUCKET_NAME].every(x=>typeof x==='string'&&x.trim()))
    throw Error('FREE_RADAR_CONFIG_MISSING');
  if(access===env.R2_RESEARCH_ACCESS_KEY_ID||secret===env.R2_RESEARCH_SECRET_ACCESS_KEY)
    throw Error('FREE_RADAR_CONFIG_NOT_ISOLATED');
  return createFreeIntelligenceRadarReader({env:{...env,R2_RESEARCH_ENDPOINT:env.R2_FREE_RADAR_ENDPOINT,
    R2_RESEARCH_BUCKET_NAME:env.R2_FREE_RADAR_BUCKET_NAME,R2_RESEARCH_ACCESS_KEY_ID:access,R2_RESEARCH_SECRET_ACCESS_KEY:secret}});
}
// Keep all transport responses and provider details out of diagnostics.
export function freeRadarFailureCode(error){
  if(error?.message==='FREE_RADAR_CONFIG_MISSING'||error?.message==='FREE_RADAR_CONFIG_NOT_ISOLATED'||
     /^RESEARCH_R2_(?:CONFIG_REQUIRED|CONFIG_ISOLATION_REQUIRED_[A-Z_]+)$/.test(error?.message??''))return 'CONFIG';
  if(error?.message==='FREE_RADAR_SLOT_INVALID'||error?.message==='FREE_RADAR_SLOT_MISMATCH')return 'REPORT_INVALID';
  if(error?.message==='FREE_RADAR_READ_FAILED'||error?.message==='RESEARCH_R2_TRANSPORT_FAILED')return 'ARCHIVE_READ';
  return 'UNEXPECTED';
}
