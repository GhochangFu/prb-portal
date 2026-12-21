// R1-88 (plan Task 2): the optional key `pdf` of a drive file gives the lines and the examination
// rows of the legacy application PDF. The checks of the form (`checkPdf`) and of the meaning of
// each line against the form fields (`checkPdfFields`).
import { describe, expect, it } from 'vitest';
import { maxPdfLines } from '../src/index.js';
import { loadDriveConfigText } from '../src/loader.js';
import type { DriveConfigResult, DriveFacts } from '../src/types.js';
import { getAt, removeAt, setAt } from './support/edit.js';
import type { JsonObject } from './support/edit.js';
import { PDF_EFR, efrConfig, errorsOf, loadEfr, maxConfig } from './support/pdf-block.js';

const ALL_EXAMINATIONS = ['madhyamik', 'higher_secondary', 'graduation', 'post_graduation'];

function factsOf(result: DriveConfigResult): DriveFacts {
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.facts;
}

function pdfOf(result: DriveConfigResult) {
  const pdf = factsOf(result).pdf;
  if (pdf === undefined) throw new Error('no pdf facts');
  return pdf;
}

function loadMax(lines: number, examinations: readonly string[]): DriveConfigResult {
  return loadDriveConfigText(JSON.stringify(maxConfig(lines, examinations)));
}

/** DRV_EFR with 1 more line for `field` (12 lines). */
function withLine(field: string, en = 'Extra') {
  return (config: JsonObject) => {
    (getAt(config, 'pdf.lines') as JsonObject[]).push({ field, label: { en, bn: 'অতিরিক্ত' } });
  };
}

/** DRV_EFR with its first 4 lines only: room for 4 examination rows (25 - 7 * 3 = 4). */
function fourLines(config: JsonObject): void {
  setAt(config, 'pdf.lines', (getAt(config, 'pdf.lines') as JsonObject[]).slice(0, 4));
}

describe('R1-88 the drive-file key pdf', () => {
  it('TC-R1-88-01 a drive file with a pdf block loads and gives the facts in the order of the file', () => {
    const pdf = pdfOf(loadEfr());
    expect(pdf.lines).toHaveLength(11);
    pdf.lines.forEach((entry, index) => {
      const expected = PDF_EFR.lines[index] as { field: string; label: { en: string; bn: string } };
      expect(entry.field, String(index)).toBe(expected.field);
      expect(entry.label.en, String(index)).toBe(expected.label.en);
      expect(entry.label.bn, String(index)).toBe(expected.label.bn);
      expect(entry.hidden, String(index)).toBe(index === 6 ? 'omit' : 'not_applicable');
    });
    expect(pdf.examinations).toEqual(['madhyamik']);
    const first = pdf.lines[0];
    if (first === undefined) throw new Error('no line');
    for (const node of [pdf, pdf.lines, first, first.label]) {
      expect(Object.isFrozen(node)).toBe(true);
    }
    expect(() => {
      (pdf.lines as unknown[]).push(first);
    }).toThrow(TypeError);
  });

  it('TC-R1-88-03 a line for an unknown field fails the check with the field ID only', () => {
    for (const field of [
      'efr_comunity',
      'photo',
      'document.caste_certificate',
      'address.permanent.line',
    ]) {
      expect(
        errorsOf(
          loadEfr((config) => {
            setAt(config, 'pdf.lines[0].field', field);
          }),
        ),
        field,
      ).toEqual([{ path: 'pdf.lines[0].field', code: 'unknown_field', params: { field } }]);
    }
    expect(
      errorsOf(
        loadEfr((config) => {
          setAt(config, 'pdf.lines[0].field', '');
        }),
      ),
    ).toEqual([{ path: 'pdf.lines[0].field', code: 'invalid_value', params: {} }]);
    expect(
      errorsOf(
        loadEfr((config) => {
          setAt(config, 'pdf.lines[0].field', 'a'.repeat(65));
        }),
      ),
    ).toEqual([{ path: 'pdf.lines[0].field', code: 'unknown_field', params: {} }]);
  });

  it('TC-R1-88-04 a field that is 2 times in the lines is a duplicate', () => {
    expect(errorsOf(loadEfr(withLine('ex_agniveer', 'Agniveer')))).toEqual([
      { path: 'pdf.lines[11].field', code: 'duplicate', params: {} },
    ]);
    expect(
      errorsOf(
        loadEfr((config) => {
          setAt(config, 'pdf.lines[2].field', 'ex_agniveer');
          setAt(config, 'pdf.lines[5].field', 'ex_agniveer');
        }),
      ),
    ).toEqual([
      { path: 'pdf.lines[2].field', code: 'duplicate', params: {} },
      { path: 'pdf.lines[5].field', code: 'duplicate', params: {} },
    ]);
  });

  it('TC-R1-88-05 gender, category and the birth date are fixed; each other form field can be a line', () => {
    for (const field of ['gender', 'category', 'birth_date']) {
      expect(errorsOf(loadEfr(withLine(field))), field).toEqual([
        { path: 'pdf.lines[11].field', code: 'fixed_field', params: {} },
      ]);
    }
    const more = [
      'ews',
      'service_group',
      'service_years',
      'msp',
      'nco',
      'govt_employed',
      'govt_organisation',
      'class_x_year',
      'hs_year',
    ];
    const result = loadEfr((config) => {
      for (const field of more) withLine(field)(config);
    });
    expect(errorsOf(result)).toEqual([]);
    expect(pdfOf(result).lines).toHaveLength(20);
  });

  it('TC-R1-88-06 the label of a line: en required, bn optional (owner OQ-4 (b)), 1 to 50 code points, NFC', () => {
    const D50 = 'D'.repeat(50);
    const B50 = 'ক'.repeat(50);
    const B49E = 'ক'.repeat(49) + '😀';
    const at = 'pdf.lines[0].label';
    const withLabel = (value: unknown) =>
      loadEfr((config) => {
        setAt(config, at, value);
      });
    const withPart = (key: 'en' | 'bn' | 'hi', value: string) =>
      loadEfr((config) => {
        setAt(config, `${at}.${key}`, value);
      });
    const one = (result: DriveConfigResult, path: string, code: string, params = {}) => {
      expect(errorsOf(result), `${path} ${code}`).toEqual([{ path, code, params }]);
    };
    one(
      loadEfr((config) => {
        removeAt(config, at);
      }),
      at,
      'missing',
    );
    one(withLabel('EFR'), at, 'invalid_value');
    const noBn = withLabel({ en: 'EFR' });
    expect(errorsOf(noBn)).toEqual([]);
    expect(pdfOf(noBn).lines[0]?.label).toEqual({ en: 'EFR' });
    one(withLabel({ bn: 'ইএফআর' }), `${at}.en`, 'missing');
    one(withPart('bn', ''), `${at}.bn`, 'missing_label');
    one(withPart('bn', '   '), `${at}.bn`, 'missing_label');
    one(withPart('bn', ' ইএফআর'), `${at}.bn`, 'invalid_value');
    one(withPart('en', ''), `${at}.en`, 'missing_label');
    one(withPart('en', '   '), `${at}.en`, 'missing_label');
    one(withPart('en', ' EFR Community'), `${at}.en`, 'invalid_value');
    expect(errorsOf(withPart('en', D50))).toEqual([]);
    expect(errorsOf(withPart('bn', B50))).toEqual([]);
    expect(errorsOf(withPart('bn', B49E))).toEqual([]);
    one(withPart('en', D50 + 'X'), `${at}.en`, 'too_long', { max: 50 });
    one(withPart('bn', B50 + 'ক'), `${at}.bn`, 'too_long', { max: 50 });
    one(withPart('bn', 'ক\u09c7\u09be'), `${at}.bn`, 'not_nfc');
    one(withPart('en', 'EFR\u0000'), `${at}.en`, 'invalid_value');
    one(withPart('hi', 'ईएफआर'), `${at}.hi`, 'unknown_key');
  });

  it('TC-R1-88-07 the count of lines: 1 to 25, and less with more examination rows', () => {
    expect([1, 2, 3, 4].map((count) => maxPdfLines(count))).toEqual([25, 18, 11, 4]);
    const one = (result: DriveConfigResult, code: string, params = {}) => {
      expect(errorsOf(result), code).toEqual([{ path: 'pdf.lines', code, params }]);
    };
    one(loadMax(0, ['madhyamik']), 'invalid_value');
    expect(errorsOf(loadMax(1, ['madhyamik']))).toEqual([]);
    expect(errorsOf(loadMax(25, ['madhyamik']))).toEqual([]);
    one(loadMax(26, ['madhyamik']), 'invalid_value');
    one(
      loadDriveConfigText(
        JSON.stringify(
          efrConfig((config) => {
            removeAt(config, 'pdf.lines');
          }),
        ),
      ),
      'missing',
    );
    expect(errorsOf(loadMax(4, ALL_EXAMINATIONS))).toEqual([]);
    one(loadMax(5, ALL_EXAMINATIONS), 'too_many_lines', { max: 4 });
    expect(errorsOf(loadMax(18, ALL_EXAMINATIONS.slice(0, 2)))).toEqual([]);
    one(loadMax(19, ALL_EXAMINATIONS.slice(0, 2)), 'too_many_lines', { max: 18 });
    expect(errorsOf(loadMax(11, ALL_EXAMINATIONS.slice(0, 3)))).toEqual([]);
    one(loadMax(12, ALL_EXAMINATIONS.slice(0, 3)), 'too_many_lines', { max: 11 });
  });

  it('TC-R1-88-08 the rule of a hidden field is not_applicable or omit', () => {
    const absent = loadEfr();
    const named = loadEfr((config) => {
      setAt(config, 'pdf.lines[2].hidden', 'not_applicable');
    });
    expect(pdfOf(absent).lines[2]?.hidden).toBe('not_applicable');
    expect(pdfOf(named)).toEqual(pdfOf(absent));
    if (!absent.ok || !named.ok) throw new Error('not loaded');
    expect(named.canonicalText).not.toBe(absent.canonicalText);
    const omit = loadEfr((config) => {
      setAt(config, 'pdf.lines[2].hidden', 'omit');
    });
    expect(pdfOf(omit).lines[2]?.hidden).toBe('omit');
    for (const value of ['blank', '', true, 'OMIT']) {
      expect(
        errorsOf(
          loadEfr((config) => {
            setAt(config, 'pdf.lines[2].hidden', value);
          }),
        ),
        String(value),
      ).toEqual([{ path: 'pdf.lines[2].hidden', code: 'invalid_value', params: {} }]);
    }
  });

  it('TC-R1-88-09 the examination rows: 1 to 4 known names in the order of the file', () => {
    const withExaminations = (value: unknown, four = false) =>
      loadEfr((config) => {
        if (four) fourLines(config);
        setAt(config, 'pdf.examinations', value);
      });
    const absent = loadEfr((config) => {
      fourLines(config);
      removeAt(config, 'pdf.examinations');
    });
    expect(pdfOf(absent).examinations).toEqual(ALL_EXAMINATIONS);
    expect(pdfOf(withExaminations(['madhyamik'])).examinations).toEqual(['madhyamik']);
    const reordered = ['post_graduation', 'madhyamik', 'graduation', 'higher_secondary'];
    expect(pdfOf(withExaminations(reordered, true)).examinations).toEqual(reordered);
    const one = (result: DriveConfigResult, path: string, code: string) => {
      expect(errorsOf(result), `${path} ${code}`).toEqual([{ path, code, params: {} }]);
    };
    one(withExaminations([]), 'pdf.examinations', 'invalid_value');
    one(withExaminations([...ALL_EXAMINATIONS, 'madhyamik']), 'pdf.examinations', 'invalid_value');
    one(withExaminations(['class_xii']), 'pdf.examinations[0]', 'invalid_value');
    one(withExaminations(['Madhyamik']), 'pdf.examinations[0]', 'invalid_value');
    one(withExaminations([1]), 'pdf.examinations[0]', 'invalid_value');
    one(withExaminations(['madhyamik', 'madhyamik']), 'pdf.examinations[1]', 'duplicate');
    one(withExaminations('madhyamik'), 'pdf.examinations', 'invalid_value');
  });

  it('TC-R1-88-10 a wrong type, an unknown key or a repeated key of the block is refused and never throws', () => {
    const one = (change: (config: JsonObject) => void, path: string, code: string) => {
      let result: DriveConfigResult | undefined;
      expect(() => {
        result = loadEfr(change);
      }).not.toThrow();
      if (result === undefined) throw new Error('no result');
      expect(errorsOf(result), `${path} ${code}`).toEqual([{ path, code, params: {} }]);
    };
    for (const value of [[], 'x', null]) {
      one(
        (config) => {
          config.pdf = value;
        },
        'pdf',
        'invalid_value',
      );
    }
    one(
      (config) => {
        setAt(config, 'pdf.lines', {});
      },
      'pdf.lines',
      'invalid_value',
    );
    one(
      (config) => {
        setAt(config, 'pdf.lines[0]', 'efr_community');
      },
      'pdf.lines[0]',
      'invalid_value',
    );
    one(
      (config) => {
        setAt(config, 'pdf.lines[0].field', 5);
      },
      'pdf.lines[0].field',
      'invalid_value',
    );
    one(
      (config) => {
        setAt(config, 'pdf.order', 1);
      },
      'pdf.order',
      'unknown_key',
    );
    one(
      (config) => {
        setAt(config, 'pdf.lines[0].page', 2);
      },
      'pdf.lines[0].page',
      'unknown_key',
    );
    one(
      (config) => {
        setAt(config, `pdf.${'k'.repeat(65)}`, 1);
      },
      'pdf',
      'unknown_key',
    );

    // A JSON text with the key `lines` 2 times in `pdf` (made by hand).
    const text = JSON.stringify(efrConfig()).replace(
      '"pdf":{',
      `"pdf":{"lines":${JSON.stringify(PDF_EFR.lines)},`,
    );
    expect(text).toMatch(/"pdf":\{"lines":.*"lines":/);
    let repeated: DriveConfigResult | undefined;
    expect(() => {
      repeated = loadDriveConfigText(text);
    }).not.toThrow();
    if (repeated === undefined) throw new Error('no result');
    expect(errorsOf(repeated)).toEqual([{ path: 'pdf.lines', code: 'duplicate_key', params: {} }]);
  });

  it('TC-R1-88-11 the block needs the legacy template', () => {
    const one = (change: (config: JsonObject) => void, path: string, code: string) => {
      expect(errorsOf(loadEfr(change)), `${path} ${code}`).toEqual([{ path, code, params: {} }]);
    };
    one(
      (config) => {
        removeAt(config, 'templates');
      },
      'pdf',
      'needs_legacy_template',
    );
    one(
      (config) => {
        setAt(config, 'templates.applicationPdf', 'application_pdf_standard');
      },
      'pdf',
      'needs_legacy_template',
    );
    expect(
      errorsOf(
        loadEfr((config) => {
          setAt(config, 'templates.applicationPdf', 'application_pdf_legacy');
        }),
      ),
    ).toEqual([]);
    one(
      (config) => {
        setAt(config, 'templates.applicationPdf', 'application_pdf_unknown');
      },
      'templates.applicationPdf',
      'unknown_template',
    );
  });

  it('TC-R1-88-12 the block is a part of the content hash of the version', () => {
    const written = loadEfr();
    const reordered = loadEfr((config) => {
      setAt(
        config,
        'pdf.lines',
        (getAt(config, 'pdf.lines') as JsonObject[]).map((entry) => {
          const out: JsonObject = {};
          if (entry.hidden !== undefined) out.hidden = entry.hidden;
          out.label = entry.label;
          out.field = entry.field;
          return out;
        }),
      );
    });
    const relabelled = loadEfr((config) => {
      setAt(config, 'pdf.lines[1].label.en', 'Ex Agniveer');
    });
    const swapped = loadEfr((config) => {
      const lines = getAt(config, 'pdf.lines') as JsonObject[];
      const [five, six] = [lines[4], lines[5]];
      if (five === undefined || six === undefined) throw new Error('no line');
      lines[4] = six;
      lines[5] = five;
    });
    if (!written.ok || !reordered.ok || !relabelled.ok || !swapped.ok) {
      throw new Error('not loaded');
    }
    expect(reordered.canonicalText).toBe(written.canonicalText);
    expect(reordered.contentHash).toBe(written.contentHash);
    expect(relabelled.contentHash).not.toBe(written.contentHash);
    expect(swapped.contentHash).not.toBe(written.contentHash);
  });

  it('TC-R1-88-51 a line for a text field needs a maxLength of 200 code points or less', () => {
    const field = (config: JsonObject, id: string): JsonObject => {
      const found = (getAt(config, 'rules.form.fields') as JsonObject[]).find(
        (entry) => entry.id === id,
      );
      if (found === undefined) throw new Error(`no field ${id}`);
      return found;
    };
    const remarks = (maxLength: number) => (config: JsonObject) => {
      (getAt(config, 'rules.form.fields') as JsonObject[]).push({
        id: 'remarks',
        section: 'service',
        type: 'text',
        label: { en: 'Remarks', bn: 'মন্তব্য' },
        required: false,
        maxLength,
      });
    };
    // 200 code points: the last allowed value. govt_organisation of the committed file has 200.
    for (const change of [
      (config: JsonObject) => {
        remarks(200)(config);
        withLine('remarks')(config);
      },
      withLine('govt_organisation'),
    ]) {
      expect(errorsOf(loadEfr(change))).toEqual([]);
    }
    // 201 and 2000 code points: 1 error at the field of the line, with the limit only.
    for (const maxLength of [201, 2000]) {
      expect(
        errorsOf(
          loadEfr((config) => {
            remarks(maxLength)(config);
            withLine('remarks')(config);
          }),
        ),
        String(maxLength),
      ).toEqual([{ path: 'pdf.lines[11].field', code: 'text_too_long', params: { max: 200 } }]);
    }
    // A text field of DRV_EFR made longer: the error is at its own line.
    expect(
      errorsOf(
        loadEfr((config) => {
          field(config, 'village_bn').maxLength = 2000;
        }),
      ),
    ).toEqual([{ path: 'pdf.lines[10].field', code: 'text_too_long', params: { max: 200 } }]);
    // A long text field that no line names: no error.
    expect(errorsOf(loadEfr(remarks(2000)))).toEqual([]);
    // The first rule that applies wins: a duplicate long text line is only a duplicate.
    expect(
      errorsOf(
        loadEfr((config) => {
          field(config, 'village_bn').maxLength = 2000;
          withLine('village_bn')(config);
        }),
      ),
    ).toEqual([
      { path: 'pdf.lines[10].field', code: 'text_too_long', params: { max: 200 } },
      { path: 'pdf.lines[11].field', code: 'duplicate', params: {} },
    ]);
  });
});
