// The load of 1 uploaded document from the file store into the page (R1-153 part 2, P8): 1 short
// signed link of the API, then 1 fetch from the store. The link of a document says "attachment",
// and a fetch does not read that header. The bytes say what the file is, never the name or the type
// that comes with it. No link goes to a log.
import { readJpegSize, sniffType } from '@prb/files/pure';
import { loadFileLink, loadStoredFile } from '../../../lib/candidate-api.client';
import type { LoadedFile } from './memory';

/** A picture with more pixels is not shown: its header can ask for all the memory of a phone. */
export const MAX_PICTURE_PIXELS = 40_000_000;

/** The file with the type of its bytes. */
export async function readFile(blob: Blob): Promise<LoadedFile> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const type = sniffType(bytes);
  if (type === 'application/pdf') {
    return { status: 'ready', kind: 'pdf', blob: new Blob([bytes], { type }) };
  }
  if (type !== 'image/jpeg') return { status: 'unreadable' };
  const size = readJpegSize(bytes);
  if (!size.ok || size.widthPx * size.heightPx > MAX_PICTURE_PIXELS) {
    return { status: 'unreadable' };
  }
  return { status: 'ready', kind: 'jpeg', blob: new Blob([bytes], { type }) };
}

export async function fetchFile(
  driveCode: string,
  slot: string,
  maxBytes: number,
): Promise<LoadedFile> {
  const url = await loadFileLink(driveCode, slot);
  if (url === undefined) return { status: 'failed' };
  return fetchLink(url, maxBytes);
}

/** 1 load of a signed link of the store. */
export async function fetchLink(url: string, maxBytes: number): Promise<LoadedFile> {
  const blob = await loadStoredFile(url);
  if (blob === undefined) return { status: 'failed' };
  return blob.size > maxBytes ? { status: 'unreadable' } : readFile(blob);
}
