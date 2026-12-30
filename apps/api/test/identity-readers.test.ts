// The readers of the name and the date of birth after a change of the candidate (R1-152): the
// password rule and the identity check of a contact change request use the new values at once.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  sendCodes,
  PERSON_1,
  expectNoNewCodes,
  openFor,
  postCodes,
  seedA1,
  useContactRequestWorld,
  at,
  DAY,
} from './contact-request-world.js';
import { ACC, P1, expectError } from './account-world.js';
import { PERS1, PROFILE } from './profile-world.js';

const world = useContactRequestWorld();

const NAME = 'NILIMA SARKAR';
const DOB = '1999-02-01';
const PASSWORD = '/candidate/v1/account/password';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the readers of the name and the date of birth', () => {
  it('TC-R1-152-20 the password rule and the contact request use the new values', async () => {
    const w = world();
    // The drive connections of the API read this setting.
    vi.stubEnv('CENTRAL_DATABASE_URL', w.pg.appUrl);
    const a1 = await seedA1(w);
    await openFor(w, a1, 'both');
    at(w, DAY);
    const c = await w.c();
    const cookie = await w.login(c, a1.mobile, P1);
    const res = await c.send('put', `${PROFILE}/personal`, {
      cookie,
      body: { version: 0, ...PERS1, name: NAME, dateOfBirth: DOB },
    });
    expect(res.status, res.text).toBe(200);

    for (const part of ['nilima-sarkar', '01-02-1999']) {
      const changed = await c.send('put', PASSWORD, {
        cookie,
        body: { currentPassword: P1, newPassword: `Blue-${part}-River-77` },
      });
      expectError(changed, 422, 'password_personal_data');
    }

    // The old date gives the same answer as a wrong one, and no code goes out.
    const old = await postCodes(c, PERSON_1);
    expect(old.status).toBe(202);
    expect(old.text).toBe(ACC);
    await expectNoNewCodes(w);
    const sent = await sendCodes(w, c, { ...PERSON_1, dateOfBirth: DOB });
    expect(sent.mobileCode).toMatch(/^[0-9]{6}$/);
  });
});
