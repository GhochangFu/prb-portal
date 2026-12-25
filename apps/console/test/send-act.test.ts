// The send of a draft with the second factor (R1-108 Task 18, decision R12): the check of the form,
// the renew of the factor before the send, and the page of a code that is not good: the typed reason
// stays, the typed code never. The 2 API clients are spies: no network.
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import type * as AdminApi from '../lib/admin-api.server.js';
import type { PostAnswer } from '../lib/admin-api.server.js';
import type * as ContactApi from '../lib/contact-api.server.js';
import { DRAFT_TEXT } from '../lib/draft-messages.js';
import { draftTokenOf } from '../lib/form-token.server.js';
import { TEXT } from '../lib/messages.js';
import { endedPath } from '../lib/session-ended.js';

vi.mock('../lib/admin-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AdminApi>()),
  actDraft: vi.fn(),
  getDraft: vi.fn(),
}));
vi.mock('../lib/contact-api.server.js', async (importOriginal) => ({
  ...(await importOriginal<typeof ContactApi>()),
  renewSecondFactor: vi.fn(),
}));

const { actDraft, getDraft } = await import('../lib/admin-api.server.js');
const { renewSecondFactor } = await import('../lib/contact-api.server.js');
const { POST } = await import('../app/drives/config-drafts/[id]/act/route.js');
const actMock = vi.mocked(actDraft);
const renewMock = vi.mocked(renewSecondFactor);

const ORIGIN = 'http://127.0.0.1:3102';
const SESSION = 'A'.repeat(43);
const ID = '0b6f6c1e-7d0c-4a43-9d55-0a4c8e2f1b11';
const PAGE = `/drives/config-drafts/${ID}`;
const REQUEST_ID = '6f1c2b8e-3d4a-4f5b-8c6d-7e8f9a0b1c2d';
const TOKEN = draftTokenOf(SESSION, ID, 'send');
const FORWARD = {
  ip: '203.0.113.7',
  userAgent: 'prb-test/1.0',
  requestId: REQUEST_ID,
  origin: ORIGIN,
};
const REASON = 'TYPED <b>reason</b> "১"';
const SAFE_REASON = 'TYPED &lt;b&gt;reason&lt;/b&gt; &quot;১&quot;';
const CODE = '730164';

function send(fields: Record<string, string>): Promise<Response> {
  const request = new NextRequest(`${ORIGIN}${PAGE}/act`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      cookie: `__Host-prb_staff=${SESSION}`,
      origin: ORIGIN,
      'user-agent': 'prb-test/1.0',
      'x-forwarded-for': '203.0.113.7',
      'x-prb-request-id': REQUEST_ID,
    },
    body: new URLSearchParams({
      action: 'send',
      token: TOKEN,
      revision: '3',
      ...fields,
    }).toString(),
  });
  return POST(request, { params: Promise.resolve({ id: ID }) });
}
const refused = (status: number, error: string): PostAnswer => ({
  status,
  body: { error, requestId: 'API-DETAIL' },
});
const location = (res: Response): string | null => {
  expect(res.status).toBe(303);
  return res.headers.get('location');
};

describe('the send of a draft', () => {
  let stdout: MockInstance<typeof process.stdout.write>;

  beforeEach(() => {
    actMock.mockReset();
    renewMock.mockReset();
    vi.mocked(getDraft).mockReset();
    stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });
  afterEach(() => {
    const lines = stdout.mock.calls.map(([line]) => String(line)).join('');
    stdout.mockRestore();
    expect(lines).not.toMatch(/TYPED|730164/);
  });

  // The page of an error of the code: the reason stays, a new empty code field, and no typed code.
  async function expectCodePage(res: Response, sentence: string): Promise<void> {
    expect(res.status).toBe(422);
    expect(res.headers.get('location')).toBeNull();
    const html = await res.text();
    expect(html).toContain(`<li>${DRAFT_TEXT.code}: ${sentence}</li>`);
    expect(html).toContain(`<td lang="bn">${SAFE_REASON}</td>`);
    expect(html).toContain(`<form method="post" action="${PAGE}/act">`);
    for (const [name, value] of [
      ['action', 'send'],
      ['token', TOKEN],
      ['revision', '3'],
      ['reason', SAFE_REASON],
    ]) {
      expect(html).toContain(`<input type="hidden" name="${name ?? ''}" value="${value ?? ''}">`);
    }
    expect(html).toContain(`<label for="code">${DRAFT_TEXT.code}</label>`);
    expect(/<input id="code"[^>]*>/.exec(html)?.[0]).not.toContain('value');
    expect(html).toContain('<button type="submit">Send</button>');
    for (const hidden of [CODE, 'API-DETAIL', DRAFT_TEXT.noAccess, '<b>', 'second_factor']) {
      expect(html).not.toContain(hidden);
    }
  }

  it('TC-R1-108-105 (route) with no code only the send; with a code the renew runs first', async () => {
    actMock.mockResolvedValue({ status: 200, body: {} });
    expect(location(await send({ reason: REASON }))).toBe(`${PAGE}?notice=send-saved`);
    expect(renewMock).not.toHaveBeenCalled();
    const call = [
      { id: ID, action: 'send' },
      { revision: 3, reason: REASON },
      { token: SESSION, forward: FORWARD },
    ];
    expect(actMock.mock.calls).toEqual([call]);

    renewMock.mockResolvedValue({ status: 200, body: {} });
    expect(location(await send({ reason: REASON, code: ' 730 164 ' }))).toBe(
      `${PAGE}?notice=send-saved`,
    );
    expect(renewMock.mock.calls).toEqual([[SESSION, FORWARD, CODE]]);
    expect(actMock.mock.calls).toEqual([call, call]);
    expect(renewMock.mock.invocationCallOrder[0]).toBeLessThan(
      actMock.mock.invocationCallOrder[1] ?? 0,
    );
  });

  it('TC-R1-108-105 (retry) an old factor asks for the code and never says "no access"', async () => {
    actMock.mockResolvedValue(refused(403, 'second_factor_required'));
    await expectCodePage(await send({ reason: REASON }), DRAFT_TEXT.codeNeeded);
    expect(renewMock).not.toHaveBeenCalled();
    actMock.mockResolvedValue(refused(403, 'forbidden'));
    const plain = await send({ reason: REASON });
    expect(plain.status).toBe(403);
    expect(await plain.text()).toContain(DRAFT_TEXT.noAccess);
  });

  it('TC-R1-108-105 (retry) a code that is not good makes no send and keeps the reason', async () => {
    for (const [answer, sentence] of [
      [refused(401, 'second_factor_invalid'), TEXT.code],
      [refused(409, 'enrolment_required'), DRAFT_TEXT.codeEnrolment],
      [
        { ...refused(429, 'too_many_requests'), retryAfterSeconds: 61 },
        'Too many tries. Try again after 2 minutes.',
      ],
    ] as const) {
      renewMock.mockResolvedValueOnce(answer);
      await expectCodePage(await send({ reason: REASON, code: CODE }), sentence);
    }
    expect(renewMock).toHaveBeenCalledTimes(3);
    for (const code of ['12345', '1234567', 'abcdef', '১২৩৪৫৬']) {
      await expectCodePage(await send({ reason: REASON, code }), TEXT.codeFormat);
    }
    expect(renewMock).toHaveBeenCalledTimes(3);
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-105 (renew) each other answer of the renew stops before the send', async () => {
    renewMock.mockResolvedValueOnce(refused(401, 'unauthorized'));
    expect(location(await send({ reason: REASON, code: CODE }))).toBe(endedPath(`${PAGE}/send`));
    for (const [answer, status] of [
      [refused(403, 'forbidden'), 403],
      [refused(400, 'invalid_body'), 500],
      [refused(500, 'internal_error'), 500],
      [refused(503, 'busy'), 503],
      [{ network: true }, 503],
    ] as const) {
      renewMock.mockResolvedValueOnce(answer);
      const res = await send({ reason: REASON, code: CODE });
      expect(res.status).toBe(status);
      expect(await res.text()).not.toMatch(/TYPED|730164|API-DETAIL/);
    }
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-105 (reason) the form is checked before the code is used', async () => {
    expect(location(await send({ reason: ' ', code: CODE }))).toBe(
      `${PAGE}/send?error=reason_required`,
    );
    const long = await send({ reason: `TYPED${'a'.repeat(1000)}`, code: CODE });
    expect(long.status).toBe(422);
    const html = await long.text();
    expect(html).toContain(DRAFT_TEXT.reasonErrors.reason_too_long);
    expect(html).toContain(`href="${PAGE}/send"`);
    expect(html).not.toContain(CODE);
    expect((await send({ reason: String.fromCharCode(0) })).status).toBe(400);
    expect(renewMock).not.toHaveBeenCalled();
    expect(actMock).not.toHaveBeenCalled();
  });

  it('TC-R1-108-129 (console) the day limit and a check that did not pass have their own text', async () => {
    for (const [status, code, text] of [
      [429, 'config_draft_send_limit', DRAFT_TEXT.refusals.send_limit],
      [422, 'config_draft_not_passed', DRAFT_TEXT.refusals.not_passed],
    ] as const) {
      actMock.mockResolvedValueOnce(refused(status, code));
      const res = await send({ reason: REASON });
      expect(res.status).toBe(status);
      const html = await res.text();
      expect(html).toContain(text);
      expect(html).toContain(SAFE_REASON);
      expect(html).not.toContain('<form');
    }
  });
});
