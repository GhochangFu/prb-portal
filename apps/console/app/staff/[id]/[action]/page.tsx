// The confirmation page of 1 change of a staff account (R1-106, design §10): whom it concerns, what
// will happen, a reason and 1 button. A bad ID, an unknown action, or a bad permission ID gives
// 404. A change that the admin group would refuse shows the reason and no form. A disable or a reset
// that is already there keeps its form: a second send ends the sessions when the first one failed
// after the change was saved. A new permission has 2 steps: the permission, then its scope. The
// admin group checks each change again. The form errors come from the query (a closed list).
import { DetailCard, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { GrantCodeForm } from '../../../../components/staff/GrantCodeForm';
import { StaffActionForm } from '../../../../components/staff/StaffActionForm';
import { getDashboardDrives } from '../../../../lib/admin-api.server';
import { loadedValue, metadataNotFound, type PageCall } from '../../../../lib/drive-page.server';
import { staffTokenOf } from '../../../../lib/form-token.server';
import type { SearchParams } from '../../../../lib/search-params';
import { readStaffAccount, staffIdOf, staffOffers } from '../../../../lib/staff-page.server';
import { STAFF_TEXT } from '../../../../lib/staff-text';
import {
  STAFF_ID,
  endsSessionsAgain,
  grantableCodes,
  isStaffAction,
  readStaffFormErrors,
  scopeFields,
  staffActionHref,
  staffHref,
  type ScopeFields,
  type StaffAction,
  type StaffDetailAnswer,
  type StaffFormError,
  type StaffGrantView,
} from '../../../../lib/staff-view';

type Params = Promise<{ id: string; action: string }>;
type Query = Awaited<SearchParams>;

/** What the page shows. */
type View =
  | { kind: 'refused'; text: string }
  | { kind: 'code'; codes: readonly string[]; error: string | undefined }
  | {
      kind: 'form';
      errors: readonly StaffFormError[];
      /** The change is already there: the text that says so. */
      already?: string;
      grant?: StaffGrantView;
      code?: string;
      fields?: ScopeFields;
    };

// The path values, or notFound() for an ID of a bad form or an unknown action.
async function pathOf(params: Params): Promise<{ id: string; action: StaffAction }> {
  const { id, action } = await params;
  if (!isStaffAction(action)) notFound();
  return { id: staffIdOf(id), action };
}

// The first step of a new permission, or its form for a good permission in the query.
function grantView(role: string, query: Query): View {
  const codes = grantableCodes(role);
  const errors = readStaffFormErrors(query);
  // An error of the permission: the person selects another one.
  const refused = errors.find(
    (error) => error === 'permission_unknown' || error === 'permission_not_allowed',
  );
  const code = codes.find((known) => known === query.code);
  const fields = code === undefined ? null : scopeFields(code);
  if (code !== undefined && fields !== null && refused === undefined) {
    return { kind: 'form', errors, code, fields };
  }
  const error = refused ?? (query.code === undefined ? undefined : 'permission_unknown');
  return {
    kind: 'code',
    codes,
    error: error === undefined ? undefined : STAFF_TEXT.formErrors[error],
  };
}

function viewOf(
  me: PageCall['me'],
  account: StaffDetailAnswer,
  action: StaffAction,
  query: Query,
): View {
  const offers = staffOffers(me, account, Date.now());
  if (action === 'revoke') {
    const wanted = typeof query.grant === 'string' ? query.grant.toLowerCase() : '';
    if (!STAFF_ID.test(wanted)) notFound();
    if (!offers.grant.offered && offers.grant.why === 'own_account') {
      return { kind: 'refused', text: STAFF_TEXT.why.own_account };
    }
    const grant = account.permissions.find((one) => one.grantId.toLowerCase() === wanted);
    if (grant === undefined) {
      return { kind: 'refused', text: STAFF_TEXT.refusals['permission-gone'] };
    }
    return { kind: 'form', errors: readStaffFormErrors(query), grant };
  }
  const offer = offers[action];
  if (!offer.offered) {
    if (endsSessionsAgain(action) && (offer.why === null || offer.why === 'no_second_factor')) {
      const already = STAFF_TEXT.already[action];
      return { kind: 'form', errors: readStaffFormErrors(query), already };
    }
    // Only disable and enable have no reason: the account already has the state.
    const text =
      offer.why === null ? STAFF_TEXT.refusals['already-enabled'] : STAFF_TEXT.why[offer.why];
    return { kind: 'refused', text };
  }
  if (action === 'grant') return grantView(account.role, query);
  return { kind: 'form', errors: readStaffFormErrors(query) };
}

function hasError(view: View): boolean {
  if (view.kind === 'form') return view.errors.length > 0;
  return view.kind === 'code' && view.error !== undefined;
}

export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<Metadata> {
  const { id, action } = await pathOf(params);
  const { call, loaded } = await readStaffAccount(id);
  metadataNotFound(loaded);
  const error =
    loaded.status === 'ok' && hasError(viewOf(call.me, loaded.value, action, await searchParams));
  const { heading } = STAFF_TEXT.actions[action];
  return {
    title: `${error ? STAFF_TEXT.errorPrefix : ''}${heading} – ${STAFF_TEXT.accountTitle}`,
  };
}

export default async function StaffActionPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const { id, action } = await pathOf(params);
  const { call, loaded } = await readStaffAccount(id);
  const account = loadedValue(loaded, staffHref(id));
  const view = viewOf(call.me, account, action, await searchParams);
  const header = <PageStrip title={STAFF_TEXT.actions[action].heading} />;
  if (view.kind !== 'form') {
    return (
      <>
        {header}
        <p>
          <a href={staffHref(id)}>{STAFF_TEXT.backToAccount}</a>
        </p>
        {view.kind === 'refused' ? (
          <p>{view.text}</p>
        ) : (
          <DetailCard>
            <GrantCodeForm id={id} codes={view.codes} error={view.error} />
          </DetailCard>
        )}
      </>
    );
  }
  const { errors, already, grant, code, fields } = view;
  // The drives only for a permission with a drive. No answer is the error page, not "no drive".
  const drives =
    fields?.drive === true
      ? loadedValue(await getDashboardDrives(call.token, call.forward), staffHref(id)).drives.map(
          (drive) => drive.driveCode,
        )
      : undefined;
  return (
    <>
      {header}
      {already === undefined ? null : (
        <Notice tone="warning">
          {already} {STAFF_TEXT.sendAgain}
        </Notice>
      )}
      <StaffActionForm
        url={`${staffActionHref(id, action)}/act`}
        token={staffTokenOf(call.token, id, action, grant?.grantId)}
        action={action}
        account={{ id, name: account.name, email: account.email, role: account.role }}
        errors={errors}
        grant={grant}
        code={code}
        fields={fields}
        drives={drives}
        openRequests={
          action === 'disable' && already === undefined ? account.openContactRequests : undefined
        }
      />
    </>
  );
}
