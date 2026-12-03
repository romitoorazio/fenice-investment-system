import {createFreeIntelligenceRadarReader} from './fenice-free-intelligence-r2.mjs';
import {projectRadarReports,radarScope,readRadarReports} from './fenice-free-intelligence-radar.mjs';
const HEADERS={'Cache-Control':'private, no-store, max-age=0','X-Robots-Tag':'noindex, nofollow'};
export async function handlePrivateRadarLeads(request,{authorize,catalog,clock=Date.now,
  reader=()=>createFreeIntelligenceRadarReader()}={}){
  const reply=(state,status,details={})=>Response.json({state,...radarScope,...details},{status,headers:HEADERS});
  if(request.method!=='GET')return reply('METHOD_NOT_ALLOWED',405);
  try{if(await authorize(request)!==true)return reply('OWNER_AUTH_REQUIRED',401);}
  catch{return reply('OWNER_AUTH_REQUIRED',401);}
  try{
    const now=clock();
    const projection=projectRadarReports(await readRadarReports(reader(),now),catalog,now);
    return reply(projection.linkedReports?'RADAR_LEADS_READ':'NO_LINKED_REPORT_YET',200,projection);
  }catch{return reply('RADAR_ARCHIVE_UNAVAILABLE',503);}
}
