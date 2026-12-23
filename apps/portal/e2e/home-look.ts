// The values of LOOK (look.ts) for the home page: the profile tests use them for the page with the
// services, and the tests of the project `chromium` for the page with no API.
import type { LookOptions } from './look';

export const HOME_LOOK: Omit<LookOptions, 'origin'> = {
  path: (lang) => (lang === 'bn' ? '/bn' : '/'),
  inverse: '.rb-home-hero, .rb-home-slab',
  bordered: [
    '.rb-home-hero',
    '.rb-home-slab',
    '.rb-home-tile',
    '.rb-home-soon',
    '.rb-home-steps',
    '.rb-home-notices',
    '.rb-home-ready',
  ].join(', '),
};
