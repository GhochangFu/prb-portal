// @vitest-environment jsdom
// R1-58 Task 10: the read-only field of the step card (revamp §6.2 item 4).
import { describe, expect, it } from 'vitest';
import { ReadOnlyField } from '../../src/layout/ReadOnlyField.js';
import { t } from '../../src/text/i18n.js';
import { markup, textOf } from '../support/content-dom.js';

describe('ReadOnlyField', () => {
  it('TC-R1-58-41 read-only field with a dashed border', () => {
    // (a) The label and the value are joined with aria-labelledby; no form control.
    const a = markup(<ReadOnlyField lang="en" label="Name" value="Ananya Mondal" />);
    const group = a.querySelector('[role="group"]');
    expect(group?.className).toBe('rb-rofield');
    const labelId = group?.getAttribute('aria-labelledby') ?? '';
    expect(labelId).not.toBe('');
    const label = a.querySelector(`[id="${labelId}"]`);
    expect(textOf(label)).toBe('Name');
    expect(textOf(a.querySelector('.rb-rofield-value'))).toBe('Ananya Mondal');
    expect(a.querySelectorAll('input, select, textarea')).toHaveLength(0);

    // (b) The Bengali value is whole.
    const b = markup(<ReadOnlyField lang="bn" label="নাম" value="অনন্যা মণ্ডল" />);
    expect(b.querySelector('.rb-rofield-value')?.textContent).toBe('অনন্যা মণ্ডল');

    // (c) A long value is whole.
    const long = 'A'.repeat(200);
    const c = markup(<ReadOnlyField lang="en" label="Name" value={long} />);
    expect(c.querySelector('.rb-rofield-value')?.textContent).toHaveLength(200);

    // (d) An empty value shows "Not given".
    for (const value of ['', '   ', undefined]) {
      const d = markup(<ReadOnlyField lang="en" label="Name" value={value} />);
      const box = d.querySelector('.rb-rofield-value');
      expect(textOf(box), JSON.stringify(value)).toBe('Not given');
      expect(box?.classList.contains('rb-muted')).toBe(true);
      const dBn = markup(<ReadOnlyField lang="bn" label="নাম" value={value} />);
      expect(textOf(dBn.querySelector('.rb-rofield-value'))).toBe(t('bn', 'profile.notGiven'));
    }
    // The dashed border of portal.css: TC-R1-58-41 (CSS) in test/portal-scope.test.ts (the CSS
    // reader needs the node environment).
  });

  it('TC-R1-61-114 a help text under the value, named by the group', () => {
    const a = markup(<ReadOnlyField lang="en" label="Gender" value="Female" hint="Select it." />);
    const group = a.querySelector('[role="group"]');
    const hintId = group?.getAttribute('aria-describedby') ?? '';
    expect(hintId).not.toBe('');
    expect(textOf(a.querySelector(`[id="${hintId}"]`))).toBe('Select it.');
    // R1-141: the hint is after the value, so the boxes of a row with and without a hint agree.
    expect([...(group?.children ?? [])].map((child) => child.className)).toEqual([
      'rb-label',
      'rb-rofield-value',
      'rb-hint',
    ]);
    // A space before the hint: the text of the group does not run the value into it.
    expect(group?.textContent).toBe('GenderFemale Select it.');
    // No hint: no aria-describedby.
    const b = markup(<ReadOnlyField lang="en" label="Gender" value="Female" />);
    expect(b.querySelector('[role="group"]')?.hasAttribute('aria-describedby')).toBe(false);
  });
});
