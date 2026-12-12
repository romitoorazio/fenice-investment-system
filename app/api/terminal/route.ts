import {readResearchDisplayBundle,selectResearchDisplayFile} from "@/lib/ui/research-r2-display.mjs";
import terminal from "@/data/terminal-intelligence.json";
import alerts from "@/data/terminal-alerts.json";
import type { TerminalAlert, TerminalReport } from "@/lib/terminal";
import { buildRuntimeTerminal } from "@/lib/terminal-runtime";
import { applyFinalCapitalPolicy } from "@/lib/capital-policy";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const bundle=await readResearchDisplayBundle('terminal');
  const selected=selectResearchDisplayFile(bundle,'terminal-intelligence.json',terminal,value=>
    Array.isArray(value.assets)&&Array.isArray(value.portfolio)&&Number.isFinite(value.dataQuality)&&
    value.assets.every(a=>Boolean(a.technical)&&Boolean(a.valuation)));
  const selectedAlerts=selectResearchDisplayFile(bundle,'terminal-alerts.json',alerts,value=>Array.isArray(value.alerts));
  let source=selected.source==='R2_RESEARCH'&&selectedAlerts.source==='R2_RESEARCH'?'R2_RESEARCH':'BUNDLED';
  const build=(fresh:boolean)=>applyFinalCapitalPolicy(buildRuntimeTerminal(
    (fresh?selected.value:terminal) as TerminalReport,
    ((fresh?selectedAlerts.value:alerts) as {alerts:TerminalAlert[]}).alerts.length));
  let report;
  try {report=build(source==='R2_RESEARCH');}
  catch {console.warn('RESEARCH_R2_TERMINAL_BUILD_FAILED');source='BUNDLED';report=build(false);}
  if(source==='BUNDLED'&&bundle.reason!=='DISABLED')
    report.warnings=[...new Set([...(report.warnings??[]),"Snapshot incorporato: aggiornamento della ricerca non disponibile o non utilizzabile."])];
  return Response.json(report, {
    headers: {
      "x-fenice-research-source":source,
      "cache-control": "no-store, max-age=0",
    },
  });
}
