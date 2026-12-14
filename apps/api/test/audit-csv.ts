// Test support of the audit export (R1-28): a strict RFC 4180 parser of the CSV file, and a raw GET
// with node:http (for the stream tests: the first byte, a slow read and a stopped download). This
// file is test support (no test).
import { request as httpRequest, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import { CONSOLE_ORIGIN, IPA, UA } from './staff-world.js';

export const BOM = '\uFEFF';

// The rows of a CSV text after the BOM (strict RFC 4180: each line ends with CRLF, a quoted cell
// has "" for each ", no text after the closing quote). Throws for a text that breaks a rule.
export function parseCsv(text: string): string[][] {
  if (!text.startsWith(BOM)) throw new Error('no BOM');
  const rows: string[][] = [];
  let row: string[] = [];
  let i = BOM.length;
  const n = text.length;
  while (i < n) {
    let cell = '';
    if (text[i] === '"') {
      i += 1;
      for (;;) {
        if (i >= n) throw new Error('an open quote');
        const ch = text[i];
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i += 2;
            continue;
          }
          i += 1;
          break;
        }
        cell += ch ?? '';
        i += 1;
      }
    } else {
      while (i < n && text[i] !== ',' && text[i] !== '\r' && text[i] !== '\n') {
        if (text[i] === '"') throw new Error('a quote in a cell with no quotes');
        cell += text[i] ?? '';
        i += 1;
      }
    }
    row.push(cell);
    if (text[i] === ',') {
      i += 1;
      continue;
    }
    if (text[i] === '\r' && text[i + 1] === '\n') {
      rows.push(row);
      row = [];
      i += 2;
      continue;
    }
    throw new Error(`a bad character after a cell at ${String(i)}`);
  }
  if (row.length > 0) throw new Error('no CRLF at the end');
  return rows;
}

// The data rows (after the header line) of a CSV text.
export function dataRows(text: string): string[][] {
  return parseCsv(text).slice(1);
}

// The first cells of the data lines.
export function csvIds(text: string): string[] {
  return dataRows(text).map((row) => row[0] ?? '');
}

export interface RawAnswer {
  status: number;
  headers: IncomingHttpHeaders;
  body: Buffer;
}

// Opens a GET with the headers of ApiApp.send (X-Forwarded-For IPA, User-Agent, Origin).
export function openGet(origin: string, path: string, cookie: string): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${origin}${path}`, {
      method: 'GET',
      headers: {
        'X-Forwarded-For': IPA,
        'User-Agent': UA,
        Origin: CONSOLE_ORIGIN,
        Cookie: cookie,
      },
    });
    req.on('response', resolve);
    req.on('error', reject);
    req.end();
  });
}

// A GET read to the end.
export async function rawGet(origin: string, path: string, cookie: string): Promise<RawAnswer> {
  const res = await openGet(origin, path, cookie);
  const chunks: Buffer[] = [];
  for await (const chunk of res) chunks.push(chunk as Buffer);
  return { status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
