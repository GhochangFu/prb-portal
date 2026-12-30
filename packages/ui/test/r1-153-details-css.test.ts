// R1-153: the layout of the details of a document. The label, the box, the hint and the error of
// each field are 4 rows of 1 grid, so the boxes are level when a label or a hint is long.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));
const FIELD = '.rb-portal .rb-doc-fields > .rb-fieldgrid > *';
const valueIn = (selector: string, property: string) =>
  valueOf(
    rules.filter((rule) => rule.selectors.includes(selector)),
    property,
  );

describe('TC-R1-153-119 the details of a document are level', () => {
  it('the fields share the rows of the grid', () => {
    expect(valueIn(FIELD, 'grid-template-rows')).toBe('subgrid');
    expect(valueIn(FIELD, 'grid-row')).toBe('span 4');
    expect(valueIn(`${FIELD} > :is(.rb-field, .rb-fieldset)`, 'display')).toBe('contents');
  });

  it('the label, the box, the hint and the error have 1 row each', () => {
    const rowOf = (parts: string) => valueIn(`${FIELD} > * > ${parts}`, 'grid-row');
    expect(rowOf(':is(.rb-label, .rb-legend)')).toBe('1');
    expect(rowOf(':is(.rb-input, .rb-ctl, .rb-dob)')).toBe('2');
    expect(rowOf('.rb-hint')).toBe('3');
    expect(rowOf('.rb-error-msg')).toBe('4');
  });

  it('the frame of a missing document goes around its details', () => {
    const selector =
      ":where(html:not([data-theme='contrast'])) .rb-portal .rb-doctable tr[data-state='missing'] + .rb-doc-more";
    expect(valueIn(selector, 'background')).toBe('var(--primary-soft)');
  });
});
