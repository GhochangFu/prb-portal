// Tests of labelsOf (R1-29, owner answer Q8): the English and Bengali labels of the fields and of
// the documents of a loaded configuration, by ID. The console shows them in place of the IDs in the
// table of the test candidates.
import { loadDriveConfigText } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { labelsOf } from '../src/publish-entry.js';
import { editedVersionFiles } from '../src/test-support/index.js';
import { CODE, REPO_DRIVES_ROOT } from './support/trees.js';

function loaded(edit: (config: Record<string, unknown>) => void) {
  const files = editedVersionFiles({ root: REPO_DRIVES_ROOT, driveCode: CODE, version: 2, edit });
  const config = loadDriveConfigText(new TextDecoder().decode(files.config));
  if (!config.ok) {
    throw new Error('not loaded');
  }
  return config;
}

describe('the labels of a configuration', () => {
  it('TC-R1-29-93 (labels) each field and each document by ID, in English and Bengali', () => {
    const config = loaded((json) => {
      (json.rules as Record<string, unknown>).documents = [
        { id: 'photo', label: { en: 'Photograph', bn: 'ছবি' } },
      ];
    });
    const labels = labelsOf(config);
    expect(labels.fields.birth_date).toStrictEqual({ en: 'Date of birth', bn: 'জন্ম তারিখ' });
    expect(labels.fields.gender).toStrictEqual({ en: 'Gender', bn: 'লিঙ্গ' });
    expect(Object.keys(labels.fields)).toStrictEqual(
      config.rules.form.fields.map((field) => field.id),
    );
    expect(labels.documents.photo).toStrictEqual({ en: 'Photograph', bn: 'ছবি' });
    // An ID that is not in the configuration has no entry, also a name of Object.prototype.
    expect(Object.hasOwn(labels.fields, 'no_such_field')).toBe(false);
    expect(Object.hasOwn(labels.fields, 'toString')).toBe(false);
    expect(Object.keys(labels.documents)).toStrictEqual(['photo']);
    // A copy: a change of the map does not change the configuration.
    const birth = labels.fields.birth_date;
    if (birth !== undefined) {
      birth.en = 'changed';
    }
    expect(config.rules.form.fields[0]?.label.en).toBe('Date of birth');
  });

  it('TC-R1-29-93 (labels) a configuration with no document gives an empty map', () => {
    const labels = labelsOf(loaded(() => undefined));
    expect(labels.documents).toStrictEqual({});
  });
});
