// R1-157: a rule that is not met names the answer of the form that breaks it.
import { describe, expect, it } from 'vitest';
import { profileFormValues } from '../src/profile-values.js';
import { parseDraftView } from '../src/view-schema.js';
import { buildDraftView, type DraftView } from '../src/view.js';
import { draftProfileOf } from './support/drives.js';
import { efr, P_PLAIN } from './support/efr.js';

function viewOf(answers: Record<string, unknown>): DraftView {
  const { facts, rules } = efr();
  return buildDraftView({
    facts,
    rules,
    window: 'open',
    draft: {
      version: 2,
      fieldValues: answers,
      savedSections: [],
      updatedAt: new Date('2026-12-30T06:00:00.000Z'),
      declarations: null,
    },
    profile: profileFormValues(P_PLAIN, rules),
    birthDate: P_PLAIN.dateOfBirth,
    files: [],
    applicant: { name: 'TEST CANDIDATE', fatherName: null, motherName: null },
    draftProfile: draftProfileOf(),
    applicantName: 'TEST CANDIDATE',
  });
}

const ruleOf = (view: DraftView, id: string) =>
  view.eligibility.rules.find((rule) => rule.ruleId === id);

describe('the answer that breaks a rule', () => {
  it('TC-R1-157-01 a rule that is not met has the ID of the answer', () => {
    expect(ruleOf(viewOf({ bengali: false }), 'bengali_required')).toMatchObject({
      outcome: 'does_not_meet',
      fieldId: 'bengali',
    });
  });

  it('TC-R1-157-01 a rule that is met or not known has no field', () => {
    expect(ruleOf(viewOf({ bengali: true }), 'bengali_required')).not.toHaveProperty('fieldId');
    expect(ruleOf(viewOf({}), 'bengali_required')).not.toHaveProperty('fieldId');
  });

  it('TC-R1-157-01 the age rule and a rule of 2 answers', () => {
    const view = viewOf({ bengali: false, efr_community: 'gorkha' });
    // The community rules read the category of the profile: the answer is the community, or none.
    for (const rule of view.eligibility.rules) {
      if (rule.outcome !== 'does_not_meet') expect(rule).not.toHaveProperty('fieldId');
    }
  });

  it('TC-R1-157-01 each field is a visible answer and not a profile value', () => {
    const view = viewOf({ bengali: false, indian_citizen: false });
    const fields = view.eligibility.rules.flatMap((rule) =>
      rule.fieldId === undefined ? [] : [rule.fieldId],
    );
    expect(fields.length).toBeGreaterThan(0);
    for (const field of fields) {
      expect(view.visibleFields).toContain(field);
      expect(view.fromProfile).not.toContain(field);
    }
  });

  it('TC-R1-158-01 the browser keeps the field when it reads the answer of the server', () => {
    const view = viewOf({ bengali: false });
    const read = parseDraftView(JSON.parse(JSON.stringify(view)));
    expect(read).toEqual(JSON.parse(JSON.stringify(view)));
    expect(
      read?.eligibility.rules.find((rule) => rule.ruleId === 'bengali_required'),
    ).toMatchObject({
      outcome: 'does_not_meet',
      fieldId: 'bengali',
    });
  });
});
