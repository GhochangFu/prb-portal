// No TOTP secret, otpauth URI, TOTP code or recovery code of the admin group in a span (R1-40, lead
// scope). 1 memory handle prb-api-admin for the file.
import { startTelemetry, type TelemetryMemory } from '@prb/telemetry';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { ENROL, ENROL_VERIFY, code, useStaffWorld } from '../staff-world.js';
import { hit, spanText } from './hit.js';

const telemetry = startTelemetry(
  { exporter: 'none', endpoint: null, metricIntervalMs: 60000, warnDisabled: false },
  { serviceName: 'prb-api-admin', exporter: 'memory' },
);
const memory = telemetry.memory as TelemetryMemory;

const world = useStaffWorld();

afterAll(async () => {
  await telemetry.shutdown();
});

beforeEach(() => {
  memory.clear();
});

describe('no TOTP secret in a span', () => {
  it('TC-R1-40-59 no TOTP secret, URI, code or recovery code is in a span', async () => {
    const w = world();
    // 1 super admin with the first password and no 2FA.
    const sa = await w.seedAccount({
      email: 'sa9@prb.example.test',
      name: 'RINA DAS',
      role: 'super_admin',
      enrolled: false,
    });
    const m = await w.m({ telemetry });
    const { res, pending } = await w.step1(m, sa);
    expect(res.status).toBe(200);
    if (pending === undefined) throw new Error('no pending cookie');
    const start = await m.send('post', ENROL, { cookie: pending });
    expect(start.status).toBe(200);
    const { secret: s, otpauthUri: u } = start.body as { secret: string; otpauthUri: string };
    const z = code(s, w.step());
    const verify = await m.send('post', ENROL_VERIFY, { body: { code: z }, cookie: pending });
    expect(verify.status).toBe(200);
    const { recoveryCodes: r } = verify.body as { recoveryCodes: string[] };
    expect(r).toHaveLength(10);

    expect(memory.spans.length).toBeGreaterThan(0);
    for (const span of memory.spans) {
      const text = spanText(span);
      expect(text).not.toContain(s);
      expect(text).not.toContain(u);
      expect(hit(z, text)).toBe(false);
      for (const recovery of r) {
        expect(text).not.toContain(recovery);
        expect(text).not.toContain(recovery.replaceAll('-', ''));
      }
    }
  });
});
