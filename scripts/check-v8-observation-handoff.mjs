import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {isDeepStrictEqual} from "node:util";
import {replayV8Days} from "./run-v8-technical-evidence.mjs";
import {replayExecutionLabLedger} from "./run-paper-execution-lab.mjs";

const preserves = (before, after) => before.every((row, i) => isDeepStrictEqual(row, after[i]));
const noTrading = report => report?.liveTradingAllowed === false && report.brokerConnectivityAllowed === false;

export function checkV8ObservationHandoff({before, after, approval, now}) {
  const original = replayV8Days(before.days, approval);
  const updated = replayV8Days(after.days, approval);
  if (!original.valid || !updated.valid || updated.validDays !== original.validDays + 1
      || !preserves(before.days.records, after.days.records)) {
    throw Error("V8_HANDOFF_DAY_HISTORY_CHANGED");
  }
  const last = after.days.records.at(-1);
  const age = Date.parse(now) - Date.parse(last.observedAt);
  if (!Number.isFinite(age) || age < 0 || age > 120_000
      || last.date !== now.slice(0, 10)
      || Date.parse(last.observedAt) >= Date.parse(approval.expiresAt)) {
    throw Error("V8_HANDOFF_OBSERVATION_NOT_CURRENT");
  }
  for (const name of ["lab", "samples"]) {
    const oldLedger = before[name], ledger = after[name];
    if (!replayExecutionLabLedger(oldLedger).valid || !replayExecutionLabLedger(ledger).valid
        || !preserves(oldLedger.events, ledger.events)
        || ledger.events.length > oldLedger.events.length + 1
        || ledger.events.length > approval.maxTechnicalSamples
        || ledger.events.slice(oldLedger.events.length).some(event => event.occurredAt?.slice(0, 10) !== last.date)) {
      throw Error("V8_HANDOFF_SAMPLE_HISTORY_CHANGED");
    }
  }
  const status = after.status, report = after.labReport;
  if (!noTrading(status) || !noTrading(report)
      || status.campaignId !== approval.campaignId || status.mode !== "V8_TECHNICAL_ONLY"
      || status.generatedAt !== last.observedAt || status.newValidDay !== true
      || status.validDays !== updated.validDays || status.validTechnicalSamples !== after.samples.events.length
      || status.countsTowardB2 !== false || status.countsTowardV6 !== false
      || status.automaticallyLiveReady !== false || status.investmentSignalQualityCertified !== false
      || report.certificationCredit !== 0 || report.countsTowardB2 !== false || report.countsTowardV6 !== false
      || report.totalSimulatedExecutions !== after.lab.events.length) {
    throw Error("V8_HANDOFF_REPORT_INCONSISTENT");
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const paths = {
    days: "data/paper-v8-technical-days.json", samples: "data/paper-v8-technical-samples.json",
    lab: "data/paper-execution-lab-ledger.json", labReport: "data/paper-execution-lab-report.json",
    status: "data/paper-v8-technical-status.json",
  };
  const from = (keys, read) => Object.fromEntries(keys.map(key => [key, JSON.parse(read(paths[key]))]));
  const baseline = file => execFileSync("git", ["show", "HEAD:" + file], {encoding: "utf8"});
  const before = from(["days", "samples", "lab"], baseline);
  const after = from(Object.keys(paths), file => readFileSync(file, "utf8"));
  const approval = JSON.parse(baseline("data/paper-v8-technical-approval.json"));
  checkV8ObservationHandoff({before, after, approval, now: new Date().toISOString()});
  console.log("V8_HANDOFF_READY_FOR_INDEPENDENT_REVIEW");
}
