import healthData from "@/data/global-source-health.json";
import registryData from "@/data/global-source-registry.json";
import {getWorldTacticalEvidence} from "@/lib/ui/one-global-world-radar-evidence";
import { withSourceDiagnostics } from "@/lib/ui/source-status-reconciliation";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const current=await getWorldTacticalEvidence();
  // Both the detailed diagnostic report and the compact Foundation report
  // are valid inputs. Missing diagnostics are exposed as null, not invented.
  const health = healthData;
  const registry = registryData as {
    version: number;
    updatedAt: string;
    sources: Array<Record<string, unknown>>;
  };

  return Response.json(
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
    { headers: { "cache-control": "no-store, max-age=0" } },
  );
}
