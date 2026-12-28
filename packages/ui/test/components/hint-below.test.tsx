// @vitest-environment jsdom
// R1-142: the hint under the control, so that the boxes of a row of the grid stay level.
import { describe, expect, it } from 'vitest';
import { ChoiceGroup, SelectField } from '../../src/form/index.js';
import { isAfter, one, renderDom } from '../support/form-dom.js';

const OPTIONS = [{ value: 'a', label: 'A' }];

describe('hintBelow', () => {
  it('TC-R1-142-31 the hint of a select is under the box and still describes it', () => {
    const field = { id: 'x', label: 'X', hint: 'Help', error: 'Wrong', options: OPTIONS };
    const { root } = renderDom(<SelectField {...field} hintBelow />);
    const select = one(root, 'select#x');
    expect(isAfter(select, one(root, '#x-hint'))).toBe(true);
    expect(select.getAttribute('aria-describedby')).toBe('x-hint x-error');
    const above = renderDom(<SelectField {...field} id="y" />).root;
    expect(isAfter(one(above, '#y-hint'), one(above, 'select#y'))).toBe(true);
  });

  it('TC-R1-142-32 the hint of a choice group is under the choices and still describes it', () => {
    const { root } = renderDom(
      <ChoiceGroup type="radio" name="z" legend="Z" hint="Help" hintBelow options={OPTIONS} />,
    );
    expect(isAfter(one(root, '.rb-choices'), one(root, '#z-hint'))).toBe(true);
    expect(one(root, 'fieldset').getAttribute('aria-describedby')).toBe('z-hint');
  });
});
