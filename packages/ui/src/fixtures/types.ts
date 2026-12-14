import type { ReactElement } from 'react';

export interface FixtureQuery {
  lang: 'en' | 'bn';
  params: Readonly<Record<string, string | undefined>>;
  /** The path and query of the gallery page: the returnTo of the display form (R1-58 P13). */
  path?: string | undefined;
}

export interface FixtureEntry {
  render: (query: FixtureQuery) => ReactElement;
  /** true: the fixture renders its own root, header and main (a shell). */
  fullPage?: boolean;
  /** true: the gallery root is `rb-root rb-portal` (the fixture needs the portal scope). */
  portal?: boolean;
}

export type FixtureMap = Readonly<Record<string, FixtureEntry>>;
