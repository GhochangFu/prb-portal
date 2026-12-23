// The home page (R1-97, owner answer Q8). The banner has the full width of the window: the headline
// and the open advertisement that closes first, or 1 line when no advertisement is open or when the
// data is not available. Below it: the other open drives, the drives that open soon, the 4 steps,
// the notices and the files to keep ready. `signedIn` is the only value of the session.
import type { Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { PublicDrivesView } from '../../lib/public-drives.server';
import { Hero } from './Hero';
import { HowToApply } from './HowToApply';
import { KeepReady } from './KeepReady';
import { Notices } from './Notices';
import { DrivePanel, OpenDrives, OpensSoon } from './OpenDrives';
import { noticeRowsOf } from './view';

export function HomeScreen({
  lang,
  signedIn,
  data,
}: {
  lang: Lang;
  signedIn: boolean;
  data: PublicDrivesView;
}): ReactElement {
  const ok = data.status === 'ok';
  const drives = ok ? data.drives : [];
  const now = new Date(ok ? data.nowMs : 0);
  const open = drives.filter((drive) => drive.window === 'open');
  const [first, ...others] = open;
  const session = { lang, signedIn };
  return (
    <div className="rb-home">
      <Hero {...session} empty={ok ? 'drives.empty' : 'home.open.unavailable'}>
        {first === undefined ? null : (
          <DrivePanel {...session} drive={first} now={now} level="h2" />
        )}
      </Hero>
      <div className="rb-home-in rb-home-main">
        <OpenDrives {...session} drives={others} now={now} />
        <OpensSoon lang={lang} drives={drives.filter((drive) => drive.window === 'upcoming')} />
        <HowToApply lang={lang} open={open} />
        <div className="rb-home-cols">
          <Notices lang={lang} rows={ok ? noticeRowsOf(lang, data.notices) : null} />
          <KeepReady lang={lang} open={open} />
        </div>
      </div>
    </div>
  );
}
