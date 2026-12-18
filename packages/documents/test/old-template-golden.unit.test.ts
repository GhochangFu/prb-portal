// The golden values of the template application_pdf_standard version 1 (R1-76, pins).
// The values were recorded from the code of main before the first code change of R1-76. They
// must not change: a change of 1 of them makes each existing application PDF again.
import { createHash } from 'node:crypto';
import type { DraftView } from '@prb/application';
import { describe, expect, it } from 'vitest';
import { applicationHtmlOf } from '../src/html.js';
import { LIBRARY } from '../src/library/index.js';
import { documentModelOf, sourceDigestOf } from '../src/model.js';
import { seedImages, viewA1, viewA10 } from '../src/test-support/seed.js';
import type { DocumentTemplate } from '../src/template/types.js';

const D_A1 = 'a3aac52c1cdb5ef8aafbde32f8df145218b68fee43c7e0468f4de2b4d9af2dfc';
const D_A10 = 'dc9919a98be4df8b3e0fd07bc27acbcf3d0bb6f8ae4ad5e7cc5850accd758233';
const S_A1 = '19cfc9f6ad4f433142b140ca71d3683e9dbcfe325bfaa4317a345844ca7ea983';
const S_A10 = 'f98def6991fcc73208fe72654f60013f55e805d873af6280ddbe4d9738725a37';
const T_OLD = '37e6c0fbadbffab2cb38efb1ebafbc08f712db4b5bf638d2b7980a21f0a8e699';
const M_A1 =
  '{"application_no":"WC24000001","drive_name":"WBP Constable / Lady Constable 2024","advertisement_no":"CONLADYCON24","name":"ANANYA MONDAL","father_name":"SUBHAS MONDAL","mother_name":"","submitted_on":"10 March 2024, 12:00 pm","place":"Kolkata","sections":[{"title":"Personal details","rows":[{"label":"Date of birth","value":"15 June 1995"},{"label":"Gender","value":"Female"},{"label":"Category","value":"General"},{"label":"State of domicile","value":"West Bengal"},{"label":"Economically weaker section","value":"No"}]},{"title":"Service","rows":[{"label":"Service group","value":"None"},{"label":"Non-commissioned officer","value":"No"},{"label":"Military service","value":"No"}]},{"title":"Education","rows":[{"label":"Class X: year of pass","value":"2011"},{"label":"Higher Secondary passed","value":"Yes"},{"label":"Higher Secondary: year of pass","value":"2013"},{"label":"Graduation: year of pass","value":"Not given"}]}],"declarations":[{"text":"I possess all the Essential Qualifications for the post."},{"text":"I solemnly declare that all statements made in this application form are true, complete and correct to the best of my knowledge and belief. In the event of any information being found suppressed / false or incorrect or if my ineligibility is detected before during or after the test and medical examination, my candidature / appointment will stand cancelled and my claim to recruitment will stand forfeited. I also declare that I have submitted no other application form for this examination."},{"text":"I have never been debarred from any examination conducted by any Service Commission / Recruitment Board of the Government of West Bengal."},{"text":"I have / have not been subjected to a criminal investigation involving moral turpitude."},{"text":"I shall submit the No Objection Certificate from the Head of the Office / Disciplinary Authority if shortlisted for interview (applicable only for the candidates in Government service)."}],"label":{"title":"Application form","application_no":"Application number","advertisement_no":"Advertisement number","submitted_on":"Submitted on","name":"Candidate\'s name","father_name":"Father\'s name","mother_name":"Mother\'s name","photo":"Photograph","signature":"Signature","declaration":"Declaration","place":"Place"}}';

// R1-22 Q13 (b): findTemplate gives version 2 now; these pins are of version 1 of the library.
function standard(): DocumentTemplate {
  const template = LIBRARY.find(
    (item) => item.code === 'application_pdf_standard' && item.version === 1,
  );
  if (template === undefined) throw new Error('no standard template');
  return template;
}

function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function sha256Base64(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('base64');
}

/** The source digest of the job for a view, with the print checksums of the seed. */
function digestOf(view: DraftView, language: 'en' | 'bn'): string {
  const images = seedImages();
  return sourceDigestOf({
    model: documentModelOf(view, language),
    images: {
      photo: sha256Base64(images.photo.print),
      signature: sha256Base64(images.signature.print),
    },
    template: { code: 'application_pdf_standard', version: 1 },
    language,
  });
}

/** The SHA-256 (hex) of the HTML of the standard template with the print copies of the seed. */
function htmlDigestOf(view: DraftView, language: 'en' | 'bn'): string {
  const images = seedImages();
  return sha256Hex(
    applicationHtmlOf({
      template: standard(),
      language,
      model: documentModelOf(view, language),
      images: { photo: images.photo.print, signature: images.signature.print },
    }),
  );
}

describe('application_pdf_standard version 1 (pins)', () => {
  it('TC-R1-76-18 the old template gives the same digest, HTML and model: a failure here means each existing PDF is made again', () => {
    const template = standard();
    expect(template.version).toBe(1);
    expect(digestOf(viewA1(), 'en')).toBe(D_A1);
    expect(digestOf(viewA10(), 'bn')).toBe(D_A10);
    expect(htmlDigestOf(viewA1(), 'en')).toBe(S_A1);
    expect(htmlDigestOf(viewA10(), 'bn')).toBe(S_A10);
    expect(JSON.stringify(documentModelOf(viewA1(), 'en'))).toBe(M_A1);
    const { en, bn } = template.texts;
    expect(sha256Hex(en.html + '\n' + en.css + '\n' + bn.html + '\n' + bn.css)).toBe(T_OLD);
  });

  it('TC-R1-76-18 the model of the old template has no legacy key', () => {
    expect(Object.keys(documentModelOf(viewA1(), 'en')).sort()).toEqual([
      'advertisement_no',
      'application_no',
      'declarations',
      'drive_name',
      'father_name',
      'label',
      'mother_name',
      'name',
      'place',
      'sections',
      'submitted_on',
    ]);
  });
});
