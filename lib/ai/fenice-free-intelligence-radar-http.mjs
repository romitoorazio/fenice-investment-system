import {createProductionFreeIntelligenceRadarReader,freeRadarFailureCode} from './fenice-free-intelligence-r2.mjs';
import {projectRadarReports,radarScope,readRadarReports} from './fenice-free-intelligence-radar.mjs';
const HEADERS={'Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow'};
export async function handlePrivateRadarLeads(request,{authorize,catalog,clock=Date.now,env=process.env,
  reader=()=>createProductionFreeIntelligenceRadarReader(env),log=console.warn}={}){
  const reply=(state,status,details={})=>Response.json({state,...radarScope,...details},{status,headers:HEADERS});
  if(request.method!=='GET')return reply('METHOD_NOT_ALLOWED',405);
  try{if(await authorize(request)!==true)return reply('OWNER_AUTH_REQUIRED',401);}
  catch{return reply('OWNER_AUTH_REQUIRED',401);}
  if(env.VERCEL_ENV!=='production')return reply('PRODUCTION_ONLY',403);
  try{
    const now=clock();
    const projection=projectRadarReports(await readRadarReports(reader(),now),catalog,now);
    return reply(projection.linkedReports?'RADAR_LEADS_READ':'NO_LINKED_REPORT_YET',200,projection);
  }catch(error){
    log('FREE_RADAR_UNAVAILABLE_'+freeRadarFailureCode(error));
    return reply('RADAR_ARCHIVE_UNAVAILABLE',503);
  }
}
