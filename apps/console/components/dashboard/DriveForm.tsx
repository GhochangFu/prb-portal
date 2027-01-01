'use client';
// The select "Drive" of the dashboard (planner decision D10): a GET form with the button "Show",
// so that it works with no JavaScript. With JavaScript a change of the select opens the drive at
// once, and the select keeps the focus.
import { Button, SelectField } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useEffect, type ReactElement } from 'react';

const SELECT_ID = 'drive';

// true from a change of the select up to the render of the new drive: the new page then gives the
// focus back to the select (the page of a new query can mount again).
let focusAfterChange = false;

export function DriveForm({
  drives,
  current,
}: {
  drives: readonly string[];
  current: string;
}): ReactElement {
  const router = useRouter();
  useEffect(() => {
    if (!focusAfterChange) return;
    focusAfterChange = false;
    document.getElementById(SELECT_ID)?.focus();
  }, [current]);
  return (
    <div className="rb-console-filter">
      <form method="get" action="/dashboard" className="rb-console-filters rb-console-cols-3">
        <SelectField
          id={SELECT_ID}
          name="drive"
          label="Drive"
          required
          options={drives.map((code) => ({ value: code, label: code }))}
          defaultValue={current}
          onValueChange={(code) => {
            focusAfterChange = true;
            router.push(`/dashboard?drive=${encodeURIComponent(code)}`, { scroll: false });
          }}
        />
        <div className="rb-actions">
          <Button type="submit" variant="secondary">
            Show
          </Button>
        </div>
      </form>
    </div>
  );
}
