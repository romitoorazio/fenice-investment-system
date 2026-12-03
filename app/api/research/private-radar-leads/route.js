import master from '../../../../data/instrument-master.json';
import seeds from '../../../../data/world-paper-v7-research-seeds.json';
import {feniceSessionCookieFromRequest,verifyFeniceOwnerSession} from '../../../../lib/ai/fenice-owner-session.ts';
import {makeRadarCatalog} from '../../../../lib/ai/fenice-free-intelligence-radar.mjs';
import {handlePrivateRadarLeads} from '../../../../lib/ai/fenice-free-intelligence-radar-http.mjs';

export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=15;
const catalog=makeRadarCatalog([...master.instruments,...seeds.instruments]);
export function GET(request){
  return handlePrivateRadarLeads(request,{catalog,authorize:req=>
    verifyFeniceOwnerSession(feniceSessionCookieFromRequest(req),process.env.FENICE_AI_OWNER_TOKEN,Date.now())});
}
