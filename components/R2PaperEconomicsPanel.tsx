"use client";
import {useState} from "react";
type Trade={key:string;side:string;sessionDate:string;quantity:number;executionUnitEuro:number;feeEuro:number;estimatedSlippageEuro:number;realizedNetEuro:number|null};
type Position={key:string;quantity:number;costEuro:number;entryUnitEuro:number;currentUnitEuro:null;currentValueEuro:null;unrealizedNetEuro:null};
type ResearchMark={key:string;closeLocal:number;currency:string;barBucketAt:string;recordedAt:string};
type ResearchHorizon={horizon:number;eligible:number;measured:number;pending:number;up:number;down:number;flat:number;meanGrossLocalChangePct:number|null;meanSampledMaxDrawdownPct:number|null;forecastsIssued:number;forecastsScored:number;forecastsPending:number;brier:number|null;pairedCompleteCohorts:number;meanCohortGrossChangeGapPp:number|null};
type ForwardResearch={state:string;lastObservationAt?:string|null;horizons?:ResearchHorizon[];researchMarks?:ResearchMark[]};
type ScheduledResearch={state:string;date?:string;fromPreviousDay?:boolean;radarAsOf?:string;explanation?:string|null;candidateCount?:number;reservedCents?:number|null;remainingCents?:number|null};
type Economics={state:string;initialCapitalEuro:number;cashEuro:number;investedCostEuro:number;portfolioValueEuro:number|null;realizedNetEuro:number;unrealizedNetEuro:number|null;netReturnPercent:number|null;feesEuro:number;estimatedSlippageEuro:number;maxDrawdownPercent:number|null;winRatePercent:number|null;profitFactor:number|null;benchmarkReturnPercent:number|null;closedRoundTrips:number;pendingSignalCount:number;fillCount:number;positions:Position[];trades:Trade[];historyTruncated:boolean;forwardResearch?:ForwardResearch;scheduledResearch?:ScheduledResearch};
const fmt=(n:number|null|undefined,suffix=" €")=>typeof n==="number"&&Number.isFinite(n)?n.toLocaleString("it-IT",{maximumFractionDigits:4})+suffix:"N/D";
export default function R2PaperEconomicsPanel(){
  const [data,setData]=useState<Economics|null>(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState(false);
  async function refresh(){
    setBusy(true);setError(false);setData(null);
    try{
      const response=await fetch("/api/paper/one-global-r2-economics",{credentials:"same-origin",cache:"no-store"});
      const payload=await response.json();
      if(!response.ok||payload.state!=="R2_ECONOMICS_REPLAY_VERIFIED")throw Error();
      setData(payload);
    }catch{setError(true);}finally{setBusy(false);}
  }
  return <section style={{marginTop:18,padding:16,border:"1px solid #475569",borderRadius:10}} aria-label="Risultati economici PAPER R2">
    <h2 style={{fontWeight:600}}>Risultati economici PAPER R2</h2>
    <p>Solo eventi prospettici del journal privato verificato. Nessun backtest, collaudo sintetico o ordine reale.</p>
    <button type="button" disabled={busy} onClick={()=>void refresh()}>Aggiorna risultati</button>
    {busy?<p role="status">Verifica in corso...</p>:null}
    {error?<p role="alert">Dati economici non verificati. Nessun valore presunto.</p>:null}
    {data?<div>
      <dl style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8}}>
      {[
        ["Capitale iniziale",fmt(data.initialCapitalEuro)],["Liquidità",fmt(data.cashEuro)],
        ["Capitale investito (costo)",fmt(data.investedCostEuro)],["Valore portafoglio",fmt(data.portfolioValueEuro)],
        ["P&L netto realizzato",fmt(data.realizedNetEuro)],["P&L non realizzato",fmt(data.unrealizedNetEuro)],
        ["Rendimento netto",fmt(data.netReturnPercent,"%")],["Commissioni simulate",fmt(data.feesEuro)],
        ["Slippage stimato (già nei fill)",fmt(data.estimatedSlippageEuro)],["Drawdown massimo",fmt(data.maxDrawdownPercent,"%")],
        ["Operazioni profittevoli",fmt(data.winRatePercent,"%")],["Profit factor",fmt(data.profitFactor,"")],
        ["Benchmark",fmt(data.benchmarkReturnPercent,"%")],["Operazioni chiuse",fmt(data.closedRoundTrips,"")],
        ["Segnali pendenti",fmt(data.pendingSignalCount,"")]
      ].map(([label,value])=><div key={label}><dt>{label}</dt><dd style={{fontWeight:600}}>{value}</dd></div>)}
      </dl>
      <p>N/D: quotazioni correnti, serie patrimoniale o benchmark non verificati; profit factor non definito senza perdite chiuse. Qualità IA: consultare le evidenze prospettiche in Performance, non deducibile dai fill.</p>
      <h3>Posizioni aperte ({data.positions.length})</h3>
      {data.positions.length?data.positions.map(p=><p key={p.key}>{p.key}: {p.quantity} unità · ingresso {fmt(p.entryUnitEuro)} · costo {fmt(p.costEuro)} · corrente {fmt(p.currentUnitEuro)} · P&amp;L {fmt(p.unrealizedNetEuro)}</p>):<p>Nessuna posizione.</p>}
      <h3>Quotazioni indicative di ricerca (non valorizzazione PAPER)</h3>
      {data.forwardResearch?.state!=="FORWARD_RESEARCH_REPLAY_VERIFIED"?<p>Quotazioni di ricerca non verificate.</p>:data.forwardResearch.researchMarks?.length?data.forwardResearch.researchMarks.map(m=><p key={m.key}>{m.key}: {fmt(m.closeLocal," "+m.currency)} · sessione {m.barBucketAt} · acquisita {m.recordedAt}</p>):<p>Nessuna osservazione successiva all’ingresso, recente e con identità/valuta corrispondenti.</p>}
      <h3>Misurazione prospettica del radar e delle previsioni</h3>
      {data.forwardResearch?.state==="FORWARD_RESEARCH_REPLAY_VERIFIED"?<>
        <p>Ultima osservazione: {data.forwardResearch.lastObservationAt??"N/D"}. Risultati lordi in valuta locale, non P&amp;L, non benchmark di mercato. Orizzonti in barre successive acquisite, non giorni di calendario.</p>
        {data.forwardResearch.horizons?.map(h=><div key={h.horizon} style={{marginTop:10}}>
          <strong>{h.horizon} barre</strong>
          <p>Esiti: {h.measured}/{h.eligible} · attesi {h.pending} · rialzi {h.up} · ribassi {h.down} · invariati {h.flat}</p>
          <p>Previsioni registrate {h.forecastsIssued} · valutate {h.forecastsScored} · in attesa {h.forecastsPending} · Brier {fmt(h.brier,"")}</p>
          <p>Variazione lorda media {fmt(h.meanGrossLocalChangePct,"%")} · drawdown medio campionato {fmt(h.meanSampledMaxDrawdownPct,"%")} · confronti completi {h.pairedCompleteCohorts} · differenza media selezionati/esclusi {fmt(h.meanCohortGrossChangeGapPp," p.p.")}</p>
        </div>)}
      </>:<p>Registro di ricerca non verificato.</p>}
      <h3>Analisi generativa programmata</h3>
      {data.scheduledResearch?.fromPreviousDay?<p>Analisi di oggi in attesa. Ultimo tentativo del {data.scheduledResearch.date}.</p>:null}
      {data.scheduledResearch?.state==="WORLD_AI_RESEARCH_RECORDED"?<>
        <p>Radar aggiornato al {data.scheduledResearch.radarAsOf}. Opportunità rilevate {data.scheduledResearch.candidateCount}.</p>
        <p style={{whiteSpace:"pre-wrap"}}>{data.scheduledResearch.explanation}</p>
      </>:<p>{data.scheduledResearch?.state==="WORLD_AI_RESEARCH_MODEL_UNAVAILABLE"
        ?"Analisi non disponibile. Il ciclo PAPER segue i propri controlli."
        :data.scheduledResearch?.state==="WORLD_AI_RESEARCH_REPORT_UNVERIFIED"
          ?"Stato dell’analisi non verificabile."
          :"Analisi della giornata in attesa."}</p>}
      {typeof data.scheduledResearch?.reservedCents==="number"&&typeof data.scheduledResearch.remainingCents==="number"
        ?<p>All’ultimo tentativo automatico, budget mensile riservato {fmt(data.scheduledResearch.reservedCents/100)} e residuo {fmt(data.scheduledResearch.remainingCents/100)}.</p>:null}
      <h3>Storico fill ({data.fillCount})</h3>
      {data.historyTruncated?<p>Ultimi 100 fill; aggregati calcolati sull’intero journal.</p>:null}
      {data.trades.length?data.trades.map((t,i)=><p key={i}>{t.sessionDate} · {t.side} {t.key} · {t.quantity} × {fmt(t.executionUnitEuro)} · costo commissione {fmt(t.feeEuro)} · slippage {fmt(t.estimatedSlippageEuro)} · P&amp;L {fmt(t.realizedNetEuro)}</p>):<p>Nessuna operazione PAPER autentica registrata.</p>}
    </div>:null}
  </section>;
}
