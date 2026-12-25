// The audit acceptance test of the candidate account (R1-36): the flows of R1-06 run over HTTP, and
// the recorder compares each request with the audit log and the catalog.
import { describe, expect, it } from 'vitest';
import {
  PASSWORD,
  registrationFlow,
  resetAndChangeFlow,
  sendOf,
  sessionCookie,
  solutionOf,
  type FlowContext,
} from './account-flows.js';
import { P2, P3, P4, SESSION, SESSION_EXTEND, useAccountWorld } from './account-world.js';
import { useAcceptance } from './audit-acceptance-world.js';

const world = useAccountWorld();
const log = useAcceptance('account', () => world().pg);

const WRONG_LOGINS = 5; // the 5th sets a delay (R1-46)

describe('the functions of the candidate account in the audit log', () => {
  it('TC-R1-36-04 (a) registration, log-in, reset, contact change, password change and log out', async () => {
    const w = world();
    await w.startW();
    const o = await w.o();
    const app = await w.c();
    const c = sendOf(app);
    let clock = 0;
    const pause = (seconds: number): Promise<void> => {
      clock += seconds;
      w.at(clock);
      return Promise.resolve();
    };
    const ctx: FlowContext = { w, c, o: sendOf(o), pause };

    const { registrationNumber, cookie } = await registrationFlow(ctx);
    expect((await c('get', SESSION, { cookie })).status).toBe(200);
    expect((await c('post', SESSION_EXTEND, { cookie })).status).toBe(204);

    // The wrong log-ins that set a delay. The reset clears it: 2 events of the reset.
    for (let n = 1; n <= WRONG_LOGINS; n += 1) {
      const botCheck = await solutionOf(c, 'login');
      const body = { login: registrationNumber, password: P2, botCheck };
      expect((await c('post', SESSION, { body })).status).toBe(401);
    }
    const flow = await resetAndChangeFlow(ctx, registrationNumber);

    const changed = await c('put', PASSWORD, {
      cookie: flow.cookie,
      body: { currentPassword: P3, newPassword: P4 },
    });
    expect(changed.status, changed.text).toBe(204);
    expect(sessionCookie(changed)).not.toBe(flow.cookie);

    expect((await c('get', '/candidate/v1/meta')).status).toBe(200);
    expect((await c('get', '/health')).status).toBe(200);
  });

  it('TC-R1-36-04 (b) each function of the account is proved', () => {
    log.expectAreaProved();
  });
});
