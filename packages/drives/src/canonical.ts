import type { Json } from './json.js';

/** UTF-16 code unit order. The keys of 1 object are never equal. */
function compareKeys(a: [string, Json], b: [string, Json]): number {
  return a[0] < b[0] ? -1 : 1;
}

/**
 * The canonical text of a JSON value (RFC 8785, JSON Canonicalization Scheme): object keys sorted
 * in UTF-16 code unit order, no white space, list order kept, numbers and texts as JSON.stringify
 * gives them (non-ASCII characters stay as they are).
 */
export function canonicalText(value: Json): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalText).join(',')}]`;
  }
  const members = Object.entries(value)
    .sort(compareKeys)
    .map(([key, member]) => `${JSON.stringify(key)}:${canonicalText(member)}`);
  return `{${members.join(',')}}`;
}
