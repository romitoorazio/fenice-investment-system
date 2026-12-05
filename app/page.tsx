import Link from "next/link";
import MissionControl from "../components/MissionControl";
import snapshot from "@/data/latest-snapshot.json";
import {readLatestPublicMissionSnapshot} from "@/lib/ui/public-mission-snapshot-runtime.mjs";
import type { AutonomySnapshot } from "@/lib/autonomy";
import { buildMissionControl } from "@/lib/mission";
import {getWorldTacticalEvidence} from "@/lib/ui/one-global-world-radar-evidence";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function Home() {
  const [latest,worldEvidence]=await Promise.all([
    readLatestPublicMissionSnapshot({fallback:snapshot}),
    getWorldTacticalEvidence(),
  ]);
  let mission;
  let bundled=latest.source==='BUNDLED';
  try{
    mission=buildMissionControl(latest.snapshot as AutonomySnapshot);
  }catch{
    mission=buildMissionControl(snapshot as AutonomySnapshot);
    bundled=true;
  }
  if(bundled)mission.warnings=[...new Set([...mission.warnings,
    "Snapshot incorporato nel sito: aggiornamento GitHub non verificabile."
  ])];

  return (
    <>
      <MissionControl initialData={mission} initialWorldEvidence={worldEvidence} />
      <nav
        className="fenice-command-nav fixed inset-x-3 z-50 mx-auto flex max-w-7xl items-center gap-1 overflow-x-auto rounded-2xl p-2 shadow-2xl backdrop-blur"
        style={{ bottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
        aria-label="Navigazione principale Fenice"
      >
        <Link href="/" aria-current="page" className="shrink-0 rounded-xl bg-amber-300 px-4 py-3 text-xs font-black text-slate-950">Oggi</Link>
        <Link href="/recupero-paper" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-amber-200 transition hover:bg-white/5">PAPER privato</Link>
        <Link href="/paper-mondo" className="shrink-0 rounded-xl px-3 py-3 text-xs font-bold text-slate-300 transition hover:bg-white/5">PAPER mondo</Link>
        <Link href="/decisioni" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-lime-300 transition hover:bg-white/5">Compra / Vendi</Link>
        <Link href="/analista" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-violet-200 transition hover:bg-white/5">IA Fenice</Link>
        <Link href="/proposte" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-emerald-300 transition hover:bg-white/5">Sì / No</Link>
        <Link href="/radar" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-cyan-300 transition hover:bg-white/5">Radar</Link>
        <Link href="/mercati" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-amber-200 transition hover:bg-white/5">Mercati</Link>
        <Link href="/europe" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-sky-300 transition hover:bg-white/5">Europa</Link>
        <Link href="/global" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-teal-300 transition hover:bg-white/5">Mondo</Link>
        <Link href="/dossier" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-emerald-300 transition hover:bg-white/5">Dossier</Link>
        <Link href="/memos" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-indigo-300 transition hover:bg-white/5">Memo IC</Link>
        <Link href="/portfolio" className="shrink-0 rounded-xl px-3 py-3 text-xs font-bold text-slate-300 transition hover:bg-white/5">Portafoglio</Link>
        <Link href="/brokers" className="shrink-0 rounded-xl px-3 py-3 text-xs font-bold text-cyan-200 transition hover:bg-white/5">Broker</Link>
        <Link href="/performance" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-amber-200 transition hover:bg-white/5">Risultati</Link>
        <Link href="/discovery" className="shrink-0 rounded-xl px-3 py-3 text-xs font-bold text-violet-300 transition hover:bg-white/5">Scoperte</Link>
        <Link href="/data-hub" className="shrink-0 rounded-xl px-3 py-3 text-xs font-bold text-cyan-300 transition hover:bg-white/5">Dati</Link>
        <Link href="/readiness" className="shrink-0 rounded-xl px-3 py-3 text-xs font-black text-rose-300 transition hover:bg-white/5">Sicurezza</Link>
      </nav>
    </>
  );
}
