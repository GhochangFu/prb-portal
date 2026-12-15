// The read of an application draft (R1-14): GET /candidate/v1/drives/:driveCode/application. The
// form comes from the recorded configuration; the 5 profile values come from the profile; the
// claims and the choices are never filled in.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { expectError } from './account-world.js';
import { driveFile } from './drive-list-world.js';
import {
  P1,
  P3,
  P4,
  P6,
  P7,
  P8,
  P9,
  PROFILE_KEYS,
  T1,
  T2,
  bodyOf,
  cand,
  driveJson,
  expectNothingWritten,
  readDraft,
  setClock,
  start,
  useDraftWorld,
  withDraft,
} from './draft-world.js';
import { withoutUuids } from './helpers.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';

// The keys that a view never has (TC-R1-14-12).
const FORBIDDEN_KEYS = [
  'age',
  'bands',
  'rows',
  'documents',
  'content',
  'contentHash',
  'bandId',
  'limits',
  'valuesUsed',
  'when',
  'check',
];

// Each key of a JSON value, at each depth.
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) keysOf(item, out);
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      out.push(key);
      keysOf(item, out);
    }
  }
  return out;
}

describe('the read of an application draft', () => {
  it('TC-R1-14-11 a read of a drive with no draft gives 404 draft_not_found', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, DBW);
    await expectNothingWritten(w, async () => {
      const res = await readDraft(c, p1.cookie, 'wbp_si_2024');
      expectError(res, 404, 'draft_not_found');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(withoutUuids(res.text)).not.toContain('1995');
    });
  });

  it('TC-R1-14-12 the form of the view is the form of the configuration', async () => {
    const w = world();
    setClock(w, T1);
    let c = await w.c();
    const p1 = await cand(w, c, P1);
    const views: [string, Record<string, unknown>][] = [];
    for (const code of ['kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024']) {
      expect((await start(c, p1.cookie, code)).status).toBe(201);
      const res = await readDraft(c, p1.cookie, code);
      expect(res.status).toBe(200);
      views.push([code, bodyOf(res)]);
    }
    // P1 is over the age limit of kp_si_2023 (27 on 1 January 2023): the start refuses an
    // advisory not_eligible (lead decision L6), so the test uses P4 (born 1998) for this drive.
    const p4 = await cand(w, c, P4);
    setClock(w, T2);
    c = await w.c();
    const cookie = await w.login(c, p4.mobile, p4.password);
    expect((await start(c, cookie, 'kp_si_2023')).status).toBe(201);
    const old = await readDraft(c, cookie, 'kp_si_2023');
    expect(old.status).toBe(200);
    views.push(['kp_si_2023', bodyOf(old)]);

    for (const [code, view] of views) {
      const file = await driveJson(code);
      const rules = file.rules as { form: unknown };
      expect(view.form, code).toStrictEqual(rules.form);
      // The Bengali labels are the same NFC bytes as in the file.
      const raw = await readFile(driveFile(code));
      const form = view.form as { fields: { label: { bn: string } }[] };
      for (const field of form.fields) {
        expect(field.label.bn).toBe(field.label.bn.normalize('NFC'));
        expect(raw.includes(Buffer.from(field.label.bn))).toBe(true);
      }
      // No part of the configuration other than the form, the upload limits (R1-15) and the
      // documents with their conditions (R1-60).
      const rest = Object.fromEntries(
        Object.entries(view).filter(
          ([key]) => !['form', 'uploads', 'files', 'documents'].includes(key),
        ),
      );
      const files = view.files as { slot: string; state: string }[];
      expect(files.map((file) => file.slot).slice(0, 2), code).toEqual(['photo', 'signature']);
      expect(
        files.every((file) => file.state === 'missing'),
        code,
      ).toBe(true);
      for (const key of keysOf(rest)) expect(FORBIDDEN_KEYS, `${code} ${key}`).not.toContain(key);
      const fee = view.fee as Record<string, unknown> | null;
      if (fee !== null) expect(Object.keys(fee)).toEqual(['onlinePaise']);
    }
  });

  it('TC-R1-14-13 the profile values of the view', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const claims = [
      'service_group',
      'nco',
      'msp',
      'msp_from',
      'msp_to',
      'service_years',
      'departmental',
      'post_option',
      'paper_language',
    ];
    const viewOf = async (cookie: string, code: string): Promise<Record<string, unknown>> => {
      const res = await readDraft(c, cookie, code);
      expect(res.status).toBe(200);
      const view = bodyOf(res);
      expect(view.fromProfile).toStrictEqual(PROFILE_KEYS);
      expect(view.allowedOptions).toStrictEqual({});
      const values = view.values as Record<string, unknown>;
      for (const key of claims) expect(Object.keys(values), key).not.toContain(key);
      expect(Object.values(values)).not.toContain('A');
      expect(Object.values(values)).not.toContain('B');
      return view;
    };

    const p3 = await withDraft(w, c, P3, DBW);
    expect(((await viewOf(p3.cookie, DBW)).values as Record<string, unknown>).gender).toBe('F');

    const p6 = await withDraft(w, c, P6, DBW);
    const v6 = await viewOf(p6.cookie, DBW);
    expect((v6.values as Record<string, unknown>).gender).toBe('T');
    expect(v6.visibleFields).toContain('tg_declaration');

    const p7 = await withDraft(w, c, P7, DBW);
    expect((await viewOf(p7.cookie, DBW)).values).toMatchObject({ category: 'O', ews: false });

    const p8 = await withDraft(w, c, P8, DBW);
    expect((await viewOf(p8.cookie, DBW)).values).toMatchObject({ category: 'G', ews: true });
    expect((await start(c, p8.cookie, 'wbp_si_2024')).status).toBe(201);
    expect((await viewOf(p8.cookie, 'wbp_si_2024')).values).toMatchObject({
      category: 'E',
      ews: true,
    });

    const p9 = await withDraft(w, c, P9, DBW);
    expect((await viewOf(p9.cookie, DBW)).values).toMatchObject({ domicile_state: '10' });
  });
});
