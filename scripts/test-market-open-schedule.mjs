import assert from "node:assert/strict";
import { assessOpenReadinessSchedule, checkOpenReadinessAtRuntime, MAX_SCHEDULE_DELAY_MINUTES } from "./verify-market-open-schedule.mjs";

const check = (schedule, now, eventName = "schedule") => assessOpenReadinessSchedule({
  eventName, schedule, now: new Date(now),
});
assert.equal(MAX_SCHEDULE_DELAY_MINUTES, 75);
const beforeSpring=check("45 9 * * 1-5", "2026-03-06T14:46:00.000Z");
assert.equal(beforeSpring.status, "ON_TIME");
assert.equal(beforeSpring.scheduledAt, "2026-03-06T14:45:00.000Z");
const afterSpring=check("45 9 * * 1-5", "2026-03-09T13:46:00.000Z");
assert.equal(afterSpring.status, "ON_TIME");
assert.equal(afterSpring.scheduledAt, "2026-03-09T13:45:00.000Z");
assert.equal(afterSpring.scheduleTimeZone, "America/New_York");
const dstOpen=check("45 9 * * 1-5", "2026-10-09T13:55:00.000Z");
assert.equal(dstOpen.status, "ON_TIME");
assert.equal(dstOpen.scheduledAt, "2026-10-09T13:45:00.000Z");
const winterOpen=check("45 9 * * 1-5", "2026-11-09T14:57:00.000Z");
assert.equal(winterOpen.status, "ON_TIME");
assert.equal(winterOpen.scheduledAt, "2026-11-09T14:45:00.000Z");
assert.equal(winterOpen.scheduleTimeZone, "America/New_York");
assert.equal(check("45 9 * * 1-5", "2026-10-30T13:45:02.000Z").status, "ON_TIME");
assert.equal(check("45 9 * * 1-5", "2026-11-02T14:45:02.000Z").status, "ON_TIME");
assert.equal(check("45 13 * * 1-5", "2026-12-03T16:06:49.000Z").status, "UNKNOWN_SCHEDULE");
assert.equal(check("15 16 * * 1-5", "2026-10-09T16:17:00.000Z").status, "ON_TIME");
assert.equal(check("45 9 * * 1-5", "2026-10-08T20:38:52.000Z").status, "MISSED_SCHEDULE_WINDOW");
assert.equal(check("45 9 * * 1-5", "2026-12-03T16:06:49.000Z").status, "MISSED_SCHEDULE_WINDOW");
assert.equal(check("15 16 * * 1-5", "2026-10-10T16:18:00.000Z").ok, false, "weekend must not appear to be an on-time weekday schedule");
assert.equal(check("15 16 * * 1-5", "2026-10-15T18:38:27.000Z").status,
  "MISSED_SCHEDULE_WINDOW", "observed delayed October 15 schedule must not spend additional provider credits");
assert.equal(check("15 16 * * 1-5", "2026-10-15T16:16:00.000Z").status,
  "ON_TIME", "a timely same-day opening check must still refresh the PAPER quotes");
assert.equal(check("unexpected", "2026-10-09T13:45:00.000Z").status, "UNKNOWN_SCHEDULE");
assert.equal(check("45 9 * * 1-5", "2026-10-09T13:40:00.000Z", "workflow_dispatch").status, "NOT_SCHEDULED");
assert.equal(check("", "not-a-date").status, "INVALID_CHECK_TIME");

const repo = "romitoorazio/fenice-investment-system";
const upstream = {
  name: "Fenice Foundation", event: "schedule", conclusion: "success",
  headBranch: "main", headRepository: repo,
  workflowId: "312466084", descriptorId: "312466084", path: ".github/workflows/autonomy.yml",
};
function recover(now, overrides = {}, event = "workflow_run") {
  return assessOpenReadinessSchedule({
    eventName: event, now: new Date(now), repository: repo,
    upstream: {...upstream,...overrides},
  });
}
const summer = recover("2026-10-19T14:00:00.000Z");
assert.equal(summer.ok,true);
assert.equal(summer.status,"EARLY_SESSION_RECOVERY_NOT_OPENING_PROOF");
assert.equal(summer.samplingKind,"EARLY_SESSION_RECOVERY_ONLY");
assert.match(summer.exchangeLocalClock,/10:00 America\/New_York/);
assert.equal(recover("2026-10-19T15:17:00.000Z").ok,true);
assert.equal(recover("2026-11-16T15:00:00.000Z").ok,true,"US standard time 10:00 ET");
assert.equal(recover("2026-11-16T14:00:00.000Z").ok,false,"winter 09:00 ET too early");
assert.equal(recover("2026-10-19T13:44:59.000Z").ok,false,"before 09:45 ET");
assert.equal(recover("2026-10-19T15:31:00.000Z").ok,false,"11:31 ET not opening-sample recovery");
assert.equal(recover("2026-10-19T20:19:00.000Z").status,"OUTSIDE_EARLY_SESSION_RECOVERY_WINDOW");
assert.equal(recover("2026-10-18T14:00:00.000Z").ok,false,"NY Sunday");
assert.equal(recover("2026-10-19T14:00:00.000Z",{name:"Fenice Production CI"}).ok,false);
assert.equal(recover("2026-10-19T14:00:00.000Z",{event:"workflow_run"}).ok,false);
assert.equal(recover("2026-10-19T14:00:00.000Z",{conclusion:"failure"}).ok,false);
assert.equal(recover("2026-10-19T14:00:00.000Z",{headBranch:"feature/testing"}).ok,false);
assert.equal(recover("2026-10-19T14:00:00.000Z",{headRepository:"other/repo"}).ok,false);
assert.equal(recover("2026-10-19T14:00:00.000Z",{event:"push"}).ok,true,"trusted Foundation push may recover");
assert.equal(recover("2026-10-19T14:00:00.000Z",{event:"pull_request"}).ok,false);
for (const invalid of [{ workflowId: "1" }, { descriptorId: undefined }, { path: "other.yml" }]) {
  assert.equal(recover("2026-10-19T14:00:00.000Z", invalid).ok, false);
}
const worldWake = { name: "Fenice World Market Collection", event: "schedule", conclusion: "success",
  headBranch: "main", headRepository: repo, workflowId: "406966348", descriptorId: "406966348",
  path: ".github/workflows/world-market-collection.yml", runAttempt: "1", createdAt: "2026-12-07T15:51:14Z" };
const world = (now, changes = {}) => assessOpenReadinessSchedule({
  eventName:"workflow_run", now, repository:repo, upstream:{...worldWake,...changes},
});
assert.equal(world("2026-12-07T15:55:00.000Z").samplingKind, "EARLY_SESSION_RECOVERY_ONLY");
for (const invalid of [{ workflowId: "1" }, { descriptorId: undefined }, { path: "other.yml" },
  { headRepository: "other/repo" }, { headBranch: "other" }, { conclusion: "skipped" },
  { runAttempt: "2" }, { event: "push" }, { createdAt: "2026-12-07T14:55:00Z" },
  { createdAt: "2026-12-07T16:00:00Z" }]) {
  assert.equal(world("2026-12-07T15:55:00.000Z", invalid).ok, false);
}
assert.equal(world("2026-12-07T13:55:00.000Z", { createdAt: "2026-12-07T13:50:00Z" }).ok, false);

console.log("Fenice US PAPER scheduled readiness delay regression: PASS.");


// A real Foundation recovery on 19 November reached the gate at 09:44:10 ET.
// The assessment stays refused until the runner actually observes 09:45.
const input = { eventName: "workflow_run", repository: repo, upstream };
const early = "2026-11-19T14:44:10.620Z";
async function runRecovery(first, second, args = input) {
  const times = [new Date(first), new Date(second)];
  const waits = [];
  const report = await checkOpenReadinessAtRuntime(args, {
    clock: () => times.shift(),
    wait: async ms => { waits.push(ms); },
  });
  return { report, waits };
}
const timely = await runRecovery(early, "2026-11-19T14:45:00.000Z");
assert.deepEqual(timely.waits, [49380]);
assert.equal(timely.report.checkedAt, "2026-11-19T14:45:00.000Z");
assert.equal(timely.report.samplingKind, "EARLY_SESSION_RECOVERY_ONLY");
assert.equal(timely.report.ok, true);
assert.equal((await runRecovery(early, early)).report.ok, false);
assert.equal((await runRecovery(early, "2026-11-19T17:00:00.000Z")).report.ok, false);
assert.equal((await runRecovery(early, "2026-11-20T14:45:00.000Z")).report.ok, false);
for (const first of ["2026-11-19T14:42:59.999Z", "2026-11-21T14:44:10.620Z"]) {
  const result = await runRecovery(first, early);
  assert.equal(result.report.ok, false);
  assert.deepEqual(result.waits, []);
}
const untrusted = await runRecovery(early, early, { ...input, upstream: { ...input.upstream, headBranch: "other" } });
assert.equal(untrusted.report.ok, false);
assert.deepEqual(untrusted.waits, []);
const summerWait = await runRecovery("2026-07-20T13:44:30.000Z", "2026-07-20T13:45:00.000Z");
assert.equal(summerWait.report.ok, true);
assert.deepEqual(summerWait.waits, [30000]);
