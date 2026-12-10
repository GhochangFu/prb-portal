// The Origin rule of R1-07 for the calls of the sign-in screens (R1-24 Task 9, TC-R1-24-69): a
// call from another site changes nothing in the admin group.
import { expect, test } from './fixtures';
import { E2E_ORIGIN, UA } from './ports';
import { SECOND_FACTOR, SESSION } from './world';

test('TC-R1-24-69 the sign-in calls from another site give 403 and change nothing', async ({
  request,
  world,
  playwright,
}) => {
  const pa1 = await world.seed('PA1');
  await world.seed('PA2');
  // `request` has a pending cookie of PA2; `signedIn` has a session of PA1.
  const signedIn = await playwright.request.newContext({ baseURL: E2E_ORIGIN, userAgent: UA });
  try {
    await world.logIn({ request: signedIn }, 'PA1');
    expect((await world.stepOne({ request }, 'PA2')).status()).toBe(200);
    const code = await world.code('PA1');
    const calls = [
      {
        name: 'POST /admin/v1/session',
        send: (headers: Record<string, string>) =>
          request.post(SESSION, { headers, data: { email: pa1.email, password: pa1.password } }),
      },
      {
        name: 'POST /admin/v1/session/second-factor',
        send: (headers: Record<string, string>) =>
          request.post(SECOND_FACTOR, { headers, data: { code } }),
      },
      {
        name: 'POST /admin/v1/session/enrol/verify',
        send: (headers: Record<string, string>) =>
          request.post('/admin/v1/session/enrol/verify', { headers, data: { code } }),
      },
      {
        name: 'PUT /admin/v1/me/password',
        send: (headers: Record<string, string>) =>
          signedIn.put('/admin/v1/me/password', {
            headers,
            data: { currentPassword: pa1.password, newPassword: `${pa1.password}-new` },
          }),
      },
    ];
    const counts = await world.auditCounts();
    const keys = await world.redisKeys();
    for (const call of calls) {
      for (const headers of [
        { origin: 'https://evil.example' },
        { 'sec-fetch-site': 'cross-site' },
      ]) {
        const res = await call.send(headers);
        expect(res.status(), `${call.name} ${JSON.stringify(headers)}`).toBe(403);
      }
    }
    expect(await world.auditCounts()).toEqual(counts);
    expect(await world.redisKeys()).toEqual(keys);
  } finally {
    await signedIn.dispose();
  }
});
