// The marks of the applications of a re-check list (R1-92, migration 0044): 1 byte for each row ID
// of `application`. Bits 0 to 3 are the mark (1 + the edits + 1 when PRB cancelled it; 0: no
// submitted application), bit 4 is "not decided", bit 5 is "cancelled". A mark only grows, so the
// sum of the marks changes with each submit, each edit and each cancel. No byte holds a value.

/** The row IDs of 1 chunk. The chunk `c` has the IDs `c * 1000 + 1` to `c * 1000 + 1000`. */
export const MARK_CHUNK = 1000;
/** The highest mark that the 4 bits can hold. */
export const MAX_MARK = 15;

const UNDECIDED = 16;
const CANCELLED = 32;

/** The bytes by the number of the chunk. A chunk with no application is not there. */
export type MarkBytes = Map<number, Buffer>;

export interface MarkTotals {
  /** All submitted applications, also the cancelled ones. */
  total: number;
  cancelled: number;
  undecided: number;
  /** The sum of the marks. */
  sum: number;
  /** The highest row ID (`null`: no application). */
  lastId: number | null;
}

export function chunkOf(id: number): number {
  return Math.floor((id - 1) / MARK_CHUNK);
}

export function setMark(
  bytes: MarkBytes,
  id: number,
  entry: { mark: number; undecided: boolean; cancelled: boolean },
): void {
  const chunk = chunkOf(id);
  let buffer = bytes.get(chunk);
  if (buffer === undefined) {
    buffer = Buffer.alloc(MARK_CHUNK);
    bytes.set(chunk, buffer);
  }
  buffer[(id - 1) % MARK_CHUNK] =
    entry.mark | (entry.undecided ? UNDECIDED : 0) | (entry.cancelled ? CANCELLED : 0);
}

/** The mark of an application (0: the list does not have it). */
export function markOf(bytes: MarkBytes, id: number): number {
  return (bytes.get(chunkOf(id))?.[(id - 1) % MARK_CHUNK] ?? 0) & MAX_MARK;
}

/** The sum of the marks of 1 chunk. */
export function chunkSum(buffer: Buffer | undefined): number {
  let sum = 0;
  for (const byte of buffer ?? []) {
    sum += byte & MAX_MARK;
  }
  return sum;
}

export function totalsOf(bytes: MarkBytes): MarkTotals {
  const totals: MarkTotals = { total: 0, cancelled: 0, undecided: 0, sum: 0, lastId: null };
  for (const [chunk, buffer] of bytes) {
    for (const [index, byte] of buffer.entries()) {
      if (byte === 0) continue;
      totals.total += 1;
      totals.sum += byte & MAX_MARK;
      if ((byte & UNDECIDED) !== 0) totals.undecided += 1;
      if ((byte & CANCELLED) !== 0) totals.cancelled += 1;
      totals.lastId = Math.max(totals.lastId ?? 0, chunk * MARK_CHUNK + index + 1);
    }
  }
  return totals;
}
