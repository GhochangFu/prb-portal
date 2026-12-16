import { describe, expect, it } from 'vitest';
import { STANDARD_APPLICATION_PDF } from '../src/library/application-pdf-standard.js';
import { escapeHtml, renderTemplate, TemplateError } from '../src/template/render.js';
import type { TemplateData } from '../src/template/types.js';

const KIND = 'application_pdf' as const;

function tpl(html: string): { kind: typeof KIND; html: string; css: string } {
  return { kind: KIND, html, css: '' };
}

/** The first bytes of a JPEG file. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

const LABEL = {
  title: 'Application form',
  application_no: 'Application number',
  advertisement_no: 'Advertisement number',
  submitted_on: 'Submitted on',
  name: 'Name',
  father_name: "Father's name",
  mother_name: "Mother's name",
  photo: 'Photograph',
  signature: 'Signature',
  declaration: 'Declaration',
  place: 'Place',
};

/** The data of A1 for the standard template. */
function dataA1(): Record<string, TemplateData[string]> {
  return {
    application_no: 'WC24000001',
    drive_name: 'Constable 2024',
    advertisement_no: 'WBP/CONS/2024',
    name: 'ANANYA MONDAL',
    father_name: 'SUBHAS MONDAL',
    mother_name: 'MITA MONDAL',
    submitted_on: '10 March 2024, 12:00 pm',
    place: 'Kolkata',
    photo: JPEG,
    signature: JPEG,
    sections: [{ title: 'Personal', rows: [{ label: 'Date of birth', value: '15 June 1995' }] }],
    declarations: [{ text: 'I declare.' }],
    label: LABEL,
  };
}

const STANDARD = { kind: KIND, ...STANDARD_APPLICATION_PDF.texts.en };

function errorOf(fn: () => unknown): TemplateError {
  try {
    fn();
  } catch (error) {
    if (error instanceof TemplateError) return error;
    throw error;
  }
  throw new Error('no error');
}

describe('renderTemplate', () => {
  it('TC-R1-17-01 renders the placeholders of the field list', () => {
    const out = renderTemplate(tpl('<p>{{application_no}}</p><p>{{name}}</p><p>{{place}}</p>'), {
      application_no: 'WC24000001',
      name: 'ANANYA MONDAL',
      place: 'Kolkata',
    });
    expect(out).toBe('<p>WC24000001</p><p>ANANYA MONDAL</p><p>Kolkata</p>');
  });

  it('TC-R1-17-02 escapes each value', () => {
    const template = tpl('<p title="{{name}}">{{name}}</p><p>{{place}}</p>');
    const sqlPlace = "x'); drop table application; --";
    const names = [
      '<script>alert(1)</script>',
      '"><img src=x onerror=alert(1)>',
      "A & B 'C'",
      '{{application_no}}',
    ];
    const outs = names.map((name) => renderTemplate(template, { name, place: sqlPlace }));
    const [script, img, amp, curly] = outs as [string, string, string, string];
    expect(script).toBe(
      '<p title="&lt;script&gt;alert(1)&lt;/script&gt;">&lt;script&gt;alert(1)&lt;/script&gt;</p>' +
        '<p>x&#39;); drop table application; --</p>',
    );
    expect(img).toContain(
      '<p title="&quot;&gt;&lt;img src=x onerror=alert(1)&gt;">&quot;&gt;&lt;img src=x onerror=alert(1)&gt;</p>',
    );
    expect(amp).toContain('<p title="A &amp; B &#39;C&#39;">A &amp; B &#39;C&#39;</p>');
    expect(curly).toContain('<p title="{{application_no}}">{{application_no}}</p>');
    for (const out of outs) {
      expect(out).not.toContain('<script');
      expect(out).not.toContain('<img');
      expect(out.replaceAll(/&lt;[^&]*&gt;/g, '')).not.toContain('onerror=');
      expect(out).toContain('<p>x&#39;); drop table application; --</p>');
    }
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
  });

  it('TC-R1-17-03 repeats a block for each row of a list', () => {
    const template = tpl(
      '<table>{{#each declarations}}<tr><td>{{text}}</td></tr>{{/each}}</table>',
    );
    expect(renderTemplate(template, { declarations: [] })).toBe('<table></table>');
    expect(renderTemplate(template, { declarations: [{ text: 'a' }] })).toBe(
      '<table><tr><td>a</td></tr></table>',
    );
    expect(
      renderTemplate(template, { declarations: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] }),
    ).toBe('<table><tr><td>a</td></tr><tr><td>b</td></tr><tr><td>c</td></tr></table>');

    const nested = tpl(
      '{{#each sections}}<h2>{{title}}</h2>{{#each rows}}<p>{{label}}={{this.value}}</p>{{/each}}{{/each}}',
    );
    const out = renderTemplate(nested, {
      sections: [
        { title: 'S1', rows: [{ label: 'a', value: '1' }] },
        {
          title: 'S2',
          rows: [
            { label: 'b', value: '2' },
            { label: 'c', value: '3' },
          ],
        },
      ],
    });
    expect(out).toBe('<h2>S1</h2><p>a=1</p><h2>S2</h2><p>b=2</p><p>c=3</p>');
  });

  it('TC-R1-17-08 gives an error with the field name and no value', () => {
    // The standard template renders with the data of A1.
    expect(renderTemplate(STANDARD, dataA1())).toContain('WC24000001');

    const cases: [Record<string, TemplateData[string]>, string, string][] = [];
    const missing = dataA1();
    delete missing['application_no'];
    cases.push([missing, 'missing_value', 'application_no']);
    cases.push([{ ...dataA1(), application_no: '' }, 'missing_value', 'application_no']);
    cases.push([{ ...dataA1(), application_no: null }, 'missing_value', 'application_no']);
    cases.push([{ ...dataA1(), mobile_hash: 'abc' }, 'unknown_field', 'mobile_hash']);
    cases.push([{ ...dataA1(), photo: new TextEncoder().encode('GIF89a') }, 'bad_image', 'photo']);
    for (const [data, code, field] of cases) {
      const error = errorOf(() => renderTemplate(STANDARD, data));
      expect(error.code).toBe(code);
      expect(error.field).toBe(field);
      for (const text of [error.message, String(error), error.stack ?? '']) {
        expect(text).not.toContain('ANANYA');
        expect(text).not.toContain('Kolkata');
        expect(text).not.toContain('WC24000001');
      }
    }

    const noMother = dataA1();
    delete noMother['mother_name'];
    const out = renderTemplate(STANDARD, noMother);
    expect(out).toMatch(/<th scope="row">Mother&#39;s name<\/th>\s*<td><\/td>/);
  });

  it('TC-R1-17-08 checks the type of each value', () => {
    const bad = (data: unknown): TemplateError =>
      errorOf(() => renderTemplate(STANDARD, data as TemplateData));
    expect(bad({ ...dataA1(), name: 7 })).toMatchObject({ code: 'bad_value', field: 'name' });
    expect(bad({ ...dataA1(), sections: 'x' })).toMatchObject({
      code: 'bad_value',
      field: 'sections',
    });
    expect(
      bad({ ...dataA1(), sections: [{ title: 'x', rows: [{ label: 1, value: 'v' }] }] }),
    ).toMatchObject({ code: 'bad_value', field: 'sections.rows.label' });
    expect(bad({ ...dataA1(), sections: [{ title: 'x', rows: [], extra: 'v' }] })).toMatchObject({
      code: 'unknown_field',
      field: 'sections.extra',
    });
    expect(bad({ ...dataA1(), declarations: [null] })).toMatchObject({
      code: 'bad_value',
      field: 'declarations',
    });
    expect(bad({ ...dataA1(), label: 'x' })).toMatchObject({ code: 'bad_value', field: 'label' });
    expect(bad({ ...dataA1(), label: { ...LABEL, other: 'x' } })).toMatchObject({
      code: 'unknown_field',
      field: 'label.other',
    });
    expect(bad({ ...dataA1(), label: { ...LABEL, title: 1 } })).toMatchObject({
      code: 'bad_value',
      field: 'label.title',
    });
    expect(bad({ ...dataA1(), label: { ...LABEL, title: '' } })).toMatchObject({
      code: 'missing_value',
      field: 'label.title',
    });
    expect(bad({ ...dataA1(), photo: undefined })).toMatchObject({
      code: 'missing_value',
      field: 'photo',
    });
    expect(bad({ ...dataA1(), signature: 'abc' })).toMatchObject({
      code: 'bad_image',
      field: 'signature',
    });
    expect(bad({ ...dataA1(), declarations: [{ text: '' }] })).toMatchObject({
      code: 'missing_value',
      field: 'declarations.text',
    });
    expect(bad({ ...dataA1(), sections: undefined })).toMatchObject({
      code: 'missing_value',
      field: 'sections',
    });
    expect(errorOf(() => renderTemplate(tpl('{{#each x}}'), {}))).toMatchObject({
      code: 'invalid_template',
      field: '',
    });
    expect(String(errorOf(() => renderTemplate(tpl('{{#each x}}'), {})))).toBe(
      'TemplateError: invalid_template',
    );
  });

  it('TC-R1-17-08 writes an image as a data URL', () => {
    const out = renderTemplate(tpl('<div>{{image photo}}</div>'), { photo: JPEG });
    expect(out).toBe(
      `<div><img src="data:image/jpeg;base64,${Buffer.from(JPEG).toString('base64')}" alt=""></div>`,
    );
  });

  it('TC-R1-17-09 keeps Bengali text and spelling variants byte-equal', () => {
    const template = tpl('<p>{{name}}</p><p>{{father_name}}</p>');
    const values = [
      'রাহুল মণ্ডল'.normalize('NFC'),
      'রা\u09AF\u09BC মণ্ডল',
      'রা\u09DF মণ্ডল',
      'র\u200D\u09CD\u09AF\u09BE\u09AC',
      'শেখ রহমান',
      'Sk. Rahaman',
      'Shaikh  Rahman',
    ];
    for (const value of values) {
      const out = renderTemplate(template, { name: value, father_name: value });
      expect(Buffer.from(out).includes(Buffer.from(value))).toBe(true);
      expect(out).toBe(`<p>${value}</p><p>${value}</p>`);
      expect(out.length).toBe('<p></p><p></p>'.length + 2 * value.length);
    }
  });
});
