/**
 * Read-only FENICE ONE GLOBAL web view of today's worldwide tactical research.
 *
 * No OHLC, last trade, bid, ask, target allocations, forecasts, order creation,
 * strategy PAPER credit or broker permissions are exposed. Research inputs
 * must be valid and the immutable forward-observation hash chain must replay.
 */
import {isWorldResearchOnlyTerminal,worldTacticalResearchRadar} from "../intelligence/one-global-tactical-watchlist.mjs";
import {summarizeWorldForwardResearchLedger}
 from "../trading/one-global-forward-research.mjs";

const attentionLabels=Object.freeze({
 MOMENTUM_WATCH:"Momentum: approfondire",
 NEEDS_CONFIRMATION:"Conferme ancora mancanti",
 CAUTION_REVIEW:"Rischio elevato: cautela",
 TREND_WATCH:"Trend da approfondire",
});
const regionLabels=Object.freeze({
 europe:"Europa","asia-pacific":"Asia",
 "latin-america-caribbean":"America Latina","middle-east-africa":"Africa e Medio Oriente",
 oceania:"Oceania","north-america":"Nord America",
 unclassified:"Borsa non classificata",
});
const evidenceLabels=Object.freeze({
 APPROACHING_HIGH:"Entro il 2% dal massimo delle 20 chiusure precedenti, con accelerazione",
 VOLUME_BACKED_ACCELERATION:"Accelerazione con volumi in aumento sotto i massimi recenti",
 CLOSE_BREAKOUT:"Chiusura sopra tutte le 20 chiusure precedenti",
 FIVE_BAR_ACCELERATION:"Rialzo a cinque barre in accelerazione",
 HIGH_RELATIVE_DAILY_VOLUME:"Volume almeno 1,5 volte la media delle 20 barre precedenti",
 UP_VOLUME_DOMINANT:"Prevalenza del volume nelle giornate di rialzo",
 ABOVE_20D_AVERAGE:"Sopra la media storica a 20 sedute",
 ABOVE_50D_AVERAGE:"Sopra la media storica a 50 sedute",
 "20D_ABOVE_50D":"Media a 20 sedute sopra quella a 50",
 ONE_MONTH_MOMENTUM_POSITIVE:"Momentum a un mese positivo",
 THREE_MONTH_MOMENTUM_POSITIVE:"Momentum a tre mesi positivo",
 RSI_BALANCED:"RSI nell'intervallo di studio 45–70",
 RSI_OVERBOUGHT_CAUTION:"RSI elevato: cautela",
 HIGH_RISK_CAUTION:"Indicatore di rischio elevato",
});
const iso=x=>typeof x==="string"&&Number.isFinite(Date.parse(x))
 &&new Date(Date.parse(x)).toISOString()===x;

export function buildOneGlobalPublicTacticalView({terminal,ledger,nowIso}){
 if(!iso(nowIso)||!isWorldResearchOnlyTerminal(terminal))
  throw Error("ONE_GLOBAL_UI_SOURCE_RIGHTS_OR_CLOCK_INVALID");
 const radar=worldTacticalResearchRadar({terminal,nowIso});
 if(radar.policy.liveTradingAllowed!==false||radar.policy.paperExecutionAllowed!==false
   ||radar.policy.noGeneratedBuySignals!==true||radar.policy.usesDailyBarsOnly!==true)
  throw Error("ONE_GLOBAL_UI_RADAR_RIGHTS_INVALID");
 const recorded=summarizeWorldForwardResearchLedger(ledger,{asOf:nowIso});
 if(recorded.phase9Credit!==0||recorded.paperFills!==0
   ||recorded.liveTradingAllowed!==false)
  throw Error("ONE_GLOBAL_UI_RESEARCH_PAPER_ESCALATION");
 // Count the full screen. The balanced twelve are only a display sample.
 const momentum=x=>x.shortAttention==="MOMENTUM_WATCH";
 const trend=x=>x.mediumAttention==="TREND_WATCH";
 const momentumCount=radar.screenedResearch.filter(momentum).length;
 const trendCount=radar.screenedResearch.filter(trend).length;
 const excluded=radar.equityUniverseSize-radar.equityResearchRows;
 const coverage=radar.staleSnapshot?"STALE":!radar.equityResearchRows?"INSUFFICIENT":excluded?"PARTIAL":"COMPLETE";
 const status=radar.equityResearchRows===0?"INSUFFICIENT_DATA":
   momentumCount||trendCount?"WATCH":"NO_SETUP_IN_SCREENED_EQUITIES";
 const summary=coverage==="STALE"?"Dati scaduti o con una data futura. Classifica sospesa.":
   coverage==="INSUFFICIENT"?"Dati insufficienti per valutare le azioni sui due orizzonti.":
   (status==="WATCH"?"Conteggi calcolati su tutte le azioni valutabili. La lista mostra una selezione per area geografica.":
     "Nessun segnale tecnico di momentum o trend fra le azioni valutabili.")+
   (excluded===1?" Un’azione esclusa per dati insufficienti o non validi.":excluded?" "+excluded+" azioni escluse per dati insufficienti o non validi.":"");
 // Bring momentum and trend to the front of the existing regional sample.
 // Stable ties preserve geographical rotation. No change to saved research.
 const priority=x=>momentum(x)?2:trend(x)?1:0;
 const rows=radar.staleSnapshot?[]:[...radar.balancedGlobalWatchlist]
  .sort((a,b)=>priority(b)-priority(a)).map(x=>({
  key:(x.venueMic||"UNKNOWN")+":"+x.symbol,
  symbol:x.symbol,name:x.name,venueMic:x.venueMic,
  region:regionLabels[x.venueRegion]||regionLabels.unclassified,
  historicalBarBucketAt:x.historicalBarBucketAt,
  shortScore:x.shortTechnicalScore,mediumScore:x.mediumTechnicalScore,
  shortAttention:attentionLabels[x.shortAttention]||"Da verificare",
  mediumAttention:attentionLabels[x.mediumAttention]||"Da verificare",
  shortAttentionCode:x.shortAttention,mediumAttentionCode:x.mediumAttention,
  evidence:x.codes.filter(k=>Object.hasOwn(evidenceLabels,k))
   .map(k=>evidenceLabels[k]).slice(0,4),
  dataType:"HISTORICAL_DAILY_CANDLE_RESEARCH_ONLY",
  isBuySignal:false,expectedProfitEuro:null,forecastReturnPercent:null,
  lastTradedPrice:null,brokerOrderAllowed:false,paperEligible:false,
 }));
 return {
  mode:"ONE_GLOBAL_PUBLIC_TACTICAL_RESEARCH_ONLY",
  generatedAt:nowIso,
  terminalAsOf:radar.terminalAsOf,
  lastForwardObservationAt:recorded.lastObservationAt,
  stale:radar.staleSnapshot,
  screenSize:radar.universeReviewed,
  researchEligible:radar.equityResearchRows,
  watchlist:rows,
  intradayAttention:radar.intradayAttention.map(x=>({
   symbol:x.symbol,venueMic:x.venueMic,observedAt:x.observedAt,
   evidence:x.codes.map(code=>({
    ABOVE_DAILY_REFERENCE_2PCT:"Almeno 2% sopra il riferimento giornaliero rettificato",
    BELOW_DAILY_REFERENCE_2PCT:"Almeno 2% sotto il riferimento giornaliero rettificato",
    CROSSED_ABOVE_20D_REFERENCE:"Sopra la media a 20 sedute, prima sotto o pari",
   })[code]).filter(Boolean),
   paperEligible:false,brokerOrderAllowed:false,liveTradingAllowed:false,
  })),
  relativeStrengthResearch:radar.screenedResearch.filter(x=>x.relativeStrength==="LEADER_ACCELERATING"||x.relativeStrength==="LEADER")
   .map(x=>({symbol:x.symbol,venueMic:x.venueMic,relativeStrength:x.relativeStrength})),
  emergingResearch:radar.screenedResearch.filter(x=>x.stage && x.stage!=="NO_SETUP").map(x=>({
    symbol:x.symbol,venueMic:x.venueMic,stage:x.stage,
    evidence:x.codes.filter(code=>["APPROACHING_HIGH","CLOSE_BREAKOUT","VOLUME_BACKED_ACCELERATION","FIVE_BAR_ACCELERATION",
      "HIGH_RELATIVE_DAILY_VOLUME","UP_VOLUME_DOMINANT"].includes(code)).map(code=>evidenceLabels[code])
  })),
  sampledByAttention:recorded.byShortAttention, pointInTime:recorded.pointInTime,
  momentumCount,trendCount,screening:{coverage,status,excluded,summary},
  forwardObservations:recorded.observations,
  forwardSignals:recorded.setups,
  measuredAfterTwoNewDailySnapshots:recorded.shortOutcomesMeasured,
  measuredPositive:recorded.shortPositive,
  measuredNegative:recorded.shortNegative,
  measuredUnchanged:recorded.shortFlat,
  scope:"Only captured subsequent historical daily candle buckets, not missing sessions.",
  policy:{researchOnly:true,usesHistoricalDailyCandles:true,
   noLiveMarketPricePublished:true,notInvestmentRecommendation:true,
   noWinProbabilityOrFutureReturnForecast:true,phase9Credit:0,
   paperExecutionAllowed:false,liveTradingAllowed:false,
   brokerConnectivityAllowed:false},
 };
}
