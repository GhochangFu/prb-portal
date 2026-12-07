// Review Focus 5 of the build plan for R1-05: "OTP abuse: many requests for one mobile number or
// from one IP address, and guesses".
import { describe, expect, it } from 'vitest';
import { IPA, IPB, REQUEST, expectAccepted, expectLimited, useOtpApiWorld } from './otp-world.js';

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
    w.at(300);
    const mobileLimited = await app.post(REQUEST, sms('9876500001'), '198.51.100.6');
    expectLimited(mobileLimited, 3300);
    await w.idle();
    expect(w.fs.sent.map((message) => message.to)).toEqual(Array(5).fill('+919876500001'));

    // Part 2: many requests from 1 IP address for 30 mobile numbers.
    w.at(0);
    for (let n = 9876550000; n < 9876550030; n += 1) {
      expectAccepted(await app.post(REQUEST, sms(String(n)), IPA));
    }
    expectLimited(await app.post(REQUEST, sms('9876550030'), IPA), 600);
    expectAccepted(await app.post(REQUEST, sms('9876550030'), IPB));
    await w.idle();

    // Part 3: a new IP window.
    w.at(600);
    expectAccepted(await app.post(REQUEST, sms('9876550031'), IPA));
  });
});
