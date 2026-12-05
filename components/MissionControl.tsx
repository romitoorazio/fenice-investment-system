"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useMemo, useState } from "react";
import type { MissionControl as MissionControlData, RankedAsset } from "@/lib/mission";
import { executionReadinessCopy } from "@/lib/ui/execution-readiness-copy";
import WorldEquityRadar from "./WorldEquityRadar";
import type {WorldTacticalEvidence} from "@/lib/ui/one-global-world-radar-runtime.mjs";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

type ReadinessStatus = "PASS" | "TESTING" | "MISSING" | "BLOCKED";
type ExecutionReadinessState = "PASS" | "BLOCKED" | "STALE" | "UNCONFIGURED";

type ReadinessControl = {
  id: string;
  label: string;
  critical: boolean;
  status: ReadinessStatus;
};

type ReadinessPayload = {
  generatedAt: string;
  report: {
    engineeringScore: number;
    criticalPassed: number;
    criticalTotal: number;
    shadowReady: boolean;
    capitalReady: boolean;
    blockers: ReadinessControl[];
    testing: ReadinessControl[];
    controls: ReadinessControl[];
  };
  executionReadiness?: {
    verified: boolean;
    state: ExecutionReadinessState;
    ownerActionRequired: boolean;
    ownerAction: string | null;
    reasons: string[];
    metrics: {
      paperEligibleSourceFamilies: number;
      configuredZeroCostSourceFamilies: number;
      requestedSymbols: number;
      paperEligibleSymbols: number;
      paperEligiblePercent: number;
      directaPaidRealtimeRequired: boolean;
    };
  };
  liveTradingReleased: boolean;
  liveTradingAllowed: boolean;
  capitalReady: boolean;
  note?: string;
};

function freshnessLabel(status: MissionControlData["freshnessStatus"]) {
  if (status === "near-real-time") return "Quasi in tempo reale";
  if (status === "aggiornato") return "Aggiornato";
  if (status === "stale") return "Da aggiornare";
  return "Non disponibile";
}

function actionStyle(action: RankedAsset["action"]) {
  if (action === "ACCUMULA") return { label: "CANDIDATA", tone: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300" };
  if (action === "MANTIENI") return { label: "OSSERVA", tone: "border-sky-400/30 bg-sky-400/10 text-sky-300" };
  if (action === "ATTENDI") return { label: "ATTENDI", tone: "border-amber-400/30 bg-amber-400/10 text-amber-300" };
  return { label: "SCARTA", tone: "border-rose-400/30 bg-rose-400/10 text-rose-300" };
}

function readinessTone(status: ReadinessStatus) {
  if (status === "PASS") return "border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-200";
  if (status === "TESTING") return "border-sky-400/20 bg-sky-400/[0.06] text-sky-100";
  if (status === "BLOCKED") return "border-rose-400/20 bg-rose-400/[0.08] text-rose-100";
  return "border-white/10 bg-white/[0.04] text-slate-300";
}

function readinessLabel(status: ReadinessStatus) {
  if (status === "PASS") return "PASS";
  if (status === "TESTING") return "IN COLLAUDO";
  if (status === "MISSING") return "EVIDENZA MANCANTE";
  return "BLOCCANTE";
}

function executionTone(state: ExecutionReadinessState) {
  if (state === "PASS") return "border-emerald-400/20 bg-emerald-400/[0.08] text-emerald-100";
  if (state === "UNCONFIGURED") return "border-sky-400/20 bg-sky-400/[0.06] text-sky-100";
  if (state === "STALE") return "border-amber-400/20 bg-amber-400/[0.06] text-amber-100";
  return "border-rose-400/20 bg-rose-400/[0.08] text-rose-100";
}

function executionLabel(state: ExecutionReadinessState) {
  if (state === "PASS") return "PAPER QUORUM PASS";
  if (state === "UNCONFIGURED") return "FONTI PAPER DA CONFIGURARE";
  if (state === "STALE") return "EVIDENZA PAPER DA AGGIORNARE";
  return "PAPER QUORUM BLOCCATO";
}

export default function MissionControl({ initialData,initialWorldEvidence }: {
  initialData: MissionControlData;initialWorldEvidence?:WorldTacticalEvidence;
}) {
  const [data, setData] = useState<MissionControlData>(initialData);
  const [readiness, setReadiness] = useState<ReadinessPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [worldEvidence,setWorldEvidence]=useState(initialWorldEvidence??null);

  useEffect(() => {
    let active = true;
    let controller:AbortController|null=null;

    async function load() {
      // An expired request must not leave every future interval aborted.
      const request=new AbortController();
      controller=request;
      const timeout=window.setTimeout(()=>request.abort(),12_000);
      try {
        const missionResponse = await fetch("/api/mission", { cache: "no-store", signal: request.signal });
        if (!missionResponse.ok) throw new Error("Mission API non disponibile");
        const nextMission = (await missionResponse.json()) as MissionControlData;

        let nextReadiness: ReadinessPayload | null = null;
        try {
          const readinessResponse = await fetch("/api/trading/readiness", { cache: "no-store", signal: request.signal });
          if (readinessResponse.ok) nextReadiness = (await readinessResponse.json()) as ReadinessPayload;
        } catch {
          nextReadiness = null;
        }

        let nextWorldEvidence:WorldTacticalEvidence|null=null;
        try{
          const response=await fetch("/api/research/world-radar",{cache:"no-store",signal:request.signal});
          if(response.ok)nextWorldEvidence=await response.json() as WorldTacticalEvidence;
        }catch{ /* The server-rendered evidence keeps its explicit timestamp. */ }
        if (active) {
          setData(nextMission);
          if (nextReadiness) setReadiness(nextReadiness);
          if(nextWorldEvidence)setWorldEvidence(nextWorldEvidence);
          setError(null);
        }
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : "Aggiornamento dati non disponibile");
      }finally{window.clearTimeout(timeout);}
    }

    void load();
    const timer = window.setInterval(() => void load(), 5 * 60 * 1000);
    return () => {
      active = false;
      controller?.abort();
      window.clearInterval(timer);
    };
  }, []);

  const topAssets = useMemo(() => data.rankedAssets.slice(0, 6), [data]);
  const cashAmount = data.capital;
  const report = readiness?.report;
  const blockerPreview = report?.blockers.slice(0, 4) ?? [];
  const criticalSummary = report ? `${report.criticalPassed}/${report.criticalTotal}` : "—";
  const engineeringSummary = report ? `${report.engineeringScore}/100` : "—";
  const liveLocked = readiness ? readiness.liveTradingAllowed === false && readiness.liveTradingReleased === false : true;
  const execution = readiness?.executionReadiness;

  return (
    <main className="fenice-command min-h-screen px-3 pb-36 pt-4 text-white sm:px-6 lg:pb-10 lg:pt-6">
      <div className="mx-auto max-w-[1600px] space-y-6">
        {error ? (
          <div className="rounded-xl border border-amber-300/20 bg-amber-300/10 px-4 py-3 text-xs text-amber-100">
            I dati visibili sono l’ultima versione disponibile. Aggiornamento in tempo reale temporaneamente non riuscito.
          </div>
        ) : null}

        <header className="fenice-command-hero rounded-3xl p-5 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="flex min-w-0 items-center gap-4">
              <Image src="/icon.svg" width={64} height={64} alt="" className="shrink-0" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.28em] text-amber-200">One Global · Class 1</p>
                <h1 className="fenice-wordmark mt-1 text-3xl font-black tracking-[0.12em] sm:text-5xl">FENICE</h1>
                <p className="mt-1 text-xs font-medium tracking-wide text-amber-200/90">Ideato da Orazio Romito</p>
                <p className="mt-1 text-sm text-slate-300">Centro operativo · Preparazione investimento</p>
              </div>
            </div>
            <Link href="/readiness" className="rounded-xl border border-white/15 bg-black/20 px-4 py-3 text-xs font-bold text-slate-200">
              {readiness ? (liveLocked ? "Live bloccato" : "Live non verificato") : "Live non verificato"} · Controlli →
            </Link>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            <div className="fenice-command-metric">
              <p className="text-xs text-slate-400">Qualità dati missione</p>
              <p className="mt-2 text-2xl font-bold tabular-nums">{data.dataQuality}/100</p>
              <p className="mt-1 text-xs text-slate-300">{freshnessLabel(data.freshnessStatus)}</p>
            </div>
            <div className="fenice-command-metric">
              <p className="text-xs text-slate-400">Controlli critici PASS</p>
              <p className="mt-2 text-2xl font-bold tabular-nums">{criticalSummary}</p>
              <p className="mt-1 text-xs text-slate-300">{report ? "Da API readiness" : "Evidenza non disponibile"}</p>
            </div>
            <div className="fenice-command-metric">
              <p className="text-xs text-slate-400">Quorum PAPER</p>
              <p className="mt-2 text-sm font-bold">{execution ? executionLabel(execution.state) : "NON VERIFICATO"}</p>
              <p className="mt-1 text-xs text-slate-300">{execution ? execution.state === "PASS" ? "Stato PASS del quorum, non autorizzazione live" : "Consulta i controlli" : "In attesa di evidenza"}</p>
            </div>
          </div>
          <p className="mt-4 text-xs text-slate-400">Snapshot missione: {new Date(data.generatedAt).toLocaleString("it-IT", {timeZone:"Europe/Rome"})} · ora italiana</p>
        </header>

        <section aria-label="Accessi operativi" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            {href:"/recupero-paper",title:"PAPER privato",detail:"Registro R2 e contabilità economica"},
            {href:"/paper-mondo",title:"PAPER mondiale",detail:"Evidenze e sessioni per mercato"},
            {href:"/performance",title:"Risultati",detail:"Performance e verifiche del capitale"},
            {href:"/radar",title:"Radar globale",detail:"Candidati e ricerca di mercato"},
          ].map(item=>(
            <Link key={item.href} href={item.href} className="fenice-command-link group rounded-2xl p-5">
              <span className="flex items-center justify-between gap-2 text-base font-bold text-amber-100">{item.title}<span aria-hidden="true" className="text-amber-300">↗</span></span>
              <span className="mt-2 block text-sm leading-5 text-slate-400">{item.detail}</span>
            </Link>
          ))}
        </section>

        {worldEvidence?<WorldEquityRadar evidence={worldEvidence}/>:null}

        <section aria-label="Obiettivo economico Fenice" className="rounded-3xl border border-emerald-400/30 bg-emerald-400/[0.06] p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-black uppercase tracking-widest text-emerald-300">Obiettivo prioritario · Crescita del capitale</p>
              <h2 className="mt-2 text-xl font-black text-white sm:text-2xl">
                Da {euro.format(data.capital)} a {euro.format(data.stretchGoal)}
              </h2>
              <p className="mt-1 text-sm text-slate-300">
                Entro {data.horizonYears} anni · rendimento composto richiesto {data.requiredAnnualReturn.toFixed(2)}% annuo,
                senza versamenti aggiuntivi.
              </p>
            </div>
            <Link href="/performance" className="rounded-xl border border-emerald-300/30 px-3 py-2 text-xs font-black text-emerald-200 underline">
              Verifica i risultati netti →
            </Link>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-xl bg-black/20 p-3">
              <p className="text-xs text-slate-400">Profitto netto dimostrato rispetto all&apos;obiettivo</p>
              <p className="mt-1 text-lg font-black text-amber-200">NON VERIFICATO</p>
            </div>
            <div className="rounded-xl bg-black/20 p-3">
              <p className="text-xs text-slate-400">Capitale reale Directa verificato</p>
              <p className="mt-1 text-lg font-black">N/D</p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-400">
            Traguardo di studio altamente ambizioso, non rendimento promesso. I {euro.format(data.capital)} sono capitale
            del modello, non saldo confermato del broker. Servono prezzi verificati, performance dopo commissioni e imposte,
            confronto con un benchmark e controlli sulle perdite: nessuna scorciatoia sblocca gli ordini reali.
          </p>
        </section>

        <section className="rounded-3xl border border-amber-300/20 bg-gradient-to-br from-amber-300/[0.10] to-white/[0.02] p-6 shadow-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-200">Stato attuale</p>
          <h2 className="mt-3 text-3xl font-black text-amber-300 sm:text-5xl">NON INVESTIRE ANCORA</h2>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-300">
            Fenice resta in modalità studio/PAPER. I candidati possono essere analizzati, ma nessun punteggio equivale a un’autorizzazione d’acquisto. Il live rimane bloccato finché tutti i gate critici, la validazione PAPER e gli evidence runtime non risultano certificati.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-black/20 p-4">
              <p className="text-xs uppercase tracking-wider text-slate-500">Conto Directa verificato</p>
              <p className="mt-2 text-2xl font-black">N/D</p>
            </div>
            <div className="rounded-2xl bg-black/20 p-4">
              <p className="text-xs uppercase tracking-wider text-slate-500">Liquidità nel piano di studio</p>
              <p className="mt-2 text-2xl font-black">{euro.format(cashAmount)}</p>
            </div>
          </div>
          <p className="mt-3 text-xs leading-5 text-slate-400">Gli importi del piano sono simulati. Saldo e posizioni reali Directa non sono verificati da questa pagina.</p>
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <article className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Readiness tecnica</p>
            <p className="mt-2 text-lg font-black">{engineeringSummary}</p>
          </article>
          <article className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Gate critici PASS</p>
            <p className="mt-2 text-lg font-black">{criticalSummary}</p>
          </article>
          <article className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Fiducia dati</p>
            <p className="mt-2 text-lg font-black">{data.dataQuality}/100</p>
            <p className="mt-1 text-[10px] text-slate-500">{freshnessLabel(data.freshnessStatus)}</p>
          </article>
          <article className="rounded-2xl border border-rose-400/20 bg-rose-400/[0.06] p-4">
            <p className="text-[10px] font-bold uppercase tracking-wider text-rose-200/70">Live trading</p>
            <p className="mt-2 text-lg font-black text-rose-200">{liveLocked ? "BLOCCATO" : "NON VERIFICATO"}</p>
          </article>
        </section>

        {execution ? (
          <section className={`rounded-2xl border p-5 ${executionTone(execution.state)}`}>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-[10px] font-black uppercase tracking-[0.18em] opacity-70">Execution-grade PAPER</p>
                <h2 className="mt-1 text-lg font-black">{executionLabel(execution.state)}</h2>
                <p className="mt-2 text-xs leading-5 opacity-80">
                  {execution.ownerAction ?? executionReadinessCopy(execution.reasons[0]) ?? "Quorum indipendente verificato."}
                </p>
                <p className="mt-2 text-[11px] opacity-60">Feed realtime Directa a pagamento richiesto: <strong>{execution.metrics.directaPaidRealtimeRequired ? "sì" : "no"}</strong>.</p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-current/15 bg-black/15 px-3 py-2"><p className="text-[9px] uppercase opacity-60">Simboli</p><p className="mt-1 text-base font-black">{execution.metrics.paperEligibleSymbols}/{execution.metrics.requestedSymbols}</p></div>
                <div className="rounded-xl border border-current/15 bg-black/15 px-3 py-2"><p className="text-[9px] uppercase opacity-60">Famiglie</p><p className="mt-1 text-base font-black">{execution.metrics.paperEligibleSourceFamilies}/2</p></div>
                <div className="rounded-xl border border-current/15 bg-black/15 px-3 py-2"><p className="text-[9px] uppercase opacity-60">Zero-cost</p><p className="mt-1 text-base font-black">{execution.metrics.configuredZeroCostSourceFamilies}/2</p></div>
              </div>
            </div>
          </section>
        ) : null}

        <section className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Controlli istituzionali aperti</p>
              <p className="mt-1 text-xs leading-5 text-slate-500">Stato derivato dall’API readiness. Alcuni controlli riguardano la futura fase broker/live: la certificazione PAPER resta provider-neutral e non richiede il feed realtime Directa a pagamento.</p>
            </div>
            <Link href="/readiness" className="rounded-lg border border-white/10 px-3 py-2 text-[11px] font-bold text-slate-300">Dettagli</Link>
          </div>
          <div className="mt-4 space-y-3">
            {blockerPreview.length > 0 ? blockerPreview.map((control) => (
              <div key={control.id} className={`flex items-center justify-between gap-3 rounded-xl border p-4 ${readinessTone(control.status)}`}>
                <p className="text-sm font-bold">{control.label}</p>
                <span className="rounded-full border border-current/20 px-2 py-1 text-[10px] font-black">{readinessLabel(control.status)}</span>
              </div>
            )) : (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-slate-400">
                Verifica dei controlli in corso. Fenice non assume PASS in assenza di evidence.
              </div>
            )}
          </div>
        </section>

        <section>
          <div className="mb-3">
            <h2 className="text-xl font-black">Candidati da monitorare</h2>
            <p className="mt-1 text-xs text-slate-500">Ranking informativo: nessun candidato può diventare un ordine reale finché il gate operativo resta chiuso.</p>
          </div>
          <div className="space-y-3">
            {topAssets.map((asset, index) => {
              const style = actionStyle(asset.action);
              return (
                <article key={`${asset.symbol}-${asset.source}`} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold text-slate-500">#{index + 1} · {asset.assetClass}</p>
                      <h3 className="mt-1 text-xl font-black">{asset.symbol}</h3>
                      <p className="mt-1 text-sm text-slate-400">{asset.name}</p>
                    </div>
                    <span className={`inline-flex rounded-full border px-3 py-1 text-[10px] font-black ${style.tone}`}>{style.label}</span>
                  </div>
                  <p className="mt-4 text-sm leading-6 text-slate-300">{asset.reason}</p>
                  <div className="mt-4 flex flex-wrap gap-2 text-[11px] text-slate-500">
                    <span className="rounded-lg bg-white/5 px-2 py-1">Convinzione {asset.conviction}/100</span>
                    <span className="rounded-lg bg-white/5 px-2 py-1">Rischio {asset.risk}/100</span>
                    <span className="rounded-lg bg-white/5 px-2 py-1">Fonte: {asset.source}</span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        <footer className="pb-4 text-center text-xs leading-5 text-slate-500">
          Dati mission aggiornati {new Date(data.generatedAt).toLocaleString("it-IT")}. Readiness aggiornata {readiness ? new Date(readiness.generatedAt).toLocaleString("it-IT") : "in verifica"}. Nessun ordine reale autorizzato.
        </footer>
      </div>
    </main>
  );
}
