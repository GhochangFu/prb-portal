// The gallery fixtures of the layout-A components (R1-58). Each one needs the portal scope
// (`portal: true`): the gallery root is `rb-root rb-portal`.
import { ApplicationStrip } from '../layout/ApplicationStrip.js';
import type { FixtureMap } from './types.js';
import { LA } from './sample.js';

export const layoutFixtures: FixtureMap = {
  'application-strip': {
    portal: true,
    render: ({ lang }) => (
      <ApplicationStrip
        lang={lang}
        advtNo={LA.strip.advtNo}
        category={LA.strip.category[lang]}
        fee={LA.strip.fee}
        lastDate={LA.strip.lastDate}
      />
    ),
  },
};
