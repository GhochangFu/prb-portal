// @vitest-environment jsdom
// The icon, the states and the show-password button of a text box (R1-96, owner decision 7 of
// 2026-12-22): TC-R1-96-45, -46 and -47.
import { act } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DateOfBirth, ReadOnlyField, TextField } from '../../src/index.js';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let host: HTMLDivElement;
let root: Root | undefined;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host.remove();
});

function show(node: React.ReactElement): void {
  act(() => {
    root = createRoot(host);
    root.render(node);
  });
}

function find<T extends Element>(selector: string, type: new () => T): T {
  const found = host.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`no ${selector}`);
  return found;
}

function click(element: Element): void {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

const PASSWORD = (
  <TextField
    id="password"
    name="password"
    label="Password"
    type="password"
    icon="key"
    showPassword
    required
    autoComplete="current-password"
    maxLength={512}
    defaultValue="TEST-value"
  />
);

describe('the icon of a text box', () => {
  it('TC-R1-96-45 with a suffix and no prefix the icon shows before the box', () => {
    show(<TextField id="fee" label="Number" icon="card" suffix="cm" />);
    const affix = find('.rb-input-group > .rb-input-affix:first-child', Element);
    expect(affix.querySelectorAll('svg')).toHaveLength(1);
    expect(affix.nextElementSibling).toBe(find('input#fee', Element));
    expect(find('.rb-input-group', Element).classList.contains('rb-ctl-lead')).toBe(false);
  });

  it('TC-R1-96-46 a value stays when the state "correct" comes after it', () => {
    show(<TextField id="mobile" label="Mobile" success={undefined} />);
    const input = find('input#mobile', HTMLInputElement);
    input.value = '9876500001';
    act(() => root?.render(<TextField id="mobile" label="Mobile" success="Verified" />));
    expect(find('input#mobile', HTMLInputElement)).toBe(input);
    expect(input.value).toBe('9876500001');
    expect(host.textContent).toContain('Verified');
  });

  it('TC-R1-96-45 1 decorative icon comes before the box, and the label is above it', () => {
    show(<TextField id="name" label="Name" icon="user" required />);
    const icon = find('.rb-ctl-icon', Element);
    expect(icon.querySelectorAll('svg')).toHaveLength(1);
    expect(icon.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(icon.nextElementSibling).toBe(find('input#name', Element));
    const label = find('label.rb-label', HTMLLabelElement);
    expect(label.control).toBe(find('input', Element));
    expect(label.contains(icon)).toBe(false);
    expect(label.compareDocumentPosition(icon) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('TC-R1-96-45 with a prefix the icon is before the prefix', () => {
    show(<TextField id="mobile" label="Mobile" icon="phone" prefix="+91" required />);
    const affix = find('.rb-input-group > .rb-input-affix', Element);
    expect(affix.querySelectorAll('svg')).toHaveLength(1);
    expect(affix.textContent).toBe('+91');
    expect(host.querySelector('.rb-ctl-icon')).toBeNull();
  });

  // The order of the attributes has no meaning.
  it('TC-R1-96-45 a box with no icon keeps its markup', () => {
    expect(renderToStaticMarkup(<TextField id="a" label="A" type="password" required />)).toBe(
      '<div class="rb-field"><label class="rb-label" for="a">A' +
        '<span class="rb-req" aria-hidden="true">*</span></label>' +
        '<input class="rb-input" id="a" required="" type="password"/></div>',
    );
  });

  it('TC-R1-96-45 a box that becomes locked stays the same box, with its value', () => {
    show(<TextField id="n" label="Name" icon="user" readOnly={false} />);
    const input = find('input', HTMLInputElement);
    input.value = 'TEST';
    act(() => root?.render(<TextField id="n" label="Name" icon="user" readOnly />));
    expect(find('input', Element)).toBe(input);
    expect(input.value).toBe('TEST');
    expect(host.querySelectorAll('.rb-ctl-mark svg')).toHaveLength(1);
  });

  it('TC-R1-96-45 only the first box of a date of birth has the calendar', () => {
    show(<DateOfBirth id="dob" legend="Date of birth" icon />);
    expect(host.querySelectorAll('.rb-dob svg')).toHaveLength(1);
    expect(find('.rb-ctl-icon', Element).nextElementSibling?.id).toBe('dob-day');
    act(() => root?.render(<DateOfBirth id="dob" legend="Date of birth" />));
    expect(host.querySelectorAll('.rb-dob svg')).toHaveLength(0);
  });
});

describe('the states of a text box', () => {
  it('TC-R1-96-46 "correct" has a check mark and a text that describes the box', () => {
    show(<TextField id="m" label="Mobile" hint="10 digits" success="Verified" defaultValue="9" />);
    const input = find('input', Element);
    expect(input.getAttribute('aria-describedby')).toBe('m-hint m-success');
    expect(find('#m-success', Element).textContent).toBe('Verified');
    expect(find('#m-success', Element).querySelectorAll('svg')).toHaveLength(1);
    expect(find('.rb-ctl-mark', Element).querySelectorAll('svg')).toHaveLength(1);
    expect(find('.rb-field', Element).classList.contains('rb-field-ok')).toBe(true);
    expect(input.hasAttribute('aria-invalid')).toBe(false);
  });

  it('TC-R1-96-46 an error wins over "correct"', () => {
    show(<TextField id="m" label="Mobile" success="Verified" error="Enter 10 digits" />);
    expect(host.querySelector('#m-success')).toBeNull();
    expect(host.querySelector('.rb-ctl-mark')).toBeNull();
    expect(find('.rb-field', Element).className).toBe('rb-field rb-field-error');
    expect(find('input', Element).getAttribute('aria-invalid')).toBe('true');
  });

  it('TC-R1-96-46 a locked box and a locked value show a lock', () => {
    show(
      <>
        <TextField id="m" label="Mobile" prefix="+91" readOnly defaultValue="9" />
        <ReadOnlyField lang="en" label="State" value="West Bengal" icon="pin" />
      </>,
    );
    expect(find('.rb-input-group .rb-ctl-mark', Element).querySelectorAll('svg')).toHaveLength(1);
    const value = find('.rb-rofield-value', Element);
    expect(value.textContent).toBe('West Bengal');
    expect(value.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(2);
  });
});

describe('show password', () => {
  it('TC-R1-96-47 the button shows and hides the password; the value and the attributes stay', () => {
    show(<form>{PASSWORD}</form>);
    const input = find('input', HTMLInputElement);
    const button = find('button', HTMLButtonElement);
    const attributes = () =>
      input
        .getAttributeNames()
        .filter((name) => name !== 'type')
        .map((name) => `${name}=${String(input.getAttribute(name))}`);
    const before = attributes();
    let submits = 0;
    find('form', Element).addEventListener('submit', (event) => {
      event.preventDefault();
      submits += 1;
    });
    expect(button.type).toBe('button');
    expect(button.hidden).toBe(false);
    expect(button.textContent).toBe('Show password');
    expect(button.getAttribute('aria-controls')).toBe('password');
    expect(input.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(input.type).toBe('password');
    input.value = 'TEST-other';
    click(button);
    expect(input.type).toBe('text');
    expect(button.textContent).toBe('Hide password');
    expect(input.value).toBe('TEST-other');
    expect(attributes()).toEqual(before);
    click(button);
    expect(input.type).toBe('password');
    expect(button.textContent).toBe('Show password');
    expect(find('input', Element)).toBe(input);
    expect(submits).toBe(0);
  });

  it('TC-R1-96-47 a submit hides the password again', () => {
    show(<form>{PASSWORD}</form>);
    const form = find('form', HTMLFormElement);
    const input = find('input', HTMLInputElement);
    let typeAtSubmit = '';
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      typeAtSubmit = input.type;
    });
    click(find('button', Element));
    expect(input.type).toBe('text');
    act(() => {
      form.requestSubmit();
    });
    expect(input.value).toBe('TEST-value');
    expect(typeAtSubmit).toBe('password');
    expect(input.type).toBe('password');
    expect(find('button', Element).textContent).toBe('Show password');
  });

  it('TC-R1-96-47 the button has a Bengali name and is hidden before hydration', () => {
    const field = (
      <TextField id="p" label="পাসওয়ার্ড" lang="bn" type="password" showPassword required />
    );
    host.innerHTML = renderToString(field);
    expect(find('button', HTMLButtonElement).hidden).toBe(true);
    expect(find('input', Element).getAttribute('type')).toBe('password');
    act(() => {
      root = hydrateRoot(host, field);
    });
    expect(find('button', HTMLButtonElement).hidden).toBe(false);
    expect(find('button', Element).textContent).toBe('পাসওয়ার্ড দেখান');
    click(find('button', Element));
    expect(find('button', Element).textContent).toBe('পাসওয়ার্ড লুকান');
  });
});
