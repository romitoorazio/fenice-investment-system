import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { probeOfficialImfWeoWorkbook } from "../lib/intelligence/imf-weo-workbook-probe.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const registryPath = path.join(root, "data", "global-source-registry.json");
const outputPath = path.join(root, "data", "global-source-health.json");
const historyDir = path.join(root, "data", "source-history");
const registry = JSON.parse(await readFile(registryPath, "utf8"));
const now = new Date();
const snapshotOnly = process.argv.includes("--snapshot-only");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const FINRA_TOKEN_URL = "https://ews.fip.finra.org/fip/rest/ews/oauth2/access_token?grant_type=client_credentials";

let previousReport = null;
try {
  previousReport = JSON.parse(await readFile(outputPath, "utf8"));
} catch {
  previousReport = null;
}

const secretValues = [...new Set([
  ...registry.sources
    .map(source => source.secret ? process.env[source.secret] : null),
  process.env.FINRA_CLIENT_ID,
  process.env.FINRA_CLIENT_SECRET,
].filter(value => typeof value === "string" && value.length > 0))];
const sensitiveQueryKeys = new Set(["api_key", "apikey", "key", "token", "access_token"]);

function redactString(value) {
  if (typeof value !== "string") return value;
  let redacted = value;
  for (const secret of secretValues) {
    redacted = redacted.replaceAll(secret, "REDACTED");
    redacted = redacted.replaceAll(encodeURIComponent(secret), "REDACTED");
  }
  try {
    const url = new URL(redacted);
    for (const key of sensitiveQueryKeys) {
      if (url.searchParams.has(key)) url.searchParams.set(key, "REDACTED");
    }
    return url.toString();
  } catch {
    return redacted.replace(/([?&](?:api_key|apikey|key|token|access_token)=)[^&\s]+/gi, "$1REDACTED");
  }
}

function sanitizeForStorage(value) {
  if (typeof value === "string") return redactString(value);
  if (Array.isArray(value)) return value.map(sanitizeForStorage);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, sanitizeForStorage(child)]));
  }
  return value;
}

function expandEndpoint(source, endpoint) {
  const secretValue = source.secret ? process.env[source.secret] : undefined;
  if (source.auth === "api-key" && !secretValue) return null;
  return endpoint.replace("{key}", encodeURIComponent(secretValue || ""));
}

function endpointsFor(source) {
  return [source.endpoint, ...(source.fallbackEndpoints || [])]
    .map(endpoint => expandEndpoint(source, endpoint))
    .filter(Boolean);
}

function authorityWeight(source) {
  if (source.critical) return 3;
  if (source.authority === "central-bank" || source.authority === "regulator") return 2.5;
  if (source.authority === "institutional") return 2;
  if (source.authority === "market-data") return 1.5;
  return 1;
}

function payloadLooksValid(source, text, contentType) {
  const trimmed = text.trim();
  if (trimmed.length < 8) return false;
  if (/text\/html/i.test(contentType) && /access denied|forbidden|captcha|temporarily unavailable/i.test(trimmed.slice(0, 1500))) return false;
  if (source.id === "sec") return /cik|tickers|filings|entityType/i.test(trimmed);
  if (source.id === "openfda") return /meta|results/i.test(trimmed);
  if (source.id === "clinical-trials") return /studies|protocolSection/i.test(trimmed);
  if (source.id === "fred") return /seriess|series/i.test(trimmed);
  if (source.id === "alpha-vantage") return /markets|market_type|endpoint|Information/i.test(trimmed);
  if (source.id === "bls") return /status|Results|series|seriesID/i.test(trimmed);
  if (source.id === "us-treasury-fiscal") return /record_date|tot_pub_debt_out_amt|debt_held_public_amt/i.test(trimmed);
  if (source.id === "finra-fixed-income") return /tradeDate|dealerCustomerVolume|interdealer|yearsToMaturity/i.test(trimmed);
  if (source.id === "coinbase-exchange") return /price|bid|ask|trade_id/i.test(trimmed);
  if (source.id === "kraken") return /result|error|XXBT|XBTUSD|c\"/i.test(trimmed);
  return true;
}

function retryAfterMs(response) {
  const value = response.headers.get("retry-after");
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.min(30000, Math.max(0, seconds * 1000));
  const dateMs = Date.parse(value);
  return Number.isFinite(dateMs) ? Math.min(30000, Math.max(0, dateMs - Date.now())) : 0;
}

function isTransientFailure(source, result) {
  if (result.httpStatus == null) return true;
  if ([408, 425, 429].includes(result.httpStatus) || result.httpStatus >= 500) return true;
  return source.id === "sec" && result.httpStatus === 403;
}

function previousSuccessfulSource(sourceId) {
  const previous = previousReport?.sources?.find(item => item.id === sourceId);
  if (!previous || !["healthy", "degraded"].includes(previous.status)) return null;
  return previous;
}

async function request(source, endpoint, attempt) {
  // IMF legacy DataMapper endpoint returns 404. WEO is now published on the
  // official IMF Data Portal. Check only pinned workbook availability,
  // never parse its values as fresh execution quotes or PAPER evidence.
  if (source.id === "imf") return probeOfficialImfWeoWorkbook({endpoint,attempt});
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const headers = {
      accept: source.id === "ema" ? "application/rss+xml,application/xml,text/html,*/*" : "application/json,text/csv,text/plain,*/*",
      "accept-encoding": "gzip, deflate",
      "user-agent": source.id === "sec"
        ? (process.env.SEC_USER_AGENT || "FeniceInvestmentSystem/2.3 (contact: romitoorazio@users.noreply.github.com; source-health probe)")
        : "FeniceInvestmentSystem/2.3 (+https://github.com/romitoorazio/fenice-investment-system)",
    };
    if (source.id === "coingecko" && process.env.COINGECKO_API_KEY) headers["x-cg-demo-api-key"] = process.env.COINGECKO_API_KEY;
    const response = await fetch(endpoint, { headers, signal: controller.signal, redirect: "follow" });
    const text = await response.text();
    const contentType = response.headers.get("content-type") || "";
    const validPayload = payloadLooksValid(source, text, contentType);
    return {
      ok: response.ok && validPayload,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      contentType,
      bytes: text.length,
      detail: response.ok
        ? validPayload ? `Payload valido (${text.length} bytes).` : "Payload vuoto, inatteso o pagina di blocco."
        : `HTTP ${response.status}`,
      retryAfterMs: retryAfterMs(response),
      attempt,
    };
  } catch (error) {
    return {
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - startedAt,
      contentType: "",
      bytes: 0,
      detail: error instanceof Error ? error.message : String(error),
      retryAfterMs: 0,
      attempt,
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function probeFinra(source) {
  const clientId = String(process.env.FINRA_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.FINRA_CLIENT_SECRET || "").trim();
  if (!clientId || !clientSecret) {
    return {
      id: source.id, name: source.name, category: source.category, authority: source.authority,
      critical: Boolean(source.critical), status: "unconfigured", checkedAt: now.toISOString(),
      latencyMs: null, httpStatus: null,
      detail: "FINRA Public OAuth non configurato: servono FINRA_CLIENT_ID e FINRA_CLIENT_SECRET; nessun outage dichiarato.",
      regions: source.regions, endpointUsed: null, attempts: 0, stale: false,
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const basic = Buffer.from(`${clientId}:${clientSecret}`, "utf8").toString("base64");
    const tokenResponse = await fetch(FINRA_TOKEN_URL, {
      method: "POST",
      signal: controller.signal,
      redirect: "follow",
      headers: {
        accept: "application/json",
        authorization: `Basic ${basic}`,
        "content-type": "application/x-www-form-urlencoded",
        "user-agent": "FeniceInvestmentSystem/3.8 finra-public-health",
      },
    });
    if (!tokenResponse.ok) throw new Error(`FINRA token HTTP ${tokenResponse.status}`);
    const tokenPayload = await tokenResponse.json();
    const token = String(tokenPayload?.access_token || "").trim();
    if (!token) throw new Error("FINRA OAuth token mancante");

    const response = await fetch(source.endpoint, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${token}`,
        "user-agent": "FeniceInvestmentSystem/3.8 finra-public-health",
      },
    });
    const text = await response.text();
    const contentType = response.headers.get("content-type") || "";
    if (!response.ok) throw new Error(`FINRA data HTTP ${response.status}`);
    if (!payloadLooksValid(source, text, contentType)) throw new Error("FINRA payload vuoto o inatteso");

    return {
      id: source.id, name: source.name, category: source.category, authority: source.authority,
      critical: Boolean(source.critical), status: "healthy", checkedAt: now.toISOString(),
      lastSuccessfulAt: now.toISOString(), stale: false,
      latencyMs: Date.now() - startedAt, httpStatus: response.status,
      detail: `FINRA Public OAuth valido; payload valido (${text.length} bytes).`,
      regions: source.regions, endpointUsed: redactString(source.endpoint), attempts: 2,
      bytes: text.length, contentType,
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const previous = previousSuccessfulSource(source.id);
    if (previous && /fetch failed|abort|timeout|HTTP 5\d\d/i.test(detail)) {
      const lastSuccessfulAt = previous.lastSuccessfulAt || previous.checkedAt;
      const staleAgeMs = now.getTime() - Date.parse(lastSuccessfulAt);
      const maxStaleMs = 72 * 60 * 60 * 1000;
      if (Number.isFinite(staleAgeMs) && staleAgeMs >= 0 && staleAgeMs <= maxStaleMs) {
        return {
          id: source.id, name: source.name, category: source.category, authority: source.authority,
          critical: Boolean(source.critical), status: "degraded", checkedAt: now.toISOString(),
          lastSuccessfulAt, stale: true, staleAgeMinutes: Math.round(staleAgeMs / 60000),
          latencyMs: Date.now() - startedAt, httpStatus: null,
          detail: `FINRA OAuth temporaneamente non raggiungibile (${detail}); mantenuto l'ultimo stato valido senza considerarlo dato nuovo.`,
          regions: source.regions, endpointUsed: redactString(source.endpoint), attempts: 2,
          bytes: 0, contentType: "",
        };
      }
    }
    return {
      id: source.id, name: source.name, category: source.category, authority: source.authority,
      critical: Boolean(source.critical), status: "failed", checkedAt: now.toISOString(), stale: false,
      latencyMs: Date.now() - startedAt, httpStatus: null,
      detail: `FINRA Public OAuth configurato ma probe fallito: ${detail}`,
      regions: source.regions, endpointUsed: redactString(source.endpoint), attempts: 2,
      bytes: 0, contentType: "",
    };
  } finally {
    clearTimeout(timeout);
  }
}

async function probe(source, snapshotOnly = false) {
  if (source.id === "finra-fixed-income") return probeFinra(source);

  const endpoints = endpointsFor(source);
  if (!endpoints.length) {
    return {
      id: source.id, name: source.name, category: source.category, authority: source.authority,
      critical: Boolean(source.critical), status: "unconfigured", checkedAt: now.toISOString(),
      latencyMs: null, httpStatus: null, detail: `Manca il secret ${source.secret}.`,
      regions: source.regions, endpointUsed: null, attempts: 0, stale: false,
    };
  }

  let best = null;
  let attempts = 0;
  // Foundation's additional snapshot probes must not repeat the standalone
  // retry matrix. At most one request per endpoint and two total for critical
  // sources (one total for optional sources); FINRA uses its existing OAuth pair.
  const snapshotBudget = source.critical ? 2 : 1;
  const attemptsPerEndpoint = snapshotOnly ? 1 : 3;
  endpointLoop: for (const endpoint of endpoints) {
    for (let attempt = 1; attempt <= attemptsPerEndpoint; attempt += 1) {
      if (snapshotOnly && attempts >= snapshotBudget) break endpointLoop;
      attempts += 1;
      const result = await request(source, endpoint, attempt);
      if (!best || (result.ok && !best.ok) || result.bytes > best.bytes) best = { ...result, endpoint };
      if (result.ok) {
        return {
          id: source.id, name: source.name, category: source.category, authority: source.authority,
          critical: Boolean(source.critical), status: attempt === 1 ? "healthy" : "degraded",
          checkedAt: now.toISOString(), lastSuccessfulAt: now.toISOString(), stale: false,
          latencyMs: result.latencyMs, httpStatus: result.httpStatus,
          detail: attempt === 1 ? result.detail : `${result.detail} Recuperata al tentativo ${attempt}.`,
          regions: source.regions, endpointUsed: redactString(endpoint), attempts, bytes: result.bytes, contentType: result.contentType,
        };
      }
      // GDELT queries share one provider. A transport failure or explicit
      // provider refusal ends this probe; retry only at the next scheduled cycle.
      if (source.id === "gdelt" && (result.httpStatus == null || [403, 429, 503].includes(result.httpStatus))) {
        best = { ...result, endpoint };
        break endpointLoop;
      }
      if (snapshotOnly && [403, 429].includes(result.httpStatus)) {
        best = { ...result, endpoint };
        break endpointLoop;
      }
      if (attempt < attemptsPerEndpoint && isTransientFailure(source, result)) {
        const baseDelay = source.id === "sec" ? 2500 : 700;
        const backoff = baseDelay * (2 ** (attempt - 1));
        await sleep(Math.max(backoff, result.retryAfterMs || 0));
      }
    }
  }

  const previous = previousSuccessfulSource(source.id);
  const transient = best ? isTransientFailure(source, best) : false;
  if (previous && transient) {
    const lastSuccessfulAt = previous.lastSuccessfulAt || previous.checkedAt;
    const staleAgeMs = now.getTime() - Date.parse(lastSuccessfulAt);
    const maxStaleMs = (source.critical ? 24 : 72) * 60 * 60 * 1000;
    if (Number.isFinite(staleAgeMs) && staleAgeMs >= 0 && staleAgeMs <= maxStaleMs) {
      return {
        id: source.id, name: source.name, category: source.category, authority: source.authority,
        critical: Boolean(source.critical), status: "degraded", checkedAt: now.toISOString(),
        lastSuccessfulAt, stale: true, staleAgeMinutes: Math.round(staleAgeMs / 60000),
        latencyMs: best?.latencyMs ?? null, httpStatus: best?.httpStatus ?? null,
        detail: `Fonte temporaneamente non raggiungibile (${best?.detail || "errore di rete"}); mantenuto l'ultimo stato valido senza considerarlo dato nuovo.`,
        regions: source.regions, endpointUsed: redactString(best?.endpoint || previous.endpointUsed), attempts,
        bytes: best?.bytes ?? 0, contentType: best?.contentType ?? "",
      };
    }
  }

  return {
    id: source.id, name: source.name, category: source.category, authority: source.authority,
    critical: Boolean(source.critical), status: "failed", checkedAt: now.toISOString(), stale: false,
    latencyMs: best?.latencyMs ?? null, httpStatus: best?.httpStatus ?? null,
    detail: best?.detail || "Nessun endpoint ha restituito un payload valido.",
    regions: source.regions, endpointUsed: redactString(best?.endpoint), attempts,
    bytes: best?.bytes ?? 0, contentType: best?.contentType ?? "",
  };
}

async function probeSources(sources, concurrency = 4, snapshotOnly = false) {
  const list = Array.isArray(sources) ? sources : [];
  if (!list.length) return [];
  const limit = Math.max(1, Math.min(6, Number(concurrency) || 4));
  const results = new Array(list.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= list.length) return;
      results[index] = await probe(list[index], snapshotOnly);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, () => worker()));
  return results;
}

async function pruneHistory(maxFiles = 120) {
  const entries = (await readdir(historyDir, { withFileTypes: true }))
    .filter(entry => entry.isFile() && entry.name.endsWith(".json"))
    .map(entry => entry.name)
    .sort()
    .reverse();
  await Promise.all(entries.slice(maxFiles).map(name => unlink(path.join(historyDir, name))));
}

if (!snapshotOnly) await mkdir(historyDir, { recursive: true });
const configuredConcurrency = Number(process.env.FENICE_SOURCE_PROBE_CONCURRENCY || 4);
const results = await probeSources(registry.sources, configuredConcurrency, snapshotOnly);

const counts = results.reduce((acc, source) => {
  acc[source.status] = (acc[source.status] || 0) + 1;
  return acc;
}, { healthy: 0, degraded: 0, failed: 0, unconfigured: 0 });

const stateScore = { healthy: 1, degraded: 0.65, failed: 0, unconfigured: 0 };
let weightedEarned = 0;
let weightedPossible = 0;
for (const source of results) {
  const registrySource = registry.sources.find(item => item.id === source.id) || source;
  const weight = authorityWeight(registrySource);
  weightedPossible += weight;
  weightedEarned += weight * (stateScore[source.status] ?? 0);
}
const reliabilityScore = weightedPossible ? Math.round((weightedEarned / weightedPossible) * 100) : 0;
const criticalSources = results.filter(source => source.critical);
const criticalReady = criticalSources.filter(source => source.status === "healthy" || source.status === "degraded").length;
const criticalFailures = criticalSources.filter(source => source.status === "failed" || source.status === "unconfigured").map(source => source.id);
const gate = criticalFailures.length === 0 && reliabilityScore >= 80 ? "GREEN" : reliabilityScore >= 65 ? "AMBER" : "RED";

const report = sanitizeForStorage({
  version: registry.version,
  generatedAt: now.toISOString(),
  totalSources: results.length,
  summary: counts,
  reliabilityScore,
  qualityScore: reliabilityScore,
  gate,
  institutionalGate: gate,
  critical: {
    ready: criticalReady,
    total: criticalSources.length,
    failures: criticalFailures,
    gate,
  },
  sources: results,
});

await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
if (!snapshotOnly) {
  const historyName = `${now.toISOString().replace(/[:.]/g, "-")}.json`;
  await writeFile(path.join(historyDir, historyName), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  await pruneHistory();
}

console.log(`Global source health: ${gate} (${reliabilityScore}/100), critical ${criticalReady}/${criticalSources.length}, total ${results.length}.`);
if (criticalFailures.length) console.log(`Critical failures: ${criticalFailures.join(", ")}`);
