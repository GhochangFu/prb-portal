import type { ReactElement } from 'react';

export interface FixtureQuery {
  lang: 'en' | 'bn';
  params: Readonly<Record<string, string | undefined>>;
}

export interface FixtureEntry {
  render: (query: FixtureQuery) => ReactElement;
  /** true: the fixture renders its own root, header and main (a shell). */
  fullPage?: boolean;
}

export type FixtureMap = Readonly<Record<string, FixtureEntry>>;
