/** Production-only operating consent, not an execution route. */
import {handleStrategyOperatingAuthority} from '../../../../lib/trading/one-global-strategy-operating-authority-http.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=60;
export async function POST(request){return handleStrategyOperatingAuthority(request);}
