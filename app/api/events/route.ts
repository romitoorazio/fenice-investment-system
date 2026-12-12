import {buildFoundationResearchDisplay} from "@/lib/ui/foundation-research-display";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";
import {buildEventIntelligence} from "@/lib/event-intelligence";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export async function GET(){
  const {report,source}=await buildFoundationResearchDisplay(buildEventIntelligence);
  return researchDisplayResponse(report,source);
}
