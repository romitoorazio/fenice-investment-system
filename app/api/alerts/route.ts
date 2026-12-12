import type {TerminalAlert} from "@/lib/terminal";
import {loadTerminalAlertsDisplay} from "@/lib/ui/terminal-research-display";
import {researchDisplayResponse} from "@/lib/ui/research-display-response.mjs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  const {stored,report,source}=await loadTerminalAlertsDisplay();
  if (stored.alerts.length) {
    return researchDisplayResponse(stored,source);
  }
  if(!report) return researchDisplayResponse(stored,source,503);
  const fallback: TerminalAlert[] = [
    {
      id: `runtime-monitor-${report.version}`,
      generatedAt: report.validatedAt ?? new Date().toISOString(),
      severity: "informazione",
      type: "segnale",
      title: "Monitoraggio Fenice attivo",
      detail: `${report.assetCount} strumenti controllati; freschezza ${report.freshnessStatus ?? "non disponibile"}; allocazione validata ${report.allocationCheck?.valid ? "correttamente" : "con anomalie"}.`,
      current: report.assetCount,
    },
    ...((report.guardrails?.violations ?? []).map((violation, index): TerminalAlert => ({
      id: `runtime-risk-${report.version}-${index}`,
      generatedAt: report.validatedAt ?? new Date().toISOString(),
      severity: "critico",
      type: "rischio",
      title: "Violazione guardrail",
      detail: violation,
      current: violation,
    }))),
  ];

  return researchDisplayResponse(
    {version:stored.version,generatedAt:report.validatedAt??stored.generatedAt,alerts:fallback},source);
}
