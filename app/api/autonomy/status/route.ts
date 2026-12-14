import sourceHealth from "@/data/global-source-health.json";
import { overlaySourceHealth } from "@/lib/source-health-overlay";
import {buildFoundationResearchDisplay,selectFoundationSourceDisplay} from "@/lib/ui/foundation-research-display";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const {report,source}=await buildFoundationResearchDisplay((snapshot,bundle)=>{
    const health=bundle?selectFoundationSourceDisplay(bundle).global:null;
    return {
      ...overlaySourceHealth(snapshot,bundle?(health?.source==="R2_RESEARCH"?health.value:null):sourceHealth),
      runtime:{
        generatedFromRepositorySnapshot:!bundle,
        sourceHealthReconciled:!bundle||health?.source==="R2_RESEARCH",
        autonomousAnalysisEnabled:true,
        autonomousTradingEnabled:false,
      },
    };
  },{degradeLive:true});
  return researchDisplayResponse(report,source);
}
