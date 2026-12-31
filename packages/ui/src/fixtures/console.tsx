// The gallery fixtures of the console (Task 8). The query `theme` and `size` set the pressed
// display buttons; `signedOut=1` gives the signed-out form; `menu` the size of the side menu. The console is English only (owner
// answer 9), so the fixtures ignore `lang`.
import type { ReactElement } from 'react';
import { ConsoleShell } from '../console/ConsoleShell.js';
import { FigureRow } from '../console/FigureRow.js';
import { parseMenuSize } from '../console/menuSize.js';
import { PageStrip } from '../console/PageStrip.js';
import { CONSOLE_FUNCTIONS } from '../console/text.js';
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

export const consoleFixtures: FixtureMap = {
  'console-shell': { render: consoleShell, fullPage: true },
  'figure-row': { render: () => <FigureRow items={FIGURES} /> },
};
