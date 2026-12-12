import {buildFoundationResearchDisplay} from "@/lib/ui/foundation-research-display";
import DiscoveryBoard from "@/components/DiscoveryBoard";
import { buildDiscoveryReport } from "@/lib/discovery-engine";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DiscoveryPage() {
  const {report,source}=await buildFoundationResearchDisplay(buildDiscoveryReport,{degradeLive:true});
  return <><p className="bg-slate-950 px-4 py-2 text-xs text-slate-400">Fonte: {source === "R2_RESEARCH" ? "ricerca verificata" : "snapshot incorporato"} · {report.generatedAt}</p><DiscoveryBoard report={report} /></>;
}
