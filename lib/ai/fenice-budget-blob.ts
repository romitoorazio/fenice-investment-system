import { reserveAiBudget, type BudgetStore } from "./fenice-monthly-budget.ts";
import { createR2AiBudgetStore } from "./fenice-r2-budget.mjs";
const PATH = "fenice/ai/private-budget/monthly.json";
type Read = { statusCode: number; blob: { etag: string; size?: number }; stream: ReadableStream<Uint8Array> };
type BlobClient = {
  get(path: string, options: Record<string, unknown>): Promise<Read | null>;
  head(path: string, options: Record<string, unknown>): Promise<{ etag: string; size: number }>;
  put(path: string, body: string, options: Record<string, unknown>): Promise<{ etag: string }>;
};
function validEtag(value: unknown): value is string {
  return typeof value === "string" && value.length <= 256 && value.trim().length > 0;
}
async function readSmall(result: Read): Promise<string> {
  if (result.statusCode !== 200 || !validEtag(result.blob.etag) || !result.stream || (result.blob.size ?? 0) > 1024) throw Error("BUDGET_READ_INVALID");
  const reader = result.stream.getReader();
  const parts: Buffer[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.byteLength;
      if (size > 1024) { await reader.cancel(); throw Error("BUDGET_READ_TOO_LARGE"); }
      parts.push(Buffer.from(next.value));
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(parts).toString("utf8");
}
export function createAiBudgetStore(client: BlobClient, auth: Record<string, unknown>): BudgetStore {
  return {
    async read() {
      const first = await client.get(PATH, { access: "private", useCache: false, ...auth });
      if (first === null) return null;
      const body = await readSmall(first);
      const meta = await client.head(PATH, auth);
      // GET identifies the HTTP representation. HEAD supplies the version for conditional PUT.
      if (!validEtag(meta.etag) || meta.size !== Buffer.byteLength(body)) throw Error("BUDGET_VERSION_INVALID");
      const second = await client.get(PATH, { access: "private", useCache: false, ...auth });
      if (!second || second.blob.etag !== first.blob.etag || await readSmall(second) !== body) throw Error("BUDGET_CHANGED");
      return { body, etag: meta.etag };
    },
    async write(body, etag) {
      const receipt = await client.put(PATH, body, {
        access: "private", ...auth, contentType: "application/json", addRandomSuffix: false,
        allowOverwrite: etag !== null, ...(etag === null ? {} : { ifMatch: etag }),
        cacheControlMaxAge: 60,
      });
      return validEtag(receipt.etag);
    },
  };
}
// All production callers share R2; no fallback to Blob and no implicit seed.
export async function reserveProductionAiBudget(now: number, reservationCents: 2 | 4 = 2) {
  if (process.env.VERCEL_ENV !== "production" || process.env.FENICE_AI_BUDGET_RATE_CONFIRMED !== "true")
    return { allowed: false, reservedCents: null, warning: false };
  if (reservationCents === 4 && process.env.FENICE_AI_UPGRADED_RATE_CONFIRMED !== "true") return { allowed: false, reservedCents: null, warning: false };
  try {
    return await reserveAiBudget(createR2AiBudgetStore(), now, null, reservationCents);
  } catch { return { allowed: false, reservedCents: null, warning: false }; }
}

// Called only through the existing signed production workflow. Original Blob
// is untouched. Unknown November balance is conservatively reserved in full,
// not presented as actual charges. Never re-seed a lost later-month object.
export async function ensureR2AiBudgetCutover(store: BudgetStore, now: number) {
  const month = new Date(now).toISOString().slice(0,7);
  let current = await store.read();
  if (!current && month === "2026-11") {
    await store.write(JSON.stringify({month,reservedCents:500}),null);
    current = await store.read();
  }
  if (!current?.etag) return "AI_BUDGET_R2_UNAVAILABLE";
  const record = JSON.parse(current.body);
  if (!record || typeof record.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(record.month)
    || record.month>month || !Number.isSafeInteger(record.reservedCents) || record.reservedCents<0 || record.reservedCents>500)
    return "AI_BUDGET_R2_UNAVAILABLE";
  return record.month===month&&record.reservedCents===500 ? "AI_BUDGET_R2_MONTH_RESERVED" : "AI_BUDGET_R2_READY";
}
export async function inspectProductionAiReadiness(now: number, fetcher: typeof fetch = fetch) {
  let budgetState = "AI_BUDGET_R2_UNAVAILABLE";
  try {
    if(process.env.VERCEL_ENV==="production") budgetState=await ensureR2AiBudgetCutover(createR2AiBudgetStore(),now);
  } catch { /* fail closed; never disclose provider errors */ }
  const key=process.env.OPENAI_API_KEY;
  const models=["gpt-6.1-terra","gpt-6.2-sol"] as const;
  const checks=await Promise.all(models.map(async model=>{
    if(process.env.VERCEL_ENV!=="production"||!key)return false;
    try {
      const response=await fetcher("https://api.openai.com/v1/models/"+model,{headers:{Authorization:"Bearer "+key},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(8000)});
      if(!response.ok)return false;
      const text=await response.text();if(text.length>10000)return false;
      return JSON.parse(text)?.id===model;
    } catch {return false;}
  }));
  return {state:"AI_R2_PREFLIGHT_COMPLETED",budgetState,terraMetadataAccessible:checks[0],solMetadataAccessible:checks[1],
    upgradedEnabled:process.env.FENICE_AI_UPGRADED_RESEARCH_ENABLED==="true",
    upgradedRateConfirmed:process.env.FENICE_AI_UPGRADED_RATE_CONFIRMED==="true",
    generationCalls:0,researchOnly:true,liveTradingAllowed:false,brokerConnectivityAllowed:false};
}
