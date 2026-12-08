// Review Focus 5 of the build plan for R1-05, test `no account enumeration`, step (6): the answer
// time of a password reset does not show whether an account exists. This file runs in the timing
// run of apps/otp (vitest.timing.config.ts, 1 file at a time).
import { describe, expect, it } from 'vitest';
import type { TestContext } from 'vitest';
import { ACC, IPA, REQUEST, VERIFY, useOtpApiWorld } from '../otp-world.js';
import { listen, median, percentile, shuffled, stats, timedPost } from './timing.js';
import type { Timed } from './timing.js';

const world = useOtpApiWorld({ postgres: true });

const GROUP = 50;
const WARM_UP = 10;
const MEDIAN_LIMIT_MS = 20;
const P95_LIMIT_MS = 50;

// The 10-digit numbers from first to first + count - 1.
function numbers(first: number, count: number): string[] {
  return Array.from({ length: count }, (_, index) => String(first + index));
}

const reset = (recipient: string) => ({ purpose: 'password_reset', channel: 'sms', recipient });

interface Item {
  known: boolean;
  recipient: string;
}

// The directory of a run: D of R1-05, or the real directory of R1-06 (accounts in candidate_account).
type DirectoryKind = 'D' | 'real';

describe('no account enumeration (timing)', () => {
  it('TC-R1-05-91 (timing) the answer time does not show an account', async ({ annotate }) => {
    await run('D', 9877100000, annotate);
  });

  it('TC-R1-05-91 (timing) (real directory) the answer time does not show an account', async ({
    annotate,
  }) => {
    await run('real', 9878100000, annotate);
  });
});

// The steps of the test with the directory kind. The numbers start at first (known), first +
// 100000 (unknown) and first + 200000 (warm-up).
async function run(
  kind: DirectoryKind,
  first: number,
  annotate: TestContext['annotate'],
): Promise<void> {
  const w = world();
  w.configure({ OTP_IP_LIMIT: '10000', OTP_VERIFY_IP_LIMIT: '10000' });
  await w.startW();
  const app = await w.candidate({ directory: kind });
  const url = await listen(app);
  const addKnown = async (recipient: string): Promise<void> => {
    if (kind === 'D') w.directory.add('sms', recipient);
    else await w.seed({ mobile: recipient, email: `m${recipient}@example.test` });
  };

  const known = numbers(first, GROUP);
  const unknown = numbers(first + 100000, GROUP);
  for (const recipient of known) await addKnown(recipient);
  const items: Item[] = shuffled([
    ...known.map((recipient) => ({ known: true, recipient })),
    ...unknown.map((recipient) => ({ known: false, recipient })),
  ]);

  // Warm-up: 5 known and 5 unknown numbers.
  for (const [i, recipient] of numbers(first + 200000, WARM_UP).entries()) {
    if (i % 2 === 0) await addKnown(recipient);
    expect((await timedPost(url, REQUEST, reset(recipient), IPA)).text).toBe(ACC);
  }

  // The requests, one after the other.
  const requests = new Map<boolean, Timed[]>([
    [true, []],
    [false, []],
  ]);
  for (const item of items) {
    const answer = await timedPost(url, REQUEST, reset(item.recipient), IPA);
    expect({ status: answer.status, text: answer.text }).toEqual({ status: 202, text: ACC });
    requests.get(item.known)?.push(answer);
  }

  // A wrong code for each known number: a code that is not its real code. No code verifies
  // the state of an unknown number.
  await w.idle();
  const wrong = new Map<string, string>();
  for (const recipient of known) {
    const code = w.codeOf(await w.jobOf(recipient));
    wrong.set(recipient, code === '000000' ? '000001' : '000000');
  }

  // The verifies with a wrong code, one after the other, in a new mixed order.
  const verifies = new Map<boolean, Timed[]>([
    [true, []],
    [false, []],
  ]);
  for (const item of shuffled(items)) {
    const code = wrong.get(item.recipient) ?? '000000';
    const answer = await timedPost(url, VERIFY, { ...reset(item.recipient), code }, IPA);
    expect(answer.status).toBe(422);
    verifies.get(item.known)?.push(answer);
  }

  const times = (group: Map<boolean, Timed[]>, isKnown: boolean) =>
    (group.get(isKnown) ?? []).map((answer) => answer.ms);
  const report = {
    request: { known: stats(times(requests, true)), unknown: stats(times(requests, false)) },
    verify: { known: stats(times(verifies, true)), unknown: stats(times(verifies, false)) },
  };
  await annotate(JSON.stringify(report), 'timing');

  for (const group of [requests, verifies]) {
    const a = times(group, true);
    const b = times(group, false);
    expect(a).toHaveLength(GROUP);
    expect(b).toHaveLength(GROUP);
    expect(Math.abs(median(a) - median(b))).toBeLessThan(MEDIAN_LIMIT_MS);
    expect(Math.abs(percentile(a, 95) - percentile(b, 95))).toBeLessThan(P95_LIMIT_MS);
  }
}
