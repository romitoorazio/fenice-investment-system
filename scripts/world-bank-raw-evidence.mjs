import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const indicators = new Set(["NY.GDP.MKTP.KD.ZG", "FP.CPI.TOTL.ZG"]);

export async function archiveWorldBankReading({ root, indicator, raw, day }) {
  if (!indicators.has(indicator) || !/^\d{4}-\d{2}-\d{2}$/.test(day)
    || typeof raw !== "string" || Buffer.byteLength(raw) > 250_000) {
    throw new Error("WORLD_BANK_RAW_INPUT_INVALID");
  }
  const payload = JSON.parse(raw);
  if (!Array.isArray(payload?.[1])) return null;
  const row = payload[1].find(item => item?.indicator?.id === indicator
    && item.countryiso3code === "WLD" && /^\d{4}$/.test(item.date)
    && typeof item.value === "number" && Number.isFinite(item.value));
  if (!row) return null;
  const sha256 = createHash("sha256").update(raw).digest("hex");
  const relative = ["data", "raw", day, "world-bank", `${indicator}-${sha256}.json`].join("/");
  const target = path.join(root, relative);
  await mkdir(path.dirname(target), { recursive: true });
  try {
    await writeFile(target, raw, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
    if (await readFile(target, "utf8") !== raw) throw new Error("WORLD_BANK_RAW_HASH_CONFLICT");
  }
  return { value: row.value, date: row.date, rawSource: { path: relative, sha256, indicator } };
}
