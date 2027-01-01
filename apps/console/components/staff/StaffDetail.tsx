// 1 staff account (R1-106): the details with the login lock in words, the changes, and the
// permissions with their scope. Each change is a link to its confirmation page, so this page has no
// form and no button. A change that the admin group would refuse shows its reason and no link. Each
// value is a React text child; a Bengali name has lang="bn".
import { Button, ConsoleTable, DetailCard, DetailGrid } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { STAFF_TEXT } from '../../lib/staff-text';
import {
  STAFF_ACTIONS,
  permissionText,
  scopeText,
  staffActionHref,
  staffRows,
  type StaffDetailAnswer,
  type staffActions,
} from '../../lib/staff-view';

type Offers = ReturnType<typeof staffActions>;

function Changes({ id, offers }: { id: string; offers: Offers }): ReactElement {
  const links: ReactNode[] = [];
  // A reason that is the same for 2 changes shows 1 time.
  const reasons = new Set<string>();
  for (const action of STAFF_ACTIONS) {
    // A revoke has its links in the table of the permissions.
    if (action === 'revoke') continue;
    const offer = offers[action];
    if (offer.offered) {
      links.push(
        <li key={action}>
          <Button variant="secondary" href={staffActionHref(id, action)}>
            {STAFF_TEXT.actions[action].link}
          </Button>
        </li>,
      );
    } else if (offer.why !== null) {
      reasons.add(STAFF_TEXT.why[offer.why]);
    }
  }
  return (
    <DetailCard headingId="changes-heading" title={STAFF_TEXT.actionsHeading}>
      {links.length === 0 ? null : <ul className="rb-console-buttons">{links}</ul>}
      {Array.from(reasons, (reason) => (
        <p key={reason}>{reason}</p>
      ))}
    </DetailCard>
  );
}

function Permissions({
  account,
  own,
}: {
  account: StaffDetailAnswer;
  /** The account of the person: another super admin must make a change to it. */
  own: boolean;
}): ReactElement {
  if (account.permissions.length === 0) {
    return (
      <DetailCard headingId="permissions-heading" title={STAFF_TEXT.permissionsHeading}>
        <p>{STAFF_TEXT.noPermissions}</p>
      </DetailCard>
    );
  }
  return (
    <ConsoleTable
      caption={STAFF_TEXT.permissionsHeading}
      columns={[
        { key: 'permission', label: STAFF_TEXT.fields.permission },
        { key: 'scope', label: STAFF_TEXT.fields.scope },
        ...(own ? [] : [{ key: 'revoke', label: STAFF_TEXT.actionsHeading, action: true }]),
      ]}
      rows={account.permissions.map((grant) => {
        const permission = permissionText(grant.code);
        const scope = scopeText(grant);
        return {
          permission,
          scope,
          revoke: (
            <a href={staffActionHref(account.id, 'revoke', { grant: grant.grantId })}>
              {STAFF_TEXT.revokeLink(permission, scope)}
            </a>
          ),
        };
      })}
    />
  );
}

export function StaffDetail({
  account,
  offers,
  nowMs,
}: {
  account: StaffDetailAnswer;
  offers: Offers;
  nowMs: number;
}): ReactElement {
  const { fields } = STAFF_TEXT;
  const { lockedSeconds, failures } = account.loginLock;
  return (
    <>
      <DetailGrid>
        <DetailCard
          title={STAFF_TEXT.accountHeading}
          rows={staffRows([account], nowMs).flatMap((row) => [
            {
              label: fields.name,
              value: row.nameLang === undefined ? row.name : <span lang="bn">{row.name}</span>,
            },
            { label: fields.email, value: row.email },
            { label: fields.role, value: row.role },
            { label: fields.state, value: row.state },
            { label: fields.secondFactor, value: row.secondFactor },
            { label: fields.firstPassword, value: row.firstPassword },
            { label: fields.loginLock, value: STAFF_TEXT.lock(lockedSeconds, failures) },
          ])}
        />
        <Changes id={account.id} offers={offers} />
      </DetailGrid>
      <Permissions
        account={account}
        own={!offers.grant.offered && offers.grant.why === 'own_account'}
      />
    </>
  );
}
