// R1-153 (plan P7): the details of the certificates are not in the application PDF.
import { describe, expect, it } from 'vitest';
import { documentModelOf } from '../src/index.js';
import { legacyDocumentModelOf } from '../src/legacy/model.js';
import { F1, legacyView } from '../src/test-support/legacy-seed.js';

const label = (en: string) => ({ en, bn: en });

/** The legacy test drive with 1 certificate of 2 details. */
function withDetails(config: Record<string, unknown>): void {
  const rules = config.rules as {
    form: { sections: object[]; fields: object[] };
    documents: object[];
  };
  rules.form.sections.push({ id: 'certificates', title: label('Certificate details') });
  const field = { section: 'certificates', required: true };
  rules.form.fields.push(
    { ...field, id: 'cert_no', type: 'text', maxLength: 60, label: label('Certificate number') },
    { ...field, id: 'cert_date', type: 'date', notFuture: true, label: label('Issue date') },
  );
  rules.documents.push({
    id: 'cert',
    label: label('Test certificate'),
    details: ['cert_no', 'cert_date'],
  });
}

describe('TC-R1-153-23 the PDF of an application with details', () => {
  const candidate = {
    ...F1,
    values: { ...F1.values, cert_no: 'TESTNO/77', cert_date: '2023-11-21' },
  };
  const view = legacyView(candidate, withDetails);

  it('the view has the details', () => {
    expect(view.values).toMatchObject({ cert_no: 'TESTNO/77', cert_date: '2023-11-21' });
  });

  it.each(['en', 'bn'] as const)('the standard model has no detail (%s)', (language) => {
    const model = documentModelOf(view, language);
    expect(model).toStrictEqual(documentModelOf(legacyView(F1), language));
    expect(JSON.stringify(model)).not.toContain('TESTNO');
  });

  it('the legacy model has no detail', () => {
    const options = { formTitle: undefined, checksumKey: 'a'.repeat(64) };
    expect(legacyDocumentModelOf(view, options)).toStrictEqual(
      legacyDocumentModelOf(legacyView(F1), options),
    );
  });
});
