import terminal from "@/data/terminal-intelligence.json";
import alerts from "@/data/terminal-alerts.json";
import type {TerminalAlert,TerminalReport} from "@/lib/terminal";
import {buildRuntimeTerminal} from "@/lib/terminal-runtime";
import {applyFinalCapitalPolicy} from "@/lib/capital-policy";
import {readResearchDisplayBundle} from "./research-r2-display.mjs";
import {selectTerminalDisplayPair,buildSelectedResearchDisplay} from "./research-display-response.mjs";

// A single selection and validation policy for the Terminal report and alert list.
type StoredAlerts={version:number;generatedAt:string;alerts:TerminalAlert[]};
async function loadPair(){
  const bundle=await readResearchDisplayBundle('terminal');
  const pair=selectTerminalDisplayPair(bundle,terminal,alerts);
  return {bundle,pair};
}
type Selection=Awaited<ReturnType<typeof loadPair>>;
export async function loadTerminalResearchDisplay(selection?:Selection){
  const {bundle,pair}=selection??await loadPair();
  const build=(fresh:boolean)=>{
    const stored=(fresh?pair.alerts:alerts) as {version:number;generatedAt:string;alerts:TerminalAlert[]};
    return applyFinalCapitalPolicy(buildRuntimeTerminal(
      (fresh?pair.terminal:terminal) as TerminalReport,stored.alerts.length));
  };
  const selected=buildSelectedResearchDisplay({bundle,source:pair.source,build,
    log:()=>console.warn('RESEARCH_R2_TERMINAL_BUILD_FAILED')});
  const stored=(selected.source==='R2_RESEARCH'?pair.alerts:alerts) as {version:number;generatedAt:string;alerts:TerminalAlert[]};
  return {...selected,stored};
}

// Keep the stored alert path independent of report computation. Empty alerts
// use the same validated pair and fail-closed report fallback as Terminal.
export async function loadTerminalAlertsDisplay():Promise<{stored:StoredAlerts;source:'R2_RESEARCH'|'BUNDLED';report:TerminalReport|null}>{
  const selection=await loadPair();
  const {pair}=selection;
  const stored=pair.alerts as StoredAlerts;
  // Only legacy stored alerts may bypass the report build. A fresh R2 pair
  // must pass the same report checks as /api/terminal before being exposed.
  if(pair.source==='BUNDLED')return {stored,source:pair.source,report:stored.alerts.length?null:buildRuntimeTerminal(terminal as TerminalReport,0)};
  const selected=await loadTerminalResearchDisplay(selection);
  // Preserve the pre-migration monitor/guardrail calculation whenever bundled
  // alerts are empty, even after a failed R2 report build.
  if(selected.source==='BUNDLED'&&!selected.stored.alerts.length)
    return {...selected,report:buildRuntimeTerminal(terminal as TerminalReport,0)};
  return selected;
}
