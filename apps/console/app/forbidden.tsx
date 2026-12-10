// The 403 page inside the console shell (forbidden() of /view/no-access). No figure and no drive.
import { PageHeader } from '@prb/ui';
import { TEXT } from '../lib/messages';

export default function Forbidden() {
  return (
    <>
      <PageHeader title={TEXT.noAccess} />
      <p>
        <a href="/">Go to the home page</a>
      </p>
    </>
  );
}
