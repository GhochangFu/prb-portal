// The content list of a page (TC-R1-97-59): the headings, the texts, the fields (name, type,
// required, limits, options), the links, the buttons and the names for a screen reader, in the order
// of the page. A test compares the list with a fixed list of the page before a layout change.

function clean(text: string | null): string {
  return (text ?? '').replace(/\s+/g, ' ').trim();
}

/** The attributes of a control that can change what the candidate can type. */
const LIMITS = [
  'required',
  'disabled',
  'readonly',
  'checked',
  'multiple',
  'min',
  'max',
  'step',
  'minlength',
  'maxlength',
  'pattern',
  'inputmode',
  'autocomplete',
  'accept',
  'placeholder',
  'aria-required',
  'aria-disabled',
  'aria-invalid',
] as const;

function field(element: HTMLElement): string {
  const parts = [`field ${element.tagName.toLowerCase()}`];
  for (const name of ['type', 'name', ...LIMITS]) {
    const value = element.getAttribute(name);
    if (value !== null) parts.push(value === '' ? name : `${name}=${value}`);
  }
  if (element instanceof HTMLSelectElement) {
    const options = [...element.options].map(
      (option) => `${option.value}:${clean(option.textContent)}`,
    );
    parts.push(`value=${element.value}`, `options=[${options.join(' | ')}]`);
  } else if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    if (element.value !== '') parts.push(`value=${element.value}`);
  }
  return parts.join(' ');
}

/** A text between 2 other parts starts with this mark. */
const TEXT = 'text ';

/** The children of a part: React writes 1 sentence as 2 or more text nodes, here they are 1 text. */
function walkAll(parent: Element, out: string[]): void {
  let text = '';
  const flush = (): void => {
    if (clean(text) !== '') out.push(`${TEXT}${clean(text)}`);
    text = '';
  };
  for (const child of Array.from(parent.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      text += child.textContent ?? '';
    } else {
      flush();
      walk(child, out);
    }
  }
  flush();
}

function walk(node: Node, out: string[]): void {
  if (!(node instanceof Element) || node.matches('svg, script, style, template')) return;
  if (node instanceof HTMLElement && node.matches('input, select, textarea')) {
    out.push(field(node));
    return;
  }
  const name = clean(node.getAttribute('aria-label'));
  if (name !== '') out.push(`name ${name}`);
  const alt = clean(node.getAttribute('alt'));
  if (alt !== '') out.push(`picture ${alt}`);
  if (node.matches('progress')) {
    out.push(`progress ${node.getAttribute('value') ?? ''} of ${node.getAttribute('max') ?? ''}`);
    return;
  }
  if (node.matches('a[href]')) {
    out.push(`link ${node.getAttribute('href') ?? ''} ${clean(node.textContent)}`);
    return;
  }
  if (node.matches('button')) {
    const state = node.getAttribute('aria-disabled') === 'true' ? ' (not active)' : '';
    out.push(`button ${node.getAttribute('type') ?? ''}${state} ${clean(node.textContent)}`);
    return;
  }
  if (node.matches('h1, h2, h3, h4, h5, h6') && node.querySelector('a, button') === null) {
    out.push(`${node.tagName.toLowerCase()} ${clean(node.textContent)}`);
    return;
  }
  walkAll(node, out);
}

/** The content list of the page in `root`. */
export function contentListOf(root: Element): string[] {
  const out: string[] = [];
  walkAll(root, out);
  return out;
}

/**
 * The list for the comparison: the texts that follow each other are 1 text with no space. Thus a new
 * element around a part of a text (for example a time element) is not a change of the content.
 */
export function comparable(list: readonly string[]): string[] {
  const out: string[] = [];
  let run = '';
  const flush = (): void => {
    if (run !== '') out.push(`${TEXT}${run}`);
    run = '';
  };
  for (const entry of list) {
    if (entry.startsWith(TEXT)) {
      run += entry.slice(TEXT.length).replace(/\s+/g, '');
    } else {
      flush();
      out.push(entry);
    }
  }
  flush();
  return out;
}
