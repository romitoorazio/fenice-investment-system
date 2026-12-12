import terminal from "@/data/terminal-intelligence.json";
import alerts from "@/data/terminal-alerts.json";
import type {TerminalAlert,TerminalReport} from "@/lib/terminal";
import {buildRuntimeTerminal} from "@/lib/terminal-runtime";
import {applyFinalCapitalPolicy} from "@/lib/capital-policy";
import {readResearchDisplayBundle} from "./research-r2-display.mjs";
import {selectTerminalDisplayPair,buildSelectedResearchDisplay} from "./research-display-response.mjs";

// A single selection and validation policy for the Terminal report and alert list.
export async function loadTerminalResearchDisplay(){
  const bundle=await readResearchDisplayBundle('terminal');
  const pair=selectTerminalDisplayPair(bundle,terminal,alerts);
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
