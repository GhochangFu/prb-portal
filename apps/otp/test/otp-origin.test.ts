// The Origin and the content type of the OTP service (R1-06, owner review 2 I2). Each request
// with a method that changes data needs the header Origin equal to PORTAL_ORIGIN (else 403
// forbidden, the rule of LoginGuard of the API) and a JSON body (else 415
// unsupported_media_type). Both checks come before the route does work: no bot-check counter, no
// OTP state and no job.
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { ORIGIN } from './helpers.js';
import {
  ACC,
  CHALLENGE,
  IPA,
  REQUEST,
  VERIFY,
  expectAccepted,
  expectError,
  useOtpApiWorld,
} from './otp-world.js';
import type { CandidateApp, OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld();

const EVIL = 'https://evil.example';

// The routes of apps/otp that change data (the POST routes of OtpController and
// BotCheckController), each with a valid JSON body and its form text.
const ROUTES = [
  {
    path: REQUEST,
    body: { purpose: 'registration', channel: 'sms', recipient: '9876500001' },
    form: 'purpose=registration&channel=sms&recipient=9876500001',
  },
  {
    path: VERIFY,
    body: { purpose: 'registration', channel: 'sms', recipient: '9876500001', code: '000000' },
    form: 'purpose=registration&channel=sms&recipient=9876500001&code=000000',
  },
  {
    path: CHALLENGE,
    body: { action: 'otp_request' },
    form: 'action=otp_request',
  },
] as const;

// A POST with X-Forwarded-For IPA, and the header Origin when it is not null.
function post(app: CandidateApp, path: string, origin: string | null): request.Test {
  const call = request(app.server).post(path).set('X-Forwarded-For', IPA);
  return origin === null ? call : call.set('Origin', origin);
}

// No state in Redis changed (no OTP state, no limit counter, no bot-check counter) and the queue
// has no job.
async function expectNoWork(w: OtpApiWorld, before: string): Promise<void> {
  expect(await w.dump()).toBe(before);
  expect(await w.jobs()).toEqual([]);
}

describe('the Origin and the content type of the OTP service', () => {
  it('TC-R1-06-119 a foreign or missing Origin gives 403 on each route that changes data, and the portal Origin works', async () => {
    const w = world();
    const app = await w.candidate();
    const before = await w.dump();

    for (const route of ROUTES) {
      for (const origin of [EVIL, null]) {
        const res = await post(app, route.path, origin).send(route.body);
        expectError(res, 403, 'forbidden');
        expect(res.headers['set-cookie'], `${route.path} ${String(origin)}`).toBeUndefined();
        await expectNoWork(w, before);
      }
    }

    // The portal Origin: each route works.
    const [requestRoute, verifyRoute, challengeRoute] = ROUTES;
    expectAccepted(await post(app, requestRoute.path, ORIGIN).send(requestRoute.body));
    expectError(
      await post(app, verifyRoute.path, ORIGIN).send(verifyRoute.body),
      422,
      'otp_invalid',
    );
    const challenge = await post(app, challengeRoute.path, ORIGIN).send(challengeRoute.body);
    expect(challenge.status).toBe(200);
    // A route that changes no data needs no Origin.
    expect((await request(app.server).get('/health')).status).toBe(200);
  });

  it('TC-R1-06-120 a form body or a text body gives 415 on each route that changes data', async () => {
    const w = world();
    const app = await w.candidate();
    const before = await w.dump();

    for (const route of ROUTES) {
      const form = await post(app, route.path, ORIGIN).type('form').send(route.form);
      expectError(form, 415, 'unsupported_media_type');
      await expectNoWork(w, before);
      const text = await post(app, route.path, ORIGIN)
        .set('Content-Type', 'text/plain')
        .send(JSON.stringify(route.body));
      expectError(text, 415, 'unsupported_media_type');
      await expectNoWork(w, before);
      // The Origin check is first.
      const foreign = await post(app, route.path, EVIL).type('form').send(route.form);
      expectError(foreign, 403, 'forbidden');
      await expectNoWork(w, before);
    }

    // A parameter of the type is not a part of the check.
    const json = await post(app, REQUEST, ORIGIN)
      .set('Content-Type', 'application/json; charset=utf-8')
      .send(JSON.stringify(ROUTES[0].body));
    expect({ status: json.status, text: json.text }).toEqual({ status: 202, text: ACC });
  });
});
