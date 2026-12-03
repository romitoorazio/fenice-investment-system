/** Existing owner session only; no POST, no journal writer. */
import {handleOwnerStrategyStatus} from '../../../../lib/trading/one-global-strategy-owner-status.mjs';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const revalidate=0;
export const maxDuration=30;
export async function GET(request){
  return handleOwnerStrategyStatus(request);
}
