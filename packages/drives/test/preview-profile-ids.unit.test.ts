import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadDriveConfig } from '../src/loader.js';
import type { DriveConfigResult } from '../src/types.js';
import type { JsonObject } from './support/edit.js';

const FIXTURES = new URL('./fixtures/', import.meta.url);
const DRIVES = new URL('../../../drives/', import.meta.url);
const PATH = 'drives/test_min/v1.json';

const PROFILE_LIST = [
  'name',
  'father_name',
  'mother_name',
  'perm_district',
  'perm_police_station',
  'perm_post_office',
  'perm_pin_code',
  'community',
  'gender',
];

/** The fixture with the field `gender` and the given checklist. */
function load(list: string[]): DriveConfigResult {
  const config = JSON.parse(readFileSync(new URL('minimal.json', FIXTURES), 'utf8')) as JsonObject;
  const form = (config.rules as JsonObject).form as JsonObject;
  (form.fields as unknown[]).push({
    id: 'gender',
    section: 'main',
    type: 'pick_list',
    label: { en: 'Gender', bn: 'লিঙ্গ' },
    required: true,
    options: [
      { code: 'M', label: { en: 'Male', bn: 'পুরুষ' } },
      { code: 'F', label: { en: 'Female', bn: 'মহিলা' } },
    ],
  });
  config.previewChecklist = list;
  return loadDriveConfig(new TextEncoder().encode(JSON.stringify(config)), PATH);
}

function errorsOf(result: DriveConfigResult): unknown[] {
  return result.ok ? [] : result.errors;
}

function err(path: string, code: string, params: Record<string, unknown> = {}) {
  return { path, code, params };
}

describe('TC-R1-61-122 the checklist key accepts the profile pseudo IDs', () => {
  it('TC-R1-61-122 (a) the list of 9 entries loads in order', () => {
    const result = load(PROFILE_LIST);
    expect(errorsOf(result)).toStrictEqual([]);
    expect(result.ok && result.facts.previewChecklist).toStrictEqual(PROFILE_LIST);
  });

  it('TC-R1-61-122 (b) perm_state is an unknown field', () => {
    const result = load([...PROFILE_LIST, 'perm_state']);
    expect(errorsOf(result)).toStrictEqual([
      err('previewChecklist[9]', 'unknown_field', { field: 'perm_state' }),
    ]);
  });

  it('TC-R1-61-122 (c) photo is reserved', () => {
    const result = load([...PROFILE_LIST, 'photo']);
    expect(errorsOf(result)).toStrictEqual([
      err('previewChecklist[9]', 'reserved_id', { id: 'photo' }),
    ]);
  });

  it('TC-R1-61-122 (d) a pseudo ID 2 times is a duplicate', () => {
    const result = load(['father_name', 'father_name']);
    expect(errorsOf(result)).toStrictEqual([
      err('previewChecklist[1]', 'duplicate_id', { id: 'father_name' }),
    ]);
  });

  it.each(['kp_cons_2024', 'kp_si_2023', 'wbp_cons_2024', 'wbp_si_2024'])(
    'TC-R1-61-122 (e) the v1 file of %s loads with no previewChecklist',
    (code) => {
      const path = `drives/${code}/v1.json`;
      const bytes = new Uint8Array(readFileSync(new URL(`${code}/v1.json`, DRIVES)));
      const result = loadDriveConfig(bytes, path);
      expect(errorsOf(result)).toStrictEqual([]);
      expect(result.ok && result.facts.previewChecklist).toBeNull();
    },
  );
});
