import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const checker = await readFile(new URL("./check-global-sources.mjs", import.meta.url), "utf8");
const reliability = await readFile(new URL("./run-reliability-layer.mjs", import.meta.url), "utf8");
const registry = JSON.parse(await readFile(new URL("../data/global-source-registry.json", import.meta.url), "utf8"));

if (!checker.includes("function redactString") || !checker.includes("function sanitizeForStorage")) {
  throw new Error("Global source checker must define recursive credential redaction before persisting source-health data.");
}
if (!/endpointUsed:\s*redactString\(endpoint\)/.test(checker)) {
  throw new Error("Successful source probes must persist only a redacted endpointUsed value.");
}
if (!/endpointUsed:\s*redactString\(best\?\.endpoint\)/.test(checker)) {
  throw new Error("Failed source probes must persist only a redacted endpointUsed value.");
}
if (!/: sanitizeForStorage\(\{/.test(checker)||! /snapshotOnly \? compactFoundationHealth\(/.test(checker)) {
  throw new Error("The complete source-health report must be sanitized before it is serialized.");
}
if (!/api_key\|apikey\|key\|token\|access_token/.test(checker)) {
  throw new Error("Credential redaction must cover common query-string secret names.");
}
if (!/SEC_USER_AGENT/.test(checker) || !/@users\.noreply\.github\.com/.test(checker)) {
  throw new Error("SEC requests must carry a descriptive User-Agent with contact information.");
}
if (!/source\.id === "sec" && result\.httpStatus === 403/.test(checker)) {
  throw new Error("SEC HTTP 403 responses must be handled as transient source failures.");
}
if (!/stale:\s*true/.test(checker) || !/lastSuccessfulAt/.test(checker)) {
  throw new Error("Transient source fallback must be explicitly marked stale and preserve lastSuccessfulAt.");
}
if (!checker.includes("FINRA_CLIENT_ID") || !checker.includes("FINRA_CLIENT_SECRET") || !checker.includes("FINRA_TOKEN_URL")) {
  throw new Error("FINRA source health must use explicit Public OAuth client credentials.");
}
if (!/source\.id === "finra-fixed-income"\) return probeFinra\(source\)/.test(checker)) {
  throw new Error("FINRA must bypass the anonymous generic source probe.");
}
if (!/status:\s*"unconfigured"/.test(checker) || !/nessun outage dichiarato/.test(checker)) {
  throw new Error("Missing FINRA OAuth credentials must be classified as unconfigured, not provider failure.");
}
if (!/authorization:\s*`Basic \$\{basic\}`/.test(checker) || !/authorization:\s*`Bearer \$\{token\}`/.test(checker)) {
  throw new Error("FINRA health probe must implement OAuth client_credentials and Bearer data access.");
}

// This writer publishes global-source-health.json, just like Global Sources.
const autonomous = await readFile(new URL("../.github/workflows/fenice-autonomous-analysis.yml", import.meta.url), "utf8");
const probeStep = autonomous.split(/^      - name: /m).find(step => step.includes("run: npm run sources:check"));
assert.ok(probeStep, "Autonomous Analysis must probe sources before publishing their health");
for (const key of ["FINRA_CLIENT_ID", "FINRA_CLIENT_SECRET"]) {
  assert.ok(probeStep.includes(key + ": ${{ secrets." + key + " }}"),
    "The authoritative probe must receive its existing FINRA OAuth binding: " + key);
}
assert.match(autonomous, /analyze:\n    if: vars\.FENICE1_STANDALONE_RESUMED == 'true' && \(github\.ref == 'refs\/heads\/main'\)\s*$/m,
  "Only trusted main may run the credentialed autonomous writer");

const bis = registry.sources?.find((source) => source?.id === "bis");
if (!bis || typeof bis.endpoint !== "string") {
  throw new Error("BIS institutional source must be present in the source registry.");
}
if (!/\/WS_CBPOL\/D\.US\/all\?/.test(bis.endpoint) || !/[?&]lastNObservations=1(?:&|$)/.test(bis.endpoint)) {
  throw new Error("BIS source-health probe must remain bounded to one time series and the latest observation; bulk dataset downloads are forbidden for health checks.");
}
if (/\/WS_CBPOL\?/.test(bis.endpoint)) {
  throw new Error("BIS source-health probe must never regress to the unbounded WS_CBPOL bulk endpoint.");
}

if (!/fetchText\(url, 8000\)/.test(reliability) || !/isGdeltProviderBlock\(error\)/.test(reliability)) {
  throw new Error("GDELT recovery must use a bounded timeout and fail closed on provider throttling.");
}
if (!/shouldAttemptGdeltRecovery\(upstreamHealth, Date\.now\(\)\)/.test(reliability)) {
  throw new Error("GDELT recovery must reuse recently checked upstream status rather than duplicate requests.");
}

// The snapshot-only mode bounds additional requests across endpoints,
// including provider refusals, without changing ordinary scheduled retries.
assert.match(checker,/async function probe\(source, snapshotOnly = false\)/);
assert.match(checker,/probe\(list\[index\], snapshotOnly\)/);
assert.match(checker,/probeSources\(registry\.sources, configuredConcurrency, snapshotOnly\)/);
assert.match(checker,/const snapshotBudget = source\.critical \? 2 : 1;/);
assert.match(checker,/const attemptsPerEndpoint = snapshotOnly \? 1 : 3;/);
assert.match(checker,/if \(snapshotOnly && attempts >= snapshotBudget\) break endpointLoop;[\s\S]*?attempts \+= 1;[\s\S]*?await request\(source, endpoint, attempt\)/);
// Exercise the actual probe in a VM instead of matching nested JavaScript
// braces with a fragile regular expression. Includes SEC 403/429 behavior.
await import("./test-gdelt-rate-limit.mjs");
assert.match(checker,/if \(attempt < attemptsPerEndpoint && isTransientFailure/);
console.log("Source checker security invariants PASS.");
