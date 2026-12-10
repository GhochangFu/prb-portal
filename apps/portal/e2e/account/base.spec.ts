// The e2e base of the account screens (R1-44 Task 1): the proxy sends /candidate/v1/otp/* to the
// OTP service O, a challenge of C verifies at O and at C (the adapter pow), and the helpers of
// support.ts change only Redis keys.
import { solveChallenge } from '@prb/bot-check';
import { registerAccount } from '../profile/registration';
import { A1, ORIGIN } from '../profile/world';
import { expect, test } from './support';

const OTP_REQUEST = '/candidate/v1/otp/request';
const CHALLENGE = '/candidate/v1/bot-check/challenge';
const MESSAGE_LIMIT_MS = 15_000;

test('R1-44 base: the browser reaches the OTP service through the proxy', async ({
  page,
  world,
}) => {
  // The messages of W stay for the whole run: the test counts from its own start.
  const toN1 = async () =>
    (await world.messages()).filter((item) => item.to === '+919876500011').length;
  const before = await toN1();
  const answer = await page.request.post(OTP_REQUEST, {
    headers: { origin: ORIGIN },
    data: { purpose: 'registration', channel: 'sms', recipient: '9876500011' },
  });
  expect(answer.status()).toBe(202);
  await expect.poll(async () => (await toN1()) - before, { timeout: MESSAGE_LIMIT_MS }).toBe(1);
});

test('R1-44 base: a challenge of C verifies at O and at C', async ({ page, accounts }) => {
  await accounts.useUpBotCheck(page, 'otp_request');
  const target = { purpose: 'registration', channel: 'sms', recipient: '9876500031' };
  const refused = await page.request.post(OTP_REQUEST, {
    headers: { origin: ORIGIN },
    data: target,
  });
  expect(refused.status()).toBe(428);

  const issued = await page.request.post(CHALLENGE, {
    headers: { origin: ORIGIN },
    data: { action: 'otp_request' },
  });
  expect(issued.status()).toBe(200);
  const { challenge } = (await issued.json()) as { challenge: string };
  const accepted = await page.request.post(OTP_REQUEST, {
    headers: { origin: ORIGIN },
    data: { ...target, botCheck: { challenge, nonce: solveChallenge(challenge) } },
  });
  expect(accepted.status()).toBe(202);
});

test('R1-44 base: the helpers change only Redis keys', async ({ page, world, accounts }) => {
  await registerAccount(page.request, world, A1);
  expect((await page.request.get('/candidate/v1/account')).status()).toBe(200);

  await accounts.endSessions();
  expect((await page.request.get('/candidate/v1/account')).status()).toBe(401);
  expect(await accounts.accountRows()).toHaveLength(1);
  expect(await accounts.logs()).toContain('"event":"otp_request"');
});
