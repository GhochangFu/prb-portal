// The notice above the Save button of a form of the profile (R1-147, owner decision of 2026-12-29,
// message 1): the submitted applications do not change, the applications in progress and the new
// applications use the new details. A list that did not load gives a general text, which is true for
// each candidate.
import { Identifier, Notice, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ProfileApplications } from './applications';

export interface ChangeNoticeProps {
  lang: Lang;
  /** null: the list did not load. */
  applications: ProfileApplications | null;
}

export function ChangeNotice({ lang, applications }: ChangeNoticeProps): ReactElement {
  return (
    <Notice tone="info">
      <div className="rb-change-notice">
        {applications === null ? <p>{t(lang, 'profile.change.unknown')}</p> : null}
        {applications === null || applications.submitted.length === 0 ? null : (
          <>
            <p>{t(lang, 'profile.change.submitted')}</p>
            <ul>
              {applications.submitted.map((item) => (
                <li key={item.applicationNo}>
                  {item.name}: <Identifier>{item.applicationNo}</Identifier>
                </li>
              ))}
            </ul>
          </>
        )}
        {applications === null || applications.inProgress.length === 0 ? null : (
          <>
            <p>{t(lang, 'profile.change.inProgress')}</p>
            <ul>
              {applications.inProgress.map((item, index) => (
                <li key={index}>{item.name}</li>
              ))}
            </ul>
          </>
        )}
        <p>{t(lang, 'profile.change.new')}</p>
      </div>
    </Notice>
  );
}
