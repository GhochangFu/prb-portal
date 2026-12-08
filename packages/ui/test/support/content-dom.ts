// The static markup of an element as DOM nodes, for the content component tests (Task 7 of R1-38).
// It needs the jsdom environment. The markup is the server output (renderToStaticMarkup): no effect
// and no event handler runs.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

export function markup(element: ReactElement | null): HTMLDivElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(element);
  return host;
}

/** The text of a node with the white space made into one space. */
export function textOf(node: Element | null | undefined): string {
  return (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** The fixture query of the gallery for a language. */
export function fixtureQuery(lang: 'en' | 'bn' = 'en'): {
  lang: 'en' | 'bn';
  params: Readonly<Record<string, string | undefined>>;
} {
  return { lang, params: {} };
}
