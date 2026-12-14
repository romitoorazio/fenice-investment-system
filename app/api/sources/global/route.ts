import registryData from "@/data/global-source-registry.json";
import {getWorldTacticalEvidence} from "@/lib/ui/one-global-world-radar-evidence";
import { withSourceDiagnostics } from "@/lib/ui/source-status-reconciliation";
import {selectFoundationSourceDisplay} from "@/lib/ui/foundation-research-display";
import {readResearchDisplayBundle} from "@/lib/ui/research-r2-display.mjs";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const [current,bundle]=await Promise.all([getWorldTacticalEvidence(),readResearchDisplayBundle('foundation')]);
  // Both the detailed diagnostic report and the compact Foundation report
  // are valid inputs. Missing diagnostics are exposed as null, not invented.
  const {value:health,source}=selectFoundationSourceDisplay(bundle).global;
  const registry = registryData as {
    version: number;
    updatedAt: string;
    sources: Array<Record<string, unknown>>;
  };

  return researchDisplayResponse(
    {
      generatedAt: health.generatedAt,
      registryUpdatedAt: registry.updatedAt,
      registeredSources: registry.sources.length,
      summary: health.summary,
      sources: health.sources.map(withSourceDiagnostics),
      dataHealth:current.dataHealth,
      dataHealthSource:current.source,
      policy: {
        institutionalSourcesFirst: true,
        crossSourceValidationRequired: true,
        realtimeExchangeCoverageDependsOnProviderEntitlement: true,
        admissibleHistoricalPaperDoesNotRequirePaidRealtimeFeed: true,
        autonomousTrading: false,
        generalAvailabilityIsNotQuoteQuality: true,
        generalAvailabilityIsNotPaperEvidence: true,
      },
    },
    source,
  );
}
