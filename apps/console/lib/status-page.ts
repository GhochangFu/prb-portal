// The page of the status 503 (the admin group does not answer). proxy.ts sends it as its own
// answer: Next.js 16.4 does not keep the status of NextResponse.rewrite(url, { status }) for an App
// Router page (base-server sets 200 before the render), and an App Router page cannot give 503.
// The action route of the drive configuration (R1-29) uses the same plain page for its 403, 404,
// 500 and 503 answers. The page has no script, no style and no technical detail (design §16):
// the text and the request ID only.
import { TEXT } from './messages';

export const UNAVAILABLE_TITLE = 'The console is not available now';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * A plain HTML document with a title, 1 text and the request ID: the 503 page of proxy.ts, and the
 * pages of the action route of the drive configuration (403, 404, 500, 503). The title and the
 * text come only from the messages of the console, never from an answer of the admin group.
 */
export function plainPage(title: string, text: string | undefined, requestId: string): string {
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex">',
    `<title>${escapeHtml(title)} – WBPRB Admin Console</title>`,
    '</head>',
    '<body>',
    '<main>',
    `<h1>${escapeHtml(title)}</h1>`,
    ...(text === undefined ? [] : [`<p>${escapeHtml(text)}</p>`]),
    `<p>Request ID: ${escapeHtml(requestId)}</p>`,
    '<p><a href="/">Go to the home page</a></p>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** The HTML document of the 503 page with the request ID. */
export function unavailablePage(requestId: string): string {
  return plainPage(UNAVAILABLE_TITLE, TEXT.unavailable, requestId);
}
