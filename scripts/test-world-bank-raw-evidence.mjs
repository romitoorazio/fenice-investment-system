import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { archiveWorldBankReading } from "./world-bank-raw-evidence.mjs";

const root = await mkdtemp(path.join(tmpdir(), "fenice-world-bank-"));
const day = "2026-12-02";
const gdp = "NY.GDP.MKTP.KD.ZG";
const cpi = "FP.CPI.TOTL.ZG";
const raw = (id, value) => JSON.stringify([{}, [
  { indicator: { id }, countryiso3code: "WLD", date: "2026", value: null },
  { indicator: { id }, countryiso3code: "WLD", date: "2025", value },
]], null, 2) + "\n";
try {
  assert.equal(await archiveWorldBankReading({ root, raw: raw(gdp, 2), day, indicator: cpi }), null);
  const a = await archiveWorldBankReading({ root, raw: raw(gdp, 2), day, indicator: gdp });
  const b = await archiveWorldBankReading({ root, raw: raw(cpi, 3), day, indicator: cpi });
  assert.equal(b.value, 3);
  assert.equal(b.date, "2025");
  assert.notEqual(a.rawSource.path, b.rawSource.path);
  assert.equal(b.rawSource.sha256, createHash("sha256").update(raw(cpi, 3)).digest("hex"));
  assert.equal(await readFile(path.join(root, b.rawSource.path), "utf8"), raw(cpi, 3));
  assert.deepEqual(await archiveWorldBankReading({ root, raw: raw(cpi, 3), day, indicator: cpi }), b);
  const corrected = await archiveWorldBankReading({ root, raw: raw(cpi, 4), day, indicator: cpi });
  assert.notEqual(b.rawSource.path, corrected.rawSource.path);
  assert.equal(await readFile(path.join(root, b.rawSource.path), "utf8"), raw(cpi, 3));
  await writeFile(path.join(root, b.rawSource.path), "{}");
  await assert.rejects(archiveWorldBankReading({ root, raw: raw(cpi, 3), day, indicator: cpi }), /RAW_HASH_CONFLICT/);
  await assert.rejects(archiveWorldBankReading({ root, raw: raw(cpi, 3), day: "../", indicator: cpi }), /RAW_INPUT_INVALID/);
  console.log("World Bank exact raw provenance and immutable same-day revisions: PASS");
} finally {
  await rm(root, { recursive: true, force: true });
}
