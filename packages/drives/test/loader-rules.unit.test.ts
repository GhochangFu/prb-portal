import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import { edited, getAt, removeAt, setAt } from './support/edit.js';
import type { JsonObject } from './support/edit.js';

const CODE = 'kp_cons_2024';

function loadWith(change: (config: JsonObject) => void): DriveConfigResult {
  const copy = edited(CODE, change);
  return loadDriveConfig(copy.bytes, copy.path);
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors;
}

describe('TC-R1-10-13 rule errors with their path', () => {
  it('TC-R1-10-13 gives all 4 errors, in the order of the path', () => {
    const result = loadWith((config) => {
      setAt(config, 'closesAt', '2024-02-30T23:59:59+05:30');
      setAt(config, 'rules.age.bands[0].maxYears', 101);
      setAt(config, 'rules.fee.rows[0].applicationFee', -1);
      setAt(config, 'rules.form.fields[2].type', 'sql');
    });
    expect(result.ok).toBe(false);
    expect(errorsOf(result)).toEqual([
      { path: 'closesAt', code: 'invalid_datetime', params: {} },
      { path: 'rules.age.bands[0].maxYears', code: 'invalid_value', params: {} },
      { path: 'rules.fee.rows[0].applicationFee', code: 'invalid_value', params: {} },
      { path: 'rules.form.fields[2].type', code: 'unknown_part', params: { value: 'sql' } },
    ]);
  });

  it.each([[[]], [null], ['rules'], [7]])(
    'TC-R1-10-13 "rules": %j gives invalid_value',
    (value) => {
      expect(
        errorsOf(
          loadWith((config) => {
            setAt(config, 'rules', value);
          }),
        ),
      ).toEqual([{ path: 'rules', code: 'invalid_value', params: {} }]);
    },
  );

  it('TC-R1-10-13 an error of the root of the rules gets the path rules', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'rules.schemaVersion', 2);
        }),
      ),
    ).toEqual([{ path: 'rules.schemaVersion', code: 'invalid_value', params: {} }]);
  });
});

describe('TC-R1-10-14 no SQL text and no procedure name as a part', () => {
  it('TC-R1-10-14 (a) an unknown key of the rules', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'rules.validateDOB', 'Get_ValidateDOB_SI24');
        }),
      ),
    ).toEqual([{ path: 'rules.validateDOB', code: 'unknown_key', params: {} }]);
  });

  it('TC-R1-10-14 (b) the operator exec', () => {
    const result = loadWith((config) => {
      expect(getAt(config, 'rules.eligibility.rules[0].id')).toBe('domicile_ur');
      setAt(config, 'rules.eligibility.rules[0].check.op', 'exec');
    });
    expect(errorsOf(result)).toEqual([
      {
        path: 'rules.eligibility.rules[0].check.op',
        code: 'unknown_part',
        params: { value: 'exec' },
      },
    ]);
  });

  it('TC-R1-10-14 (c) a document with the key applicableFor', () => {
    const result = loadWith((config) => {
      setAt(config, 'rules.documents', [
        {
          id: 'photo',
          label: { en: 'Photo', bn: 'ছবি' },
          applicableFor: 'select 1 from MST_DocToUpload',
        },
      ]);
    });
    expect(errorsOf(result)).toEqual([
      { path: 'rules.documents[0].applicableFor', code: 'unknown_key', params: {} },
    ]);
    expect(JSON.stringify(result)).not.toContain('select');
  });

  it('TC-R1-10-14 (d) the field type procedure', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'rules.form.fields[0].type', 'procedure');
        }),
      ),
    ).toEqual([
      {
        path: 'rules.form.fields[0].type',
        code: 'unknown_part',
        params: { value: 'procedure' },
      },
    ]);
  });

  it('TC-R1-10-14 (e) a label with a procedure name is a text', () => {
    const label = { en: 'EXEC Get_ValidateDOB_SI24', bn: 'পরীক্ষা' };
    const result = loadWith((config) => {
      setAt(config, 'rules.form.fields[0].label', label);
    });
    expect(errorsOf(result)).toEqual([]);
    expect(result.ok && result.rules.form.fields[0]?.label).toEqual(label);
  });
});

describe('TC-R1-10-15 the e-Sahaj switch and charge', () => {
  const rows = ['rules.fee.rows[0]', 'rules.fee.rows[1]'];

  it('TC-R1-10-15 (a) the switch on, each row with the charge', () => {
    const result = loadWith((config) => {
      setAt(config, 'esahaj', { enabled: true, chargePaise: 2300 });
      for (const row of rows) {
        setAt(config, `${row}.channels`, { online: 0, esahaj: 2300 });
      }
    });
    expect(errorsOf(result)).toEqual([]);
    expect(result.ok && result.facts.esahaj).toEqual({ enabled: true, chargePaise: 2300 });
  });

  it('TC-R1-10-15 (b) another charge in a row', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'rules.fee.rows[1].channels.esahaj', 2000);
        }),
      ),
    ).toEqual([
      {
        path: 'rules.fee.rows[1].channels.esahaj',
        code: 'esahaj_channel_mismatch',
        params: { expected: 2300 },
      },
    ]);
  });

  it('TC-R1-10-15 (c) a row without the channel esahaj', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          removeAt(config, 'rules.fee.rows[0].channels.esahaj');
        }),
      ),
    ).toEqual([
      {
        path: 'rules.fee.rows[0].channels',
        code: 'esahaj_channel_mismatch',
        params: { expected: 2300 },
      },
    ]);
  });

  it('TC-R1-10-15 (d) the switch off, the rows still with esahaj', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'esahaj.enabled', false);
        }),
      ),
    ).toEqual([
      { path: 'rules.fee.rows[0].channels.esahaj', code: 'esahaj_channel_mismatch', params: {} },
      { path: 'rules.fee.rows[1].channels.esahaj', code: 'esahaj_channel_mismatch', params: {} },
    ]);
  });

  it('TC-R1-10-15 (e) the switch off, charge 0, rows only online', () => {
    const result = loadWith((config) => {
      setAt(config, 'esahaj', { enabled: false, chargePaise: 0 });
      for (const row of rows) {
        setAt(config, `${row}.channels`, { online: 0 });
      }
    });
    expect(errorsOf(result)).toEqual([]);
    expect(result.ok && result.facts.esahaj).toEqual({ enabled: false, chargePaise: 0 });
  });

  it('TC-R1-10-15 (f) a row without online', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          removeAt(config, 'rules.fee.rows[1].channels.online');
        }),
      ),
    ).toEqual([{ path: 'rules.fee.rows[1].channels.online', code: 'missing', params: {} }]);
  });

  it.each([-1, 23.5, 100000001, '2300'])('TC-R1-10-15 (g) chargePaise %j', (value) => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'esahaj.chargePaise', value);
        }),
      ),
    ).toEqual([{ path: 'esahaj.chargePaise', code: 'invalid_value', params: {} }]);
  });

  it('TC-R1-10-15 (h) the largest charge', () => {
    const result = loadWith((config) => {
      setAt(config, 'esahaj.chargePaise', 100000000);
      for (const row of rows) {
        setAt(config, `${row}.channels.esahaj`, 100000000);
      }
    });
    expect(errorsOf(result)).toEqual([]);
  });

  it('TC-R1-10-15 (i) enabled "yes"', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'esahaj.enabled', 'yes');
        }),
      ),
    ).toEqual([{ path: 'esahaj.enabled', code: 'invalid_value', params: {} }]);
  });

  it('TC-R1-10-15 (j) a channel other than online and esahaj', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'rules.fee.rows[0].channels.challan', 3600);
        }),
      ),
    ).toEqual([{ path: 'rules.fee.rows[0].channels.challan', code: 'unknown_key', params: {} }]);
  });

  it('TC-R1-10-15 channels that are not an object give only the error of the rules', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'rules.fee.rows[0].channels', 5);
        }),
      ),
    ).toEqual([{ path: 'rules.fee.rows[0].channels', code: 'invalid_value', params: {} }]);
  });

  it('TC-R1-10-15 esahaj that is not an object, and an unknown key of esahaj', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'esahaj', true);
        }),
      ),
    ).toEqual([{ path: 'esahaj', code: 'invalid_value', params: {} }]);
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'esahaj.code', 'ES');
        }),
      ),
    ).toEqual([{ path: 'esahaj.code', code: 'unknown_key', params: {} }]);
  });
});
