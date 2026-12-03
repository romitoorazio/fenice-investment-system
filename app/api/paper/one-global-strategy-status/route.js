/** Existing owner session only; no POST, no journal writer. */
import {feniceSessionCookieFromRequest,verifyFeniceOwnerSession} from '@/lib/ai/fenice-owner-session';
import {createR2StrategyPaperStore} from '../../../../lib/trading/one-global-r2-prospective-paper-store.mjs';
import {handlePrivateStrategyStatus} from '../../../../lib/trading/one-global-strategy-private-status.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=30;
export async function GET(request){
  return handlePrivateStrategyStatus(request,{
    authorize:req=>verifyFeniceOwnerSession(feniceSessionCookieFromRequest(req),process.env.FENICE_AI_OWNER_TOKEN,Date.now()),
    createStore:()=>createR2StrategyPaperStore(),
  });
}
