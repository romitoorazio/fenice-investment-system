import {summarizeWorldForwardResearchLedger} from '../trading/one-global-forward-research.mjs';

// Read-only research diagnostics: never use research bars as verified R2 marks.
export function projectForwardResearchEconomics(ledger,positions=[],nowIso=new Date().toISOString()){
  const summary=summarizeWorldForwardResearchLedger(ledger,{asOf:nowIso});
  const horizons=[2,10,40].map(horizon=>{
    const h=summary.pointInTime.horizons[horizon],f=h.persistedForecastEvaluation,c=h.selectionComparison;
    return {horizon,eligible:h.eligible,measured:h.measured,pending:h.pending,
      up:h.up,down:h.down,flat:h.flat,meanGrossLocalChangePct:h.meanGrossLocalChangePct,
      meanSampledMaxDrawdownPct:h.meanSampledMaxDrawdownPct,
      forecastsIssued:f.issued,forecastsScored:f.scored,forecastsPending:f.pending,brier:f.brier,
      pairedCompleteCohorts:c.pairedCompleteCohorts,
      meanCohortGrossChangeGapPp:c.meanCohortGrossChangeGapPp};
  });
  const wanted=new Map(positions.map(p=>[p.key,p]));
  const marks=new Map();
  for(const e of ledger.events){
    const p=wanted.get(e.key);
    if(!p||!Number.isFinite(Date.parse(p.entryRecordedAt))||e.kind!=='BAR_OBSERVATION'||e.currency!==p.currency
      ||e.candleCompletionPolicy!=='EXCHANGE_LOCAL_DAY_ELAPSED_OR_PROVIDER_REGULAR_SESSION_END_PLUS_20M'
      ||e.recordedAt>nowIso||e.barBucketAt<=p.entryRecordedAt
      ||Date.parse(nowIso)-Date.parse(e.barBucketAt)>5*86400000)continue;
    marks.set(e.key,{key:e.key,closeLocal:e.close,currency:e.currency,
      barBucketAt:e.barBucketAt,recordedAt:e.recordedAt});
  }
  return {state:'FORWARD_RESEARCH_REPLAY_VERIFIED',lastObservationAt:summary.lastObservationAt,
    horizons,researchMarks:[...marks.values()],researchOnly:true,
    netReturnCertified:false,executionEligible:false,liveTradingAllowed:false};
}
