import {feniceSessionCookieFromRequest,verifyFeniceOwnerSession} from '@/lib/ai/fenice-owner-session';
import {createProspectiveR2PaperStore,createR2WorldResearchArchive} from '../../../../lib/trading/one-global-r2-prospective-paper-store.mjs';
import {assertProspectiveSnapshot} from '../../../../lib/trading/one-global-prospective-cycle-proof.mjs';
import {projectR2PaperEconomics} from '../../../../lib/ui/r2-paper-economics.mjs';
import forwardLedger from '../../../../data/one-global-forward-research-ledger.json';
import {readForwardResearchEconomics} from '../../../../lib/ui/r2-forward-research-economics.mjs';
import {readLatestWorldForwardLedger} from '../../../../lib/ui/one-global-world-radar-runtime.mjs';
import {readScheduledWorldResearch} from '@/lib/ai/fenice-scheduled-world-research';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow','Referrer-Policy':'no-referrer'};
const json=(body,status=200)=>Response.json({...body,liveTradingAllowed:false,brokerConnectivityAllowed:false},{status,headers});
export async function GET(request){
  if(process.env.VERCEL_ENV!=='production')return json({state:'PRODUCTION_ONLY'},403);
  if(!verifyFeniceOwnerSession(feniceSessionCookieFromRequest(request),process.env.FENICE_AI_OWNER_TOKEN,Date.now()))return json({state:'OWNER_AUTH_REQUIRED'},401);
  try{
    const storage=createProspectiveR2PaperStore(),snapshot=await storage.read();
    if(!snapshot||!assertProspectiveSnapshot(storage,snapshot))return json({state:'R2_ECONOMICS_NOT_VERIFIED'},409);
    const economics=projectR2PaperEconomics(JSON.parse(snapshot.body));
    let forwardResearch={state:'FORWARD_RESEARCH_NOT_VERIFIED'};
    try{forwardResearch=await readForwardResearchEconomics({
      includedLedger:forwardLedger,readLatest:readLatestWorldForwardLedger,positions:economics.positions,
    });}
    catch{/* A research fault must not invalidate verified private R2 accounting. */}
    let scheduledResearch={state:'WORLD_AI_RESEARCH_REPORT_UNVERIFIED'};
    try{scheduledResearch=await readScheduledWorldResearch(createR2WorldResearchArchive(),Date.now());}
    catch{/* Optional research does not block the verified PAPER accounting. */}
    return json({...economics,forwardResearch,scheduledResearch});
  }catch{return json({state:'R2_ECONOMICS_NOT_VERIFIED'},409);}
}
