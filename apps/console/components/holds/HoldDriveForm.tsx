// The drive form of the held applications (R1-68): a GET form to /holds, so that it works with no
// JavaScript. 1 select field with a visible label (the ready drives of the admin group) and the
// button Show. The admin group checks the drive and the permission again.
import { Button } from '@prb/ui';
import type { ReactElement } from 'react';
import { HOLD_TEXT } from '../../lib/messages';

export function HoldDriveForm({
  drive,
  drives,
}: {
  /** The drive of the query, or null. */
  drive: string | null;
  /** The codes of the ready drives (the answer of the admin group). */
  drives: readonly string[];
}): ReactElement {
  // A drive of the query that is not in the list (an error page) still shows as chosen.
  const codes = drive === null || drives.includes(drive) ? drives : [...drives, drive];
  return (
    <section aria-labelledby="drive-heading">
      <h2 id="drive-heading" className="rb-sr">
        {HOLD_TEXT.driveHeading}
      </h2>
      <div className="rb-console-filter">
        <form method="get" action="/holds" className="rb-console-filters rb-console-cols-3">
          <div className="rb-field">
            <label className="rb-label" htmlFor="drive">
              {HOLD_TEXT.drive}
            </label>
            <select className="rb-select" id="drive" name="drive" defaultValue={drive ?? ''}>
              <option value="">{HOLD_TEXT.selectDrive}</option>
              {codes.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </select>
          </div>
          <div className="rb-actions">
            <Button type="submit" variant="primary">
              {HOLD_TEXT.show}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
