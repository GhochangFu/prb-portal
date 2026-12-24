// R1-105: the answer of GET /candidate/v1/account/contact-request. The pages read it with
// parseContactRequest: an answer of another shape is not cast. Only the kind and the first possible
// time go to the browser.
export type LostKind = 'mobile' | 'email' | 'both';

export interface OpenContactRequest {
  open: true;
  lost: LostKind;
  /** The first time of the change (ISO), or null while the warnings are not sent. */
  completableFrom: string | null;
}

export type ContactRequestState = { open: false } | OpenContactRequest;

function isLost(value: unknown): value is LostKind {
  return value === 'mobile' || value === 'email' || value === 'both';
}

function isTime(value: unknown): value is string {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value));
}

/** The state of the request, or null for an answer of another shape. */
export function parseContactRequest(body: unknown): ContactRequestState | null {
  if (typeof body !== 'object' || body === null) return null;
  const { open, lost, completableFrom } = body as Record<string, unknown>;
  if (open === false) return { open: false };
  if (open !== true || !isLost(lost)) return null;
  if (completableFrom !== null && !isTime(completableFrom)) return null;
  return { open: true, lost, completableFrom };
}
