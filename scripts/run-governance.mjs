import { spawn } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assertFoundationSourceHealth } from "./foundation-protected-handoff.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const snapshotPath = path.join(root, "data", "latest-snapshot.json");
const governancePath = path.join(root, "data", "decision-governance.json");
const globalSourceHealthPath = path.join(root, "data", "global-source-health.json");

function runIntelligence(args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "scripts", "run-intelligence.mjs"), ...args], {
      cwd: root,
      env: process.env,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Intelligence exited with ${code}`))));
  });
}

const clamp = (value, min = 0, max = 100) => Math.min(max, Math.max(min, value));
const finite = (value) => Number.isFinite(Number(value)) ? Number(value) : undefined;

function median(values) {
  const clean = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!clean.length) return undefined;
  const middle = Math.floor(clean.length / 2);
  return clean.length % 2 ? clean[middle] : (clean[middle - 1] + clean[middle]) / 2;
}

export function computeRegime(snapshot, now = new Date()) {
  const markets = Array.isArray(snapshot.markets) ? snapshot.markets : [];
  const macro = Array.isArray(snapshot.macro) ? snapshot.macro : [];
  const providers = Array.isArray(snapshot.providers) ? snapshot.providers : [];
  const pulse = snapshot.pulse || {};
  const intelligence = snapshot.intelligence || {};

  const changes = markets.map((item) => finite(item.changePercent)).filter(Number.isFinite);
  const positive = changes.filter((value) => value > 0).length;
  const breadth = changes.length ? (positive / changes.length) * 100 : 50;
  const medianChange = median(changes) ?? 0;
  const highRiskShare = markets.length
    ? (markets.filter((item) => finite(item.risk) >= 75).length / markets.length) * 100
    : 100;

  const vix = finite(macro.find((item) => item.id === "VIXCLS")?.value);
  const yieldCurve = finite(macro.find((item) => item.id === "T10Y2Y")?.value);
  const confidence = finite(intelligence.intelligenceConfidence ?? pulse.confidence) ?? 0;
  const operationalShare = providers.length
    ? (providers.filter((item) => item.state === "operativo").length / providers.length) * 100
    : 0;

  let stress = 45;
  stress += medianChange < -2 ? 20 : medianChange < -0.5 ? 9 : medianChange > 1.5 ? -10 : 0;
  stress += breadth < 30 ? 18 : breadth < 45 ? 8 : breadth > 65 ? -8 : 0;
  stress += highRiskShare > 65 ? 12 : highRiskShare > 45 ? 6 : 0;
  if (vix !== undefined) stress += vix > 30 ? 22 : vix > 24 ? 12 : vix < 16 ? -10 : 0;
  if (yieldCurve !== undefined && yieldCurve < 0) stress += 9;
  if (confidence < 45) stress += 14;
  else if (confidence < 65) stress += 6;
  if (operationalShare < 45) stress += 8;
  stress = Math.round(clamp(stress));

  let regime = "NEUTRALE";
  if (stress >= 75) regime = "DIFENSIVO";
  else if (stress >= 58) regime = "CAUTO";
  else if (stress <= 32 && breadth >= 55 && confidence >= 70) regime = "FAVOREVOLE";

  const maxSignalConfidence = confidence >= 80 ? 85 : confidence >= 65 ? 72 : confidence >= 50 ? 58 : 40;
  const maxSingleAssetWeight = regime === "DIFENSIVO" ? 5 : regime === "CAUTO" ? 8 : regime === "FAVOREVOLE" ? 15 : 10;
  const minIndependentSources = confidence >= 70 ? 2 : 3;

  return {
    generatedAt: now.toISOString(),
    regime,
    stressScore: stress,
    diagnostics: {
      marketBreadthPercent: Math.round(breadth),
      medianDailyChangePercent: Number(medianChange.toFixed(2)),
      highRiskInstrumentSharePercent: Math.round(highRiskShare),
      vix: vix ?? null,
      yieldCurve10y2y: yieldCurve ?? null,
      intelligenceConfidence: confidence,
      operationalSourceSharePercent: Math.round(operationalShare),
    },
    guardrails: {
      maxSignalConfidence,
      maxSingleAssetWeightPercent: maxSingleAssetWeight,
      minIndependentSources,
      requireHumanConfirmation: true,
      blockAutonomousTrading: true,
      blockSignalWhenDataDivergent: true,
      blockSignalWhenSourceStale: true,
    },
    permittedActions: regime === "DIFENSIVO"
      ? ["monitorare", "ridurre esposizione teorica", "verificare liquidità", "attendere conferme"]
      : regime === "CAUTO"
        ? ["monitorare", "valutare posizioni piccole", "richiedere conferma multi-fonte"]
        : ["monitorare", "valutare", "confrontare scenari", "richiedere conferma umana"],
    prohibitedActions: ["inviare ordini", "collegarsi a broker", "usare leva automaticamente", "considerare investibile un segnale da una sola fonte"],
  };
}

export function applyGovernance(snapshot, now = new Date()) {
  const governance = computeRegime(snapshot, now);

  snapshot.governance = governance;
  snapshot.executionPolicy = {
    ...(snapshot.executionPolicy || {}),
    autonomousAnalysis: true,
    autonomousTrading: false,
    humanConfirmationRequired: true,
    brokerConnectivityAllowed: false,
    leverageAutomationAllowed: false,
  };

  if (governance.regime === "DIFENSIVO") {
    snapshot.pulse = { ...(snapshot.pulse || {}), verdict: "PROTEGGERE CAPITALE" };
  } else if (governance.regime === "CAUTO" && snapshot.pulse?.verdict === "VALUTARE") {
    snapshot.pulse.verdict = "ATTENDERE";
  }

  const warning = `Regime Fenice: ${governance.regime} (stress ${governance.stressScore}/100).`;
  snapshot.warnings = [...new Set([warning, ...(snapshot.warnings || []).filter(item => typeof item !== "string" || !item.startsWith("Regime Fenice: "))])].slice(0, 40);
  return governance;
}

// Only the derived daily history generated by this exact Foundation run may be finalized.
export function assertSameFoundationRun(snapshot, daily, now = new Date()) {
  const sourceTime = Date.parse(snapshot.generatedAt ?? "");
  const researchTime = Date.parse(snapshot.research?.generatedAt ?? "");
  if (!Number.isFinite(sourceTime) || !Number.isFinite(researchTime) || sourceTime > researchTime || researchTime > now.getTime() || now.getTime() - sourceTime > 60 * 60 * 1000 || daily.generatedAt !== snapshot.generatedAt || daily.research?.generatedAt !== snapshot.research?.generatedAt) throw new Error("FOUNDATION_FINAL_GOVERNANCE_RUN_MISMATCH");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== "--finalize-only")) throw new Error("INVALID_GOVERNANCE_MODE");
  const finalizeOnly = args[0] === "--finalize-only";
  if (!finalizeOnly) await runIntelligence();
  let snapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
  let dailyPath;
  let now = new Date();
  if (finalizeOnly) {
    const researchTime = Date.parse(snapshot.research?.generatedAt ?? "");
    if (!Number.isFinite(researchTime)) throw new Error("FOUNDATION_FINAL_GOVERNANCE_RESEARCH_TIME_INVALID");
    dailyPath = path.join(root, "data", "history", new Date(researchTime).toISOString().slice(0, 10) + ".json");
    const daily = JSON.parse(await readFile(dailyPath, "utf8"));
    assertSameFoundationRun(snapshot, daily, now);
    // Every npm foundation caller (including Fenice X) refreshes source
    // health before collection. Enforce freshness here too, before spawning
    // Intelligence, so direct finalization cannot accept an old report.
    const globalSourceHealth = JSON.parse(await readFile(globalSourceHealthPath, "utf8"));
    assertFoundationSourceHealth(snapshot, globalSourceHealth, now.getTime());
    // Validate the final enriched inputs once, without repeating collection.
    await runIntelligence(["--snapshot-only"]);
    snapshot = JSON.parse(await readFile(snapshotPath, "utf8"));
    now = new Date();
    assertSameFoundationRun(snapshot, daily, now);
  }
  const governance = applyGovernance(snapshot, now);

  await writeFile(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  await writeFile(governancePath, `${JSON.stringify(governance, null, 2)}\n`, "utf8");
  if (dailyPath) await writeFile(dailyPath, `${JSON.stringify(snapshot, null, 2)}\n`, "utf8");
  console.log(`Fenice governance completed: ${governance.regime}, stress ${governance.stressScore}/100.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
