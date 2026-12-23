// REC of the test-case file: a recorder of a browser context. It keeps each request (method, URL,
// headers, body), each answer of a page, a fetch or an XHR (status, headers, body), each console
// message and each page error. expectNoLeak() then checks the rule "No secret leaks" of the
// conventions. The recorder adds each verificationToken and registrationId of an answer body and
// each value of the cookie __Host-prb_session to the secrets itself.
import { expect, type BrowserContext, type Request, type Response } from '@playwright/test';

const API_PREFIX = '/candidate/v1/';
const CONTACT_COMPLETE = `${API_PREFIX}contact-request/complete`;
const SESSION_COOKIE = '__Host-prb_session';
// The resource types whose answer body the recorder keeps (not the scripts, styles and fonts).
const BODY_TYPES = new Set(['document', 'fetch', 'xhr']);
const OTP_CODE = /^[0-9]{6}$/;

function ignore(): void {
  // A request or an answer of a closed page has no more headers.
}

export interface RecordedRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
}

export interface RecordedAnswer {
  url: string;
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface Recorder {
  requests: RecordedRequest[];
  answers: RecordedAnswer[];
  consoleTexts: string[];
  pageErrors: string[];
  addSecret(text: string): void; // a text that must not leak
  /** Reads the storage and the cookies of each page, then checks the rule "No secret leaks". */
  expectNoLeak(logs: string): Promise<void>;
}

// otp: an OTP code (only in the body of a verify request, or of the completion of a contact change
// request). token: a verification token or a
// registration ID (only in the JSON bodies to and from /candidate/v1/). password: a typed password
// (only in the request bodies to /candidate/v1/). session: the value of the session cookie (only
// in the cookie headers).
type Kind = 'otp' | 'token' | 'password' | 'session';

interface Secret {
  text: string;
  kind: Kind;
}

function pathOf(url: string): string {
  return new URL(url).pathname;
}

function isApi(url: string): boolean {
  return pathOf(url).startsWith(API_PREFIX);
}

// True when the text has the secret. An OTP code counts only when no digit is next to it.
function contains(text: string, secret: Secret): boolean {
  if (secret.kind !== 'otp') return text.includes(secret.text);
  // No RegExp from a value (semgrep): look at each place of the code and at its 2 neighbours.
  for (let at = text.indexOf(secret.text); at !== -1; at = text.indexOf(secret.text, at + 1)) {
    if (!isDigit(text[at - 1]) && !isDigit(text[at + secret.text.length])) return true;
  }
  return false;
}

function isDigit(char: string | undefined): boolean {
  return char !== undefined && char >= '0' && char <= '9';
}

// The places where the secret can be: the request bodies and the answer bodies of some routes.
function allowedInRequestBody(secret: Secret, url: string): boolean {
  if (secret.kind === 'session') return false;
  if (secret.kind === 'otp') {
    return isApi(url) && (pathOf(url).endsWith('/verify') || pathOf(url) === CONTACT_COMPLETE);
  }
  return isApi(url);
}

function allowedInAnswerBody(secret: Secret, url: string): boolean {
  return secret.kind === 'token' && isApi(url);
}

// The values of the session cookie in the Set-Cookie headers of an answer.
function sessionValues(setCookie: string | undefined): string[] {
  if (setCookie === undefined) return [];
  return setCookie
    .split('\n')
    .map((line) => line.split(';')[0] ?? '')
    .filter((pair) => pair.startsWith(`${SESSION_COOKIE}=`))
    .map((pair) => pair.slice(SESSION_COOKIE.length + 1))
    .filter((value) => value !== '');
}

// The values of verificationToken and registrationId in a JSON body.
function tokensOf(body: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null) return [];
  const record = parsed as Record<string, unknown>;
  return [record.verificationToken, record.registrationId].filter(
    (value): value is string => typeof value === 'string' && value !== '',
  );
}

export function record(context: BrowserContext): Recorder {
  const secrets: Secret[] = [];
  const pending: Promise<unknown>[] = [];
  const requests: RecordedRequest[] = [];
  const answers: RecordedAnswer[] = [];
  const consoleTexts: string[] = [];
  const pageErrors: string[] = [];

  function add(text: string, kind: Kind): void {
    if (text === '' || secrets.some((item) => item.text === text)) return;
    secrets.push({ text, kind });
  }

  function onRequest(req: Request): void {
    const entry: RecordedRequest = {
      method: req.method(),
      url: req.url(),
      headers: req.headers(),
      body: req.postData(),
    };
    requests.push(entry);
    // allHeaders() also has the Referer and the cookie headers.
    pending.push(
      req.allHeaders().then((headers) => {
        entry.headers = headers;
      }, ignore),
    );
  }

  async function onResponse(res: Response): Promise<void> {
    const headers = await res.allHeaders();
    for (const value of sessionValues(headers['set-cookie'])) add(value, 'session');
    let body = '';
    if (BODY_TYPES.has(res.request().resourceType())) {
      // A redirect or a closed page has no body.
      body = await res.text().catch(() => '');
      for (const token of tokensOf(body)) add(token, 'token');
    }
    answers.push({ url: res.url(), status: res.status(), headers, body });
  }

  context.on('request', onRequest);
  context.on('response', (res) => {
    pending.push(onResponse(res).catch(ignore));
  });
  context.on('console', (message) => {
    consoleTexts.push(message.text());
  });
  context.on('weberror', (error) => {
    pageErrors.push(String(error.error()));
  });

  // The texts of each page and the cookies of the context, at the end of the test.
  async function pageTexts(): Promise<{ place: string; text: string }[]> {
    const texts: { place: string; text: string }[] = [];
    for (const page of context.pages()) {
      if (page.isClosed()) continue;
      const url = page.url();
      const storage = await page
        .evaluate(() => {
          // Each key and value of a storage, as 1 text.
          const all = (storage: Storage): string =>
            JSON.stringify(
              Array.from({ length: storage.length }, (_, index) => {
                const key = storage.key(index) ?? '';
                return [key, storage.getItem(key)];
              }),
            );
          return {
            local: all(window.localStorage),
            session: all(window.sessionStorage),
            cookie: document.cookie,
          };
        })
        .catch(() => ({ local: '', session: '', cookie: '' }));
      texts.push(
        { place: `localStorage of ${url}`, text: storage.local },
        { place: `sessionStorage of ${url}`, text: storage.session },
        { place: `document.cookie of ${url}`, text: storage.cookie },
        { place: `HTML of ${url}`, text: await page.content().catch(() => '') },
      );
    }
    for (const cookie of await context.cookies()) {
      if (cookie.name === SESSION_COOKIE) add(cookie.value, 'session');
      if (!cookie.httpOnly) {
        texts.push({ place: `cookie ${cookie.name}`, text: `${cookie.name}=${cookie.value}` });
      }
    }
    return texts;
  }

  return {
    requests,
    answers,
    consoleTexts,
    pageErrors,
    addSecret(text) {
      add(text, OTP_CODE.test(text) ? 'otp' : 'password');
    },
    async expectNoLeak(logs) {
      // The listeners of the last requests and answers end first.
      while (pending.length > 0) await Promise.all(pending.splice(0));
      const places: { place: string; text: string }[] = [
        ...requests.flatMap((req) => [
          { place: `URL ${req.url}`, text: req.url },
          { place: `Referer of ${req.url}`, text: req.headers.referer ?? '' },
        ]),
        ...answers.map((res) => ({
          place: `Location of ${res.url}`,
          text: res.headers.location ?? '',
        })),
        ...consoleTexts.map((text) => ({ place: 'a console message', text })),
        ...pageErrors.map((text) => ({ place: 'a page error', text })),
        ...(await pageTexts()),
        { place: 'the logs', text: logs },
      ];
      const leaks: string[] = [];
      for (const secret of secrets) {
        for (const { place, text } of places) {
          if (contains(text, secret)) leaks.push(`a ${secret.kind} in ${place}`);
        }
        for (const req of requests) {
          const body = req.body ?? '';
          if (!allowedInRequestBody(secret, req.url) && contains(body, secret)) {
            leaks.push(`a ${secret.kind} in the request body of ${req.method} ${req.url}`);
          }
        }
        for (const res of answers) {
          if (!allowedInAnswerBody(secret, res.url) && contains(res.body, secret)) {
            leaks.push(`a ${secret.kind} in the answer body of ${res.url}`);
          }
        }
      }
      // The message names the kind and the place, never the secret.
      expect(leaks, 'No secret leaks').toEqual([]);
    },
  };
}
