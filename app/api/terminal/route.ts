import {loadTerminalResearchDisplay} from "@/lib/ui/terminal-research-display";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export async function GET(){
  const {report,source}=await loadTerminalResearchDisplay();
  return researchDisplayResponse(report,source);
}
