// Review Focus 5 of the build plan for R1-05: "OTP abuse: many requests for one mobile number or
// from one IP address, and guesses".
import type { Channel } from '@prb/notify';
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  IPA,
  IPB,
  REQUEST,
  VERIFY,
  expectAccepted,
  expectInvalid,
  expectLimited,
  useOtpApiWorld,
} from './otp-world.js';
import type { CandidateApp, OtpApiWorld } from './otp-world.js';

const world = useOtpApiWorld({ postgres: true });

const sms = (recipient: string) => ({ purpose: 'registration', channel: 'sms', recipient });

describe('Review Focus 5', () => {
  it('TC-R1-05-90 rate limit per mobile and per IP', async () => {
    const w = world();
    await w.startW();
    const app = await w.candidate();

    // Part 1: many requests for 1 mobile number from 5 IP addresses.
    for (const [i, seconds] of [0, 60, 120, 180, 240].entries()) {
      w.at(seconds);
      expectAccepted(await app.post(REQUEST, sms('9876500001'), `198.51.100.${String(i + 1)}`));
    }
    // W sends the 5 messages before the clock moves: at T0+300 the first OTP is expired.
    await w.idle();
    w.at(300);
    const mobileLimited = await app.post(REQUEST, sms('9876500001'), '198.51.100.6');
    expectLimited(mobileLimited, 3300);
    await w.idle();
    expect(w.fs.sent.map((message) => message.to)).toEqual(Array(5).fill('+919876500001'));

    // Part 2: many requests from 1 IP address for 120 mobile numbers (owner decision O12).
    w.at(0);
    for (let n = 9876550000; n < 9876550120; n += 1) {
      expectAccepted(await app.post(REQUEST, sms(String(n)), IPA));
    }
    expectLimited(await app.post(REQUEST, sms('9876550120'), IPA), 600);
    expectAccepted(await app.post(REQUEST, sms('9876550120'), IPB));
    await w.idle();

    // Part 3: a new IP window.
    w.at(600);
    expectAccepted(await app.post(REQUEST, sms('9876550121'), IPA));
  });

  // The pairs (known, unknown) of each channel. The first pair of each list is the pair of the
  // test case. The next pairs are for a new start: the known one is then added to D.
  const PAIRS: Record<Channel, [string, string][]> = {
    sms: [
      ['9876500001', '9876500002'],
      ['9876500011', '9876500012'],
      ['9876500021', '9876500022'],
    ],
    email: [
      ['known@example.test', 'unknown@example.test'],
      ['known1@example.test', 'unknown1@example.test'],
      ['known2@example.test', 'unknown2@example.test'],
    ],
  };
  const WRONG = ['000001', '000002', '000003', '000004', '000005', '000006'];

  // The 2 answers are equal: the same status, the same header names, the same Retry-After and
  // byte-equal bodies after the requestId value is replaced.
  function expectSameAnswer(known: request.Response, unknown: request.Response): void {
    const shape = (res: request.Response) => {
      const headers = res.headers as Record<string, string>;
      const requestId = headers['x-request-id'] ?? '';
      return {
        status: res.status,
        headers: Object.keys(headers).sort(),
        retryAfter: headers['retry-after'],
        body: res.text.split(requestId).join('<requestId>'),
      };
    };
    expect(shape(unknown)).toEqual(shape(known));
  }

  async function both(
    run: (recipient: string) => Promise<request.Response>,
    known: string,
    unknown: string,
  ): Promise<request.Response> {
    const knownRes = await run(known);
    const unknownRes = await run(unknown);
    expectSameAnswer(knownRes, unknownRes);
    return knownRes;
  }

  const askOf = (app: CandidateApp, channel: Channel) => (recipient: string) =>
    app.post(REQUEST, { purpose: 'password_reset', channel, recipient });

  // Step (1): request both at T0. Returns the code of the known recipient.
  async function firstStep(
    w: OtpApiWorld,
    app: CandidateApp,
    channel: Channel,
    [known, unknown]: [string, string],
  ): Promise<string> {
    w.at(0);
    expectAccepted(await both(askOf(app, channel), known, unknown));
    const stateKeys = [
      w.stateKey('password_reset', channel, known),
      w.stateKey('password_reset', channel, unknown),
    ];
    const fields = await Promise.all(
      stateKeys.map(async (key) => (await w.redis.hkeys(key)).sort()),
    );
    expect(fields[0]).toEqual(['expiresAt', 'hash', 'tries']);
    expect(fields[1]).toEqual(fields[0]);
    const ttls = await Promise.all(stateKeys.map((key) => w.redis.ttl(key)));
    expect(Math.abs((ttls[0] ?? 0) - (ttls[1] ?? 0))).toBeLessThanOrEqual(1);
    return w.codeOf(await w.jobOf(known));
  }

  // Steps (2) to (5).
  async function nextSteps(
    w: OtpApiWorld,
    app: CandidateApp,
    channel: Channel,
    [known, unknown]: [string, string],
  ): Promise<void> {
    const ask = askOf(app, channel);
    const check = (code: string) => (recipient: string) =>
      app.post(VERIFY, { purpose: 'password_reset', channel, recipient, code });

    // (2) Request both at T0+10. The wait time refuses both, and the answer does not show it
    // (R1-122): the count of the messages at the end shows it.
    w.at(10);
    expectAccepted(await both(ask, known, unknown));

    // (3) and (4) Verify both with 000001 to 000005, then with 000006.
    for (const code of WRONG) expectInvalid(await both(check(code), known, unknown));

    // (5) Request both at T0+60 to T0+300. W sends the messages of T0 first: at T0+300 their OTPs
    // are expired.
    await w.idle();
    const statuses: number[] = [];
    for (const seconds of [60, 120, 180, 240, 300]) {
      w.at(seconds);
      statuses.push((await both(ask, known, unknown)).status);
    }
    // The limit of 1 hour refuses the last request. The answer does not show it (R1-122).
    expect(statuses).toEqual([202, 202, 202, 202, 202]);
  }

  it.each(['sms', 'email'] as const)('TC-R1-05-91 no account enumeration (%s)', async (channel) => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '10000', OTP_VERIFY_IP_LIMIT: '10000' });
    await w.startW();
    const app = await w.candidate();

    // If the code of the known recipient is a wrong code of the steps, start again with the next
    // pair. The known one of each pair is in D.
    const knownOnes: string[] = [];
    let pair: [string, string] | undefined;
    for (const candidatePair of PAIRS[channel]) {
      w.directory.add(channel, candidatePair[0]);
      knownOnes.push(candidatePair[0]);
      const code = await firstStep(w, app, channel, candidatePair);
      if (!WRONG.includes(code)) {
        pair = candidatePair;
        break;
      }
    }
    if (pair === undefined) throw new Error('each pair has a wrong code');
    await nextSteps(w, app, channel, pair);

    await w.idle();
    const sent = channel === 'sms' ? w.fs.sent : w.fe.sent;
    const other = channel === 'sms' ? w.fe.sent : w.fs.sent;
    const address = (known: string) => (channel === 'sms' ? `+91${known}` : known);
    expect(other).toHaveLength(0);
    // 5 accepted requests for the known one of the pair, 1 for each known one before it.
    expect(sent).toHaveLength(5 + knownOnes.length - 1);
    for (const message of sent) expect(knownOnes.map(address)).toContain(message.to);
    expect(sent.filter((message) => message.to === address(pair[0]))).toHaveLength(5);
  });

  // R1-06 (TC-R1-06-68): the same steps with the real directory of the OTP service. The known
  // numbers are accounts in candidate_account. The real directory knows only mobile numbers (a
  // password reset uses the mobile number, owner answer Q5), so this run is for sms.
  it('TC-R1-05-91 no account enumeration (sms) (real directory)', async () => {
    const w = world();
    w.configure({ OTP_IP_LIMIT: '10000', OTP_VERIFY_IP_LIMIT: '10000' });
    await w.startW();
    const app = await w.candidate({ directory: 'real' });

    const knownOnes: string[] = [];
    let pair: [string, string] | undefined;
    for (const candidatePair of PAIRS.sms) {
      const [known] = candidatePair;
      await w.seed({ mobile: known, email: `m${known}@example.test` });
      knownOnes.push(known);
      const code = await firstStep(w, app, 'sms', candidatePair);
      if (!WRONG.includes(code)) {
        pair = candidatePair;
        break;
      }
    }
    if (pair === undefined) throw new Error('each pair has a wrong code');
    await nextSteps(w, app, 'sms', pair);

    // TC-R1-05-18: only the known numbers get a message.
    await w.idle();
    expect(w.fe.sent).toHaveLength(0);
    expect(w.fs.sent).toHaveLength(5 + knownOnes.length - 1);
    for (const message of w.fs.sent) expect(knownOnes.map((k) => `+91${k}`)).toContain(message.to);
    expect(w.fs.sent.filter((message) => message.to === `+91${pair[0]}`)).toHaveLength(5);
  });
});
