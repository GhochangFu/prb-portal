// The CSV cell rule of each CSV file of the API (R1-28, moved here for R1-55; lead decision L5:
// the formula rule is in this file only). First the formula rule (R1-28 lead decision Q5): a cell
// that starts with = + - @ ＠ ＝ ＋ － , a tab or a carriage return gets a leading '. Then the RFC
// 4180 rule: a cell with , " CR or LF goes into "…" and each " becomes "". Each line ends with
// CRLF. A null value and the empty text give an empty cell.

export const CSV_BOM = '﻿';

const FORMULA_START = new Set([
  '=',
  '+',
  '-',
  '@',
  '＠', // ＠
  '＝', // ＝
  '＋', // ＋
  '－', // －
  '\t',
  '\r',
]);
const NEEDS_QUOTES = /[",\r\n]/;

export function csvCell(value: string | null): string {
  if (value === null || value === '') return '';
  const first = String.fromCodePoint(value.codePointAt(0) ?? 0);
  const safe = FORMULA_START.has(first) ? `'${value}` : value;
  return NEEDS_QUOTES.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function csvLine(cells: readonly (string | null)[]): string {
  return `${cells.map(csvCell).join(',')}\r\n`;
}

// The BOM and the header line.
export function csvFileStart(header: readonly string[]): string {
  return `${CSV_BOM}${csvLine(header)}`;
}
