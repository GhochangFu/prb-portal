// The plain text search of a page (R1-97).

// NFC: a Bengali letter with a nukta has 2 spellings.
function plain(text: string): string {
  return text.normalize('NFC').toLowerCase().trim();
}

/** The text has the query. The query is plain text, not a pattern; an empty query is in each text. */
export function hasText(text: string, query: string): boolean {
  return plain(text).includes(plain(query));
}
