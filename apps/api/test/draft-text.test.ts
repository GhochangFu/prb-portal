// The text fields of a drive from the configuration (R1-14, guard task; Review Focus line 4): the
// maximum length in code points of the NFC form, required text, the format of a Bengali name, and
// text with SQL or HTML that is stored and returned as plain text.
import { describe, expect, it } from 'vitest';
import {
  P1,
  T1,
  bodyOf,
  draftRow,
  driveEvents,
  driveRows,
  expectInvalid,
  expectNothingWritten,
  saveSection,
  saverOf,
  setClock,
  testDrive,
  textEdit,
  useDraftWorld,
  withDraft,
} from './draft-world.js';

const world = useDraftWorld();

const DRIVE = 't_text_2024';

describe('the text fields of a drive', () => {
  it('TC-R1-14-34 the length, the NFC form and plain text of a text field', async () => {
    const w = world();
    setClock(w, T1);
    await testDrive(w, DRIVE, textEdit);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, DRIVE);
    const draft = saverOf(c, p1.cookie, DRIVE);
    const stored = async (): Promise<unknown> =>
      ((await draftRow(w, DRIVE, p1.id))?.field_values as Record<string, unknown>)
        .identification_mark;
    const accepted = async (text: string): Promise<void> => {
      const res = await draft.save('other', { identification_mark: text });
      expect(res.status, res.text).toBe(200);
      const nfc = text.normalize('NFC');
      expect((bodyOf(res).values as Record<string, unknown>).identification_mark).toBe(nfc);
      expect(await stored()).toBe(nfc);
    };

    // (a), (b), (i), (j)
    await accepted('বাঁ হাতের তালুতে কাটা দাগ');
    await accepted('ক'.repeat(100));
    await accepted("x'; drop table application_draft; --");
    await accepted('<script>alert(1)</script>');
    expect(await driveRows(w, DRIVE, 'application_draft')).toHaveLength(1);

    await expectNothingWritten(w, async () => {
      // (c) and (d): the NFC form of (d) has 101 code points.
      for (const text of ['ক'.repeat(101), `${'ক'.repeat(99)}য়`]) {
        expectInvalid(await draft.save('other', { identification_mark: text }), [
          { fieldId: 'identification_mark', code: 'too_long', params: { max: 100 } },
        ]);
      }
      // (f), (g), (h)
      for (const text of ['', '   ']) {
        expectInvalid(await draft.save('other', { identification_mark: text }), [
          { fieldId: 'identification_mark', code: 'required' },
        ]);
      }
      expectInvalid(await draft.save('other', { identification_mark: 'mark\u0007' }), [
        { fieldId: 'identification_mark', code: 'format' },
      ]);
    });

    // (e) A new draft: U+09DF is stored as U+09AF U+09BC; the NFC form is equal values.
    const fresh = await withDraft(w, c, P1, DRIVE);
    const first = await saveSection(c, fresh.cookie, DRIVE, 'other', 1, {
      identification_mark: 'রায়',
    });
    expect(first.status, first.text).toBe(200);
    const row = await draftRow(w, DRIVE, fresh.id);
    expect((row?.field_values as Record<string, unknown>).identification_mark).toBe('রায়');
    const events = (await driveEvents(w, DRIVE)).length;
    await expectNothingWritten(w, async () => {
      const second = await saveSection(c, fresh.cookie, DRIVE, 'other', 1, {
        identification_mark: 'রায়'.normalize('NFC'),
      });
      expect(second.status, second.text).toBe(200);
      expect(bodyOf(second).version).toBe(2);
    });
    expect(await driveEvents(w, DRIVE)).toHaveLength(events);
  });

  it('TC-R1-14-35 a Bengali name: the format name_bn and the spelling as given', async () => {
    const w = world();
    setClock(w, T1);
    await testDrive(w, DRIVE, textEdit);
    const c = await w.c();
    const p1 = await withDraft(w, c, P1, DRIVE);
    const draft = saverOf(c, p1.cookie, DRIVE);
    const stored = async (): Promise<Record<string, unknown>> =>
      (await draftRow(w, DRIVE, p1.id))?.field_values as Record<string, unknown>;

    // (a), (b), (c): stored in NFC as given; 2 spellings stay 2 values.
    const names = ['সুব্রত মণ্ডল', 'সুব্রত মন্ডল', 'শুভ্র‌জিৎ'];
    const kept: unknown[] = [];
    for (const name of names) {
      const res = await draft.save('other', { identification_mark: 'Mole', name_in_bengali: name });
      expect(res.status, res.text).toBe(200);
      kept.push((await stored()).name_in_bengali);
    }
    expect(kept).toEqual(names.map((name) => name.normalize('NFC')));
    expect(kept[0]).not.toBe(kept[1]);

    // (f) The field is not required.
    const f = await draft.save('other', { identification_mark: 'Mole' });
    expect(f.status, f.text).toBe(200);
    expect(await stored()).not.toHaveProperty('name_in_bengali');

    await expectNothingWritten(w, async () => {
      // (d), (e)
      for (const name of ['Subrata Mondal', 'সুব্রত Mondal']) {
        expectInvalid(
          await draft.save('other', { identification_mark: 'Mole', name_in_bengali: name }),
          [{ fieldId: 'name_in_bengali', code: 'format' }],
        );
      }
      // (g)
      expectInvalid(
        await draft.save('other', { identification_mark: 'Mole', name_in_bengali: 'ক'.repeat(51) }),
        [{ fieldId: 'name_in_bengali', code: 'too_long', params: { max: 50 } }],
      );
    });
  });
});
