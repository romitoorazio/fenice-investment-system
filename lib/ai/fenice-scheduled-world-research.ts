import { createHash } from "node:crypto";
import { AI_MONTHLY_LIMIT_CENTS } from "./fenice-monthly-budget.ts";
import { canGenerateResearch, generateGroundedExplanation, generativeAvailability } from "./fenice-generative-research.ts";
import { answerFeniceResearch, type AnalystContext } from "../ui/fenice-grounded-analyst.ts";
import { isWorldResearchOnlyTerminal, worldTacticalResearchRadar } from "../intelligence/one-global-tactical-watchlist.mjs";

const question = "Sintetizza i temi, i catalizzatori documentati e i rischi dei candidati mondiali. Distingui opportunità emergenti da rialzi già avvenuti.";
const scope = { researchOnly: true, liveTradingAllowed: false, brokerConnectivityAllowed: false } as const;
export const WORLD_AI_SLOTS = [
  { id: "0820", minute: 500, model: "gpt-6.1-terra" },
  { id: "1230", minute: 750, model: "gpt-6.1-terra" },
  { id: "1515", minute: 915, model: "gpt-6.1-terra" },
  { id: "1745", minute: 1065, model: "gpt-6.2-sol" },
  { id: "2230", minute: 1350, model: "gpt-6.1-terra" },
] as const;
export function worldAiResearchSlot(now: number) {
  if (!Number.isFinite(now)) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now));
  const minute = 60 * Number(parts.find(x=>x.type==="hour")?.value) + Number(parts.find(x=>x.type==="minute")?.value);
  // Bounded delivery jitter, no catch-up or overlapping windows.
  return WORLD_AI_SLOTS.find(slot=>minute>=slot.minute && minute<slot.minute+50) ?? null;
}
const dayKey = (date: string, purpose: "claim" | "report", slot?: string) =>
  createHash("sha256").update(slot ? "fenice-world-ai-research-v2:" + purpose + ":" + date + ":" + slot : "fenice-world-ai-research-v1:" + purpose + ":" + date).digest("hex");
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
  const upgraded = args.env.FENICE_AI_UPGRADED_RESEARCH_ENABLED === "true";
  if (upgraded && args.env.FENICE_AI_UPGRADED_RATE_CONFIRMED !== "true") return reportState("WORLD_AI_RESEARCH_NOT_CONFIGURED");
  const slot = upgraded ? worldAiResearchSlot(args.now) : null;
  if (upgraded && !slot) return reportState("WORLD_AI_RESEARCH_OUTSIDE_SCHEDULE");
  if (!upgraded) {
    const utc = new Date(args.now);
    const minute = utc.getUTCHours()*60 + utc.getUTCMinutes();
    if (minute<440 || minute>=490) return reportState("WORLD_AI_RESEARCH_OUTSIDE_SCHEDULE");
  }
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
  const researchEvidence = [0, 3, 6, 9].flatMap(index => {
    const group = opportunities.slice(index, index + 3);
    return group.length ? [{
      label: "Punteggi tecnici breve/medio, gruppo " + (index / 3 + 1),
      value: group.map(row => (row.venueMic ?? row.venueRegion.slice(0, 4)) + ":" + row.symbol
        + " " + row.shortTechnicalScore + "/" + row.mediumTechnicalScore).join(", "),
      source: "data/terminal-intelligence.json",
    }] : [];
  });

  const claim = await args.archive.createResearchObservation({
    hash: dayKey(date, "claim", slot?.id),
    body: JSON.stringify({ kind: slot ? "FENICE_WORLD_AI_RESEARCH_SLOT_CLAIM" : "FENICE_WORLD_AI_RESEARCH_DAILY_CLAIM", date, ...(slot ? {slot:slot.id, model:slot.model} : {}), ...scope }),
  });
  if (!claim.verified) throw Error("WORLD_AI_RESEARCH_CLAIM_NOT_VERIFIED");
  if (!claim.created) return reportState("WORLD_AI_RESEARCH_ALREADY_ATTEMPTED");

  const result = await (args.generate ?? generateGroundedExplanation)({
    question, now: args.now, openaiToken: args.env.OPENAI_API_KEY!,
    grounded: { ...grounded, intent: "WORLD", title: "Radar tecnico mondiale",
      evidence: [...researchEvidence, grounded.evidence[0]] },
    reserveBudget: args.reserveBudget,
    ...(slot ? {researchModel:slot.model} : {}),
  });
  const state = result.state === "GENERATED" ? "WORLD_AI_RESEARCH_RECORDED" : "WORLD_AI_RESEARCH_MODEL_UNAVAILABLE";
  const reservedCents = result.budget?.reservedCents ?? null;
  const stored = await args.archive.createResearchObservation({
    hash: dayKey(date, "report", slot?.id),
    body: JSON.stringify({
      kind: "FENICE_WORLD_AI_RESEARCH_REPORT", date, ...(slot ? {slot:slot.id} : {}), generatedAt: nowIso, radarAsOf: radar.terminalAsOf,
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
  const today = dateInRome(now);
  async function readOne(date: string, slot?: string) {
    const observation = await archive.readResearchObservation(dayKey(date, "report", slot));
    if (!observation) return null;
    const value = JSON.parse(observation.body.toString("utf8"));
    if (value?.kind !== "FENICE_WORLD_AI_RESEARCH_REPORT" || value.date !== date || (slot !== undefined && value.slot !== slot)
      || value.researchOnly !== true || value.liveTradingAllowed !== false || value.brokerConnectivityAllowed !== false)
      throw Error("WORLD_AI_RESEARCH_REPORT_INVALID");
    return value;
  }
  async function read(date: string) {
    const results = await Promise.allSettled([...WORLD_AI_SLOTS].reverse().map(slot=>readOne(date,slot.id)));
    for (const result of results) {
      if (result.status === "rejected") throw result.reason;
      if (result.value) return result.value;
    }
    return readOne(date);
  }
  const current = await read(today);
  if (current) return { ...current, fromPreviousDay: false };
  const todayUtc = Date.parse(today + "T00:00:00Z");
  const recentDates = Array.from({ length: 6 }, (_, index) => new Date(todayUtc - (index + 1) * 86400000))
    .filter(date => ![0, 6].includes(date.getUTCDay())).map(date => date.toISOString().slice(0, 10));
  const recent = await Promise.allSettled(recentDates.map(read));
  for (const result of recent) {
    if (result.status === "rejected") throw result.reason;
    if (result.value) return { ...result.value, fromPreviousDay: true };
  }
  return { state: "WORLD_AI_RESEARCH_REPORT_PENDING" };
}
