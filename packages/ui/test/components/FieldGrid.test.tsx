// @vitest-environment jsdom
// R1-58 Task 9: the span of a field from its type (revamp §6.4) and the field grid (§6.2 item 4).
import { describe, expect, it } from 'vitest';
import { FieldGrid, FieldGridItem } from '../../src/layout/FieldGrid.js';
import { fieldSpan, type SpanField } from '../../src/layout/fieldSpan.js';
import { markup } from '../support/content-dom.js';

function options(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `option-${String(index + 1)}`);
}

describe('fieldSpan', () => {
  it('TC-R1-58-31, TC-R1-121-06 span by field type, with the boundaries', () => {
    expect([1, 60, 61, 500].map((maxLength) => fieldSpan({ type: 'text', maxLength }))).toEqual([
      1, 1, 2, 2,
    ]);
    expect(fieldSpan({ type: 'text' })).toBe(2);
    expect(fieldSpan({ type: 'number' })).toBe(1);
    expect(fieldSpan({ type: 'date' })).toBe(1);
    expect(fieldSpan({ type: 'yes_no' })).toBe(1);
    expect(fieldSpan({ type: 'pick_list', options: options(12) })).toBe(1);
    expect(fieldSpan({ type: 'pick_list', control: 'radios', options: options(4) })).toBe(1);
    expect(fieldSpan({ type: 'pick_list', control: 'radios', options: options(5) })).toBe(3);
    expect(fieldSpan({ type: 'pick_list', control: 'select', options: options(5) })).toBe(1);
    expect(fieldSpan({ type: 'address' })).toBe(3);
    expect(fieldSpan({ type: 'table' })).toBe(3);
    expect(fieldSpan({ type: 'upload' })).toBe(3);
    expect(fieldSpan({ type: 'x' })).toBe(3);
    // TC-R1-121-06: 5 or more radios take the full row; 4 or fewer do not change.
    const radios = [1, 4, 5, 6].map((n) =>
      fieldSpan({ type: 'pick_list', control: 'radios', options: options(n) }),
    );
    expect(radios).toEqual([1, 1, 3, 3]);
    // R1-141: a label that is too long for 1 column gets 2 columns, or the full row, so that it
    // stays on 1 line and the boxes of the row agree. A wider span of the type stays.
    const labels = [40, 41, 95, 96].map((labelLength) =>
      fieldSpan({ type: 'yes_no', labelLength }),
    );
    expect(labels).toEqual([1, 2, 2, 3]);
    expect(fieldSpan({ type: 'text', maxLength: 500, labelLength: 10 })).toBe(2);
    expect(fieldSpan({ type: 'address', labelLength: 50 })).toBe(3);
    // R1-141: the same for a help text above the control: 2 columns, or the full row.
    const helps = [65, 66, 130, 131].map((helpLength) => fieldSpan({ type: 'yes_no', helpLength }));
    expect(helps).toEqual([1, 2, 2, 3]);
    // R1-141: a date has the labels of its 3 boxes above them. With a long label it takes the row.
    expect(fieldSpan({ type: 'date', labelLength: 40 })).toBe(1);
    expect(fieldSpan({ type: 'date', labelLength: 41 })).toBe(3);
    // R1-141: radios that show more fields take the full row; a select does not.
    expect(
      fieldSpan({ type: 'pick_list', control: 'radios', options: options(2), leads: true }),
    ).toBe(3);
    expect(
      fieldSpan({ type: 'pick_list', control: 'select', options: options(9), leads: true }),
    ).toBe(1);
    // A `span` key of the drive file is not read: the type sets the span.
    expect(fieldSpan({ type: 'number', span: 3 } as SpanField)).toBe(1);
    expect(fieldSpan({ type: 'address', span: 1 } as SpanField)).toBe(3);
  });
});

describe('FieldGrid', () => {
  it('TC-R1-58-33 the span is a class, not an inline style', () => {
    const host = markup(
      <FieldGrid>
        <FieldGridItem span={1}>one</FieldGridItem>
        <FieldGridItem span={2}>two</FieldGridItem>
        <FieldGridItem span={3}>three</FieldGridItem>
      </FieldGrid>,
    );
    const root = host.firstElementChild;
    expect(root?.className).toBe('rb-fieldgrid rb-compact');
    expect([...(root?.children ?? [])].map((child) => child.className)).toEqual([
      'rb-span-1',
      'rb-span-2',
      'rb-span-3',
    ]);
    expect(host.querySelectorAll('[style]')).toHaveLength(0);

    const plain = markup(
      <FieldGrid>
        <FieldGridItem>one</FieldGridItem>
      </FieldGrid>,
    );
    expect(plain.querySelector('.rb-fieldgrid > div')?.className).toBe('rb-span-1');
  });
});
