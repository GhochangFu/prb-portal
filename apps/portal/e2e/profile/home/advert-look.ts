// The values of LOOK (look.ts) for the public page of an advertisement (R1-103).
import type { LookOptions } from '../../look';

export function advertLook(code: string): Omit<LookOptions, 'origin'> {
  return {
    path: (lang) => `${lang === 'bn' ? '/bn' : ''}/drives/${code}`,
    inverse: '.rb-home-hero',
    bordered: '.rb-home-hero, .rb-home-tile, .rb-la-card',
    // In High contrast a page with no action has only the colour of the texts and of the link.
    morePaintsThan: 1,
  };
}
