export const WORLD_AI_SLOTS = [
  { id: "0820", minute: 500, model: "gpt-6.1-terra" },
  { id: "1230", minute: 750, model: "gpt-6.1-terra" },
  { id: "1515", minute: 915, model: "gpt-6.1-terra" },
  { id: "1745", minute: 1065, model: "gpt-6.2-sol" },
  { id: "2230", minute: 1350, model: "gpt-6.1-terra" },
] as const;
export function worldAiResearchSlot(now: number) {
  if (!Number.isFinite(now)) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now));
  const minute = 60 * Number(parts.find(x=>x.type==="hour")?.value) + Number(parts.find(x=>x.type==="minute")?.value);
  // Bounded delivery jitter, no catch-up or overlapping windows.
  return WORLD_AI_SLOTS.find(slot=>minute>=slot.minute && minute<slot.minute+50) ?? null;
}
export const dateInRome = (now: number) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date(now));
export function isWorldAiResearchWeekday(now: number) {
  if (!Number.isFinite(now)) return false;
  const weekday = new Date(dateInRome(now) + "T12:00:00Z").getUTCDay();
  return weekday >= 1 && weekday <= 5;
}

export function isLegacyWorldAiResearchWindow(now: number) {
  const utc = new Date(now);
  const minute = utc.getUTCHours() * 60 + utc.getUTCMinutes();
  return minute >= 440 && minute < 490;
}
