import { describe, expect, it } from 'vitest';
import { compareDriveConfigs, describeConfigChanges, loadDriveConfigText } from '../src/index.js';
import type { ChangeSection, DriveConfigResult } from '../src/index.js';
import { loadDriveConfig } from '../src/loader.js';
import { edited, getAt, setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';
import { drivePath, driveText } from './support/files.js';
import {
  LSI,
  PL,
  SEAT_DRIVE,
  SI,
  k1,
  pickList,
  sm1,
  sm1Matrix,
  sm1Posts,
  so1,
} from './support/seat-matrix.js';

const CODE = 'kp_cons_2024';
const CODES = ['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'] as const;
const SECTIONS: ChangeSection[] = ['dates', 'eligibility', 'form', 'fees', 'other'];

function loaded(text: string): DriveConfigResult & { ok: true } {
  const result = loadDriveConfigText(text);
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  return result;
}

/** The committed `v1` of a drive (K1 for `kp_cons_2024`, W1 for `wbp_cons_2024`). */
function v1(code: string = CODE): DriveConfigResult & { ok: true } {
  return loaded(driveText(code));
}

/** A copy of `v1` as version 2, with the change. `rules.version` changes as in `corrigendum()`. */
function copyOf(
  change: (config: JsonObject) => void,
  code: string = CODE,
): DriveConfigResult & { ok: true } {
  const config = JSON.parse(driveText(code)) as JsonObject;
  setAt(config, 'version', 2);
  setAt(config, 'rules.version', `${code}.v2`);
  change(config);
  return loaded(`${JSON.stringify(config, null, 2)}\n`);
}

/**
 * A result whose canonical text has a change that the loader refuses (an entry with no `id`). The
 * view reads only the canonical text and the drive code, so the test needs no valid file.
 */
function unchecked(change: (config: JsonObject) => void): DriveConfigResult {
  const result = v1();
  const config = JSON.parse(result.canonicalText) as JsonObject;
  change(config);
  return { ...result, canonicalText: JSON.stringify(config) };
}

function indexOfId(config: JsonObject, listPath: string, id: string): number {
  const list = getAt(config, listPath) as { id: string }[];
  const index = list.findIndex((entry) => entry.id === id);
  if (index < 0) {
    throw new Error(`no entry ${id}`);
  }
  return index;
}

/** The opening date-time of a copy, 1 year earlier (the loader keeps the order of the dates). */
function earlier(config: JsonObject): string {
  const text = String(getAt(config, 'opensAt'));
  return `${String(Number(text.slice(0, 4)) - 1)}${text.slice(4)}`;
}

function committedConfig(code: string = CODE): JsonObject {
  return JSON.parse(driveText(code)) as JsonObject;
}

function textOf(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('not a text');
  }
  return value;
}

function view(a: DriveConfigResult, b: DriveConfigResult) {
  const result = describeConfigChanges(a, b);
  if (!result.ok) {
    throw new Error(result.code);
  }
  return result;
}

describe('describeConfigChanges', () => {
  it('TC-R1-29-27 an age band and a rule check are in the section eligibility', () => {
    const band = indexOfId(committedConfig(), 'rules.age.bands', 'g_mf');
    const k2a = copyOf((config) => {
      setAt(config, `rules.age.bands[${String(band)}].maxYears`, 29);
    });
    const first = view(v1(), k2a);
    expect(first.identical).toBe(false);
    expect(first.sections.eligibility).toStrictEqual([
      {
        path: `rules.age.bands[${String(band)}].maxYears`,
        item: 'age band g_mf',
        change: 'changed',
        old: 30,
        new: 29,
      },
    ]);
    for (const name of SECTIONS.filter((section) => section !== 'eligibility')) {
      expect(first.sections[name], name).toStrictEqual([]);
    }

    const rule = indexOfId(committedConfig(), 'rules.eligibility.rules', 'domicile_ur');
    const eq = copyOf((config) => {
      setAt(config, `rules.eligibility.rules[${String(rule)}].check`, {
        op: 'eq',
        field: 'category',
        value: 'G',
      });
    });
    const base = `rules.eligibility.rules[${String(rule)}].check`;
    expect(view(v1(), eq).sections.eligibility).toStrictEqual([
      { path: `${base}.op`, item: 'rule domicile_ur', change: 'changed', old: 'in', new: 'eq' },
      { path: `${base}.value`, item: 'rule domicile_ur', change: 'added', new: 'G' },
      { path: `${base}.values`, item: 'rule domicile_ur', change: 'removed', old: ['G'] },
    ]);
  });

  it('TC-R1-29-28 form, dates, fees, and a Bengali label', () => {
    const field = indexOfId(committedConfig(), 'rules.form.fields', 'category');
    const k2f = copyOf((config) => {
      setAt(config, `rules.form.fields[${String(field)}].label`, {
        en: 'Social category',
        bn: 'সামাজিক শ্রেণি',
      });
      setAt(config, 'editWindow.maxEdits', 2);
      setAt(config, 'esahaj.chargePaise', 2500);
      // The loader needs the same charge in the e-Sahaj channel of each fee row.
      setAt(config, 'rules.fee.rows[0].channels.esahaj', 2500);
      setAt(config, 'rules.fee.rows[1].channels.esahaj', 2500);
    });
    const result = view(v1(), k2f);
    const label = `rules.form.fields[${String(field)}].label`;
    expect(result.sections.form).toStrictEqual([
      {
        path: `${label}.bn`,
        item: 'field category',
        change: 'changed',
        old: 'শ্রেণি',
        new: 'সামাজিক শ্রেণি',
      },
      {
        path: `${label}.en`,
        item: 'field category',
        change: 'changed',
        old: 'Category',
        new: 'Social category',
      },
    ]);
    const bn = result.sections.form[0];
    expect(Buffer.from(textOf(bn?.old)).equals(Buffer.from('শ্রেণি'))).toBe(true);
    expect(Buffer.from(textOf(bn?.new)).equals(Buffer.from('সামাজিক শ্রেণি'))).toBe(true);
    expect(result.sections.dates).toStrictEqual([
      { path: 'editWindow.maxEdits', item: 'editWindow', change: 'changed', old: 1, new: 2 },
    ]);
    expect(result.sections.fees).toStrictEqual([
      { path: 'esahaj.chargePaise', item: 'esahaj', change: 'changed', old: 2300, new: 2500 },
      {
        path: 'rules.fee.rows[0].channels.esahaj',
        item: 'fee row fee_sc_st',
        change: 'changed',
        old: 2300,
        new: 2500,
      },
      {
        path: 'rules.fee.rows[1].channels.esahaj',
        item: 'fee row fee_full',
        change: 'changed',
        old: 2300,
        new: 2500,
      },
    ]);
    expect(result.sections.eligibility).toStrictEqual([]);
    expect(result.sections.other).toStrictEqual([]);

    const spaces = copyOf((config) => {
      setAt(config, 'names.en', 'KP  Constable / Lady Constable 2024');
    });
    const other = view(v1(), spaces).sections.other;
    expect(other).toHaveLength(1);
    expect(other[0]?.path).toBe('names.en');
    expect(other[0]?.item).toBe('names');
  });

  it('TC-R1-29-31 an error gives a code, equal files are identical', () => {
    const bad: DriveConfigResult = { ok: false, errors: [] };
    expect(describeConfigChanges(bad, v1())).toStrictEqual({ ok: false, code: 'invalid_config' });
    expect(describeConfigChanges(v1(), bad)).toStrictEqual({ ok: false, code: 'invalid_config' });
    expect(describeConfigChanges(v1(), v1('wbp_cons_2024'))).toStrictEqual({
      ok: false,
      code: 'different_drive',
    });
    const same = view(v1(), v1());
    expect(same.identical).toBe(true);
    for (const name of SECTIONS) {
      expect(same.sections[name]).toStrictEqual([]);
    }
    // Only `version` and `rules.version` changed: nothing is shown.
    expect(
      view(
        v1(),
        copyOf(() => undefined),
      ).identical,
    ).toBe(true);
  });

  it('TC-R1-29-31 the items: added and removed list entries, other lists, other paths', () => {
    const config = committedConfig();
    const lastFee = (getAt(config, 'rules.fee.rows') as unknown[]).length - 1;
    const withoutFee = copyOf((c) => {
      (getAt(c, 'rules.fee.rows') as unknown[]).pop();
    });
    const removed = view(v1(), withoutFee).sections.fees;
    expect(removed).toHaveLength(1);
    expect(removed[0]?.path).toBe(`rules.fee.rows[${String(lastFee)}]`);
    expect(removed[0]?.item).toMatch(/^fee row \w+$/);
    expect(removed[0]?.change).toBe('removed');
    // The reverse direction: the entry is read from the second version.
    const added = view(withoutFee, v1()).sections.fees;
    expect(added[0]?.item).toBe(removed[0]?.item);
    expect(added[0]?.change).toBe('added');

    const extra = copyOf((c) => {
      (getAt(c, 'rules.documents') as unknown[]).push({ id: 'photo', label: { en: 'x', bn: 'y' } });
    });
    expect(view(v1(), extra).sections.form[0]?.item).toBe('document photo');

    // A list entry with no string id, and a list that has no id rule.
    const noId = unchecked((c) => {
      (getAt(c, 'rules.documents') as unknown[]).push(7);
    });
    expect(view(v1(), noId).sections.form[0]?.item).toBe('rules.documents 0');
    const section = copyOf((c) => {
      setAt(c, 'rules.form.sections[2].title.en', 'Studies');
    });
    expect(view(v1(), section).sections.form[0]?.item).toBe('rules.form.sections 2');
    const noIdBand = unchecked((c) => {
      (getAt(c, 'rules.age.bands') as unknown[]).push({ minYears: 1 });
    });
    const bandCount = (getAt(committedConfig(), 'rules.age.bands') as unknown[]).length;
    expect(view(v1(), noIdBand).sections.eligibility[0]?.item).toBe(
      `rules.age.bands ${String(bandCount)}`,
    );

    // Dates and the other keys.
    const dates = copyOf((c) => {
      setAt(c, 'opensAt', earlier(c));
      setAt(c, 'advertisementNo', 'X/1');
    });
    const result = view(v1(), dates);
    expect(result.sections.dates.map((entry) => entry.item)).toStrictEqual(['opensAt']);
    expect(result.sections.other.map((entry) => entry.item)).toStrictEqual(['advertisementNo']);
  });

  describe('TC-R1-29-31 no change is lost', () => {
    const edits: [string, (config: JsonObject) => void, ChangeSection][] = [
      [
        'a date',
        (config) => {
          setAt(config, 'opensAt', earlier(config));
        },
        'dates',
      ],
      [
        'an age band limit',
        (config) => {
          const bands = getAt(config, 'rules.age.bands') as { maxYears?: number }[];
          const index = bands.findIndex((band) => band.maxYears !== undefined);
          setAt(config, `rules.age.bands[${String(index)}].maxYears`, 29);
        },
        'eligibility',
      ],
      [
        'an eligibility rule check',
        (config) => {
          setAt(config, 'rules.eligibility.rules[0].check', {
            op: 'eq',
            field: 'category',
            value: 'G',
          });
        },
        'eligibility',
      ],
      [
        'a field label',
        (config) => {
          setAt(config, 'rules.form.fields[0].label.en', 'Birth date');
        },
        'form',
      ],
      [
        'a fee amount',
        (config) => {
          const rows = getAt(config, 'rules.fee.rows') as { applicationFee: number }[];
          const index = rows.findIndex((row) => row.applicationFee > 0);
          setAt(config, `rules.fee.rows[${String(index)}].applicationFee`, 16000);
        },
        'fees',
      ],
      [
        'advertisementNo',
        (config) => {
          setAt(config, 'advertisementNo', 'CHANGED/1');
        },
        'other',
      ],
    ];
    const cases = CODES.flatMap((code) => edits.map((edit) => [code, ...edit] as const));

    it.each(cases)('TC-R1-29-31 %s: %s', (code, _name, change, section) => {
      const a = v1(code);
      const b = copyOf(change, code);
      const copyA = structuredClone(a);
      const copyB = structuredClone(b);
      const raw = compareDriveConfigs(a, b);
      if (!raw.ok) {
        throw new Error(raw.code);
      }
      const first = view(a, b);
      const second = view(a, b);
      expect(first).toStrictEqual(second);
      expect(a).toEqual(copyA);
      expect(b).toEqual(copyB);

      const shown = SECTIONS.flatMap((name) => first.sections[name]);
      expect(shown).toHaveLength(raw.changes.length - 2);
      for (const change of raw.changes) {
        if (change.path === 'version' || change.path === 'rules.version') {
          continue;
        }
        const homes = SECTIONS.filter((name) =>
          first.sections[name].some((entry) => entry.path === change.path),
        );
        expect(homes, change.path).toHaveLength(1);
        expect(homes[0], change.path).toBe(section);
      }
      expect(first.identical).toBe(false);
      for (const name of SECTIONS) {
        for (const entry of first.sections[name]) {
          expect(entry.item.length).toBeGreaterThan(0);
        }
      }
    });
  });
});

describe('TC-R1-11-30 a change of the posts or of the seat matrix shows in the section other', () => {
  function load(copy: FileCopy): DriveConfigResult & { ok: true } {
    const result = loadDriveConfig(copy.bytes, copy.path);
    if (!result.ok) {
      throw new Error(JSON.stringify(result.errors));
    }
    return result;
  }
  const k2 = load(k1(2));
  const sm2 = load(sm1(undefined, 2));
  const sm3 = load(
    sm1((config) => {
      setAt(config, `${SI}.UR.seats`, 39);
      setAt(config, `${SI}.SC.seats`, 23);
    }, 3),
  );

  function sectionsOf(a: DriveConfigResult, b: DriveConfigResult) {
    const view = describeConfigChanges(a, b);
    if (!view.ok) {
      throw new Error(view.code);
    }
    return view;
  }

  function expectNoVersion(view: ReturnType<typeof sectionsOf>): void {
    const paths = SECTIONS.flatMap((section) => view.sections[section].map((c) => c.path));
    expect(paths).not.toContain('version');
    expect(paths).not.toContain('rules.version');
  }

  it('TC-R1-11-30 (K2, SM2) the posts and the seat matrix are added', () => {
    const view = sectionsOf(k2, sm2);
    expect(view.identical).toBe(false);
    expect(view.sections.other).toStrictEqual([
      { path: 'posts', item: 'posts', change: 'added', new: sm1Posts() },
      { path: 'seatMatrix', item: 'seatMatrix', change: 'added', new: sm1Matrix() },
    ]);
    for (const section of ['dates', 'eligibility', 'form', 'fees'] as const) {
      expect(view.sections[section]).toStrictEqual([]);
    }
    expectNoVersion(view);
  });

  it('TC-R1-11-30 (SM2, SM3) a change of the seats has the item seat post si', () => {
    const view = sectionsOf(sm2, sm3);
    expect(view.sections.other).toStrictEqual([
      {
        path: 'seatMatrix.posts[0].vertical.SC.seats',
        item: 'seat post si',
        change: 'changed',
        old: 22,
        new: 23,
      },
      {
        path: 'seatMatrix.posts[0].vertical.UR.seats',
        item: 'seat post si',
        change: 'changed',
        old: 40,
        new: 39,
      },
    ]);
    for (const section of ['dates', 'eligibility', 'form', 'fees'] as const) {
      expect(view.sections[section]).toStrictEqual([]);
    }
    expectNoVersion(view);
  });

  it('TC-R1-11-30 (post) a change of a root post has the item post <code>', () => {
    const changed = load(
      sm1((config) => {
        setAt(config, 'posts[1].total', 21);
        setAt(config, `${LSI}.UR.seats`, 9);
        setAt(config, `${LSI}.UR.byGender.F`, 9);
      }, 2),
    );
    const view = sectionsOf(sm2, changed);
    const items = view.sections.other.map((change) => [change.path, change.item]);
    expect(items).toContainEqual(['posts[1].total', 'post lsi']);
    expect(items).toContainEqual(['seatMatrix.posts[1].vertical.UR.seats', 'seat post lsi']);
    expectNoVersion(view);
  });

  it('TC-R1-11-30 (kind) a change of a horizontal kind has the item horizontal kind <code>', () => {
    const changed = load(
      sm1((config) => {
        setAt(config, 'seatMatrix.horizontalKinds[1].names.en', 'Civic volunteers');
      }, 2),
    );
    const view = sectionsOf(sm2, changed);
    expect(view.sections.other).toStrictEqual([
      {
        path: 'seatMatrix.horizontalKinds[1].names.en',
        item: 'horizontal kind cv',
        change: 'changed',
        old: 'Civic volunteer',
        new: 'Civic volunteers',
      },
    ]);
    expectNoVersion(view);
  });
});

describe('TC-R1-89-19 a change of the cell OBC shows in the section other', () => {
  function load(copy: FileCopy): DriveConfigResult & { ok: true } {
    const result = loadDriveConfig(copy.bytes, copy.path);
    if (!result.ok) {
      throw new Error(JSON.stringify(result.errors));
    }
    return result;
  }

  function sectionsOf(a: DriveConfigResult, b: DriveConfigResult) {
    const view = describeConfigChanges(a, b);
    if (!view.ok) {
      throw new Error(view.code);
    }
    return view;
  }

  it('TC-R1-89-19 a change of the seats of the cell OBC has the item seat post si', () => {
    const so2 = load(so1(undefined, 2));
    const so3b = load(
      so1((config) => {
        setAt(config, `${SI}.OBC.seats`, 16);
        setAt(config, `${SI}.UR.seats`, 41);
      }, 3),
    );
    const view = sectionsOf(so2, so3b);
    expect(view.sections.other).toStrictEqual([
      {
        path: 'seatMatrix.posts[0].vertical.OBC.seats',
        item: 'seat post si',
        change: 'changed',
        old: 17,
        new: 16,
      },
      {
        path: 'seatMatrix.posts[0].vertical.UR.seats',
        item: 'seat post si',
        change: 'changed',
        old: 40,
        new: 41,
      },
    ]);
    for (const section of ['dates', 'eligibility', 'form', 'fees'] as const) {
      expect(view.sections[section]).toStrictEqual([]);
    }
    const paths = SECTIONS.flatMap((section) => view.sections[section].map((c) => c.path));
    expect(paths).not.toContain('version');
    expect(paths).not.toContain('rules.version');
  });
});

describe('TC-R1-89-20 a later version with the other OBC form', () => {
  function load(copy: FileCopy): DriveConfigResult & { ok: true } {
    const result = loadDriveConfig(copy.bytes, copy.path);
    if (!result.ok) {
      throw new Error(JSON.stringify(result.errors));
    }
    return result;
  }

  function sectionsOf(a: DriveConfigResult, b: DriveConfigResult) {
    const view = describeConfigChanges(a, b);
    if (!view.ok) {
      throw new Error(view.code);
    }
    return view;
  }

  /** K1 with the pick-list PL.O, as version `version`. */
  function pickListCopy(version: number): FileCopy {
    return edited(
      SEAT_DRIVE,
      (config) => {
        setAt(config, 'version', version);
        setAt(config, 'rules.version', `${SEAT_DRIVE}.v${String(version)}`);
        pickList(PL.O)(config);
      },
      drivePath(SEAT_DRIVE, `v${String(version)}.json`),
    );
  }

  const single = {
    si: { seats: 17, horizontal: { msp: 1 } },
    lsi: { seats: 4, byGender: { F: 4 } },
  };
  const splitA = {
    si: { seats: 10, horizontal: { msp: 1 } },
    lsi: { seats: 2, byGender: { F: 2 } },
  };
  const splitB = { si: { seats: 7 }, lsi: { seats: 2, byGender: { F: 2 } } };

  function changes(added: 'single' | 'split') {
    const removed = added === 'single' ? 'split' : 'single';
    const of = (form: 'single' | 'split', key: 'old' | 'new') => {
      const change = key === 'new' ? 'added' : 'removed';
      return form === 'single'
        ? [
            { path: `${SI}.OBC`, item: 'seat post si', change, [key]: single.si },
            { path: `${LSI}.OBC`, item: 'seat post lsi', change, [key]: single.lsi },
          ]
        : [
            { path: `${SI}.OBC-A`, item: 'seat post si', change, [key]: splitA.si },
            { path: `${SI}.OBC-B`, item: 'seat post si', change, [key]: splitB.si },
            { path: `${LSI}.OBC-A`, item: 'seat post lsi', change, [key]: splitA.lsi },
            { path: `${LSI}.OBC-B`, item: 'seat post lsi', change, [key]: splitB.lsi },
          ];
    };
    return [...of(added, 'new'), ...of(removed, 'old')];
  }

  it('TC-R1-89-20 (a) a later version changes the split form to the single form', () => {
    const view = sectionsOf(load(sm1(undefined, 2)), load(so1(undefined, 3)));
    expect(view.sections.other).toHaveLength(6);
    expect(view.sections.other).toEqual(expect.arrayContaining(changes('single')));
    // Owner answer Q4 of #118: the 2 forms have other pick-lists; the other sections show only
    // the change of the pick-list (the same as K1 with and without PL.O).
    const lists = sectionsOf(load(k1(2)), load(pickListCopy(3)));
    expect(lists.sections.other).toStrictEqual([]);
    for (const section of ['dates', 'eligibility', 'form', 'fees'] as const) {
      expect(view.sections[section]).toStrictEqual(lists.sections[section]);
    }
  });

  it('TC-R1-89-20 (b) a later version changes the single form to the split form', () => {
    const view = sectionsOf(load(so1(undefined, 2)), load(sm1(undefined, 3)));
    expect(view.sections.other).toHaveLength(6);
    expect(view.sections.other).toEqual(expect.arrayContaining(changes('split')));
    // Owner answer Q4 of #118: the 2 forms have other pick-lists; the other sections show only
    // the change of the pick-list (the same as K1 with and without PL.O).
    const lists = sectionsOf(load(pickListCopy(2)), load(k1(3)));
    expect(lists.sections.other).toStrictEqual([]);
    for (const section of ['dates', 'eligibility', 'form', 'fees'] as const) {
      expect(view.sections[section]).toStrictEqual(lists.sections[section]);
    }
  });
});
