/** Fixed owner-session boundary shared by production GET and regression. */
import {feniceSessionCookieFromRequest,verifyFeniceOwnerSession} from '../ai/fenice-owner-session.ts';
import {createR2StrategyPaperStore} from './one-global-r2-prospective-paper-store.mjs';
import {handlePrivateStrategyStatus} from './one-global-strategy-private-status.mjs';
export function handleOwnerStrategyStatus(request,{env=process.env,clock=()=>new Date().toISOString(),
  createStore=()=>createR2StrategyPaperStore({env})}={}){
  return handlePrivateStrategyStatus(request,{env,clock,createStore,
    authorize:req=>verifyFeniceOwnerSession(feniceSessionCookieFromRequest(req),
      env.FENICE_AI_OWNER_TOKEN,Date.parse(clock()))});
}
