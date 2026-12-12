import {loadTerminalResearchDisplay} from "@/lib/ui/terminal-research-display";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const {report,source}=await loadTerminalResearchDisplay();
  const decisions = Object.fromEntries(
    ["ACCUMULA", "MANTIENI", "ATTENDI", "SPECULATIVA", "EVITA"].map((decision) => [
      decision,
      report.assets.filter((asset) => asset.decision === decision).length,
    ]),
  );
  const weightedAssets = report.assets
    .filter((asset) => asset.targetWeightPercent > 0)
    .map((asset) => ({
      symbol: asset.symbol,
      decision: asset.decision,
      score: asset.unifiedScore,
      confidence: asset.confidence,
      risk: asset.riskScore,
      signal: asset.technical.signal,
      weightPercent: asset.targetWeightPercent,
      amountEuro: asset.targetAmountEuro,
    }));
  const invalidWeightedAssets = weightedAssets.filter((asset) =>
    ["ATTENDI", "EVITA"].includes(asset.decision) ||
    (asset.decision === "SPECULATIVA" && (asset.score < 40 || asset.confidence < 60 || asset.risk > 90 || asset.signal === "NEGATIVO")),
  );
  const healthy = Boolean(
    report.coveragePercent === 100 &&
    report.allocationCheck?.valid &&
    !report.guardrails?.violations.length &&
    invalidWeightedAssets.length === 0,
  );

  return researchDisplayResponse({
    status: healthy ? "healthy" : "degraded",
    analysisMode: "END_OF_DAY_RESEARCH",
    pricesExecutionEligible: false,
    liveTradingAllowed: false,
    generatedAt: report.generatedAt,
    validatedAt: report.validatedAt,
    coveragePercent: report.coveragePercent,
    dataQuality: report.dataQuality,
    freshnessStatus: report.freshnessStatus,
    freshAssetCount: report.freshAssetCount,
    assetCount: report.assetCount,
    marketRegime: report.marketRegime,
    decisions,
    allocation: report.allocationCheck,
    portfolio: report.portfolio.map((slice) => ({ id: slice.id, percent: slice.targetPercent, amountEuro: slice.targetAmountEuro })),
    guardrails: report.guardrails,
    invalidWeightedAssets,
    weightedAssets,
    alertsCount: report.alertsCount,
  },source,healthy?200:503);
}
