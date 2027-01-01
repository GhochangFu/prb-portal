// The form "Compare 2 versions" of a drive (R1-29): a GET form to /drives/<code>/compare with the
// selects "From version" and "To version", so that it works with no JavaScript. The error of the
// form (the same version 2 times) shows in the ErrorSummary and at the select "To version".
import { Button, ErrorSummary, FormGrid, SelectField } from '@prb/ui';
import type { ReactElement } from 'react';
import { DRIVE_TEXT } from '../../lib/messages';

const FROM_ID = 'compare-from';
const TO_ID = 'compare-to';

export function CompareForm({
  code,
  versions,
  from,
  to,
  error,
}: {
  code: string;
  /** The version numbers of the drive. */
  versions: readonly number[];
  from: number | undefined;
  to: number | undefined;
  error?: string | undefined;
}): ReactElement {
  const options = versions.map((version) => ({
    value: String(version),
    label: DRIVE_TEXT.version(version),
  }));
  return (
    <form method="get" action={`/drives/${code}/compare`} className="rb-form">
      {error === undefined ? null : <ErrorSummary errors={[{ field: TO_ID, message: error }]} />}
      <FormGrid>
        <SelectField
          id={FROM_ID}
          name="from"
          label={DRIVE_TEXT.fromVersion}
          required
          options={options}
          defaultValue={from === undefined ? undefined : String(from)}
        />
        <SelectField
          id={TO_ID}
          name="to"
          label={DRIVE_TEXT.toVersion}
          required
          options={options}
          defaultValue={to === undefined ? undefined : String(to)}
          error={error}
        />
        <div className="rb-actions">
          <Button type="submit" variant="secondary">
            {DRIVE_TEXT.compareButton}
          </Button>
        </div>
      </FormGrid>
    </form>
  );
}
