import { setTimeout as sleep } from "node:timers/promises";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Trusted producer runs may wake the early-session audit. The audit still
// obtains an authoritative market clock and fresh quotes independently.
export const RECOVERY_EARLIEST_ET_MINUTE = 9 * 60 + 45;
const MAX_EARLY_RECOVERY_WAIT_MS = 120_000;
const MAX_WORLD_WAKE_AGE_MS = 45 * 60_000;
export const RECOVERY_LATEST_ET_MINUTE = 11 * 60 + 30;
const NEW_YORK = "America/New_York";
const SCHEDULES = new Map([
  ["45 9 * * 1-5", NEW_YORK],
  ["15 16 * * 1-5", "UTC"], // Mid-session recovery, valid across DST
]);
const easternClock = new Intl.DateTimeFormat("en-US", {
  timeZone: NEW_YORK, year: "numeric", month: "2-digit", day: "2-digit",
  weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const easternParts = instant => Object.fromEntries(easternClock.formatToParts(instant)
  .map(part => [part.type, part.value]));
const asUtc = (parts, hour=parts.hour, minute=parts.minute) =>
  Date.UTC(Number(parts.year), Number(parts.month)-1, Number(parts.day), Number(hour), Number(minute));
export const MAX_SCHEDULE_DELAY_MINUTES = 75;

/**
 * GitHub scheduled jobs can start hours late. Successful closed-market checks
 * must not be mistaken for market-open validation. This checks scheduler
 * timeliness only; it never infers the exchange's actual open/closed state.
 */
export function assessOpenReadinessSchedule({
  eventName,
  schedule,
  now = new Date(),
  maxDelayMinutes = MAX_SCHEDULE_DELAY_MINUTES,
  repository,
  upstream = {},
} = {}) {
  const checkedAt = new Date(now);
  if (!Number.isFinite(checkedAt.getTime())) {
    return { ok: false, status: "INVALID_CHECK_TIME", checkedAt: null, scheduledAt: null, delayMinutes: null };
  }
  const base = { checkedAt: checkedAt.toISOString(), scheduledAt: null, delayMinutes: null };
  if (eventName === "workflow_run") {
    // GitHub's workflow_run fires even if the upstream was not scheduled.
    // Never trust a different repository/branch/producer or an unfinished job.
    const identity = (id, path) => upstream.workflowId === id && upstream.descriptorId === id && upstream.path === path;
    const foundation = upstream.name === "Fenice Foundation" && ["schedule", "push"].includes(upstream.event)
      && identity("312466084", ".github/workflows/autonomy.yml");
    const worldAge = checkedAt.getTime() - Date.parse(upstream.createdAt);
    const world = upstream.name === "Fenice World Market Collection" && upstream.event === "schedule"
      && identity("406966348", ".github/workflows/world-market-collection.yml") && upstream.runAttempt === "1"
      && worldAge >= 0 && worldAge <= MAX_WORLD_WAKE_AGE_MS;
    const provenance = (foundation || world) && upstream.conclusion === "success"
      && upstream.headBranch === "main"
      && repository === "romitoorazio/fenice-investment-system"
      && upstream.headRepository === repository;
    if (!provenance) {
      return { ...base, ok: false, status: "UNTRUSTED_RECOVERY_PROVENANCE",
        samplingKind: "NO_MARKET_OPEN_EVIDENCE" };
    }
    const parts = easternParts(checkedAt);
    const marketMinutes = Number(parts.hour)*60+Number(parts.minute);
    const weekday = !["Sat","Sun"].includes(parts.weekday);
    const inWindow = weekday && marketMinutes >= RECOVERY_EARLIEST_ET_MINUTE
      && marketMinutes <= RECOVERY_LATEST_ET_MINUTE;
    const untilWindowMs = (RECOVERY_EARLIEST_ET_MINUTE - marketMinutes) * 60_000
      - checkedAt.getUTCSeconds() * 1000 - checkedAt.getUTCMilliseconds();
    return { ...base, ok: inWindow,
      ...(weekday && untilWindowMs > 0 && untilWindowMs <= MAX_EARLY_RECOVERY_WAIT_MS
        ? { retryAfterMs: untilWindowMs } : {}),
      status: inWindow ? "EARLY_SESSION_RECOVERY_NOT_OPENING_PROOF" : "OUTSIDE_EARLY_SESSION_RECOVERY_WINDOW",
      samplingKind: inWindow ? "EARLY_SESSION_RECOVERY_ONLY" : "NO_MARKET_OPEN_EVIDENCE",
      exchangeLocalClock: `${parts.weekday} ${parts.hour}:${parts.minute} America/New_York` };
  }
  if (eventName !== "schedule") {
    return { ...base, ok: true, status: "NOT_SCHEDULED" };
  }
  const normalized = String(schedule || "").trim();
  const timeZone = SCHEDULES.get(normalized);
  if (!timeZone) {
    return { ...base, ok: false, status: "UNKNOWN_SCHEDULE" };
  }
  const [minute, hour] = normalized.split(" ").map(Number);
  const current = checkedAt.getTime();
  const localToday = timeZone === NEW_YORK ? asUtc(easternParts(checkedAt), 0, 0)
    : Date.UTC(checkedAt.getUTCFullYear(), checkedAt.getUTCMonth(), checkedAt.getUTCDate());
  let latest = null;
  for (let back = 0; back <= 7; back++) {
    const civil = new Date(localToday - back*86400_000 + (hour*60+minute)*60_000);
    if (civil.getUTCDay() < 1 || civil.getUTCDay() > 5) continue;
    // At 09:45 New York the offset is stable even on DST transition days.
    const target = civil.getTime();
    const candidate = timeZone === NEW_YORK ? target + (target - asUtc(easternParts(civil))) : target;
    if (candidate > current+5000) continue;
    latest = candidate;
    break;
  }
  if (latest === null) {
    return { ...base, ok: false, status: "SCHEDULE_WINDOW_UNAVAILABLE" };
  }
  const delayMinutes = Number(((current - latest) / 60000).toFixed(2));
  return {
    ...base,
    scheduledAt: new Date(latest).toISOString(),
    scheduleTimeZone: timeZone,
    delayMinutes,
    ok: delayMinutes >= -0.1 && delayMinutes <= maxDelayMinutes,
    status: delayMinutes >= -0.1 && delayMinutes <= maxDelayMinutes ? "ON_TIME" : "MISSED_SCHEDULE_WINDOW",
  };
}

export async function checkOpenReadinessAtRuntime(input, { clock = () => new Date(), wait = sleep } = {}) {
  const first = assessOpenReadinessSchedule({ ...input, now: clock() });
  if (!first.retryAfterMs) return first;
  await wait(first.retryAfterMs);
  // Observe the actual runner clock after the wait, including a rollback,
  // delayed wakeup, or day change. Do not synthesize an in-window timestamp.
  const second = assessOpenReadinessSchedule({ ...input, now: clock() });
  const report = { ...second, firstCheckedAt: first.checkedAt, requestedWaitMs: first.retryAfterMs };
  if (second.checkedAt?.slice(0, 10) !== first.checkedAt.slice(0, 10)) {
    return { ...report, ok: false, status: "RECOVERY_CHECK_DATE_CHANGED", samplingKind: "NO_MARKET_OPEN_EVIDENCE" };
  }
  return report;
}

async function main() {
  const result = await checkOpenReadinessAtRuntime({
    eventName: process.env.GITHUB_EVENT_NAME,
    schedule: process.env.FENICE_SCHEDULE_CRON,
    repository: process.env.GITHUB_REPOSITORY,
    upstream: {
      name: process.env.UPSTREAM_NAME,
      event: process.env.UPSTREAM_EVENT,
      conclusion: process.env.UPSTREAM_CONCLUSION,
      headBranch: process.env.UPSTREAM_HEAD_BRANCH,
      headRepository: process.env.UPSTREAM_HEAD_REPOSITORY,
      workflowId: process.env.UPSTREAM_WORKFLOW_ID,
      descriptorId: process.env.UPSTREAM_DESCRIPTOR_ID,
      path: process.env.UPSTREAM_WORKFLOW_PATH,
      runAttempt: process.env.UPSTREAM_RUN_ATTEMPT,
      createdAt: process.env.UPSTREAM_CREATED_AT,
    },
  });
  const report = {
    version: 1,
    ...result,
    eventName: process.env.GITHUB_EVENT_NAME || null,
    schedule: process.env.FENICE_SCHEDULE_CRON || null,
    policy: { maxDelayMinutes: MAX_SCHEDULE_DELAY_MINUTES,
      earliestRecoveryMarketMinute: RECOVERY_EARLIEST_ET_MINUTE,
      latestRecoveryMarketMinute: RECOVERY_LATEST_ET_MINUTE,
      recoveryIsNotScheduledOpeningProof: true,
      liveTradingAllowed: false },
  };
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  await writeFile(path.join(root, "data", "paper-open-schedule-audit.json"), JSON.stringify(report, null, 2) + "\n");
  console.log("Fenice PAPER schedule audit:", result.status,
    "delayMinutes=" + (result.delayMinutes ?? "n/a"),
    "samplingKind=" + (result.samplingKind || "SCHEDULED_OR_MANUAL"),
    "exchangeLocalClock=" + (result.exchangeLocalClock || "n/a"));
  if (!result.ok) {
    console.error("PAPER_OPEN_SAMPLE_NOT_TRUSTED: delayed schedule or out-of-window/untrusted recovery cannot be marked successful.");
    process.exitCode = 4;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 4;
  });
}
