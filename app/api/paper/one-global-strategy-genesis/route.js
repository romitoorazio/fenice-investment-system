/** Production-only strategy genesis; trusted workflow identity, no broker. */
import {handleStrategyGenesis} from '../../../../lib/trading/one-global-strategy-genesis-http.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=60;
export async function POST(request){return handleStrategyGenesis(request);}
