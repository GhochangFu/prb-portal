// The gallery fixtures of the console (Task 8). The query `theme` and `size` set the pressed
// display buttons; `signedOut=1` gives the signed-out form; `menu` the size of the side menu. The console is English only (owner
// answer 9), so the fixtures ignore `lang`.
import type { ReactElement } from 'react';
import { ConsoleShell } from '../console/ConsoleShell.js';
import { ConsoleTable } from '../console/ConsoleTable.js';
import { FigureRow } from '../console/FigureRow.js';
import { FilterBar } from '../console/FilterBar.js';
import { parseMenuSize } from '../console/menuSize.js';
import { PageStrip } from '../console/PageStrip.js';
import { RowLink } from '../console/RowLink.js';
import { StateBadge, type StateTone } from '../console/StateBadge.js';
import { CONSOLE_FUNCTIONS } from '../console/text.js';
import { SelectField } from '../form/SelectField.js';
import { Button } from '../primitives/Button.js';
import { parseDisplaySettings, TEXT_SIZE_COOKIE, THEME_COOKIE } from '../text/display.js';
import { S } from './sample.js';
import type { FixtureMap, FixtureQuery } from './types.js';

/** The figures of c02 (TC-R1-38-72). */
const FIGURES = [
  { label: 'Registrations', count: 184233, today: 2140 },
  { label: 'Applications started', count: 121904, today: 1812 },
  { label: 'Submitted', count: 96518, today: 1203 },
  { label: 'Fee confirmed', count: 91207, today: 0 },
] as const;

function consoleShell({ params }: FixtureQuery): ReactElement {
  const display = parseDisplaySettings({
    [THEME_COOKIE]: params.theme,
    [TEXT_SIZE_COOKIE]: params.size,
  });
  if (params.signedOut === '1') {
    return (
      <ConsoleShell path="/" display={display}>
        <PageStrip title="Sign in" lead="Sign in with your staff account." icon="lock" />
      </ConsoleShell>
    );
  }
  return (
    <ConsoleShell
      path="/dashboard"
      display={display}
      staff={S.staff}
      drives={S.drives}
      currentDrive={S.drives[0].id}
      items={CONSOLE_FUNCTIONS.map((f) => f.key)}
      current="dashboard"
      menuSize={parseMenuSize(params.menu)}
    >
      <PageStrip title="Dashboard" />
      <FigureRow items={FIGURES} />
    </ConsoleShell>
  );
}

/** A list page (R1-161): the filters, and a table with a badge and a link in each row. */
const TONES: readonly StateTone[] = ['neutral', 'info', 'success', 'warning', 'danger'];

function consoleList(): ReactElement {
  return (
    <div className="rb-console">
      <FilterBar active={1}>
        <form method="get" className="rb-console-filters rb-console-cols-3">
          <SelectField
            id="state"
            name="state"
            label="State"
            options={TONES.map((tone) => ({ value: tone, label: tone }))}
            defaultValue="info"
          />
          <div className="rb-actions">
            <Button type="submit" variant="primary">
              Apply filters
            </Button>
          </div>
        </form>
      </FilterBar>
      <ConsoleTable
        caption="Rows"
        columns={[
          { key: 'code', label: 'Code' },
          { key: 'state', label: 'State' },
          { key: 'row', label: 'Row', action: true },
        ]}
        rows={TONES.map((tone, i) => ({
          code: `R-${String(i + 1)}`,
          state: <StateBadge tone={tone}>{tone}</StateBadge>,
          row: <RowLink href="#main" text={`View R-${String(i + 1)}`} show="View" />,
        }))}
      />
    </div>
  );
}

export const consoleFixtures: FixtureMap = {
  'console-shell': { render: consoleShell, fullPage: true },
  'console-list': { render: consoleList },
  'figure-row': { render: () => <FigureRow items={FIGURES} /> },
};
