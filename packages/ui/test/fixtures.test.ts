// The fixture index of the gallery (Task 9 of R1-38; the 7th map of R1-58; the 8th map, the samples, of R1-60): the fixture maps in one object. The
// gallery (apps/ui-gallery) renders each name; the e2e tests of TC-R1-38-74 run axe on each one.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { consoleFixtures } from '../src/fixtures/console.js';
import { contentFixtures } from '../src/fixtures/content.js';
import { formFixtures } from '../src/fixtures/form.js';
import { frameFixtures } from '../src/fixtures/frame.js';
import { layoutFixtures } from '../src/fixtures/layout.js';
import { type FixtureEntry, fixtures, mergeFixtures } from '../src/fixtures/index.js';
import { primitiveFixtures } from '../src/fixtures/primitives.js';
import { sampleFixtures } from '../src/fixtures/samples.js';
import { shellFixtures } from '../src/fixtures/shell.js';

const MAPS = [
  primitiveFixtures,
  shellFixtures,
  frameFixtures,
  formFixtures,
  contentFixtures,
  consoleFixtures,
  layoutFixtures,
  sampleFixtures,
];

describe('fixtures', () => {
  it('TC-R1-38-74 (fixture index) has the 51 fixtures of the 8 maps', () => {
    expect(MAPS.map((map) => Object.keys(map).length)).toEqual([5, 6, 1, 10, 15, 2, 8, 4]);
    const names = MAPS.flatMap((map) => Object.keys(map)).sort();
    expect(Object.keys(fixtures).sort()).toEqual(names);
    expect(names).toHaveLength(51);
    for (const map of MAPS) {
      for (const [name, entry] of Object.entries(map)) {
        expect(fixtures[name]).toBe(entry);
      }
    }
  });

  it('TC-R1-38-74 (fixture index) each fixture renders in English', () => {
    for (const [name, entry] of Object.entries(fixtures)) {
      const html = renderToStaticMarkup(entry.render({ lang: 'en', params: {} }));
      expect(html.length, name).toBeGreaterThan(0);
    }
  });

  it('TC-R1-38-74 (fixture index) a name in 2 maps throws', () => {
    const entry: FixtureEntry = { render: () => createElement('p', null, 'x') };
    expect(() => mergeFixtures({ a: entry }, { b: entry }, { a: entry })).toThrow(
      new Error('Duplicate fixture: a'),
    );
    expect(Object.keys(mergeFixtures({ a: entry }, { b: entry }))).toEqual(['a', 'b']);
  });

  it('TC-R1-38-40 (fixture) the child of form-step-frame is a FormSection with the back link and Save and continue', () => {
    const entry = fixtures['form-step-frame'];
    expect(entry).toBeDefined();
    for (const lang of ['en', 'bn'] as const) {
      const html = renderToStaticMarkup(
        entry?.render({ lang, params: { current: '2' } }) ?? createElement('p'),
      );
      // The head row and the note on the required fields come only from FormSection.
      expect(html).toContain('rb-panel-head rb-panel-head-row');
      expect(html).toContain('rb-req-note');
      expect(html).toMatch(/<a class="rb-btn rb-btn-tertiary rb-back" href="[^"]*step-1">/);
      const save = lang === 'en' ? 'Save and continue' : 'সংরক্ষণ করে এগিয়ে যান';
      expect(html).toContain(
        `<button type="submit" class="rb-btn rb-btn-primary">${save}</button>`,
      );
    }
  });
});
