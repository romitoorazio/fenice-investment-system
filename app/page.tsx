import CommandNavigation from "../components/CommandNavigation";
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
    "Snapshot incorporato nel sito: aggiornamento della ricerca non verificabile."
  ])];

  return (
    <div className="fenice-command-shell">
      <CommandNavigation />
      <MissionControl initialData={mission} initialWorldEvidence={worldEvidence} />
    </div>
  );
}
