import { GENERIC_RULE_TEXT } from '@prb/eligibility';
import type { AreaNames } from '@prb/eligibility';
import { describe, expect, it, vi } from 'vitest';
import { profileFormValues } from '../src/profile-values.js';
import { buildDraftView } from '../src/view.js';
import type { DraftView } from '../src/view.js';
import { draftProfileOf } from './support/drives.js';
import { P_PLAIN, efr } from './support/efr.js';

const NAMES: AreaNames = {
  districts: new Map([
    ['8', { en: 'Darjeeling', bn: 'Darjeeling' }],
    ['22', { en: 'Kalimpong', bn: 'Kalimpong' }],
  ]),
  subdivisions: new Map([
    ['55', { en: 'Darjeeling', bn: 'দার্জিলিং' }],
    ['56', { en: 'Kurseong Sub-Division', bn: 'Kurseong Sub-Division' }],
    ['58', { en: 'Kalimpong Sub-Division', bn: 'কালিম্পং' }],
    ['68', { en: 'Mirik', bn: 'Mirik' }],
  ]),
};

const TEXT_46 =
  'If Permanent address is not in the subdivision Darjeeling or Kurseong Sub-Division or ' +
  'Kalimpong Sub-Division or Mirik, then Can read and write Bengali is Yes';

/** The draft view of `efr_test` for P_PLAIN. */
function view(areaNames: AreaNames | undefined, onTextError: (ruleId: string) => void): DraftView {
  const drive = efr();
  const profile = profileFormValues(P_PLAIN, drive.rules);
  return buildDraftView({
    facts: drive.facts,
    rules: drive.rules,
    window: 'open',
    draft: {
      version: 1,
      fieldValues: profile.values,
      savedSections: [],
      updatedAt: new Date('2024-03-10T06:30:00.000Z'),
      declarations: {},
    },
    profile,
    birthDate: P_PLAIN.dateOfBirth,
    files: [],
    applicant: { name: 'ANANYA MONDAL', fatherName: 'SUBRATA MONDAL', motherName: null },
    draftProfile: draftProfileOf(),
    applicantName: 'ANANYA MONDAL',
    onTextError,
    ...(areaNames === undefined ? {} : { areaNames }),
  });
}

function bengaliRule(draft: DraftView) {
  return draft.eligibility.rules.find((rule) => rule.ruleId === 'bengali_required');
}

describe('R1-87 the draft view of a drive with an area field', () => {
  it('R1-87 P9 buildDraftView gives the rule text with the names', () => {
    const onTextError = vi.fn();
    const withNames = bengaliRule(view(NAMES, onTextError));
    expect(withNames?.text.en).toBe(TEXT_46);
    expect(withNames?.text.bn).toContain('দার্জিলিং বা Kurseong Sub-Division বা কালিম্পং বা Mirik');
    expect(onTextError).not.toHaveBeenCalled();

    const noNames = bengaliRule(view(undefined, onTextError));
    expect(noNames?.text).toStrictEqual(GENERIC_RULE_TEXT);
    expect(onTextError).toHaveBeenCalledTimes(1);
    expect(onTextError.mock.calls[0]).toStrictEqual(['bengali_required']);
  });
});
