// The home page of the console. The console shell (app/layout.tsx) gives the `main` element. A
// staff member with no function of the console gets a notice.
import { Notice, PageHeader } from '@prb/ui';
import { headers } from 'next/headers';
import { TEXT } from '../lib/messages';
import { BUILT_FUNCTIONS, consoleNavigation } from '../lib/navigation';
import { staffOfRequest } from '../lib/staff-context';

export default async function HomePage() {
  const requestHeaders = await headers();
  const me = staffOfRequest((name) => requestHeaders.get(name));
  const noFunction = me !== undefined && consoleNavigation(me, BUILT_FUNCTIONS).length === 0;
  return (
    <>
      <PageHeader
        title="WBPRB Admin Console"
        lead="Admin console of the West Bengal Police Recruitment Board."
      />
      {noFunction ? <Notice tone="info">{TEXT.noFunction}</Notice> : null}
    </>
  );
}
