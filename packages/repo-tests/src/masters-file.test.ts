// R1-12 (owner answer Q7 and the owner answers on the masters of 2026-12-09): the real masters
// file `masters/v1.json` is a file that the loader accepts. It has the current states with their
// ISO 3166-2:IN codes, and the districts, subdivisions, police stations and commissionerates of
// West Bengal from the masters of the legacy system.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMastersFile } from '@prb/profile';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const FILE = join(repoRoot, 'masters/v1.json');

describe('the real masters file', () => {
  it('the loader accepts masters/v1.json', () => {
    const lists = parseMastersFile(readFileSync(FILE, 'utf8'));
    expect(lists.state).toHaveLength(36);
    expect(lists.commissionerate).toHaveLength(20);
    expect(lists.district).toHaveLength(23);
    expect(lists.subdivision).toHaveLength(68);
    expect(lists.police_station).toHaveLength(537);
    expect(lists.police_station.filter((row) => row.commissionerate !== null)).toHaveLength(237);
  });

  it('the states are the 28 states and 8 union territories with their current ISO codes', () => {
    const lists = parseMastersFile(readFileSync(FILE, 'utf8'));
    const codes = lists.state.map((row) => row.code);
    expect(codes).toContain('IN-WB');
    expect(codes).toContain('IN-LA');
    expect(codes).toContain('IN-DH');
    // The codes of the ISO change of 2023-11-23.
    for (const code of ['IN-CG', 'IN-OD', 'IN-TS', 'IN-UK']) expect(codes).toContain(code);
    for (const code of ['IN-CT', 'IN-OR', 'IN-TG', 'IN-UT', 'IN-DN', 'IN-DD']) {
      expect(codes).not.toContain(code);
    }
    expect(lists.state.every((row) => row.active)).toBe(true);
  });

  it('each district has a subdivision and each subdivision has a police station', () => {
    const lists = parseMastersFile(readFileSync(FILE, 'utf8'));
    const withSubdivision = new Set(lists.subdivision.map((row) => row.parent));
    const withStation = new Set(lists.police_station.map((row) => row.parent));
    for (const row of lists.district) expect(withSubdivision, row.code).toContain(row.code);
    for (const row of lists.subdivision) expect(withStation, row.code).toContain(row.code);
  });

  it('no police station name ends with "PS" and no name has extra white space', () => {
    const lists = parseMastersFile(readFileSync(FILE, 'utf8'));
    for (const row of [
      ...lists.commissionerate,
      ...lists.district,
      ...lists.subdivision,
      ...lists.police_station,
    ]) {
      expect(row.nameEn, row.code).toBe(row.nameEn.replace(/\s+/g, ' ').trim());
    }
    for (const row of lists.police_station) {
      expect(row.nameEn, row.code).not.toMatch(/\bPSs?\.?$/);
    }
  });
});
