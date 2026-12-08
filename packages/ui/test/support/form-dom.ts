// DOM helpers for the form-field tests (Task 6 of R1-38). The tests render with
// `renderToStaticMarkup` and read the markup through a `template` element of jsdom.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/** The markup of `element` and a fragment to query it. */
export function renderDom(element: ReactElement): { html: string; root: DocumentFragment } {
  const html = renderToStaticMarkup(element);
  const template = document.createElement('template');
  template.innerHTML = html;
  return { html, root: template.content };
}

/** The first element that matches `selector`. It throws when there is none or of another type. */
export function one(root: ParentNode, selector: string): HTMLElement;
export function one<T extends Element>(
  root: ParentNode,
  selector: string,
  type: abstract new () => T,
): T;
export function one(
  root: ParentNode,
  selector: string,
  type: abstract new () => Element = HTMLElement,
): Element {
  const found = root.querySelector(selector);
  if (found === null) throw new Error(`No element matches ${selector}`);
  if (!(found instanceof type)) throw new Error(`${selector} is not a ${type.name}`);
  return found;
}

/** All the elements that match `selector`, as an array. */
export function all<T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] {
  return [...root.querySelectorAll<T>(selector)];
}

/** The text of an element with the white space made into one space. */
export function text(node: Node | null): string {
  return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** true when `b` comes after `a` in the document. */
export function isAfter(a: Node, b: Node): boolean {
  return (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}
