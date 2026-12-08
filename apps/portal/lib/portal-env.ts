// The settings of the portal server. This is the only file of lib that reads process.env.

/**
 * CANDIDATE_API_URL: the origin of the candidate group C (planner decision P16). The server pages
 * call C there; the browser never sees it. Required: an http: or https: origin, with no path, no
 * query and no user. If not, it throws (the error page of the portal).
 */
export function candidateApiUrl(): string {
  const value = process.env.CANDIDATE_API_URL;
  let url: URL | undefined;
  try {
    url = value === undefined ? undefined : new URL(value);
  } catch {
    url = undefined;
  }
  if (
    url === undefined ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    url.origin !== value
  ) {
    throw new Error('CANDIDATE_API_URL must be an http or https origin');
  }
  return url.origin;
}
