// The download of the official PDF of an advertisement (R1-131): 303 to a signed link of the file
// store. The link lives 60 s and has no value of a visitor, so the requests of LINK_MS share 1 link:
// the limit of the API counts the address of the portal server and not that of each visitor. A code
// goes to the API only when the published advertisement has a PDF. An error gives 303 back to the
// page of the advertisement, which shows a message. No log line has a link.
import 'server-only';
import type { Lang } from '@prb/ui';
import { fetchOfficialPdfLink } from './candidate-api.server';
import { advertHref, PDF_FAILED } from './drive-paths';
import { logFailure } from './failure-log.server';
import { loadAdvertisement } from './public-drives.server';

/** A link serves for this time. Then it lives 40 s more: enough for a slow phone to open it. */
const LINK_MS = 20_000;

interface SharedLink {
  url: Promise<string>;
  /** The monotonic clock at the request. */
  at: number;
}

/** 1 link for each drive with a PDF. */
const links = new Map<string, SharedLink>();

function linkOf(driveCode: string): Promise<string> {
  const known = links.get(driveCode);
  if (known !== undefined && performance.now() - known.at < LINK_MS) return known.url;
  const link: SharedLink = { url: fetchOfficialPdfLink(driveCode), at: performance.now() };
  links.set(driveCode, link);
  // A failed request is not kept.
  link.url.catch(() => {
    if (links.get(driveCode) === link) links.delete(driveCode);
  });
  return link.url;
}

function seeOther(location: string): Response {
  return new Response(null, {
    status: 303,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

/** The answer of GET /drives/<code>/official-pdf and /bn/drives/<code>/official-pdf. */
export async function officialPdfResponse(
  params: Promise<{ code: string }>,
  lang: Lang,
): Promise<Response> {
  const { code } = await params;
  const back = `${advertHref(code, lang)}?${PDF_FAILED.name}=${PDF_FAILED.value}`;
  const view = await loadAdvertisement(code);
  if (view.status !== 'ok' || view.advertisement.officialPdf === null) return seeOther(back);
  try {
    return seeOther(await linkOf(code));
  } catch (error) {
    logFailure('official_pdf_failed', error);
    return seeOther(back);
  }
}
