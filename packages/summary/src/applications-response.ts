// R1-23 L4: the answer of GET /candidate/v1/applications and its check where the portal receives
// it: the portal does not cast an answer of another shape. A key that a newer API adds is dropped
// (z.object), not refused. state and paymentState are text, not an enum: a state of a later item
// (for example "held" of R1-68) must not give the error page. The kind of the next action is a
// strict enum, and each href is a path of the portal (1 slash at the start).
import { z } from 'zod';
import type { NextAction } from './next-action.js';

export interface ApplicationListItem {
  driveCode: string;
  names: { en: string; bn: string };
  /** null for a draft. */
  applicationNo: string | null;
  state: string | null;
  paymentState: string | null;
  /** ISO date-time with an offset or Z. */
  changedAt: string;
  nextAction: NextAction;
}

export interface ApplicationsResponse {
  applications: ApplicationListItem[];
}

const localText = z.object({ en: z.string(), bn: z.string() });

const portalHref = z.string().regex(/^\/(?!\/)/);

const nextAction = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('continue'), href: portalHref }),
  // R1-22: the link "Edit the application" while the edit window is open.
  z.object({ kind: z.literal('download'), href: portalHref, edit: portalHref.exactOptional() }),
  z.object({ kind: z.literal('pay'), inactive: z.literal(true) }),
  z.object({ kind: z.literal('none') }),
]);

const applicationItem = z.object({
  driveCode: z.string(),
  names: localText,
  applicationNo: z.string().nullable(),
  state: z.string().nullable(),
  paymentState: z.string().nullable(),
  changedAt: z.iso.datetime({ offset: true }),
  nextAction,
});

const applicationsResponse = z.object({ applications: z.array(applicationItem) });

/** The answer, or `null` when it has another shape. */
export function parseApplicationsResponse(value: unknown): ApplicationsResponse | null {
  const result = applicationsResponse.safeParse(value);
  return result.success ? result.data : null;
}
