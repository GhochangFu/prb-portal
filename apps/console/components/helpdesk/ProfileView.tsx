// The profile part of the helpdesk detail (R1-25, lead decision L3, planner decision P12): the
// groups of profileGroups(), a generic walk over the profile view of the admin group, so a new key
// of R1-61 shows with no change here. Each group of the top level is a card with an h3 and a dl;
// a group inside it is a term of that dl with a nested dl. Each value is a React text child (never
// HTML); a Bengali value has lang="bn". The Aadhaar number shows only its last 4 digits.
import type { ReactElement, ReactNode } from 'react';
import { profileGroups, type ProfileGroupView } from '../../lib/helpdesk-view';
import { HELPDESK_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';
import './helpdesk-detail.css';

/** A text of data: lang="bn" for a Bengali text. */
function DataText({ text }: { text: string }): ReactNode {
  const lang = langOf(text);
  return lang === undefined ? text : <span lang={lang}>{text}</span>;
}

// The rows and the inner groups of a group, as 1 dl.
function GroupList({ group }: { group: ProfileGroupView }): ReactElement {
  if (group.rows.length === 0 && group.groups.length === 0) {
    return <p className="helpdesk-empty">{HELPDESK_TEXT.notGiven}</p>;
  }
  return (
    <dl>
      {group.rows.map((row) => (
        <div key={row.key} className="rb-review-row helpdesk-profile-row">
          <dt>{row.label}</dt>
          <dd>
            <DataText text={row.value} />
          </dd>
        </div>
      ))}
      {group.groups.map((inner) => (
        <div key={inner.key} className="rb-review-row helpdesk-profile-row helpdesk-group-row">
          <dt>{inner.title}</dt>
          <dd>
            <GroupList group={inner} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ProfileView({ profile }: { profile: unknown }): ReactElement {
  const groups = profileGroups(profile);
  if (groups.length === 0) return <p>{HELPDESK_TEXT.notGiven}</p>;
  return (
    <div className="helpdesk-profile">
      {groups.map((group) => (
        <div key={group.key} className="rb-review">
          <div className="rb-review-head">
            <h3 className="helpdesk-profile-title">{group.title}</h3>
          </div>
          <GroupList group={group} />
        </div>
      ))}
    </div>
  );
}
