// The advisory eligibility of the view after each save (R1-14, guard task): the eligibility rules,
// the age bands with the service rules, the allowed options of a profile value with more than 1
// value set, and the choice fields. An eligibility result never stops a save.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import {
  P1,
  P3,
  P4,
  P5,
  P7,
  P9,
  PROFILE_KEYS,
  SVC_E,
  SVC_H,
  SVC_N,
  T1,
  T2,
  bodyOf,
  draftRow,
  expectInvalid,
  obcSplitEdit,
  saverOf,
  setClock,
  testDrive,
  useDraftWorld,
  withDraft,
} from './draft-world.js';

const world = useDraftWorld();

const DBW = 'wbp_cons_2024';

interface RuleItem {
  ruleId: string;
  outcome: string;
  reason: string | null;
  text: { en: string; bn: string };
  params: Record<string, unknown> | null;
}

function eligibilityOf(res: request.Response): { overall: string; rules: RuleItem[] } {
  return bodyOf(res).eligibility as { overall: string; rules: RuleItem[] };
}

function ruleOf(res: request.Response, ruleId: string): RuleItem | undefined {
  return eligibilityOf(res).rules.find((rule) => rule.ruleId === ruleId);
}

function ruleIdsOf(res: request.Response): string[] {
  return eligibilityOf(res).rules.map((rule) => rule.ruleId);
}

function expectSaved(res: request.Response): void {
  expect(res.status, res.text).toBe(200);
}

describe('the advisory eligibility of the view after a save', () => {
  it('TC-R1-14-31 the eligibility rules of the drive; a result does not stop a save', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p9 = await withDraft(w, c, P9);
    const p1 = await withDraft(w, c, P1);

    // (a)
    const a = await saverOf(c, p9.cookie, DBW).save('service', SVC_H(3, 0, 0));
    expectSaved(a);
    expect(eligibilityOf(a).overall).toBe('not_eligible');
    expect(ruleOf(a, 'service_group_wb')?.outcome).toBe('does_not_meet');
    expect((await draftRow(w, DBW, p9.id))?.field_values).toMatchObject({ service_group: 'H' });

    const draft = saverOf(c, p1.cookie, DBW);
    // (b)
    const b = await draft.save('service', { ...SVC_N, nco: true });
    expectSaved(b);
    expect(ruleOf(b, 'nco_wb')?.outcome).toBe('meets');
    expect(eligibilityOf(b).overall).toBe('eligible');

    // (c)
    const msp = (from: string, to: string): Record<string, unknown> => ({
      ...SVC_N,
      msp: true,
      msp_from: from,
      msp_to: to,
    });
    const c1 = await draft.save('service', msp('2020-12-31', '2023-06-01'));
    expectSaved(c1);
    expect(ruleOf(c1, 'msp_from_min')?.outcome).toBe('does_not_meet');
    expect(eligibilityOf(c1).overall).toBe('not_eligible');
    const c2 = await draft.save('service', msp('2021-01-01', '2023-06-01'));
    expectSaved(c2);
    expect(ruleOf(c2, 'msp_from_min')?.outcome).toBe('meets');
    const c3 = await draft.save('service', msp('2021-06-01', '2024-01-01'));
    expectSaved(c3);
    expect(ruleOf(c3, 'msp_to_max')?.outcome).toBe('meets');
    expect(eligibilityOf(c3).overall).toBe('eligible');
    const c4 = await draft.save('service', msp('2021-06-01', '2024-01-02'));
    expectSaved(c4);
    expect(ruleOf(c4, 'msp_to_max')?.outcome).toBe('does_not_meet');
    expect((await draftRow(w, DBW, p1.id))?.field_values).toMatchObject({ msp_to: '2024-01-02' });
  });

  it('TC-R1-14-32 the age bands with the service rules', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p5 = await withDraft(w, c, P5);
    const draft = saverOf(c, p5.cookie, DBW);
    const years = (limits: string): string => `Age on 1 January 2024: ${limits} years`;

    // (a) and (b): the months and days are not read.
    for (const values of [SVC_H(2, 11, 29), SVC_H(2, 0, 0)]) {
      const res = await draft.save('service', values);
      expectSaved(res);
      expect(ruleOf(res, 'age')).toMatchObject({
        outcome: 'meets',
        text: { en: years('18 to 40') },
      });
      expect(ruleOf(res, 'min_service')).toMatchObject({
        outcome: 'does_not_meet',
        params: { years: 3 },
      });
      expect(eligibilityOf(res).overall).toBe('not_eligible');
    }
    // (c)
    const cRes = await draft.save('service', SVC_H(3, 0, 0));
    expectSaved(cRes);
    for (const ruleId of ['age', 'min_service', 'min_age_after_service']) {
      expect(ruleOf(cRes, ruleId)?.outcome, ruleId).toBe('meets');
    }
    expect(ruleOf(cRes, 'min_age_after_service')?.params).toStrictEqual({ years: 18 });
    expect(eligibilityOf(cRes).overall).toBe('eligible');
    // (d)
    const d = await draft.save('service', SVC_H(15, 0, 0));
    expectSaved(d);
    expect(ruleOf(d, 'min_age_after_service')?.outcome).toBe('meets');
    // (e)
    const e = await draft.save('service', SVC_H(16, 0, 0));
    expectSaved(e);
    expect(ruleOf(e, 'min_age_after_service')?.outcome).toBe('does_not_meet');
    expect(eligibilityOf(e).overall).toBe('not_eligible');
    // (f)
    const f = await draft.save('service', { ...SVC_H(3, 0, 0), service_group: 'C' });
    expectSaved(f);
    expect(ruleOf(f, 'age')).toMatchObject({ outcome: 'meets', text: { en: years('18 to 35') } });
    // (g)
    const g = await draft.save('service', SVC_N);
    expectSaved(g);
    expect(ruleOf(g, 'age')).toMatchObject({
      outcome: 'does_not_meet',
      reason: 'over_age',
      text: { en: years('18 to 30') },
    });
    // (h)
    const h = await draft.save('service', SVC_E);
    expectSaved(h);
    expect(ruleOf(h, 'age')).toMatchObject({ outcome: 'meets', text: { en: years('18 to 40') } });
    expect(ruleIdsOf(h)).not.toContain('min_service');

    // (i) P1: the normal band wins.
    const p1 = await withDraft(w, c, P1);
    const i = await saverOf(c, p1.cookie, DBW).save('service', SVC_H(2, 0, 0));
    expectSaved(i);
    expect(ruleOf(i, 'age')).toMatchObject({ outcome: 'meets', text: { en: years('18 to 30') } });
    expect(ruleIdsOf(i)).not.toContain('min_service');
    expect(ruleIdsOf(i)).not.toContain('min_age_after_service');
    expect(eligibilityOf(i).overall).toBe('eligible');
  });

  it('TC-R1-14-33 a profile value with 2 value sets: the form asks it, with the values of the sets', async () => {
    const w = world();
    setClock(w, T1);
    await testDrive(w, 't_obc_split_2024', obcSplitEdit);
    const c = await w.c();
    const p7 = await withDraft(w, c, P7, 't_obc_split_2024');
    const draft = saverOf(c, p7.cookie, 't_obc_split_2024');

    // (a)
    const a = await draft.read();
    expect(a.status, a.text).toBe(200);
    const view = bodyOf(a);
    expect(view.values).not.toHaveProperty('category');
    expect(view.fromProfile).toStrictEqual(PROFILE_KEYS.filter((id) => id !== 'category'));
    expect((view.allowedOptions as Record<string, unknown>).category).toStrictEqual(['A', 'B']);

    // (b) to (e)
    const b = await draft.save('personal', { category: 'A' });
    expectSaved(b);
    expect((bodyOf(b).values as Record<string, unknown>).category).toBe('A');
    for (const category of ['G', 'O']) {
      expectInvalid(await draft.save('personal', { category }), [
        { fieldId: 'category', code: 'not_in_list' },
      ]);
    }
    const e = await draft.save('personal', { category: 'B' });
    expectSaved(e);
    expect((bodyOf(e).values as Record<string, unknown>).category).toBe('B');

    // (f) wbp_cons_2024 has O: the category comes from the profile.
    const wbp = saverOf(c, p7.cookie, DBW);
    expect((await wbp.start()).status).toBe(201);
    expectInvalid(await wbp.save('personal', { category: 'A' }), [
      { fieldId: 'category', code: 'from_profile' },
    ]);
  });

  it('TC-R1-14-36 the choice fields of the post and the department', async () => {
    const w = world();
    setClock(w, T1);
    let c = await w.c();
    const p3 = await withDraft(w, c, P3, 'wbp_si_2024');
    const p4 = await withDraft(w, c, P4, 'wbp_si_2024');
    const si3 = saverOf(c, p3.cookie, 'wbp_si_2024');
    const si4 = saverOf(c, p4.cookie, 'wbp_si_2024');

    // The band of the age rule depends on the answer departmental: without it, the age rule and
    // the overall result are unknown (depends_on_form). So P3 answers the department first.
    expectSaved(await si3.save('department', { departmental: false }));
    // (a) and (b)
    const a = await si3.save('post', { post_option: 'AB', paper_language: 'BN' });
    expectSaved(a);
    expect(ruleOf(a, 'post_gender')?.outcome).toBe('does_not_meet');
    expect(eligibilityOf(a).overall).toBe('not_eligible');
    const b = await si3.save('post', { post_option: 'UB', paper_language: 'BN' });
    expectSaved(b);
    expect(ruleIdsOf(b)).not.toContain('post_gender');
    expect(eligibilityOf(b).overall).toBe('eligible');
    // (c)
    const cRes = await si4.save('post', { post_option: 'AB', paper_language: 'NE' });
    expectSaved(cRes);
    expect(ruleOf(cRes, 'post_gender')?.outcome).toBe('meets');
    // (d)
    for (const attempts of [0, 3]) {
      expectSaved(
        await si4.save('department', { departmental: true, previous_attempts: attempts }),
      );
    }
    expectInvalid(await si4.save('department', { departmental: true, previous_attempts: 4 }), [
      { fieldId: 'previous_attempts', code: 'above_max', params: { max: 3 } },
    ]);
    // (e)
    expectSaved(await si4.save('department', { departmental: false, previous_attempts: 2 }));
    expect((await draftRow(w, 'wbp_si_2024', p4.id))?.field_values).not.toHaveProperty(
      'previous_attempts',
    );

    // (f) kp_si_2023 at T2.
    setClock(w, T2);
    c = await w.c();
    const cookie = await w.login(c, p3.mobile, p3.password);
    const kp = saverOf(c, cookie, 'kp_si_2023');
    expect((await kp.start()).status).toBe(201);
    expectInvalid(await kp.save('post', { post_option: 'ALL3', paper_language: 'BN' }), [
      { fieldId: 'post_pref_2', code: 'required' },
    ]);
    const f = await kp.save('post', {
      post_option: 'ALL3',
      paper_language: 'BN',
      post_pref_2: 'SGT',
    });
    expectSaved(f);
    expect(ruleOf(f, 'post_gender')?.outcome).toBe('does_not_meet');
  });
});
