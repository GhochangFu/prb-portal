// R1-160: a document with details in the preview. Its row is the full width of the group, the file
// and the details are side by side, and each caption is above its value.
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { packageDir, parseRules, readText, valueOf } from './support/css.js';

const rules = parseRules(readText(join(packageDir, 'src/styles/portal.css')));
const valueIn = (selector: string, property: string) =>
  valueOf(
    rules.filter((rule) => rule.selectors.includes(selector)),
    property,
  );
const DOC = '.rb-portal .rb-preview-doc';

describe('TC-R1-160-10 the details of a document in the preview', () => {
  it('the row is the full width', () => {
    expect(
      valueIn('.rb-portal .rb-preview-group > .rb-preview-list > .rb-preview-wide', 'grid-column'),
    ).toBe('1 / -1');
  });

  it('the file and the details wrap, and no part is narrower than its text needs', () => {
    expect(valueIn(DOC, 'flex-wrap')).toBe('wrap');
    expect(valueIn(DOC, 'justify-content')).toBe('flex-start');
    expect(valueIn(`${DOC} > div`, 'flex')).toBe('0 0 9rem');
    expect(valueIn(`${DOC} > .rb-doc-details`, 'flex')).toBe('1 1 14rem');
  });

  it('a caption is above its value: the row of .rb-kv does not apply', () => {
    expect(valueIn(`${DOC} > div`, 'display')).toBe('block');
    expect(valueIn(`${DOC} > .rb-doc-details > div`, 'display')).toBe('block');
    expect(valueIn(`${DOC} dt`, 'font-weight')).toBe('400');
  });
});
