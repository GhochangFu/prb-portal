// The page of the status 503 (the admin group does not answer). proxy.ts sends it as its own
// answer: Next.js 16.4 does not keep the status of NextResponse.rewrite(url, { status }) for an App
// Router page (base-server sets 200 before the render), and an App Router page cannot give 503.
// The action route of the drive configuration (R1-29) uses the same plain page for its 403, 404,
// 500 and 503 answers. The page has no script, no style and no technical detail (design §16):
// the text and the request ID only.
import { TEXT } from './messages';
import { langOf } from './navigation';

export const UNAVAILABLE_TITLE = 'The console is not available now';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// The frame of each plain page. `body` is HTML: each value in it went through escapeHtml().
function documentOf(title: string, body: readonly string[], requestId: string): string {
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
    ...body,
    `<p>Request ID: ${escapeHtml(requestId)}</p>`,
    '<p><a href="/">Go to the home page</a></p>',
    '</main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/**
 * A plain HTML document with a title, 1 text and the request ID: the 503 page of proxy.ts, and the
 * pages of the action route of the drive configuration (403, 404, 500, 503). The title and the
 * text come only from the messages of the console, never from an answer of the admin group.
 */
export function plainPage(title: string, text: string | undefined, requestId: string): string {
  const body = text === undefined ? [] : [`<p>${escapeHtml(text)}</p>`];
  return documentOf(title, body, requestId);
}

export interface ValuesPageInput {
  /** A fixed text. */
  title: string;
  /** A fixed text; for a conflict, with the name of a person and a time. */
  lead: string;
  /** Empty for a conflict. */
  errors: { label: string; text: string }[];
  /** present: null for a page with no column of present values (a refused save). */
  rows: { label: string; present: string | null; typed: string }[];
  /** href: a path of the console, made by the caller. */
  back: { href: string; text: string };
  /** A small form with 1 empty field (the code of a send). Its other values are hidden. */
  retry?: {
    /** The act route. */
    url: string;
    hidden: { name: string; value: string }[];
    /** The name and the ID of the field. */
    field: string;
    label: string;
    button: string;
  };
  requestId: string;
}

/**
 * A plain page with the values that a person typed (R1-108, decisions P6 and P17): the errors, a
 * table with the typed values and, for a conflict, the present values, and a link back.
 */
export function valuesPage(input: ValuesPageInput): string {
  const { title, lead, errors, rows, back, retry, requestId } = input;
  const withPresent = rows.some((row) => row.present !== null);
  const headers = ['Field', ...(withPresent ? ['Value now'] : []), 'Your value'];
  const cell = (text: string): string =>
    `<td${langOf(text) === 'bn' ? ' lang="bn"' : ''}>${escapeHtml(text)}</td>`;
  const body = [
    `<p>${escapeHtml(lead)}</p>`,
    ...(errors.length === 0
      ? []
      : [
          '<ul>',
          ...errors.map(({ label, text }) => `<li>${escapeHtml(label)}: ${escapeHtml(text)}</li>`),
          '</ul>',
        ]),
    '<table>',
    '<caption>The values of the form</caption>',
    `<thead><tr>${headers.map((name) => `<th scope="col">${name}</th>`).join('')}</tr></thead>`,
    '<tbody>',
    ...rows.map(
      ({ label, present, typed }) =>
        `<tr><th scope="row">${escapeHtml(label)}</th>${withPresent ? cell(present ?? '') : ''}${cell(typed)}</tr>`,
    ),
    '</tbody>',
    '</table>',
    ...(retry === undefined
      ? []
      : [
          `<form method="post" action="${escapeHtml(retry.url)}">`,
          ...retry.hidden.map(
            ({ name, value }) =>
              `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`,
          ),
          `<p><label for="${escapeHtml(retry.field)}">${escapeHtml(retry.label)}</label></p>`,
          `<p><input id="${escapeHtml(retry.field)}" name="${escapeHtml(retry.field)}" type="text" inputmode="numeric" autocomplete="one-time-code"></p>`,
          `<p><button type="submit">${escapeHtml(retry.button)}</button></p>`,
          '</form>',
        ]),
    `<p><a href="${escapeHtml(back.href)}">${escapeHtml(back.text)}</a></p>`,
  ];
  return documentOf(title, body, requestId);
}

/** The HTML document of the 503 page with the request ID. */
export function unavailablePage(requestId: string): string {
  return plainPage(UNAVAILABLE_TITLE, TEXT.unavailable, requestId);
}
