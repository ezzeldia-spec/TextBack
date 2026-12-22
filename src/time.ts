import type { Config } from "./types";
export function isAfterHours(date: Date, c: Config): boolean {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: c.timezone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  const day = p.weekday.toLowerCase();
  if (c.holidays.includes(`${p.year}-${p.month}-${p.day}`)) return true;
  const hours = c.businessHours[day]; if (!hours) return true;
  const now = `${p.hour}:${p.minute}`;
  return now < hours[0] || now >= hours[1];
}
export function monthKey(date: Date, zone: string): string { const p = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit" }).formatToParts(date); const x = Object.fromEntries(p.map(a=>[a.type,a.value])); return `${x.year}-${x.month}`; }
