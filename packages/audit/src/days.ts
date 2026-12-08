// The days of the daily copy (design 14.4). A day is an IST calendar day: UTC+05:30, with no
// daylight saving time. A day is the text 'YYYY-MM-DD'.
import type { AuditTable } from './hash.js';

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// The IST calendar day of the time.
export function istDay(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

// 00:00 UTC of the calendar day, in ms.
function utcStart(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

// The day n days after the day (n can be negative).
export function addDays(day: string, n: number): string {
  return new Date(utcStart(day) + n * DAY_MS).toISOString().slice(0, 10);
}

// The IST wall clock of the time: 'YYYY-MM-DDTHH:mm:ss.SSS'.
export function istClock(at: Date): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 23);
}

// The end of the day: 00:00 IST of the next day.
export function endOfIstDay(day: string): Date {
  return new Date(utcStart(day) + DAY_MS - IST_OFFSET_MS);
}

// The Object Lock retain-until time of the copy of the day: the end of the day plus the
// retention days.
export function retainUntil(day: string, retentionDays: number): Date {
  return new Date(endOfIstDay(day).getTime() + retentionDays * DAY_MS);
}

// The prefix of the keys of the copies of a table: audit/<database>/<table>/.
export function copyPrefix(database: string, table: AuditTable): string {
  return `audit/${database}/${table}/`;
}

// The keys of the copy of a day: audit/<database>/<table>/YYYY/MM/DD.ndjson and the manifest
// YYYY/MM/DD.manifest.json.
export function objectKeys(
  database: string,
  table: AuditTable,
  day: string,
): { data: string; manifest: string } {
  const path = `${copyPrefix(database, table)}${day.replaceAll('-', '/')}`;
  return { data: `${path}.ndjson`, manifest: `${path}.manifest.json` };
}
