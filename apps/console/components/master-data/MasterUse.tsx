// Where a master row is in use (R1-107): the number of profiles (a count only, never a candidate),
// the rows below it, and the drive versions that name it. A value that does not apply to the list
// says so.
import { formatNumber } from '@prb/ui';
import type { ReactElement } from 'react';
import { stateWord } from '../../lib/drive-view';
import {
  masterCountText,
  type MasterCount,
  type MasterDetailAnswer,
  type MasterListKey,
} from '../../lib/master-view';
import { MASTER_TEXT } from '../../lib/messages';

function childText(list: MasterListKey, count: MasterCount): string {
  return MASTER_TEXT.childCount(masterCountText(list, count.total), formatNumber(count.active));
}

export function MasterUse({ use }: { use: MasterDetailAnswer['use'] }): ReactElement {
  const { profiles, residents, subdivisions, policeStations, driveVersions } = use;
  return (
    <section aria-labelledby="use">
      <h2 id="use">{MASTER_TEXT.useHeading}</h2>
      <ul>
        <li>
          {MASTER_TEXT.profiles(
            profiles === null ? MASTER_TEXT.doesNotApply : formatNumber(profiles),
          )}
        </li>
        {residents === null ? null : <li>{MASTER_TEXT.residents(formatNumber(residents))}</li>}
        {subdivisions === null ? null : <li>{childText('subdivisions', subdivisions)}</li>}
        {policeStations === null ? null : <li>{childText('police-stations', policeStations)}</li>}
      </ul>
      {residents === null ? null : <p>{MASTER_TEXT.residentsRule}</p>}
      {driveVersions === null ? null : (
        <>
          <h3 id="use-versions">{MASTER_TEXT.versionsHeading}</h3>
          {driveVersions.length === 0 ? (
            <p>{MASTER_TEXT.noVersions}</p>
          ) : (
            <ul aria-labelledby="use-versions">
              {driveVersions.map(({ driveCode, version, state }) => (
                <li key={`${driveCode} ${String(version)}`}>
                  {MASTER_TEXT.version(driveCode, version, stateWord(state).toLowerCase())}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
