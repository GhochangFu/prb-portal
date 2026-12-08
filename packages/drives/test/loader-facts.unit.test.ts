import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/loader.js';
import type { DriveConfigResult, DriveFacts } from '../src/types.js';
import { edited, removeAt, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';

const CODE = 'kp_cons_2024';

function load(copy: FileCopy): DriveConfigResult {
  return loadDriveConfig(copy.bytes, copy.path);
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors;
}

function loadWith(change: (config: JsonObject) => void): DriveConfigResult {
  return load(edited(CODE, change));
}

describe('TC-R1-10-09 date-times in IST', () => {
  const values: [unknown, string, string?][] = [
    ['2024-03-01T00:00:01+05:30', 'ok', '2024-02-29T18:30:01.000Z'],
    ['2024-02-29T00:00:00+05:30', 'ok', '2024-02-28T18:30:00.000Z'],
    ['2024-03-01T00:00:01', 'invalid_timezone'],
    ['2024-03-01T00:00:01Z', 'invalid_timezone'],
    ['2024-03-01T00:00:01+00:00', 'invalid_timezone'],
    ['2024-03-01 00:00:01+05:30', 'invalid_datetime'],
    ['2024-02-30T00:00:00+05:30', 'invalid_datetime'],
    ['2023-02-29T00:00:00+05:30', 'invalid_datetime'],
    ['2024-03-01T24:00:00+05:30', 'invalid_datetime'],
    ['2024-03-01T23:59:60+05:30', 'invalid_datetime'],
    ['2024-03-01T00:00:01.000+05:30', 'invalid_datetime'],
    ['', 'invalid_datetime'],
    [1709231401, 'invalid_value'],
  ];

  /** For each key: the other dates, so that the 2 valid values are in a valid order. */
  const keys: [string, Record<string, string>, (facts: DriveFacts) => string | undefined][] = [
    ['opensAt', {}, (facts) => facts.opensAtInstant],
    ['closesAt', { opensAt: '2024-01-01T00:00:00+05:30' }, (facts) => facts.closesAtInstant],
    [
      'editWindow.opensAt',
      { opensAt: '2024-01-01T00:00:00+05:30', closesAt: '2024-01-31T23:59:59+05:30' },
      (facts) => facts.editWindow?.opensAtInstant,
    ],
    [
      'editWindow.closesAt',
      {
        opensAt: '2024-01-01T00:00:00+05:30',
        closesAt: '2024-01-31T23:59:59+05:30',
        'editWindow.opensAt': '2024-02-01T00:00:00+05:30',
      },
      (facts) => facts.editWindow?.closesAtInstant,
    ],
  ];

  const cases = keys.flatMap(([key, others, instantOf]) =>
    values.map(([value, outcome, instant]) => ({
      key,
      others,
      instantOf,
      value,
      outcome,
      instant,
    })),
  );

  it.each(cases)('TC-R1-10-09 $key = $value gives $outcome', (item) => {
    const result = loadWith((config) => {
      for (const [path, value] of Object.entries(item.others)) {
        setAt(config, path, value);
      }
      setAt(config, item.key, item.value);
    });
    if (item.outcome === 'ok') {
      expect(errorsOf(result)).toEqual([]);
      expect(result.ok && item.instantOf(result.facts)).toBe(item.instant);
      expect(result.ok && JSON.stringify(result.facts)).toContain(`"${String(item.value)}"`);
    } else {
      expect(errorsOf(result)).toEqual([{ path: item.key, code: item.outcome, params: {} }]);
    }
  });
});

describe('TC-R1-10-10 the order of the dates', () => {
  it('TC-R1-10-10 (a), (b) closesAt at or before opensAt', () => {
    for (const closesAt of ['2024-03-01T00:00:01+05:30', '2024-03-01T00:00:00+05:30']) {
      expect(
        errorsOf(
          loadWith((config) => {
            setAt(config, 'closesAt', closesAt);
          }),
        ),
      ).toEqual([{ path: 'closesAt', code: 'closes_before_opens', params: {} }]);
    }
  });

  it('TC-R1-10-10 (c) closesAt 1 s after opensAt, no edit window', () => {
    const result = loadWith((config) => {
      setAt(config, 'closesAt', '2024-03-01T00:00:02+05:30');
      removeAt(config, 'editWindow');
    });
    expect(errorsOf(result)).toEqual([]);
    expect(result.ok && result.facts.closesAtInstant).toBe('2024-02-29T18:30:02.000Z');
  });

  it('TC-R1-10-10 (d), (f) the edit window opens at or before closesAt', () => {
    for (const opensAt of ['2024-03-29T23:59:59+05:30', '2024-03-15T00:00:00+05:30']) {
      expect(
        errorsOf(
          loadWith((config) => {
            setAt(config, 'editWindow.opensAt', opensAt);
          }),
        ),
      ).toEqual([{ path: 'editWindow.opensAt', code: 'edit_before_close', params: {} }]);
    }
  });

  it('TC-R1-10-10 (e) the edit window opens 1 s after closesAt', () => {
    const result = loadWith((config) => {
      setAt(config, 'editWindow.opensAt', '2024-03-30T00:00:00+05:30');
    });
    expect(errorsOf(result)).toEqual([]);
  });

  it('TC-R1-10-10 (g) the edit window closes when it opens', () => {
    const result = loadWith((config) => {
      setAt(config, 'editWindow.closesAt', '2024-04-01T00:00:00+05:30');
    });
    expect(errorsOf(result)).toEqual([
      { path: 'editWindow.closesAt', code: 'closes_before_opens', params: {} },
    ]);
  });

  it('TC-R1-10-10 an edit window that is not an object', () => {
    for (const value of [null, [], 'x']) {
      expect(
        errorsOf(
          loadWith((config) => {
            setAt(config, 'editWindow', value);
          }),
        ),
      ).toEqual([{ path: 'editWindow', code: 'invalid_value', params: {} }]);
    }
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'editWindow.days', 7);
        }),
      ),
    ).toEqual([{ path: 'editWindow.days', code: 'unknown_key', params: {} }]);
  });
});

describe('TC-R1-10-11 editWindow.maxEdits', () => {
  it.each([1, 10])('TC-R1-10-11 %j is valid', (value) => {
    const result = loadWith((config) => {
      setAt(config, 'editWindow.maxEdits', value);
    });
    expect(errorsOf(result)).toEqual([]);
    expect(result.ok && result.facts.editWindow?.maxEdits).toBe(value);
  });

  it.each([0, 11, 1.5, '1', null])('TC-R1-10-11 %j is not valid', (value) => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'editWindow.maxEdits', value);
        }),
      ),
    ).toEqual([{ path: 'editWindow.maxEdits', code: 'invalid_value', params: {} }]);
  });
});

describe('TC-R1-10-12 the age reference date', () => {
  it('TC-R1-10-12 (a), (d) the same date in the facts and the rules', () => {
    for (const date of ['2024-01-01', '2024-02-29']) {
      const result = loadWith((config) => {
        setAt(config, 'ageReferenceDate', date);
        setAt(config, 'rules.age.referenceDate', date);
      });
      expect(errorsOf(result)).toEqual([]);
      expect(result.ok && result.facts.ageReferenceDate).toBe(date);
    }
  });

  it('TC-R1-10-12 (b) another date in the facts', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'ageReferenceDate', '2024-01-02');
        }),
      ),
    ).toEqual([
      {
        path: 'ageReferenceDate',
        code: 'reference_date_mismatch',
        params: { rules: '2024-01-01' },
      },
    ]);
  });

  it.each(['2023-02-29', '2024-1-1', '2024-13-01', '2024-01-01T00:00:00+05:30', ''])(
    'TC-R1-10-12 (c), (e) the date %j is not valid',
    (date) => {
      expect(
        errorsOf(
          loadWith((config) => {
            setAt(config, 'ageReferenceDate', date);
          }),
        ),
      ).toEqual([{ path: 'ageReferenceDate', code: 'invalid_date', params: {} }]);
    },
  );

  it('TC-R1-10-12 a date that is not a text', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'ageReferenceDate', 20240101);
        }),
      ),
    ).toEqual([{ path: 'ageReferenceDate', code: 'invalid_value', params: {} }]);
  });

  it('TC-R1-10-12 (f) no rules.age', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          removeAt(config, 'rules.age');
        }),
      ),
    ).toEqual([{ path: 'rules.age', code: 'missing', params: {} }]);
  });
});

describe('TC-R1-10-16 names in English and Bengali', () => {
  const kolkata = 'কলকাতা পুলিশ কনস্টেবল / লেডি কনস্টেবল ২০২৪';

  it('TC-R1-10-16 (a) a Bengali name stays byte-equal', () => {
    const result = loadWith((config) => {
      setAt(config, 'names.bn', kolkata);
    });
    expect(errorsOf(result)).toEqual([]);
    const bn = result.ok ? result.facts.names.bn : '';
    expect(Buffer.from(bn, 'utf8').equals(Buffer.from(kolkata, 'utf8'))).toBe(true);
  });

  it('TC-R1-10-16 (b), (c) 200 and 201 code points', () => {
    const cases: [string, string, boolean][] = [
      ['names.en', 'A'.repeat(200), true],
      ['names.en', 'A'.repeat(201), false],
      ['names.bn', `${'ক্ষ'.repeat(66)}কক`, true],
      ['names.bn', `${'ক্ষ'.repeat(66)}ককক`, false],
    ];
    for (const [key, value, valid] of cases) {
      const result = loadWith((config) => {
        setAt(config, key, value);
      });
      expect(errorsOf(result)).toEqual(
        valid ? [] : [{ path: key, code: 'too_long', params: { max: 200 } }],
      );
    }
  });

  it.each(['', '   '])('TC-R1-10-16 (d) names.en %j gives missing_label', (value) => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'names.en', value);
        }),
      ),
    ).toEqual([{ path: 'names.en', code: 'missing_label', params: {} }]);
  });

  it.each([' KP Constable', 'KP Constable ', 'KP Constable\n'])(
    'TC-R1-10-16 (e) names.en %j gives invalid_value',
    (value) => {
      expect(
        errorsOf(
          loadWith((config) => {
            setAt(config, 'names.en', value);
          }),
        ),
      ).toEqual([{ path: 'names.en', code: 'invalid_value', params: {} }]);
    },
  );

  it('TC-R1-10-16 names that are not texts, and an unknown language', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'names.en', 7);
        }),
      ),
    ).toEqual([{ path: 'names.en', code: 'invalid_value', params: {} }]);
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'names', 'KP');
        }),
      ),
    ).toEqual([{ path: 'names', code: 'invalid_value', params: {} }]);
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'names.hi', 'KP');
        }),
      ),
    ).toEqual([{ path: 'names.hi', code: 'unknown_key', params: {} }]);
  });

  it('TC-R1-10-16 (f) 2 spaces stay', () => {
    const value = 'KP  Constable / Lady Constable 2024';
    const result = loadWith((config) => {
      setAt(config, 'names.en', value);
    });
    expect(result.ok && result.facts.names.en).toBe(value);
  });

  it('TC-R1-10-16 (g), (h) a text that is not NFC', () => {
    const forms: [string, boolean][] = [
      ['কোলকাতা', false],
      ['কোলকাতা', true],
      ['বাড়ি', false],
      ['বাড়ি', true],
    ];
    for (const [value, nfc] of forms) {
      const result = loadWith((config) => {
        setAt(config, 'names.bn', value);
      });
      expect(errorsOf(result)).toEqual(
        nfc ? [] : [{ path: 'names.bn', code: 'not_nfc', params: {} }],
      );
      if (result.ok) {
        expect(result.facts.names.bn).toBe(value);
      }
    }
  });

  it('TC-R1-10-16 a name that is not NFC and too long gives 2 errors, sorted by code', () => {
    const value = `\u0995\u09c7\u09be${'ক'.repeat(198)}`;
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'names.bn', value);
        }),
      ),
    ).toEqual([
      { path: 'names.bn', code: 'not_nfc', params: {} },
      { path: 'names.bn', code: 'too_long', params: { max: 200 } },
    ]);
  });

  it('TC-R1-10-16 (i) a label of the rules that is not NFC', () => {
    const result = loadWith((config) => {
      setAt(config, 'rules.form.fields[0].label.bn', 'কো তারিখ');
    });
    expect(errorsOf(result)).toEqual([
      { path: 'rules.form.fields[0].label.bn', code: 'not_nfc', params: {} },
    ]);
  });
});

describe('TC-R1-10-17 advertisementNo', () => {
  it.each(['KPCONSLADYCONS24', 'KP/CONS/2024-01', 'A'.repeat(64)])(
    'TC-R1-10-17 %j is valid',
    (value) => {
      const result = loadWith((config) => {
        setAt(config, 'advertisementNo', value);
      });
      expect(errorsOf(result)).toEqual([]);
      expect(result.ok && result.facts.advertisementNo).toBe(value);
    },
  );

  it('TC-R1-10-17 65 characters give too_long', () => {
    expect(
      errorsOf(
        loadWith((config) => {
          setAt(config, 'advertisementNo', 'A'.repeat(65));
        }),
      ),
    ).toEqual([{ path: 'advertisementNo', code: 'too_long', params: { max: 64 } }]);
  });

  it.each(['', ' KPCONSLADYCONS24', '<script>', 'কেপি২৪', 7])(
    'TC-R1-10-17 %j gives invalid_value',
    (value) => {
      expect(
        errorsOf(
          loadWith((config) => {
            setAt(config, 'advertisementNo', value);
          }),
        ),
      ).toEqual([{ path: 'advertisementNo', code: 'invalid_value', params: {} }]);
    },
  );
});
