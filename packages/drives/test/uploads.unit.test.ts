// The upload rules of a drive (R1-15): `uploads` in the file, `facts.uploads`, the limits of a
// document and the compare view.
import { describe, expect, it } from 'vitest';
import {
  LEGACY_UPLOADS,
  canonicalText,
  compareDriveConfigs,
  describeConfigChanges,
  documentUploadRule,
  loadDriveConfig,
} from '../src/index.js';
import type { DriveConfigResult, Json } from '../src/index.js';
import { getAt, removeAt, setAt } from './support/edit.js';
import type { JsonObject } from './support/edit.js';
import { driveBytes, drivePath, driveText } from './support/files.js';
import { docsDrive, fileOf, signOldDrive, uploadDrive } from './support/upload-drives.js';

const CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;

/** The content hashes of the 4 published files before R1-15 (also in `v1.report.json`). */
const HASHES: Record<(typeof CODES)[number], string> = {
  kp_si_2023: '41ba8d1a10ff3eb01eca6742b4f4aff7f812738301ee7acdc91136d7759208a2',
  kp_cons_2024: 'f4b9846f2f3f8c63aa8319d3475088fcce12a361c22002cb4cc330f53a41385d',
  wbp_si_2024: '0c207641755a6b6962d994676cab3a5e098de2e377252387c0433821eaca651f',
  wbp_cons_2024: '4378fcb9bb43e52a2fade97fc0b680aadb20920c32aff46f762bc423fb92e889',
};

const LEGACY = {
  photo: {
    contentTypes: ['image/jpeg'],
    minBytes: 10240,
    maxBytes: 51200,
    widthPx: 138,
    heightPx: 177,
  },
  signature: {
    contentTypes: ['image/jpeg'],
    minBytes: 10240,
    maxBytes: 30720,
    widthPx: 350,
    heightPx: 90,
  },
  documents: { contentTypes: ['application/pdf'], minBytes: 102400, maxBytes: 307200 },
};

type Loaded = DriveConfigResult & { ok: true };

function load(config: JsonObject): DriveConfigResult {
  const file = fileOf(config);
  return loadDriveConfig(file.bytes, file.path);
}

function loaded(config: JsonObject): Loaded {
  const result = load(config);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  return result;
}

function errorsOf(config: JsonObject): { path: string; code: string; params: unknown }[] {
  const result = load(config);
  if (result.ok) {
    throw new Error('the file is ok');
  }
  return result.errors;
}

/** `t_upload_2024` with 1 change. */
function withChange(change: (config: JsonObject) => void): JsonObject {
  const config = uploadDrive();
  change(config);
  return config;
}

function one(config: JsonObject, path: string, code: string, params: unknown = {}): void {
  expect(errorsOf(config)).toStrictEqual([{ path, code, params }]);
}

describe('uploads of the published files', () => {
  it.each(CODES)(
    'TC-R1-15-01 the published file %s keeps its text and hash and gets the legacy defaults',
    (code) => {
      const result = loadDriveConfig(driveBytes(code), drivePath(code));
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }
      expect(result.contentHash).toBe(HASHES[code]);
      expect(result.canonicalText).toBe(canonicalText(JSON.parse(driveText(code)) as Json));
      expect(result.canonicalText).not.toContain('"uploads"');
      expect(result.facts.uploads).toStrictEqual(LEGACY);
      expect(result.facts.uploads).toBe(LEGACY_UPLOADS);
    },
  );

  it('TC-R1-15-01 the legacy defaults are frozen', () => {
    expect(LEGACY_UPLOADS).toStrictEqual(LEGACY);
    for (const part of [LEGACY_UPLOADS, LEGACY_UPLOADS.photo, LEGACY_UPLOADS.signature]) {
      expect(Object.isFrozen(part)).toBe(true);
    }
    expect(Object.isFrozen(LEGACY_UPLOADS.documents)).toBe(true);
    for (const list of [
      LEGACY_UPLOADS.photo.contentTypes,
      LEGACY_UPLOADS.signature.contentTypes,
      LEGACY_UPLOADS.documents.contentTypes,
    ]) {
      expect(Object.isFrozen(list)).toBe(true);
    }
  });
});

describe('uploads in a file', () => {
  it('TC-R1-15-02 a file with uploads gives its limits in bytes', () => {
    const upload = loaded(uploadDrive());
    expect(upload.facts.uploads).toStrictEqual(LEGACY);
    const old = loaded(signOldDrive());
    expect(old.facts.uploads.signature).toStrictEqual({
      contentTypes: ['image/jpeg'],
      minBytes: 5120,
      maxBytes: 20480,
      widthPx: 350,
      heightPx: 63,
    });
    const same = loaded(
      withChange((config) => {
        setAt(config, 'uploads.photo.minKb', 20);
        setAt(config, 'uploads.photo.maxKb', 20);
      }),
    );
    expect(same.facts.uploads.photo.minBytes).toBe(20480);
    expect(same.facts.uploads.photo.maxBytes).toBe(20480);
    expect(upload.canonicalText).toContain('"uploads"');
    const without = uploadDrive();
    removeAt(without, 'uploads');
    expect(upload.contentHash).not.toBe(loaded(without).contentHash);
  });
});

describe('a bad uploads key', () => {
  const allowedDocuments = ['application/pdf', 'image/jpeg'];
  const cases: [string, (config: JsonObject) => void, string, string, unknown?][] = [
    [
      '(a)',
      (c) => {
        setAt(c, 'uploads.photo.minKb', 0);
      },
      'uploads.photo.minKb',
      'below_min',
      { min: 1 },
    ],
    [
      '(b)',
      (c) => {
        setAt(c, 'uploads.photo.minKb', 51);
        setAt(c, 'uploads.photo.maxKb', 50);
      },
      'uploads.photo',
      'min_above_max',
    ],
    [
      '(c)',
      (c) => {
        setAt(c, 'uploads.photo.maxKb', 2049);
      },
      'uploads.photo.maxKb',
      'above_max',
      { max: 2048 },
    ],
    [
      '(d)',
      (c) => {
        setAt(c, 'uploads.photo.widthPx', 31);
      },
      'uploads.photo.widthPx',
      'below_min',
      { min: 32 },
    ],
    [
      '(e)',
      (c) => {
        setAt(c, 'uploads.photo.heightPx', 2001);
      },
      'uploads.photo.heightPx',
      'above_max',
      { max: 2000 },
    ],
    [
      '(f)',
      (c) => {
        setAt(c, 'uploads.photo.minKb', 10.5);
      },
      'uploads.photo.minKb',
      'invalid_value',
    ],
    [
      '(g)',
      (c) => {
        setAt(c, 'uploads.photo.minKb', '10');
      },
      'uploads.photo.minKb',
      'invalid_value',
    ],
    [
      '(h)',
      (c) => {
        setAt(c, 'uploads.photo.contentTypes', ['image/png']);
      },
      'uploads.photo.contentTypes[0]',
      'not_in_list',
      { allowed: ['image/jpeg'] },
    ],
    [
      '(i)',
      (c) => {
        setAt(c, 'uploads.documents.contentTypes', []);
      },
      'uploads.documents.contentTypes',
      'below_min',
      { min: 1 },
    ],
    [
      '(j)',
      (c) => {
        setAt(c, 'uploads.documents.contentTypes', ['application/pdf', 'text/html']);
      },
      'uploads.documents.contentTypes[1]',
      'not_in_list',
      { allowed: allowedDocuments },
    ],
    [
      '(k)',
      (c) => {
        setAt(c, 'uploads.photo.dpi', 300);
      },
      'uploads.photo.dpi',
      'unknown_key',
    ],
    [
      '(l)',
      (c) => {
        removeAt(c, 'uploads.signature');
      },
      'uploads.signature',
      'missing',
    ],
    [
      '(m)',
      (c) => {
        setAt(c, 'uploads', null);
      },
      'uploads',
      'invalid_value',
    ],
    [
      '(n)',
      (c) => {
        setAt(c, 'rules.form.sections[3]', {
          id: 'uploads',
          title: { en: 'Uploads', bn: 'আপলোড' },
        });
      },
      'rules.form.sections[3].id',
      'reserved_id',
      { id: 'uploads' },
    ],
  ];

  it.each(cases)('TC-R1-15-03 %s gives 1 error', (_name, change, path, code, params = {}) => {
    const errors = errorsOf(withChange(change));
    expect(errors).toStrictEqual([{ path, code, params }]);
    for (const error of errors) {
      for (const value of Object.values(error.params as Record<string, unknown>)) {
        expect(JSON.stringify(value).length).toBeLessThanOrEqual(64);
      }
    }
  });

  it('TC-R1-15-03 more keys: a repeat, a non-list and a key that is not an object', () => {
    one(
      withChange((c) => {
        setAt(c, 'uploads.documents.contentTypes', ['image/jpeg', 'image/jpeg']);
      }),
      'uploads.documents.contentTypes[1]',
      'duplicate',
    );
    one(
      withChange((c) => {
        setAt(c, 'uploads.photo.contentTypes', 'image/jpeg');
      }),
      'uploads.photo.contentTypes',
      'invalid_value',
    );
    one(
      withChange((c) => {
        setAt(c, 'uploads.photo', 5);
      }),
      'uploads.photo',
      'invalid_value',
    );
    one(
      withChange((c) => {
        setAt(c, 'uploads.extra', 1);
      }),
      'uploads.extra',
      'unknown_key',
    );
    one(
      withChange((c) => {
        removeAt(c, 'uploads.photo.widthPx');
      }),
      'uploads.photo.widthPx',
      'missing',
    );
  });

  it('TC-R1-15-03 accepts the limits of the format', () => {
    const minimum = loaded(
      withChange((c) => {
        setAt(c, 'uploads.photo.minKb', 1);
      }),
    );
    expect(minimum.facts.uploads.photo.minBytes).toBe(1024);
    const maximum = loaded(
      withChange((c) => {
        setAt(c, 'uploads.photo.maxKb', 2048);
      }),
    );
    expect(maximum.facts.uploads.photo.maxBytes).toBe(2_097_152);
    const pixels = loaded(
      withChange((c) => {
        setAt(c, 'uploads.photo.widthPx', 32);
        setAt(c, 'uploads.photo.heightPx', 2000);
      }),
    );
    expect(pixels.facts.uploads.photo.widthPx).toBe(32);
    expect(pixels.facts.uploads.photo.heightPx).toBe(2000);
  });
});

describe('limits of a document', () => {
  function docsWith(change: (exsm: Record<string, unknown>) => void): JsonObject {
    const config = docsDrive();
    change(getAt(config, 'rules.documents[3]') as Record<string, unknown>);
    return config;
  }

  it('TC-R1-15-04 a document has its own limits or the default', () => {
    const result = loaded(docsDrive());
    const documents = result.rules.documents;
    expect(documents).toHaveLength(4);
    for (const document of documents.slice(0, 3)) {
      expect(documentUploadRule(result.facts.uploads, document)).toStrictEqual({
        contentTypes: ['application/pdf'],
        minBytes: 102400,
        maxBytes: 307200,
      });
    }
    const exsm = documents[3];
    if (exsm === undefined) {
      throw new Error('no document');
    }
    expect(documentUploadRule(result.facts.uploads, exsm)).toStrictEqual({
      contentTypes: ['application/pdf', 'image/jpeg'],
      minBytes: 51200,
      maxBytes: 512000,
    });
  });

  it('TC-R1-15-04 the file default is used for a document with 1 key', () => {
    const result = loaded(
      withChange((c) => {
        setAt(c, 'rules.documents', [{ id: 'a_doc', label: { en: 'A', bn: 'এ' }, maxKb: 200 }]);
      }),
    );
    const document = result.rules.documents[0];
    if (document === undefined) {
      throw new Error('no document');
    }
    expect(documentUploadRule(result.facts.uploads, document)).toStrictEqual({
      contentTypes: ['application/pdf'],
      minBytes: 102400,
      maxBytes: 204800,
    });
  });

  it('TC-R1-15-04 a bad limit is refused at the document', () => {
    one(
      docsWith((d) => {
        d.contentTypes = ['image/png'];
      }),
      'rules.documents[3].contentTypes[0]',
      'not_in_list',
      { allowed: ['application/pdf', 'image/jpeg'] },
    );
    one(
      docsWith((d) => {
        d.contentTypes = ['application/pdf', 'application/pdf'];
      }),
      'rules.documents[3].contentTypes[1]',
      'duplicate',
    );
    one(
      docsWith((d) => {
        d.maxPages = 3;
      }),
      'rules.documents[3].maxPages',
      'unknown_key',
    );
    one(
      docsWith((d) => {
        d.id = 'Exsm-Cert';
      }),
      'rules.documents[3].id',
      'invalid_value',
    );
    const reference = errorsOf(
      docsWith((d) => {
        d.requiredIf = { op: 'eq', field: 'zz_unknown', value: 'E' };
      }),
    );
    expect(reference).toHaveLength(1);
    expect(reference[0]?.path).toMatch(/^rules\.documents\[3\]\.requiredIf/);
  });

  it('TC-R1-15-04 (P4) 1 key is compared with the default of the file', () => {
    one(
      docsWith((d) => {
        delete d.maxKb;
        d.minKb = 400;
      }),
      'rules.documents[3]',
      'min_above_max',
    );
    one(
      docsWith((d) => {
        delete d.minKb;
        d.maxKb = 50;
      }),
      'rules.documents[3]',
      'min_above_max',
    );
    // Both keys: 1 error of the rules package only.
    one(
      docsWith((d) => {
        d.minKb = 400;
        d.maxKb = 300;
      }),
      'rules.documents[3]',
      'min_above_max',
    );
    // A key inside the default is fine.
    expect(
      load(
        docsWith((d) => {
          delete d.maxKb;
          d.minKb = 300;
        }),
      ).ok,
    ).toBe(true);
  });
});

describe('compare view of the upload rules', () => {
  it('TC-R1-15-06 the compare view shows a change of a limit', () => {
    const one1 = loaded(uploadDrive(1));
    const two = loaded(uploadDrive(2));
    const compared = compareDriveConfigs(one1, two);
    expect(compared.ok).toBe(true);
    if (!compared.ok) {
      return;
    }
    expect(compared.changes.map((change) => change.path).sort()).toStrictEqual([
      'rules.version',
      'uploads.photo.maxKb',
      'version',
    ]);
    const view = describeConfigChanges(one1, two);
    if (!view.ok) {
      throw new Error(view.code);
    }
    expect(view.identical).toBe(false);
    expect(view.sections.form).toStrictEqual([
      { path: 'uploads.photo.maxKb', item: 'uploads', change: 'changed', old: 50, new: 60 },
    ]);
    for (const name of ['dates', 'eligibility', 'fees', 'other'] as const) {
      expect(view.sections[name]).toStrictEqual([]);
    }
  });

  it('TC-R1-15-06 a document limit is in the group of the document', () => {
    const before = loaded(docsDrive());
    const copy = docsDrive();
    setAt(copy, 'rules.documents[2].maxKb', 400);
    const after = loaded(copy);
    const view = describeConfigChanges(before, after);
    if (!view.ok) {
      throw new Error(view.code);
    }
    expect(view.sections.form).toStrictEqual([
      { path: 'rules.documents[2].maxKb', item: 'document msp_cert', change: 'added', new: 400 },
    ]);
    expect(view.identical).toBe(false);
  });

  it.each(CODES)('TC-R1-15-06 the published file %s with itself has no change', (code) => {
    const result = loadDriveConfig(driveBytes(code), drivePath(code));
    const view = describeConfigChanges(result, result);
    expect(view).toMatchObject({ ok: true, identical: true });
  });
});
