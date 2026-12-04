export const STRATEGY_EOD_MODE='DELAYED_EOD_NEXT_SESSION';
const verifiedCloses=new WeakSet();

// Only the private delayed-data verifier creates these in a normal cycle.
// The R2 receipt verifier also replays the originals before any append.
export function strategyEodMark(report){
  const mark=Object.freeze({
    key:report.key,mic:'XMIL',currency:'EUR',sessionDate:report.sessionDate,observedAt:report.observedAt,
    verifiedPrice:report.primary.close,independentFamilies:Object.freeze(['euronext-mtaa-primary','cboe-ceux-orderbook']),
  });
  verifiedCloses.add(mark);
  return mark;
}

export function isVerifiedStrategyEodMark(mark){
  return verifiedCloses.has(mark);
}
