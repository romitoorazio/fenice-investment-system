/** Owner-only, read-only Research R2 diagnostic; never exposes market payloads. */
import {isOwnerAuthorized} from '@/lib/ai/fenice-generative-research';
import {feniceSessionCookieFromRequest,verifyFeniceOwnerSession} from '@/lib/ai/fenice-owner-session';
import {probeResearchR2Runtime} from '../../../../lib/ui/research-r2-runtime-probe.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=15;
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
const json=(body,status)=>Response.json({...body,liveTradingAllowed:false,certificationCredit:0,marketProof:false},{status,headers});
export async function GET(request){
  const secret=process.env.FENICE_AI_OWNER_TOKEN;
  if(!secret||secret.length<32)return json({state:'PRIVATE_OWNER_ACCESS_NOT_CONFIGURED'},503);
  const auth=request.headers.get('authorization');
  const bearer=typeof auth==='string'&&auth.startsWith('Bearer ')?auth.slice(7):null;
  if(!isOwnerAuthorized(bearer,secret)&&!verifyFeniceOwnerSession(feniceSessionCookieFromRequest(request),secret,Date.now()))
    return json({state:'OWNER_AUTH_REQUIRED'},401);
  const result=await probeResearchR2Runtime();
  return json(result,result.connected?200:503);
}
