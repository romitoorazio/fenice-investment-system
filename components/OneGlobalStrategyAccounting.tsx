"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import FenicePrivateOwnerLogin from "./FenicePrivateOwnerLogin";
type Accounting={
  state:"R2_ACCOUNTING_VERIFIED";initialized:true;privateReadbackVerified:true;
  verifiedAt:string;startedAt:string;initialCapitalEuro:number;cashAvailableEuro:number;
  capitalRemainingEuro:number|null;realizedNetEuro:number;unrealizedNetEuro:number|null;
  commissionsEuro:number;slippageEuro:number;netReturnPercent:number|null;
  virtualBuys:number;virtualSells:number;openPositions:number;closedRoundTrips:number;
  eventCount:number;liveTradingAllowed:false;brokerConnectivityAllowed:false;
  certificationCredit:0;readOnly:true;executionReadinessVerified:false;
};
const endpoint="/api/paper/one-global-strategy-status";
const euro=new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR"});
const date=new Intl.DateTimeFormat("it-IT",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Rome"});
const money=(n:number|null)=>n===null?"N/D":euro.format(n);
const valid=(value:unknown):value is Accounting=>{
  if(!value||typeof value!=="object")return false;
  const r=value as Accounting;
  return r.state==="R2_ACCOUNTING_VERIFIED"&&r.initialized===true&&r.privateReadbackVerified===true
    &&r.initialCapitalEuro===5000&&r.readOnly===true&&r.liveTradingAllowed===false
    &&r.brokerConnectivityAllowed===false&&r.certificationCredit===0&&r.executionReadinessVerified===false
    &&[r.cashAvailableEuro,r.realizedNetEuro,r.commissionsEuro,r.slippageEuro].every(Number.isFinite)
    &&[r.capitalRemainingEuro,r.unrealizedNetEuro,r.netReturnPercent].every(v=>v===null||Number.isFinite(v))
    &&[r.virtualBuys,r.virtualSells,r.openPositions,r.closedRoundTrips,r.eventCount].every(v=>Number.isSafeInteger(v)&&v>=0)
    &&typeof r.startedAt==="string"&&Number.isFinite(Date.parse(r.startedAt))
    &&typeof r.verifiedAt==="string"&&Number.isFinite(Date.parse(r.verifiedAt));
};
export default function OneGlobalStrategyAccounting(){
  const [report,setReport]=useState<Accounting|null>(null);
  const [state,setState]=useState("LOADING");
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    const requestId=++generation.current;
    setReport(null);setState("LOADING");
    try{
      const response=await fetch(endpoint,{credentials:"same-origin",cache:"no-store"});
      const result:unknown=await response.json();
      if(requestId!==generation.current)return;
      if(response.status===401){setState("OWNER_AUTH_REQUIRED");return;}
      if(response.ok&&valid(result)){setReport(result);setState("VERIFIED");return;}
      if(response.ok&&result&&typeof result==="object"&&"state" in result
          &&result.state==="GENESIS_NOT_INITIALIZED"){setState("NOT_INITIALIZED");return;}
      setState("UNAVAILABLE");
    }catch{if(requestId===generation.current)setState("UNAVAILABLE");}
  },[]);
  useEffect(()=>{
    // Defer initial state changes outside the effect's synchronous body.
    const timer=setTimeout(()=>{void refresh();},0);
    const requestGeneration=generation;
    return ()=>{clearTimeout(timer);requestGeneration.current++;};
  },[refresh]);
  const metrics=report?[
    ["Liquidità virtuale",money(report.cashAvailableEuro)],
    ["Patrimonio a mercato",money(report.capitalRemainingEuro)],
    ["Profitto/perdita realizzati",money(report.realizedNetEuro)],
    ["Profitto/perdita non realizzati",money(report.unrealizedNetEuro)],
    ["Commissioni simulate",money(report.commissionsEuro)],
    ["Slippage simulato",money(report.slippageEuro)],
    ["Acquisti / vendite",report.virtualBuys+" / "+report.virtualSells],
    ["Posizioni aperte",String(report.openPositions)],
    ["Operazioni chiuse",String(report.closedRoundTrips)],
    ["Rendimento netto",report.netReturnPercent===null?"N/D":report.netReturnPercent.toLocaleString("it-IT",{maximumFractionDigits:2})+"%"],
  ]:[];
  return <section className="rounded-2xl border border-sky-300/25 bg-sky-400/5 p-4" aria-label="Campagna strategica PAPER">
    <h2 className="font-black">Campagna strategica PAPER — registro privato</h2>
    <p className="mt-2 text-sm text-slate-300">Capitale iniziale configurato: 5.000 €. I saldi effettivi vengono letti esclusivamente dal registro privato R2, non dalla configurazione Git.</p>
    {state==="OWNER_AUTH_REQUIRED"?<div className="mt-4"><FenicePrivateOwnerLogin onAuthenticated={refresh}/></div>:null}
    {state==="LOADING"?<p className="mt-3 text-sm" role="status">Verifica del registro privato in corso...</p>:null}
    {state==="NOT_INITIALIZED"?<p className="mt-3 text-amber-200" role="status">Registro non inizializzato. Saldo effettivo: N/D.</p>:null}
    {state==="UNAVAILABLE"?<p className="mt-3 text-amber-200" role="status">Registro non verificabile. Saldo effettivo: N/D.</p>:null}
    {report?<div className="mt-4 space-y-3">
      <p className="text-sm font-bold text-emerald-300">Registro R2 riletto e verificato</p>
      <p className="text-xs text-slate-400">Avvio: {date.format(new Date(report.startedAt))} · Ultima verifica: {date.format(new Date(report.verifiedAt))}</p>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{metrics.map(([label,value])=><div key={label} className="rounded-xl border border-white/10 p-3"><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 text-lg font-bold tabular-nums">{value}</dd></div>)}</dl>
      {report.capitalRemainingEuro===null?<p className="text-xs text-amber-200">N/D: mancano prezzi correnti ammessi per valutare tutte le posizioni aperte. Non sono utilizzati prezzi di ricerca come esecuzione.</p>:null}
      <p className="text-xs text-slate-300">Eventi registrati: {report.eventCount}. La rilettura contabile non dimostra l’autonomia esecutiva né la certificazione Fase 9. Nessun accesso a Directa o agli ordini LIVE.</p>
    </div>:null}
    <button type="button" className="mt-4 rounded-lg border border-sky-300/40 px-3 py-2 text-sm" onClick={()=>{void refresh();}} disabled={state==="LOADING"}>Aggiorna saldo privato</button>
  </section>;
}
