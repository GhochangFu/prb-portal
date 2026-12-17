// R1-43: the window of the windowed chain check (decision D9 of the item plan). The check reads
// only the anchor objects of the IST day of the read time and of the W days before it, and the
// daily summaries of the day before the first anchor day (the start day). Day prefixes are the
// layout of the anchor keys, so a listing of 1 day reads only that day: the number of objects
// that the check reads does not grow with the history.
import {
  MAX_ANCHOR_BYTES,
  anchorPrefixOfDay,
  buildAnchorSet,
  type AnchorSet,
  type AnchorStart,
} from './anchors.js';
import { readSummaryObject, summaryPrefix, type SummaryPoint } from './anchor-summary.js';
import { addDays, endOfIstDay, istDay } from './days.js';
import { storage, type AuditStore, type AuditStoreKey } from './store.js';

// The highest window: 366 days (1 year, also a leap year).
export const MAX_WINDOW_DAYS = 366;

export interface AnchorWindow {
  windowDays: number;
  // The anchor days 'YYYY-MM-DD', oldest first: windowDays + 1 days, the last is the read day.
  anchorDays: string[];
  // anchorPrefixOfDay of each anchor day, in the same order.
  anchorPrefixes: string[];
  // The day before the first anchor day: its daily summary gives the start point.
  startDay: string;
  // The days of the copies that the check compares: the start day, then the anchor days.
  copyDays: string[];
}

// The window of a check that reads at `readAt`. RangeError for a windowDays that is not an
// integer from 1 to MAX_WINDOW_DAYS.
export function anchorWindow(readAt: Date, windowDays: number): AnchorWindow {
  if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > MAX_WINDOW_DAYS) {
    throw new RangeError('bad window days');
  }
  const today = istDay(readAt);
  const anchorDays: string[] = [];
  for (let n = windowDays; n >= 0; n -= 1) anchorDays.push(addDays(today, -n));
  const startDay = addDays(today, -windowDays - 1);
  return {
    windowDays,
    anchorDays,
    anchorPrefixes: anchorDays.map(anchorPrefixOfDay),
    startDay,
    copyDays: [startDay, ...anchorDays],
  };
}

// The summaries of the start day (decision D12), each key read in its oldest version. A summary
// that cannot be read (also a key that is not a summary key, a key with only delete markers, or a
// body over MAX_ANCHOR_BYTES) counts in `unreadable`. A summary whose LastModified is before the
// end of its IST day, or that has no LastModified, is not a start point: each of its points is a
// problem of its table at its seq. For each table, 2 points that differ (seq or hash) are a
// problem at the lower seq; the start point is the lowest seq with each hash of it.
async function readStartSummaries(
  store: AuditStore,
  startDay: string,
): Promise<{
  unreadable: number;
  bad: Map<string, bigint[]>;
  starts: Map<string, AnchorStart>;
}> {
  const keys = await storage(() => store.listOldest(summaryPrefix(startDay)));
  const bad = new Map<string, bigint[]>();
  const addBad = (name: string, seq: bigint): void => {
    bad.set(name, [...(bad.get(name) ?? []), seq]);
  };
  const points = new Map<string, SummaryPoint[]>();
  let unreadable = 0;
  const endOfDay = endOfIstDay(startDay).getTime();
  for (const { key, oldest } of keys) {
    if (oldest === undefined || oldest.size > MAX_ANCHOR_BYTES) {
      unreadable += 1;
      continue;
    }
    const bytes = await storage(() => store.getVersion(key, oldest.versionId));
    const summary = readSummaryObject(key, bytes);
    if (summary === null) {
      unreadable += 1;
      continue;
    }
    const inTime = oldest.lastModified !== undefined && oldest.lastModified.getTime() >= endOfDay;
    for (const point of summary.anchors) {
      const name = `${point.database}/${point.table}`; // a database name has no '/'
      if (inTime) points.set(name, [...(points.get(name) ?? []), point]);
      else addBad(name, point.seq);
    }
  }
  const starts = new Map<string, AnchorStart>();
  for (const [name, list] of points) {
    let lowest = list[0]?.seq;
    for (const point of list) if (lowest === undefined || point.seq < lowest) lowest = point.seq;
    if (lowest === undefined) continue;
    const differ = list.some((point) => {
      const first = list[0];
      return first !== undefined && (point.seq !== first.seq || point.hash !== first.hash);
    });
    if (differ) addBad(name, lowest);
    const seq = lowest;
    const hashes = new Set(list.filter((point) => point.seq === seq).map((point) => point.hash));
    starts.set(name, { seq, hashes });
  }
  return { unreadable, bad, starts };
}

// The anchors of a windowed check (decisions D9 to D12): 1 listing of each anchor day prefix of
// the window (in day order), then 1 listing of the summary prefix of the start day and a read of
// each summary. No other day is listed or read, so the number of store calls does not grow with
// the history. `readAt` is the time just before the first listing. The start point of a table:
// (a) its point in the summaries of the start day; (b) else the point anchor with the lowest seq of
// the window; (c) else null (a walk from seq 1). A storage error is thrown.
export async function readWindowAnchors(
  store: AuditStore,
  readAt: Date,
  windowDays: number,
): Promise<AnchorSet> {
  const window = anchorWindow(readAt, windowDays);
  const keys: AuditStoreKey[] = [];
  for (const prefix of window.anchorPrefixes) {
    keys.push(...(await storage(() => store.listOldest(prefix))));
  }
  const summaries = await readStartSummaries(store, window.startDay);
  return buildAnchorSet(store, keys, readAt, { window, ...summaries });
}
