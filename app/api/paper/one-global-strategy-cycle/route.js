import {handlePrivateStrategyCycle} from '../../../../lib/trading/one-global-strategy-cycle-http.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=180;
export async function POST(request){return handlePrivateStrategyCycle(request);}
