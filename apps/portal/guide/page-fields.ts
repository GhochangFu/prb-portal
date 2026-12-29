// What the page shows (R1-144): the controls with their labels, help texts and boxes. The functions
// `readMarks` and `readControls` run in the browser, so each one is complete in itself. They know
// the general parts of @prb/ui (label, legend, hint), not the layout of a form.
import type { Page } from '@playwright/test';
import type { GuideBox } from '../lib/guide-format.ts';

export type MarkKind =
  | 'text'
  | 'number'
  | 'date'
  | 'select'
  | 'choice'
  | 'check'
  | 'code'
  | 'password'
  | 'file'
  | 'button';

/** A field that the pointer shows. */
export interface Mark {
  id: string;
  kind: MarkKind;
  label: string;
  help: string | undefined;
  required: boolean;
  /** On the page, in CSS pixels. */
  box: GuideBox;
}

/** The attribute of an element that the script marks itself: its value is the ID. */
export const MARK_ATTRIBUTE = 'data-guide-mark';

export interface Control {
  name: string;
  kind: 'text' | 'date' | 'select' | 'radio' | 'checkbox';
  label: string;
  required: boolean;
  disabled: boolean;
  filled: boolean;
  options: { value: string; label: string }[];
}

/* The code below runs in the browser. */

function readMarksInPage([root, attribute]: [string, string]): Mark[] {
  const area = document.querySelector(root);
  if (area === null) return [];

  const clean = (node: Element | null | undefined): string => {
    if (node === null || node === undefined) return '';
    const copy = node.cloneNode(true) as Element;
    for (const part of copy.querySelectorAll('.rb-req, .rb-optional, .rb-sr, small, svg, input')) {
      part.remove();
    }
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };
  const shows = (node: Element): boolean => {
    const { width, height } = node.getBoundingClientRect();
    return width > 0 && height > 0 && getComputedStyle(node).visibility !== 'hidden';
  };
  const boxOf = (nodes: readonly Element[]): Mark['box'] => {
    const rects = nodes.filter(shows).map((node) => {
      // A label is as wide as its row: only its text counts.
      if (!node.matches('legend, label:not(.rb-choice, .rb-btn)'))
        return node.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect();
    });
    const left = Math.min(...rects.map((rect) => rect.left));
    const top = Math.min(...rects.map((rect) => rect.top));
    return {
      x: left + scrollX,
      y: top + scrollY,
      w: Math.max(...rects.map((rect) => rect.right)) - left,
      h: Math.max(...rects.map((rect) => rect.bottom)) - top,
    };
  };
  const helpOf = (...nodes: (Element | null)[]): string | undefined => {
    const ids = nodes.flatMap((node) =>
      (node?.getAttribute('aria-describedby') ?? '').split(/\s+/),
    );
    const text = [...new Set(ids)]
      .map((id) => (id === '' ? null : document.getElementById(id)))
      .filter((node) => node?.classList.contains('rb-hint') === true)
      .map(clean)
      .filter((part) => part !== '')
      .join(' ');
    return text === '' ? undefined : text;
  };
  const isRequired = (control: Element, label: Element | null | undefined): boolean =>
    (control as HTMLInputElement).required || label?.querySelector('.rb-req') != null;

  const marks: Mark[] = [];
  const seen = new Set<string>();
  const add = (mark: Mark): void => {
    if (mark.label === '' || seen.has(mark.id)) return;
    seen.add(mark.id);
    marks.push({ ...mark, help: mark.help === mark.label ? undefined : mark.help });
  };

  const selector = `input:not([type="hidden"]), select, textarea, button[type="submit"], [${attribute}]`;
  for (const node of area.querySelectorAll(selector)) {
    const own = node.getAttribute(attribute);
    if (own !== null) {
      if (shows(node)) {
        add({
          id: own,
          kind: 'button',
          label: node.getAttribute('aria-label') ?? clean(node),
          help: undefined,
          required: false,
          box: boxOf([node]),
        });
      }
      continue;
    }
    if (node instanceof HTMLButtonElement) {
      if (!shows(node)) continue;
      add({
        id: 'next',
        kind: 'button',
        label: clean(node),
        help: undefined,
        required: false,
        box: boxOf([node]),
      });
      continue;
    }
    const control = node as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    // A locked box is a value of the server: the candidate does nothing there.
    if (control instanceof HTMLInputElement && control.readOnly) continue;
    const name = control.name;
    const group = control.closest('fieldset');
    const legend = group?.querySelector(':scope > legend');

    if (control.type === 'file') {
      const button = control.closest('label');
      const row = control.closest('tr');
      const title =
        row?.querySelector('th') ?? control.closest('section')?.querySelector('h2, h3') ?? null;
      if (button === null || !shows(button)) continue;
      add({
        id: name === '' ? (title?.id ?? 'file') : name,
        kind: 'file',
        label: clean(title),
        help: undefined,
        required: true,
        box: boxOf([button]),
      });
    } else if (control.closest('.rb-otp') !== null) {
      const boxes = [...(control.closest('.rb-otp')?.children ?? [])];
      add({
        id: name,
        kind: 'code',
        label: clean(legend),
        help: helpOf(control),
        required: true,
        box: boxOf(boxes),
      });
    } else if (control.closest('.rb-dob') !== null) {
      const parts = control.closest('.rb-dob');
      if (parts === null || !shows(parts)) continue;
      add({
        id: name.replace(/-(?:day|month|year)$/, ''),
        kind: 'date',
        label: clean(legend),
        help: helpOf(group),
        required: isRequired(control, legend),
        box: boxOf([...(legend ? [legend] : []), ...parts.querySelectorAll('label, input')]),
      });
    } else if (control.type === 'radio' || (control.type === 'checkbox' && legend != null)) {
      const labels = [...(group?.querySelectorAll('label.rb-choice') ?? [])];
      if (!labels.some(shows)) continue;
      add({
        id: name,
        kind: control.type === 'radio' ? 'choice' : 'check',
        label: clean(legend),
        help: helpOf(group),
        required: isRequired(control, legend),
        box: boxOf([...(legend ? [legend] : []), ...labels]),
      });
    } else {
      const label =
        control.closest('label') ??
        (control.id === ''
          ? null
          : document.querySelector(`label[for="${CSS.escape(control.id)}"]`));
      if (label === null || !shows(label)) continue;
      const kind =
        control.type === 'checkbox'
          ? 'check'
          : control.type === 'password'
            ? 'password'
            : control instanceof HTMLSelectElement
              ? 'select'
              : control.inputMode === 'numeric' || control.inputMode === 'decimal'
                ? 'number'
                : 'text';
      const box = control.closest('.rb-ctl, .rb-input-group') ?? control;
      add({
        id: name === '' ? control.id : name,
        kind,
        label: clean(label),
        help: helpOf(control),
        required: isRequired(control, label),
        box: boxOf([label, box]),
      });
    }
  }
  return marks;
}

function readControlsInPage(root: string): Control[] {
  const area = document.querySelector(root);
  if (area === null) return [];
  const clean = (node: Element | null | undefined): string => {
    if (node === null || node === undefined) return '';
    const copy = node.cloneNode(true) as Element;
    for (const part of copy.querySelectorAll('.rb-req, .rb-optional, .rb-sr, small')) part.remove();
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };
  const found = new Map<string, Control>();
  type Any = HTMLInputElement | HTMLSelectElement;
  for (const node of area.querySelectorAll<Any>('input, select')) {
    const { name, type } = node;
    if (name === '' || ['hidden', 'file', 'password'].includes(type)) continue;
    if (node.closest('.rb-otp') !== null) continue;
    if (node instanceof HTMLInputElement && node.readOnly) continue;
    const label =
      node.closest('label') ?? document.querySelector(`label[for="${CSS.escape(node.id)}"]`);
    const legend = node.closest('fieldset')?.querySelector(':scope > legend');
    const date = /^(.+)-(?:day|month|year)$/.exec(name);
    const base = { required: node.required, disabled: node.disabled };
    if (date !== null && node.closest('.rb-dob') !== null) {
      const id = date[1] ?? name;
      const before = found.get(id);
      found.set(id, {
        ...base,
        name: id,
        kind: 'date',
        label: clean(legend),
        filled: node.value !== '' && before?.filled !== false,
        options: [],
      });
    } else if (type === 'radio' || type === 'checkbox') {
      const before = found.get(name);
      found.set(name, {
        ...base,
        name,
        kind: type,
        label: before?.label ?? clean(type === 'radio' ? (legend ?? label) : label),
        filled: before?.filled === true || node.checked,
        options: [...(before?.options ?? []), { value: node.value, label: clean(label) }],
      });
    } else {
      const options =
        node instanceof HTMLSelectElement
          ? [...node.options]
              .filter((option) => option.value !== '')
              .map((option) => ({ value: option.value, label: option.text.trim() }))
          : [];
      found.set(name, {
        ...base,
        name,
        kind: node instanceof HTMLSelectElement ? 'select' : 'text',
        label: clean(label),
        filled: node.value !== '',
        options,
      });
    }
  }
  return [...found.values()];
}

/* The code below runs in Node.js. */

/** The fields that show in the area, in the order of the page. */
export function readMarks(page: Page, root: string): Promise<Mark[]> {
  return page.evaluate(readMarksInPage, [root, MARK_ATTRIBUTE] as [string, string]);
}

/** The controls of the area that have a name, without the code, the password and the files. */
export function readControls(page: Page, root: string): Promise<Control[]> {
  return page.evaluate(readControlsInPage, root);
}

/** The text that the area shows, with the typed values. The guard reads it. */
export function shownText(page: Page, root: string): Promise<string> {
  return page.evaluate((selector) => {
    const area = document.querySelector<HTMLElement>(selector);
    if (area === null) return '';
    const values = [...area.querySelectorAll('input')]
      .filter((input) => !['hidden', 'radio', 'checkbox', 'file'].includes(input.type))
      .map((input) => input.value);
    return [area.innerText, values.join('\n')].join('\n');
  }, root);
}
