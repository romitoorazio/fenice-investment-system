import fundamental from "@/data/fundamental-research.json";
import terminal from "@/data/terminal-intelligence.json";
import type { FundamentalResearchReport } from "@/lib/research";
import type { TerminalReport } from "@/lib/terminal";
import { buildRuntimeDcf } from "@/lib/dcf-runtime";
import {readResearchDisplayBundle} from "@/lib/ui/research-r2-display.mjs";
import {selectDcfDisplayPair,buildSelectedResearchDisplay,researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const [foundationBundle,terminalBundle]=await Promise.all([readResearchDisplayBundle('foundation'),readResearchDisplayBundle('terminal')]);
  const pair=selectDcfDisplayPair(foundationBundle,terminalBundle,fundamental,terminal);
  const {report,source}=buildSelectedResearchDisplay({bundle:foundationBundle,source:pair.source,degradeLive:true,
    build:fresh=>buildRuntimeDcf((fresh?pair.fundamental:fundamental) as FundamentalResearchReport,(fresh?pair.terminal:terminal) as TerminalReport),
    log:()=>console.warn('RESEARCH_DCF_DISPLAY_BUILD_FAILED')});
  return researchDisplayResponse(report,source);
}
