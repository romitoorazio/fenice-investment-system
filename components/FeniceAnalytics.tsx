"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {ReactNode} from "react";
import FenicePrivateOwnerLogin from "./FenicePrivateOwnerLogin";
import OneGlobalStrategyAccounting from "./OneGlobalStrategyAccounting";

type Trade={key:string;side:string;sessionDate:string;recordedAt:string;quantity:number;executionUnitEuro:number;feeEuro:number;estimatedSlippageEuro:number;realizedNetEuro:number|null};
type Position={key:string;currency:string;quantity:number;costEuro:number;entryUnitEuro:number;currentUnitEuro:number|null;currentValueEuro:number|null;unrealizedNetEuro:number|null};
type Economics={state:string;initialCapitalEuro:number;cashEuro:number;investedCostEuro:number;portfolioValueEuro:number|null;realizedNetEuro:number;unrealizedNetEuro:number|null;netReturnPercent:number|null;feesEuro:number;estimatedSlippageEuro:number;maxDrawdownPercent:number|null;winRatePercent:number|null;profitFactor:number|null;benchmarkReturnPercent:number|null;closedRoundTrips:number;pendingSignalCount:number;fillCount:number;positions:Position[];trades:Trade[];historyTruncated:boolean;liveTradingAllowed:false;brokerConnectivityAllowed:false;strategyPerformanceCertified:false};
type Sector={key:string;currency:string;sector:string|null|undefined};
const euro=new Intl.NumberFormat("it-IT",{style:"currency",currency:"EUR",maximumFractionDigits:2});
const fmt=(n:number|null|undefined)=>typeof n==="number"&&Number.isFinite(n)?euro.format(n):"N/D";
const num=(n:number|null|undefined,suffix="")=>typeof n==="number"&&Number.isFinite(n)?n.toLocaleString("it-IT",{maximumFractionDigits:2})+suffix:"N/D";
const finite=(n:unknown):n is number=>typeof n==="number"&&Number.isFinite(n);
const nullable=(n:unknown)=>n===null||finite(n);
function valid(x:unknown):x is Economics{
  if(!x||typeof x!=="object")return false;
  const r=x as Economics;
  return r.state==="R2_ECONOMICS_REPLAY_VERIFIED"&&r.liveTradingAllowed===false&&r.brokerConnectivityAllowed===false&&r.strategyPerformanceCertified===false&&
    [r.initialCapitalEuro,r.cashEuro,r.investedCostEuro,r.realizedNetEuro,r.feesEuro,r.estimatedSlippageEuro,r.closedRoundTrips,r.pendingSignalCount,r.fillCount].every(finite)&&r.initialCapitalEuro===1000&&r.cashEuro>=0&&r.investedCostEuro>=0&&
    [r.portfolioValueEuro,r.unrealizedNetEuro,r.netReturnPercent,r.maxDrawdownPercent,r.winRatePercent,r.profitFactor,r.benchmarkReturnPercent].every(nullable)&&
    typeof r.historyTruncated==="boolean"&&Array.isArray(r.positions)&&r.positions.every(p=>p&&typeof p.key==="string"&&typeof p.currency==="string"&&[p.quantity,p.costEuro,p.entryUnitEuro].every(finite)&&p.costEuro>=0&&[p.currentUnitEuro,p.currentValueEuro,p.unrealizedNetEuro].every(nullable))&&
    Array.isArray(r.trades)&&r.trades.every(t=>t&&typeof t.key==="string"&&typeof t.side==="string"&&typeof t.sessionDate==="string"&&typeof t.recordedAt==="string"&&[t.quantity,t.executionUnitEuro,t.feeEuro,t.estimatedSlippageEuro].every(finite)&&nullable(t.realizedNetEuro));
}
function Panel({title,note,children}:{title:string;note?:string;children:ReactNode}){
  return <section className="min-w-0 rounded-2xl border border-white/10 bg-[#101722] p-4 sm:p-5"><h2 className="text-lg font-bold text-amber-100">{title}</h2>{note?<p className="mt-1 text-xs leading-5 text-slate-400">{note}</p>:null}<div className="mt-4">{children}</div></section>;
}
function Empty({children}:{children:ReactNode}){return <div className="flex min-h-32 items-center justify-center rounded-xl border border-dashed border-slate-600 p-4 text-center text-sm text-slate-400">{children}</div>}
function RealizedCurve({data}:{data:Economics}){
  const closed=data.trades.slice().reverse().filter(t=>t.side==="SELL"&&finite(t.realizedNetEuro));
  if(data.historyTruncated||!closed.length||closed.length!==data.closedRoundTrips)return <Empty>{data.historyTruncated?"Serie completa non disponibile: storico fill limitato.":"In attesa di operazioni chiuse riconciliate."}</Empty>;
  const series=closed.reduce<number[]>((values,t)=>[...values,values[values.length-1]+t.realizedNetEuro!],[0]);
  const running=series[series.length-1];
  if(Math.abs(running-data.realizedNetEuro)>.01)return <Empty>Serie non riconciliata con il totale del registro.</Empty>;
  const min=Math.min(...series,0),max=Math.max(...series,0),range=max-min||1;
  const y=(n:number)=>92-(n-min)/range*72;const points=series.map((n,i)=>(12+i/(series.length-1)*296)+","+y(n)).join(" ");
  return <><svg role="img" aria-label="Profitto netto realizzato cumulato per operazione chiusa" viewBox="0 0 320 110" className="w-full"><line x1="12" x2="308" y1={y(0)} y2={y(0)} stroke="#758095" strokeDasharray="4 4"/><polyline points={points} fill="none" stroke="#e1bd79" strokeWidth="2" vectorEffect="non-scaling-stroke"/>{series.map((n,i)=><circle key={i} cx={12+i/(series.length-1)*296} cy={y(n)} r="2" fill="#e1bd79"><title>{i===0?"Inizio":closed[i-1].sessionDate}: {fmt(n)}</title></circle>)}</svg><div className="flex justify-between gap-2 text-xs text-slate-400"><span>Inizio: {fmt(0)}</span><strong className="text-amber-100">Totale: {fmt(data.realizedNetEuro)}</strong></div></>;
}
const palette=["#d9b36b","#607e9c","#9f8252","#86966a","#987d9f","#be987c"];
function Allocation({data,sectors}:{data:Economics;sectors:Sector[]}){
  const grouped=new Map<string,number>();
  for(const p of data.positions){
    const matches=sectors.filter(s=>s.key===p.key&&s.currency===p.currency);
    const label=matches.length===1&&matches[0].sector?matches[0].sector:"Settore non identificato";
    grouped.set(label,(grouped.get(label)||0)+p.costEuro);
  }
  const total=data.cashEuro+data.investedCostEuro;
  if(total<=0||Math.abs(Array.from(grouped.values()).reduce((a,b)=>a+b,0)-data.investedCostEuro)>.01)return <Empty>Allocazione contabile non riconciliabile.</Empty>;
  const rows=[{label:"Liquidità",value:data.cashEuro},...Array.from(grouped,([label,value])=>({label,value}))].filter(r=>r.value>0);
  return <div className="flex flex-col items-center gap-4 sm:flex-row"><svg role="img" aria-label="Distribuzione contabile per liquidità e settore al costo" viewBox="0 0 120 120" className="w-40 shrink-0"><circle cx="60" cy="60" r="44" stroke="#273344" strokeWidth="18" fill="none"/>{rows.map((r,i)=>{const fraction=r.value/total*100;const start=rows.slice(0,i).reduce((sum,item)=>sum+item.value/total*100,0);return <circle key={r.label} cx="60" cy="60" r="44" pathLength="100" stroke={palette[i%palette.length]} strokeWidth="18" fill="none" strokeDasharray={fraction+" "+(100-fraction)} strokeDashoffset={-start} transform="rotate(-90 60 60)"><title>{r.label}: {num(fraction,"%")}</title></circle>})}<text x="60" y="58" fill="#e1bd79" textAnchor="middle" fontSize="12">Al costo</text><text x="60" y="72" fill="#cbd5e1" textAnchor="middle" fontSize="9">{num(total," €")}</text></svg><dl className="w-full min-w-0 space-y-2 text-sm">{rows.map((r,i)=><div key={r.label} className="flex flex-wrap items-center justify-between gap-2"><dt className="flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full" style={{background:palette[i%palette.length]}}/>{r.label}</dt><dd className="tabular-nums">{num(r.value/total*100,"%")} · {fmt(r.value)}</dd></div>)}</dl></div>;
}
function OriginalPaperAnalytics({sectors}:{sectors:Sector[]}){
  const [data,setData]=useState<Economics|null>(null);
  const [status,setStatus]=useState("LOADING");
  const [checked,setChecked]=useState<string|null>(null);
  const generation=useRef(0);
  const refresh=useCallback(async()=>{
    const id=++generation.current;setData(null);setStatus("LOADING");setChecked(null);
    try{
      const response=await fetch("/api/paper/one-global-r2-economics",{credentials:"same-origin",cache:"no-store"});
      if(id!==generation.current)return;
      if(response.status===401){setStatus("AUTH");return;}
      if(!response.ok){setStatus("UNAVAILABLE");return;}
      const payload:unknown=await response.json();
      if(id!==generation.current)return;
      if(!valid(payload)){setStatus("UNAVAILABLE");return;}
      setData(payload);setStatus("VERIFIED");setChecked(new Date().toLocaleString("it-IT",{timeZone:"Europe/Rome"}));
    }catch{if(id===generation.current)setStatus("UNAVAILABLE");}
  },[]);
  useEffect(()=>{const timer=setTimeout(()=>{void refresh()},0);const requestGeneration=generation;return()=>{clearTimeout(timer);requestGeneration.current++}},[refresh]);
  const metrics:[string,string][]=[["Capitale iniziale",fmt(data?.initialCapitalEuro)],["Liquidità",fmt(data?.cashEuro)],["Patrimonio a mercato",fmt(data?.portfolioValueEuro)],["P&L netto realizzato",fmt(data?.realizedNetEuro)],["Rendimento netto",num(data?.netReturnPercent,"%")],["Operazioni chiuse",num(data?.closedRoundTrips)]];
  const closed=data?.trades.filter(t=>t.side==="SELL"&&finite(t.realizedNetEuro))??[];
  const scale=Math.max(0,...closed.map(t=>Math.abs(t.realizedNetEuro!)))||1;
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#101722] p-4"><div><p role="status" className="text-sm font-bold text-amber-100">{status==="VERIFIED"?"Registro PAPER originario R2 verificato":status==="AUTH"?"Accesso proprietario richiesto":status==="LOADING"?"Verifica del registro in corso…":"Registro non verificabile · N/D"}</p><p className="mt-1 text-xs text-slate-400">{checked?"Consultazione: "+checked+" · ora italiana":"Nessun dato economico presunto."} · Nessun ordine reale</p></div><button type="button" disabled={status==="LOADING"} onClick={()=>void refresh()} className="min-h-11 rounded-xl border border-amber-200/30 px-4 py-2 text-sm font-bold text-amber-100">Aggiorna dati</button></div>
    {status==="AUTH"?<Panel title="Accesso privato"><FenicePrivateOwnerLogin onAuthenticated={refresh}/></Panel>:null}
    <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">{metrics.map(([label,value])=><div key={label} className="fenice-command-metric"><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-2 text-lg font-bold tabular-nums text-amber-100">{value}</dd></div>)}</dl>
    <div className="grid gap-4 xl:grid-cols-2">
      <Panel title="Andamento del capitale" note="Patrimonio a mercato e drawdown richiedono una serie temporale di NAV verificata."><Empty>Curva patrimoniale: N/D · l’API non fornisce ancora la serie NAV.</Empty><h3 className="mt-4 text-sm font-bold">P&L netto realizzato cumulato</h3><p className="mb-2 text-xs text-slate-400">Per operazione chiusa, non equity curve e non rendimento a mercato.</p>{data?<RealizedCurve data={data}/>:<Empty>Registro privato non disponibile.</Empty>}</Panel>
      <Panel title="Metriche di rischio" note="Solo valori prodotti dal registro prospettico; nessun backtest mescolato."><dl className="grid grid-cols-2 gap-3">{[["Drawdown massimo",num(data?.maxDrawdownPercent,"%")],["Operazioni profittevoli",num(data?.winRatePercent,"%")],["Profit factor",num(data?.profitFactor)],["Benchmark",num(data?.benchmarkReturnPercent,"%")],["Commissioni",fmt(data?.feesEuro)],["Slippage stimato",fmt(data?.estimatedSlippageEuro)]].map(([label,value])=><div key={label} className="fenice-command-metric"><dt className="text-xs text-slate-400">{label}</dt><dd className="mt-1 font-bold tabular-nums">{value}</dd></div>)}</dl><p className="mt-3 text-xs text-slate-400">Lo slippage è già incorporato nei fill; non viene sottratto nuovamente.</p></Panel>
      <Panel title="Contributi al P&L" note="Risultato netto delle vendite chiuse presenti nello storico del registro, con costi inclusi.">{closed.length?<div className="max-h-80 space-y-3 overflow-y-auto">{closed.map((t,i)=><div key={t.recordedAt+"-"+i}><div className="flex flex-wrap justify-between gap-2 text-xs"><span>{t.key} · {t.sessionDate}</span><strong className={t.realizedNetEuro!>=0?"text-emerald-300":"text-rose-300"}>{fmt(t.realizedNetEuro)}</strong></div><div className="mt-1 flex h-3 items-center rounded bg-slate-800"><div className="flex w-1/2 justify-end border-r border-slate-500">{t.realizedNetEuro!<0?<span className="h-2 bg-rose-400" style={{width:Math.abs(t.realizedNetEuro!)/scale*100+"%"}}/>:null}</div><div className="w-1/2">{t.realizedNetEuro!>=0?<div className="h-2 bg-emerald-400" style={{width:t.realizedNetEuro!/scale*100+"%"}}/>:null}</div></div></div>)}</div>:<Empty>Nessuna vendita chiusa disponibile.</Empty>}{data?.historyTruncated?<p className="mt-2 text-xs text-amber-200">Storico parziale: ultimi 100 fill.</p>:null}</Panel>
      <Panel title="Allocazione settoriale" note="Liquidità + posizioni al costo contabile. Settori da anagrafica strumenti con corrispondenza MIC, ticker e valuta. Non è allocazione a mercato.">{data?<Allocation data={data} sectors={sectors}/>:<Empty>Registro privato non disponibile.</Empty>}</Panel>
      <Panel title="Correlazioni" note="Il motore di rischio esistente richiede rendimenti allineati e osservazioni sufficienti."><Empty>N/D · l’API economica non espone serie sincronizzate delle posizioni. Nessuna matrice artificiale.</Empty></Panel>
      <Panel title="Valorizzazione delle posizioni" note="Prezzi correnti e P&L non realizzato solo se ammessi dal registro."><div className="fenice-command-metric"><p className="text-xs text-slate-400">P&L non realizzato</p><p className="mt-1 text-xl font-bold">{fmt(data?.unrealizedNetEuro)}</p></div></Panel>
    </div>
    <Panel title="Posizioni aperte PAPER">{data?.positions.length?<div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm"><thead className="text-slate-400"><tr>{["Strumento","Quantità","Ingresso","Costo","Prezzo corrente","P&L"].map(h=><th key={h} scope="col" className="p-3">{h}</th>)}</tr></thead><tbody>{data.positions.map(p=><tr key={p.key} className="border-t border-white/10">{[p.key,num(p.quantity),fmt(p.entryUnitEuro),fmt(p.costEuro),fmt(p.currentUnitEuro),fmt(p.unrealizedNetEuro)].map((v,i)=><td key={i} className="p-3">{v}</td>)}</tr>)}</tbody></table></div>:<Empty>{data?"Nessuna posizione aperta.":"Registro non disponibile."}</Empty>}</Panel>
    <Panel title="Registro operazioni PAPER" note="Ultimi fill del registro privato verificato; simulazioni prospettiche, non ordini Directa.">{data?.trades.length?<div className="overflow-x-auto"><table className="w-full whitespace-nowrap text-left text-sm"><thead className="text-slate-400"><tr>{["Seduta","Titolo","Lato","Quantità","Prezzo €","Commissione","P&L netto"].map(h=><th key={h} scope="col" className="p-3">{h}</th>)}</tr></thead><tbody>{data.trades.map((t,i)=><tr key={t.recordedAt+"-"+i} className="border-t border-white/10">{[t.sessionDate,t.key,t.side,num(t.quantity),fmt(t.executionUnitEuro),fmt(t.feeEuro),fmt(t.realizedNetEuro)].map((v,j)=><td key={j} className="p-3">{v}</td>)}</tr>)}</tbody></table></div>:<Empty>{data?"Nessun fill registrato.":"Registro non disponibile."}</Empty>}{data?.historyTruncated?<p className="mt-2 text-xs text-amber-200">Ultimi 100 fill; aggregati riferiti all’intero journal.</p>:null}</Panel>
  </div>;
}

/** Each campaign is mounted independently; no fallback or aggregation between ledgers. */
export default function FeniceAnalytics({sectors}:{sectors:Sector[]}){
  const [campaign,setCampaign]=useState<"strategy"|"original">("strategy");
  const choices=[{id:"strategy",title:"Campagna strategica · 5.000 €",note:"PAPER principale · capitale configurato"},{id:"original",title:"Registro originario · 1.000 €",note:"PAPER storico · contabilità separata"}] as const;
  return <div className="space-y-4">
    <section className="rounded-2xl border border-amber-200/20 bg-[#101722] p-4" aria-label="Selezione registro PAPER">
      <h2 className="text-sm font-bold text-amber-100">Registro da consultare</h2>
      <div className="mt-3 grid gap-2 sm:grid-cols-2" role="group" aria-label="Campagne virtuali separate">
        {choices.map(choice=><button key={choice.id} type="button" aria-pressed={campaign===choice.id} onClick={()=>setCampaign(choice.id)} className={"min-h-14 rounded-xl border p-3 text-left "+(campaign===choice.id?"border-amber-300/70 bg-amber-300/10 text-amber-100":"border-white/10 bg-white/5 text-slate-300")}>
          <span className="block text-sm font-bold">{choice.title}</span><span className="mt-1 block text-xs text-slate-400">{choice.note}</span>
        </button>)}
      </div>
      <p className="mt-3 text-xs leading-5 text-slate-300">Due registri virtuali indipendenti. Nessuna somma, nessun trasferimento e nessuna operazione Directa. Gli importi nelle etichette identificano i capitali iniziali configurati, non saldi correnti verificati.</p>
    </section>
    {campaign==="strategy"?<div className="space-y-4">
      <OneGlobalStrategyAccounting />
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel title="Andamento del capitale" note="Campagna strategica da 5.000 €"><Empty>N/D · serie patrimoniale e storico dei profitti realizzati non esposti dall’API privata di questa campagna.</Empty></Panel>
        <Panel title="Metriche di rischio" note="I dati contabili disponibili sono nel riepilogo sopra."><Empty>N/D · drawdown e correlazioni richiedono serie storiche verificabili specifiche della campagna.</Empty></Panel>
        <Panel title="Allocazione settoriale"><Empty>N/D · l’API strategica non espone il dettaglio delle posizioni. Nessun dato recuperato dal registro originario.</Empty></Panel>
        <Panel title="Operazioni e posizioni PAPER"><Empty>Il riepilogo mostra i conteggi verificati. Il dettaglio dei singoli fill non è disponibile tramite questa API.</Empty></Panel>
      </div>
    </div>:<OriginalPaperAnalytics sectors={sectors}/>}
  </div>;
}
