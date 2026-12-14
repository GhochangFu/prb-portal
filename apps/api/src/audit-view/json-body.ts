// The JSON body of the audit view (R1-28, planner decision D6): the JSON texts of PostgreSQL
// (jsonb::text) go into the body with no parse, so each digit of a number stays.

// A JSON object text. fields: values for JSON.stringify. raw: JSON texts (or null) that go into
// the body as they are. The keys of fields come first, then the keys of raw.
export function jsonObjectText(
  fields: Record<string, unknown>,
  raw: Record<string, string | null>,
): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    // JSON.stringify gives undefined for undefined and for a function.
    const text = JSON.stringify(value) as string | undefined;
    parts.push(`${JSON.stringify(key)}:${text ?? 'null'}`);
  }
  for (const [key, value] of Object.entries(raw)) {
    parts.push(`${JSON.stringify(key)}:${value ?? 'null'}`);
  }
  return `{${parts.join(',')}}`;
}
