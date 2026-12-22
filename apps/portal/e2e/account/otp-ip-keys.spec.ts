// The IP limit of the OTP service on the e2e stack (R1-71, decision P9): after a sign-up step with
// an OTP request and a verify, the Redis of the stack has only key names of the IP limit with the
// keyed hash of the address, and no value or key name has the address.
import { dumpRedis } from '@prb/testing';
import { contextWithIp, signUpToStep2 } from './flows';
import { expect, N1, test } from './support';

const IPA = '203.0.113.7';
const KEYRE = /^otp:ip:(req|verify):[0-9a-f]{64}:\d+$/;

test.describe('the IP hash in the Redis keys of the OTP limit', () => {
  test('TC-R1-71-40 the Redis of the stack has the IP hash and not the address after a sign-up', async ({
    browser,
    world,
    connections,
  }) => {
    // The stack has 2 trusted hops (TRUST_PROXY_HOPS=2): the header of the context is the client.
    const context = await contextWithIp(browser, IPA);
    try {
      const page = await context.newPage();
      // The OTP request, the code of the fake sender and the verify: the page then shows step 2.
      await signUpToStep2(page, world, N1);
      const keys = await connections.redis.keys('otp:ip:*');
      expect(keys.some((key) => key.startsWith('otp:ip:req:'))).toBe(true);
      expect(keys.some((key) => key.startsWith('otp:ip:verify:'))).toBe(true);
      for (const key of keys) expect(key).toMatch(KEYRE);
      expect(await dumpRedis(connections.redis)).not.toContain(IPA);
    } finally {
      await context.close();
    }
  });
});
