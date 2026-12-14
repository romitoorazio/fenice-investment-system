import legacyHealth from "@/data/source-health.json";
import globalHealth from "@/data/global-source-health.json";
import { reconcileSourceStatus } from "@/lib/ui/source-status-reconciliation";
import {buildFoundationResearchDisplay,selectFoundationSourceDisplay} from "@/lib/ui/foundation-research-display";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const {report,source}=await buildFoundationResearchDisplay((snapshot,bundle)=>{
    const selected=bundle?selectFoundationSourceDisplay(bundle):null;
    const merged=reconcileSourceStatus(
      selected?(selected.legacy.source==="R2_RESEARCH"?selected.legacy.value:null):legacyHealth,
      selected?(selected.global.source==="R2_RESEARCH"?selected.global.value:null):globalHealth,
      Date.now());
    const providers=Array.isArray(snapshot.providers)?snapshot.providers:[];
    return {
      generatedAt:merged.latestReportAt,
      reconciledAt:merged.reconciledAt,
      job:"source-status-reconciliation",
      summary:{
        configuredProviders:providers.length,
        ...merged.summary,
      },
      providers,
      sourceHealth:merged.sources,
      policy:{
        multipleSourcesPreferred:true,
        sourceTimestampRequired:true,
        autonomousTrading:false,
        ...merged.policy,
      },
    };
  });
  return researchDisplayResponse(report,source);
}
