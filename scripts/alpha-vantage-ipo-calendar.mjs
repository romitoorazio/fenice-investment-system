// Strict, research-only Alpha Vantage IPO CSV adapter. No network calls.
export function parseAlphaVantageIpoCalendar(input) {
  const fail = () => { throw new Error("IPO_CALENDAR_INVALID_CSV"); };
  if (typeof input !== "string" || input.length > 4_000_000) fail();
  const text = input.replace(/^\uFEFF/, "");
  const rows = [];
  let row = [], cell = "", state = "start";
  const finishCell = () => { row.push(cell.trim()); cell = ""; state = "start"; };
  const finishRow = () => { finishCell(); if (row.some(Boolean)) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (state === "quoted") {
      if (c === '"') {
        if (text[i+1] === '"') { cell += '"'; i++; }
        else state = "closed";
      } else cell += c;
      continue;
    }
    if (c === ",") { finishCell(); continue; }
    if (c === "\r" || c === "\n") {
      if (c === "\r" && text[i+1] === "\n") i++;
      finishRow(); continue;
    }
    if (state === "closed") fail();
    if (c === '"') { if (state !== "start") fail(); state = "quoted"; continue; }
    state = "unquoted"; cell += c;
  }
  if (state === "quoted") fail();
  if (row.length || cell.length || state !== "start") finishRow();
  if (!rows.length) fail();
  const header = rows.shift();
  if (header.some(h => !h) || new Set(header).size !== header.length) fail();
  const column = aliases => {
    const found = aliases.filter(h => header.includes(h));
    if (found.length !== 1) fail();
    return header.indexOf(found[0]);
  };
  const symbolIndex = column(["symbol"]);
  const nameIndex = column(["name", "company_name"]);
  const dateIndex = column(["ipoDate", "ipo_date"]);
  const optional = aliases => {
    const found = aliases.filter(h => header.includes(h));
    if (found.length > 1) fail();
    return found.length ? header.indexOf(found[0]) : -1;
  };
  const lowIndex = optional(["priceRangeLow", "price_range_low"]);
  const highIndex = optional(["priceRangeHigh", "price_range_high"]);
  const validDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
  const price = s => typeof s === "string" && /^\d+(?:\.\d+)?$/.test(s) && Number.isFinite(Number(s)) && Number(s) > 0 ? s : undefined;
  const discoveries = [], seen = new Set();
  let rejected = 0;
  for (const values of rows) {
    const symbol = values[symbolIndex], name = values[nameIndex], date = values[dateIndex];
    if (values.length !== header.length || !/^[A-Z0-9][A-Z0-9.-]{0,15}$/.test(symbol ?? "") ||
        typeof name !== "string" || name.length < 2 || name.length > 250 ||
        !/\p{L}/u.test(name) || /[\u0000-\u001f\u007f]/.test(name) ||
        /^(?:n\/a|na|null|none|unknown|undefined)$/i.test(name) || !validDate(date ?? "")) {
      rejected++; continue;
    }
    const id = "av-ipo-" + symbol + "-" + date;
    if (seen.has(id)) { rejected++; continue; }
    seen.add(id);
    const low = price(values[lowIndex]), high = price(values[highIndex]);
    const range = low && high && Number(low) <= Number(high) ? low + "-" + high : "non verificata";
    discoveries.push({id, name, category:"IPO", signal:"IPO prevista " + date + "; fascia prezzo " + range + ".",
      score:70, risk:78, date, source:"Alpha Vantage IPO Calendar"});
  }
  return {discoveries: discoveries.slice(0,30), rejected};
}
