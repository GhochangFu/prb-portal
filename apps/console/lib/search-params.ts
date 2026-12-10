// The query of a page (searchParams of Next.js): 1 text value, or undefined.
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** The value of the query parameter; the first value when it is given more than 1 time. */
export function queryValue(
  params: Record<string, string | string[] | undefined>,
  name: string,
): string | undefined {
  const value = params[name];
  return Array.isArray(value) ? value[0] : value;
}
