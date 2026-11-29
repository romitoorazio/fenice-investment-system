import { createHash } from "node:crypto";
import { AI_MONTHLY_LIMIT_CENTS } from "./fenice-monthly-budget.ts";
import { canGenerateResearch, generateGroundedExplanation, generativeAvailability } from "./fenice-generative-research.ts";
import { answerFeniceResearch, type AnalystContext } from "../ui/fenice-grounded-analyst.ts";
import { isWorldResearchOnlyTerminal, worldTacticalResearchRadar } from "../intelligence/one-global-tactical-watchlist.mjs";

const question = "Sintetizza i temi e i rischi da approfondire tra i candidati del radar mondiale, nelle evidenze fornite.";
const scope = { researchOnly: true, liveTradingAllowed: false, brokerConnectivityAllowed: false } as const;
const dayKey = (date: string, purpose: "claim" | "report") =>
  createHash("sha256").update("fenice-world-ai-research-v1:" + purpose + ":" + date).digest("hex");
const dateInRome = (now: number) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date(now));
type Archive = {
  createResearchObservation: (input: { hash: string; body: string }) => Promise<{ created: boolean; verified: boolean }>;
  readResearchObservation: (hash: string) => Promise<{ body: Buffer } | null>;
};
type Terminal = Parameters<typeof worldTacticalResearchRadar>[0]["terminal"];
const reportState = (state: string) => ({ state, ...scope });

export async function runScheduledWorldResearch(args: {
  archive: Archive;
  now: number;
  env: Record<string, string | undefined>;
  loadTerminal: () => Promise<Terminal>;
  loadContext: () => Promise<AnalystContext>;
  reserveBudget: NonNullable<Parameters<typeof generateGroundedExplanation>[0]["reserveBudget"]>;
  generate?: typeof generateGroundedExplanation;
}) {
  if (args.env.FENICE_AI_SCHEDULED_RESEARCH_ENABLED !== "true"
    || generativeAvailability(args.env) !== "READY") return reportState("WORLD_AI_RESEARCH_NOT_CONFIGURED");
  const date = dateInRome(args.now);
  const weekday = new Date(date + "T12:00:00Z").getUTCDay();
  if (weekday === 0 || weekday === 6) return reportState("WORLD_AI_RESEARCH_OUTSIDE_SCHEDULE");

  const [terminal, context] = await Promise.all([args.loadTerminal(), args.loadContext()]);
  if (!isWorldResearchOnlyTerminal(terminal)) return reportState("WORLD_AI_RESEARCH_EVIDENCE_UNAVAILABLE");
  const nowIso = new Date(args.now).toISOString();
  const radar = worldTacticalResearchRadar({ terminal, nowIso });
  // Reuse the global source-quality and committee checks. The separate
  // manual WORLD answer describes legacy V7 provider/broker availability.
  const grounded = answerFeniceResearch("panoramica", context, args.now);
  if (!canGenerateResearch(grounded, args.now) || radar.staleSnapshot
    || args.now - Date.parse(radar.terminalAsOf ?? "") > 8 * 3600000)
    return reportState("WORLD_AI_RESEARCH_EVIDENCE_UNAVAILABLE");

  const opportunities = radar.balancedGlobalWatchlist.filter(row =>
    /^[A-Z0-9][A-Z0-9._-]{0,23}$/.test(row.symbol)
    && (row.shortAttention === "MOMENTUM_WATCH" || row.mediumAttention === "TREND_WATCH"));
  if (!opportunities.length) return reportState("WORLD_AI_RESEARCH_NO_OPPORTUNITIES");
  const researchEvidence = [0, 2, 4, 6, 8].flatMap(index => {
    const group = opportunities.slice(index, index + 2);
    return group.length ? [{
      label: group.map(row => row.symbol + " (" + (row.venueMic || row.venueRegion) + ")").join(", "),
      value: group.map(row => row.symbol + " " + (row.stage ?? row.shortAttention) + "/" + row.mediumAttention).join("; "),
      source: "data/terminal-intelligence.json",
    }] : [];
  });

  const claim = await args.archive.createResearchObservation({
    hash: dayKey(date, "claim"),
    body: JSON.stringify({ kind: "FENICE_WORLD_AI_RESEARCH_DAILY_CLAIM", date, ...scope }),
  });
  if (!claim.verified) throw Error("WORLD_AI_RESEARCH_CLAIM_NOT_VERIFIED");
  if (!claim.created) return reportState("WORLD_AI_RESEARCH_ALREADY_ATTEMPTED");

  const result = await (args.generate ?? generateGroundedExplanation)({
    question, now: args.now, openaiToken: args.env.OPENAI_API_KEY!,
    grounded: { ...grounded, intent: "WORLD", title: "Radar tecnico mondiale",
      evidence: [...researchEvidence, grounded.evidence[0]] },
    reserveBudget: args.reserveBudget,
  });
  const state = result.state === "GENERATED" ? "WORLD_AI_RESEARCH_RECORDED" : "WORLD_AI_RESEARCH_MODEL_UNAVAILABLE";
  const reservedCents = result.budget?.reservedCents ?? null;
  const stored = await args.archive.createResearchObservation({
    hash: dayKey(date, "report"),
    body: JSON.stringify({
      kind: "FENICE_WORLD_AI_RESEARCH_REPORT", date, generatedAt: nowIso, radarAsOf: radar.terminalAsOf,
      explanation: result.explanation, model: result.model, reservedCents,
      remainingCents: reservedCents === null ? null : AI_MONTHLY_LIMIT_CENTS - reservedCents,
      candidateCount: opportunities.length, ...reportState(state),
    }),
  });
  if (!stored.verified) throw Error("WORLD_AI_RESEARCH_REPORT_NOT_VERIFIED");
  return reportState(state);
}

export async function readScheduledWorldResearch(archive: Archive, now: number) {
  // Only the owner dashboard reads the private memo. Public workflow logs
  // receive the fixed state code alone, including when the budget denies calls.
  const date = dateInRome(now);
  const observation = await archive.readResearchObservation(dayKey(date, "report"));
  if (!observation) return { state: "WORLD_AI_RESEARCH_REPORT_PENDING" };
  const value = JSON.parse(observation.body.toString("utf8"));
  if (value?.kind !== "FENICE_WORLD_AI_RESEARCH_REPORT" || value.date !== date || value.liveTradingAllowed !== false)
    throw Error("WORLD_AI_RESEARCH_REPORT_INVALID");
  return value;
}
