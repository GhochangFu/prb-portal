import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadDriveConfig, loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import { setAt } from './support/edit.js';
import type { FileCopy, JsonObject } from './support/edit.js';

type Change = (config: JsonObject) => void;

const FIXTURES = new URL('./fixtures/', import.meta.url);
const PATH = 'drives/test_min/v1.json';

function fixture(): JsonObject {
  return JSON.parse(readFileSync(new URL('minimal.json', FIXTURES), 'utf8')) as JsonObject;
}

/** The fixture with the fields `gender` (`pick_list`) and `class_x_year` (`number`). */
function withFields(): JsonObject {
  const config = fixture();
  const form = (config.rules as JsonObject).form as JsonObject;
  (form.fields as unknown[]).push(
    {
      id: 'gender',
      section: 'main',
      type: 'pick_list',
      label: { en: 'Gender', bn: 'লিঙ্গ' },
      required: true,
      options: [
        { code: 'M', label: { en: 'Male', bn: 'পুরুষ' } },
        { code: 'F', label: { en: 'Female', bn: 'মহিলা' } },
      ],
    },
    {
      id: 'class_x_year',
      section: 'main',
      type: 'number',
      label: { en: 'Year of Class X', bn: 'দশম শ্রেণির বছর' },
      required: true,
      min: 1970,
      max: 2023,
      decimals: 0,
    },
  );
  return config;
}

function copyOf(config: JsonObject): FileCopy {
  return { bytes: new TextEncoder().encode(JSON.stringify(config)), path: PATH };
}

function load(copy: FileCopy): DriveConfigResult {
  return loadDriveConfig(copy.bytes, copy.path);
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors;
}

function err(path: string, code: string, params: Record<string, unknown> = {}) {
  return { path, code, params };
}

/** A change that sets each path to its value. */
function set(values: Record<string, unknown>): Change {
  return (config) => {
    for (const [path, value] of Object.entries(values)) {
      setAt(config, path, value);
    }
  };
}

/** The fixture with 2 more fields, after the change. */
function changed(change: Change): FileCopy {
  const config = withFields();
  change(config);
  return copyOf(config);
}

const TWO_ITEMS = {
  items: [
    { id: 'a', en: 'First.', bn: 'প্রথম।' },
    { id: 'b', en: 'Second.', bn: 'দ্বিতীয়।' },
  ],
};

describe('TC-R1-16-01 the new optional lists load', () => {
  it('TC-R1-16-01 the new optional lists load', () => {
    // (a) the fixture with no change
    const source = new Uint8Array(readFileSync(new URL('minimal.json', FIXTURES)));
    const a = loadDriveConfig(source, PATH);
    expect(errorsOf(a)).toStrictEqual([]);
    if (!a.ok) {
      return;
    }
    expect(a.facts.previewChecklist).toBeNull();
    expect(a.facts.declaration).toBeNull();
    expect(a.canonicalText).toBe(readFileSync(new URL('minimal.canonical.json', FIXTURES), 'utf8'));
    expect(a.contentHash).toBe(
      readFileSync(new URL('minimal.sha256', FIXTURES), 'utf8').trim().slice(0, 64),
    );

    // (b) a checklist keeps its order
    const b = load(changed(set({ previewChecklist: ['dob', 'gender', 'class_x_year'] })));
    expect(errorsOf(b)).toStrictEqual([]);
    expect(b.ok && b.facts.previewChecklist).toStrictEqual(['dob', 'gender', 'class_x_year']);
    expect(b.ok && b.facts.declaration).toBeNull();

    // (c) a declaration keeps the order of the items and both languages
    const c = load(changed(set({ declaration: TWO_ITEMS })));
    expect(errorsOf(c)).toStrictEqual([]);
    expect(c.ok && c.facts.declaration).toStrictEqual(TWO_ITEMS);
    expect(c.ok && c.facts.previewChecklist).toBeNull();
    if (c.ok) {
      expect(Object.isFrozen(c.facts.declaration)).toBe(true);
      const again = loadDriveConfigText(c.canonicalText);
      expect(again.ok && again.facts).toStrictEqual(c.facts);
    }

    // (d) the pseudo IDs `name` and `post`
    const d = load(changed(set({ previewChecklist: ['name', 'post', 'dob'] })));
    expect(errorsOf(d)).toStrictEqual([]);
    expect(d.ok && d.facts.previewChecklist).toStrictEqual(['name', 'post', 'dob']);
  });
});

describe('TC-R1-16-02 the check refuses a bad checklist or declaration', () => {
  it.each([
    ['a', set({ previewChecklist: [] }), err('previewChecklist', 'invalid_value')],
    [
      'b',
      set({ previewChecklist: ['xyz'] }),
      err('previewChecklist[0]', 'unknown_field', { field: 'xyz' }),
    ],
    [
      'c',
      set({ previewChecklist: ['gender', 'gender'] }),
      err('previewChecklist[1]', 'duplicate_id', { id: 'gender' }),
    ],
    [
      'd',
      set({ previewChecklist: ['photo'] }),
      err('previewChecklist[0]', 'reserved_id', { id: 'photo' }),
    ],
    [
      'e',
      set({ declaration: { items: [{ id: 'a', en: 'First.' }] } }),
      err('declaration.items[0].bn', 'missing'),
    ],
    [
      'f',
      set({ declaration: { items: [{ id: 'a', en: '', bn: 'প্রথম।' }] } }),
      err('declaration.items[0].en', 'missing_label'),
    ],
    ['g', set({ previewChecklist: 'gender' }), err('previewChecklist', 'invalid_value')],
  ])(
    'TC-R1-16-02 (%s) the check refuses a bad checklist or declaration',
    (_case, change, error) => {
      expect(errorsOf(load(changed(change)))).toStrictEqual([error]);
    },
  );
});

describe('R1-16 P1 a form section cannot have the ID preview or submitted', () => {
  it.each(['preview', 'submitted', 'uploads'])(
    'R1-16 P1 a form section cannot have the ID preview or submitted (%s)',
    (id) => {
      const config = fixture();
      const form = (config.rules as JsonObject).form as JsonObject;
      (form.sections as unknown[]).push({ id, title: { en: 'Extra', bn: 'অতিরিক্ত' } });
      expect(errorsOf(load(copyOf(config)))).toStrictEqual([
        err('rules.form.sections[1].id', 'reserved_id', { id }),
      ]);
    },
  );
});

describe('R1-16 the other limits of the 2 keys', () => {
  const item = (id: string, en = 'Text.', bn = 'লেখা।') => ({ id, en, bn });
  const fieldIds = ['dob', 'gender', 'class_x_year', 'name', 'post'];
  const tooMany = Array.from({ length: 41 }, (_, index) => fieldIds[index % 5] ?? 'dob');
  it.each([
    ['41 entries', set({ previewChecklist: tooMany }), err('previewChecklist', 'invalid_value')],
    [
      '21 items',
      set({ declaration: { items: Array.from({ length: 21 }, (_, i) => item(`i${String(i)}`)) } }),
      err('declaration.items', 'invalid_value'),
    ],
    [
      'an item ID A',
      set({ declaration: { items: [item('A')] } }),
      err('declaration.items[0].id', 'invalid_value'),
    ],
    [
      '2 items with the ID a',
      set({ declaration: { items: [item('a'), item('a')] } }),
      err('declaration.items[1].id', 'duplicate_id', { id: 'a' }),
    ],
    [
      'a text of 2001 code points',
      set({ declaration: { items: [item('a', 'x'.repeat(2001))] } }),
      err('declaration.items[0].en', 'too_long', { max: 2000 }),
    ],
    [
      'a key text in an item',
      set({ declaration: { items: [{ ...item('a'), text: 'More.' }] } }),
      err('declaration.items[0].text', 'unknown_key'),
    ],
    [
      'a key of the declaration that is not items',
      set({ declaration: { ...TWO_ITEMS, title: 'Declaration' } }),
      err('declaration.title', 'unknown_key'),
    ],
    ['a declaration that is a list', set({ declaration: [] }), err('declaration', 'invalid_value')],
    ['no items', set({ declaration: {} }), err('declaration.items', 'missing')],
    [
      'an item that is a text',
      set({ declaration: { items: ['a'] } }),
      err('declaration.items[0]', 'invalid_value'),
    ],
    [
      'an item with no id',
      set({ declaration: { items: [{ en: 'Text.', bn: 'লেখা।' }] } }),
      err('declaration.items[0].id', 'missing'),
    ],
    [
      'a text with a space at an end',
      set({ declaration: { items: [item('a', 'Text. ')] } }),
      err('declaration.items[0].en', 'invalid_value'),
    ],
    [
      'a text that is a number',
      set({ declaration: { items: [item('a', 'Text.', 5 as unknown as string)] } }),
      err('declaration.items[0].bn', 'invalid_value'),
    ],
    [
      'an entry that is not a text',
      set({ previewChecklist: ['dob', 7] }),
      err('previewChecklist[1]', 'invalid_value'),
    ],
    [
      'the entry signature',
      set({ previewChecklist: ['signature'] }),
      err('previewChecklist[0]', 'reserved_id', { id: 'signature' }),
    ],
  ])('R1-16 the other limits of the 2 keys: %s', (_case, change, error) => {
    expect(errorsOf(load(changed(change)))).toStrictEqual([error]);
  });

  it('R1-16 the other limits of the 2 keys: 40 entries and 20 items load', () => {
    const forty = Array.from({ length: 40 }, (_, index) => `f${String(index)}`);
    const config = fixture();
    const form = (config.rules as JsonObject).form as JsonObject;
    for (const id of forty) {
      (form.fields as unknown[]).push({
        id,
        section: 'main',
        type: 'number',
        label: { en: 'Number', bn: 'সংখ্যা' },
        required: false,
        min: 0,
        max: 9,
        decimals: 0,
      });
    }
    setAt(config, 'previewChecklist', forty);
    setAt(config, 'declaration', {
      items: Array.from({ length: 20 }, (_, i) => item(`i${String(i)}`, 'x'.repeat(2000))),
    });
    expect(errorsOf(load(copyOf(config)))).toStrictEqual([]);
  });

  it('R1-16 the other limits of the 2 keys: no field check when the fields are not a list', () => {
    const config = withFields();
    setAt(config, 'rules.form.fields', 'none');
    setAt(config, 'previewChecklist', ['xyz']);
    const errors = errorsOf(load(copyOf(config))) as { path: string }[];
    expect(errors.some((error) => error.path.startsWith('previewChecklist'))).toBe(false);
  });
});
