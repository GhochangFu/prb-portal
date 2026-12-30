// Education with marks or grade through the API (R1-61, Task 4): TC-R1-61-44 and -50.
import { describe, expect, it } from 'vitest';
import { expectError } from './account-world.js';
import { expectFieldErrors, expectNoChange, useProfileWorld } from './profile-world.js';
import {
  OLD_ITEMS,
  PIN,
  educationType,
  seedOld,
  startAccount,
  type EducationBodyItem,
} from './legacy-fields-world.js';

const world = useProfileWorld();

describe('education with marks or grade through the API', () => {
  it('TC-R1-61-44 saves marks, a grade or none of the 2, and refuses a value out of range', async () => {
    const w = world();
    const { id, cookie } = await startAccount(w);
    await seedOld(w, id);
    const item = (index: number, changes: Partial<EducationBodyItem>): EducationBodyItem => ({
      ...(OLD_ITEMS[index] as EducationBodyItem),
      ...changes,
    });

    await expectNoChange(w, id, async () => {
      expectFieldErrors(
        await w.put('education', cookie, {
          version: 5,
          items: [item(0, { marks: 100.01 }), item(1, { grade: 'A+' })],
        }),
        [{ path: 'items.0.marks', code: 'marks_out_of_range' }],
      );
    });

    const items = [item(0, { marks: 78.25 }), item(1, { grade: 'A+' })];
    const res = await w.put('education', cookie, { version: 5, items });
    expect(res.status).toBe(200);
    const view = res.body as { version: number; pendingSections: string[] };
    expect(view.version).toBe(6);
    expect(view.pendingSections).toEqual(['personal']);
    expect(await educationType(w, id, 0, 'marks')).toBe('number');
    const row = await w.profileRow(id);
    expect(row?.education).toStrictEqual(items);

    const events = await w.auditEvents('profile.education_update');
    expect(events).toHaveLength(1);
    expect(events[0]?.old_value).toStrictEqual({ education: OLD_ITEMS });
    expect(events[0]?.new_value).toStrictEqual({ education: items });

    // R1-153: the marks and the grade are both optional (it was `required` before).
    const none = [item(0, { marks: 78.25 }), item(1, {})];
    const saved = await w.put('education', cookie, { version: 6, items: none });
    expect(saved.status).toBe(200);
    expect((saved.body as { pendingSections: string[] }).pendingSections).toEqual(['personal']);
    expect((await w.profileRow(id))?.education).toStrictEqual(none);
  });

  it('TC-R1-61-50 the old body forms are refused', async () => {
    const w = world();
    const { id, cookie } = await startAccount(w);
    await seedOld(w, id);

    await expectNoChange(w, id, async () => {
      const old = await w.put('personal', cookie, {
        version: 5,
        fatherName: PIN.fatherName,
        motherName: PIN.motherName,
        gender: PIN.gender,
        category: PIN.category,
      });
      expectError(old, 400, 'bad_request');
      const text = await w.put('education', cookie, {
        version: 5,
        items: [{ ...OLD_ITEMS[0], marks: '78' }],
      });
      expectError(text, 400, 'bad_request');
    });
  });
});
