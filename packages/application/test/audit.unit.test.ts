import { describe, expect, it } from 'vitest';
import { auditValuesOf } from '../src/audit.js';
import { EDU_W, repoDrive } from './support/drives.js';

const CONS = repoDrive('wbp_cons_2024').rules;

describe('auditValuesOf', () => {
  it('TC-R1-14-48 (audit) only the changed fields, with the value before and after', () => {
    const before = { ...EDU_W, service_group: 'N' };
    const after = { ...EDU_W, service_group: 'H', service_years: 3 };
    expect(auditValuesOf(CONS, 'service', before, after)).toStrictEqual({
      oldValue: { section: 'service', values: { service_group: 'N' } },
      newValue: { section: 'service', values: { service_group: 'H', service_years: 3 } },
    });
  });

  it('TC-R1-14-48 (audit) a value that the save removes from another section is recorded', () => {
    // The save of service removes a hidden value of education and a value of a field that the
    // configuration no longer has: both are in the event.
    const before = { service_group: 'N', hs_year: 2013, old_field: 'x' };
    const after = { service_group: 'N' };
    expect(auditValuesOf(CONS, 'service', before, after)).toStrictEqual({
      oldValue: { section: 'service', values: { hs_year: 2013, old_field: 'x' } },
      newValue: { section: 'service', values: {} },
    });
  });

  it('TC-R1-14-48 (audit) no change gives empty values', () => {
    expect(auditValuesOf(CONS, 'education', EDU_W, { ...EDU_W })).toStrictEqual({
      oldValue: { section: 'education', values: {} },
      newValue: { section: 'education', values: {} },
    });
  });
});
