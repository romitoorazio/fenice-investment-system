import {buildFoundationResearchDisplay} from "@/lib/ui/foundation-research-display";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";
import {buildDiscoveryReport} from "@/lib/discovery-engine";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export async function GET(){
  const {report,source}=await buildFoundationResearchDisplay(buildDiscoveryReport,{degradeLive:true});
  return researchDisplayResponse(report,source);
}
