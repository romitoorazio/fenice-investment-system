import {createHash} from 'node:crypto';
import {createResearchR2Transport} from '../intelligence/research-snapshot-r2-shadow.mjs';
import {FREE_RESEARCH_DAILY_LIMITS} from './fenice-free-intelligence-network.mjs';

const digest=s=>createHash('sha256').update(s).digest('hex');
const validDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
const researchScope=p=>p?.researchOnly===true&&p.brokerOrderAllowed===false&&p.executionEvidence===false&&p.liveTradingAllowed===false&&p.brokerConnectivityAllowed===false;
function expectedHash(p){
  if(!researchScope(p)||!validDay(p.day))throw Error('FREE_INTEL_ARCHIVE_SCOPE');
  if(p.kind==='FREE_INTEL_ATTEMPT'&&Object.hasOwn(FREE_RESEARCH_DAILY_LIMITS,p.provider)&&Number.isSafeInteger(p.slot)&&p.slot>=0&&p.slot<FREE_RESEARCH_DAILY_LIMITS[p.provider])
    return digest('fenice-free-intel-v1:'+p.provider+':'+p.day+':'+p.slot);
  if(p.kind==='FREE_INTEL_REPORT'&&Number.isSafeInteger(p.hour)&&p.hour>=0&&p.hour<24)
    return digest('fenice-free-intel-v1:report:'+p.day+':'+p.hour);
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
