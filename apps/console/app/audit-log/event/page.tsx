// The detail of 1 audit event or 1 database change (R1-28, design §14 point 1): each field of the
// record in a dl, and the old and new values side by side. The URL has only db, id and source
// (each other key or a bad value gives 404 with no call to the admin group). "Back to the list"
// goes to the list of the Referer when it is the list page of the console, with the known
// parameters only (planner decision D13). proxy.ts checked the session and audit.read; the admin
// group checks each call again and writes the read event.
import { DetailCard, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { forbidden, notFound, redirect } from 'next/navigation';
import { cache, type ReactElement, type ReactNode } from 'react';
import { AuditText } from '../../../components/audit/AuditEventTable';
import { AuditValueTable } from '../../../components/audit/AuditValueTable';
import {
  getAuditEvent,
  type AuditDetailFields,
  type AuditLoaded,
} from '../../../lib/admin-api.server';
import {
  AUDIT_DB,
  actorRoleLabel,
  auditLinkQuery,
  databaseLabel,
  formatIst,
  queryText,
  readAuditPageQuery,
  valueRows,
} from '../../../lib/audit-view';
import { pageCall, type PageCall } from '../../../lib/drive-page.server';
import { compactJson } from '../../../lib/json-text';
import { AUDIT_TEXT } from '../../../lib/messages';
import { endedPath } from '../../../lib/session-ended';

type SearchParams = Record<string, string | string[] | undefined>;

const LIST = '/audit-log';
const EVENT_ID = /^[1-9]\d{0,18}$/;
const KEYS = new Set(['db', 'id', 'source']);
const VALUES_HEADING_ID = 'audit-values-heading';

interface Target {
  db: string;
  id: string;
  source: 'event' | 'change';
}

type Detail = { fields: AuditDetailFields; oldJson: string | null; newJson: string | null };

// The target of the URL, or null (an unknown key, a repeated key or a bad value).
function targetOf(query: SearchParams): Target | null {
  for (const [key, value] of Object.entries(query)) {
    if (!KEYS.has(key) || typeof value !== 'string') return null;
  }
  const { db, id, source } = query as Record<string, string | undefined>;
  if (db === undefined || id === undefined || !AUDIT_DB.test(db) || !EVENT_ID.test(id)) return null;
  if (source !== undefined && source !== 'event' && source !== 'change') return null;
  return { db, id, source: source ?? 'event' };
}

function pathOf(target: Target): string {
  const query = new URLSearchParams({ db: target.db, id: target.id });
  if (target.source === 'change') query.set('source', 'change');
  return `${LIST}/event?${query.toString()}`;
}

// 1 call to the admin group for each request (generateMetadata and the page).
const readDetail = cache(
  async (
    db: string,
    id: string,
    source: 'event' | 'change',
  ): Promise<{ call: PageCall; loaded: AuditLoaded<Detail> }> => {
    const target: Target = { db, id, source };
    const call = await pageCall(pathOf(target));
    return { call, loaded: await getAuditEvent(call.token, call.forward, target) };
  },
);

async function load(
  query: SearchParams,
): Promise<{ target: Target; call: PageCall; loaded: AuditLoaded<Detail> }> {
  const target = targetOf(query);
  if (target === null) notFound();
  const { call, loaded } = await readDetail(target.db, target.id, target.source);
  if (loaded.status === 'not_found' || loaded.status === 'bad_request') notFound();
  return { target, call, loaded };
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const { target } = await load(await searchParams);
  return { title: AUDIT_TEXT.eventTitle(target.id) };
}

// "Back to the list" (D13): the list of the Referer when it is the list page of this origin, built
// again from the known parameters only. If not: the list with no filter.
async function backHref(): Promise<string> {
  const requestHeaders = await headers();
  const referer = requestHeaders.get('referer');
  const host = requestHeaders.get('host');
  if (referer === null || host === null) return LIST;
  let url: URL;
  try {
    url = new URL(referer);
  } catch {
    return LIST;
  }
  if (url.host !== host || url.pathname !== LIST) return LIST;
  const page = readAuditPageQuery(url.searchParams);
  if (page === null) return LIST;
  const query = queryText(auditLinkQuery(page, null, { limit: page.limit, cursor: page.cursor }));
  return query === '' ? LIST : `${LIST}?${query}`;
}

function text(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : JSON.stringify(value);
}

function timeOf(value: unknown): string | null {
  return typeof value === 'string' ? formatIst(value) : null;
}

function detailRows(
  target: Target,
  fields: AuditDetailFields,
): { label: string; value: ReactNode }[] {
  const shown = (value: unknown): ReactNode => <AuditText text={text(value)} />;
  const objectText =
    fields.objectType == null
      ? null
      : fields.objectId == null
        ? fields.objectType
        : `${fields.objectType} ${fields.objectId}`;
  const what =
    target.source === 'change'
      ? [
          { label: AUDIT_TEXT.table, value: shown(fields.tableName) },
          { label: AUDIT_TEXT.operation, value: shown(fields.operation) },
          {
            label: AUDIT_TEXT.rowKey,
            value: shown(fields.rowKey == null ? null : compactJson(fields.rowKey)),
          },
        ]
      : [
          { label: AUDIT_TEXT.action, value: shown(fields.action) },
          { label: AUDIT_TEXT.object, value: shown(objectText) },
        ];
  return [
    { label: AUDIT_TEXT.time, value: shown(timeOf(fields.recordedAt)) },
    { label: AUDIT_TEXT.database, value: databaseLabel(text(fields.database) ?? target.db) },
    { label: AUDIT_TEXT.actor, value: shown(fields.actorId) },
    { label: AUDIT_TEXT.role, value: actorRoleLabel(text(fields.actorRole)) },
    ...what,
    { label: AUDIT_TEXT.ip, value: shown(fields.ip) },
    { label: AUDIT_TEXT.device, value: shown(fields.device) },
    { label: AUDIT_TEXT.reason, value: shown(fields.reason) },
    { label: AUDIT_TEXT.orderNo, value: shown(fields.orderNo) },
    { label: AUDIT_TEXT.requestIdLabel, value: shown(fields.requestId) },
    { label: AUDIT_TEXT.seq, value: shown(fields.seq) },
    { label: AUDIT_TEXT.hash, value: shown(fields.hash) },
    { label: AUDIT_TEXT.prevHash, value: shown(fields.prevHash) },
    { label: AUDIT_TEXT.linkedAt, value: shown(timeOf(fields.linkedAt)) },
    { label: AUDIT_TEXT.dbUser, value: shown(fields.dbUser) },
    { label: AUDIT_TEXT.txid, value: shown(fields.txid) },
  ];
}

export default async function AuditEventPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<ReactElement> {
  const { target, call, loaded } = await load(await searchParams);
  if (loaded.status === 'unauthorized') redirect(endedPath(pathOf(target)));
  if (loaded.status === 'forbidden') forbidden();
  const back = (
    <p>
      <a href={await backHref()}>{AUDIT_TEXT.backToList}</a>
    </p>
  );
  const header = <PageStrip title={AUDIT_TEXT.eventHeading(target.id)} />;
  if (loaded.status !== 'ok') {
    return (
      <>
        {header}
        {loaded.status === 'database_unavailable' ? (
          <Notice tone="danger" announce>
            {AUDIT_TEXT.driveUnavailable(target.db)}
          </Notice>
        ) : (
          <Notice tone="danger" announce>
            <p>{AUDIT_TEXT.cannotShow}</p>
            <p>{AUDIT_TEXT.requestId(call.forward.requestId)}</p>
          </Notice>
        )}
        {back}
      </>
    );
  }
  const { fields, oldJson, newJson } = loaded.value;
  return (
    <>
      {header}
      <DetailCard title={AUDIT_TEXT.recordHeading} rows={detailRows(target, fields)} />
      <DetailCard headingId={VALUES_HEADING_ID} named={false} title={AUDIT_TEXT.valuesHeading}>
        <AuditValueTable
          rows={valueRows(oldJson, newJson)}
          source={target.source}
          labelledBy={VALUES_HEADING_ID}
        />
      </DetailCard>
      {back}
    </>
  );
}
