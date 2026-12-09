// The registration of a new account through the API (the steps of registrationFlow of
// apps/api/test/account-flows.ts, TC-R1-06-88): the OTP of the mobile number on O, step 1, the OTP
// of the e-mail address on O, step 2, step 3. The requests go with a Playwright APIRequestContext:
// the routes of C through the proxy of the 1 origin, the routes of O at PRB_E2E_OTP_URL. Each
// request that has a bot check sends a solution of the fake adapter. The OTP codes come from the
// message file of W (world.messages()).
import { solveChallenge } from '@prb/bot-check';
import type { APIRequestContext } from '@playwright/test';
import { readState } from './state';
import { ORIGIN, type AccountInput, type World } from './world';

const CHALLENGE = '/candidate/v1/bot-check/challenge';
const OTP_REQUEST = '/candidate/v1/otp/request';
const OTP_VERIFY = '/candidate/v1/otp/verify';
const REG_START = '/candidate/v1/registration/start';
const REG_EMAIL = '/candidate/v1/registration/email';
const REG_COMPLETE = '/candidate/v1/registration/complete';
// The 6 digits of an OTP code in a message.
const CODE_PATTERN = /\b([0-9]{6})\b/;
// The time limit for the message of W, and the time between 2 reads of the message file.
const MESSAGE_LIMIT_MS = 15_000;
const MESSAGE_STEP_MS = 100;

function otpUrl(path: string): string {
  const base = readState()?.env.PRB_E2E_OTP_URL;
  if (base === undefined || base === '') {
    throw new Error(
      'PRB_E2E_OTP_URL is not set: the setup project of the profile tests did not run',
    );
  }
  return `${base}${path}`;
}

// The JSON body of an answer with the expected status. Another status stops the test.
async function expectStatus(
  step: string,
  answer: Awaited<ReturnType<APIRequestContext['post']>>,
  status: number,
): Promise<unknown> {
  if (answer.status() !== status) {
    throw new Error(`${step}: status ${String(answer.status())}, expected ${String(status)}`);
  }
  const text = await answer.text();
  return text === '' ? undefined : (JSON.parse(text) as unknown);
}

// A solved challenge of the action, from the challenge route at the URL.
async function solution(
  request: APIRequestContext,
  url: string,
  action: string,
): Promise<{ challenge: string; nonce: string }> {
  const answer = await request.post(url, { headers: { origin: ORIGIN }, data: { action } });
  const { challenge } = (await expectStatus(`challenge ${action}`, answer, 200)) as {
    challenge: string;
  };
  return { challenge, nonce: solveChallenge(challenge) };
}

// The code of the first new OTP message to the address, after the first `before` messages.
async function codeAfter(world: World, to: string, before: number): Promise<string> {
  const end = Date.now() + MESSAGE_LIMIT_MS;
  while (Date.now() < end) {
    const message = (await world.messages())
      .slice(before)
      .find((item) => item.to === to && CODE_PATTERN.test(item.text));
    const code = message === undefined ? undefined : CODE_PATTERN.exec(message.text)?.[1];
    if (code !== undefined) return code;
    await new Promise((resolve) => setTimeout(resolve, MESSAGE_STEP_MS));
  }
  throw new Error('no OTP message for the recipient');
}

// The OTP request and the verify of a registration on O. Gives the verification token.
async function registrationToken(
  request: APIRequestContext,
  world: World,
  channel: 'sms' | 'email',
  recipient: string,
): Promise<string> {
  const target = { purpose: 'registration', channel, recipient };
  const before = (await world.messages()).length;
  const botCheck = await solution(request, otpUrl(CHALLENGE), 'otp_request');
  const requested = await request.post(otpUrl(OTP_REQUEST), {
    headers: { origin: ORIGIN },
    data: { ...target, botCheck },
  });
  await expectStatus(`OTP request ${channel}`, requested, 202);
  const code = await codeAfter(world, channel === 'sms' ? `+91${recipient}` : recipient, before);
  const verified = await request.post(otpUrl(OTP_VERIFY), {
    headers: { origin: ORIGIN },
    data: { ...target, code },
  });
  const body = (await expectStatus(`OTP verify ${channel}`, verified, 200)) as {
    verificationToken: string;
  };
  return body.verificationToken;
}

/** Registers the account with the 3 steps of the registration. Gives the registration number. */
export async function registerAccount(
  request: APIRequestContext,
  world: World,
  input: AccountInput,
): Promise<string> {
  const mobileToken = await registrationToken(request, world, 'sms', input.mobile);
  const start = await request.post(REG_START, {
    headers: { origin: ORIGIN },
    data: {
      name: input.name,
      dateOfBirth: input.dateOfBirth,
      mobile: input.mobile,
      verificationToken: mobileToken,
      botCheck: await solution(request, CHALLENGE, 'registration'),
    },
  });
  const { registrationId } = (await expectStatus('registration start', start, 201)) as {
    registrationId: string;
  };

  const emailToken = await registrationToken(request, world, 'email', input.email);
  const email = await request.post(REG_EMAIL, {
    headers: { origin: ORIGIN },
    data: { registrationId, email: input.email, verificationToken: emailToken },
  });
  await expectStatus('registration email', email, 204);

  const done = await request.post(REG_COMPLETE, {
    headers: { origin: ORIGIN },
    data: { registrationId, password: input.password },
  });
  const { registrationNumber } = (await expectStatus('registration complete', done, 201)) as {
    registrationNumber: string;
  };
  return registrationNumber;
}
