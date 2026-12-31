// The table of the audit log list (R1-28): the events (source event) or the database changes
// (source change), newest first, with a link to the detail of each row. Each value is text (React
// escapes it); a null value shows "None"; a Bengali text has lang="bn".
import { ConsoleTable, RowLink } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { AuditItem } from '../../lib/admin-api.server';
import { actorRoleLabel, formatIst } from '../../lib/audit-view';
import { compactJson } from '../../lib/json-text';
import { AUDIT_TEXT } from '../../lib/messages';
import { langOf } from '../../lib/navigation';

/** A text cell: "None" for null, lang="bn" for a Bengali text. */
export function AuditText({ text }: { text: string | null | undefined }): ReactNode {
  if (text === null || text === undefined || text === '') return AUDIT_TEXT.none;
  const lang = langOf(text);
  return lang === undefined ? text : <span lang={lang}>{text}</span>;
}

function detailHref(db: string, id: string, source: 'event' | 'change'): string {
  const query = new URLSearchParams({ db, id });
  if (source === 'change') query.set('source', 'change');
  return `/audit-log/event?${query.toString()}`;
}

function objectText(item: AuditItem): string | null {
  if (item.objectType == null) return null;
  return item.objectId == null ? item.objectType : `${item.objectType} ${item.objectId}`;
}

export function AuditEventTable({
  items,
  source,
  db,
}: {
  items: AuditItem[];
  source: 'event' | 'change';
  db: string;
}): ReactElement {
  const details = (item: AuditItem): ReactNode => (
    <RowLink
      href={detailHref(db, item.id, source)}
      text={source === 'change' ? AUDIT_TEXT.viewChange(item.id) : AUDIT_TEXT.viewEvent(item.id)}
      show={AUDIT_TEXT.view}
    />
  );
  if (source === 'change') {
    return (
      <ConsoleTable
        captionHidden
        caption={AUDIT_TEXT.changesCaption}
        columns={[
          { key: 'time', label: AUDIT_TEXT.time },
          { key: 'dbUser', label: AUDIT_TEXT.dbUser },
          { key: 'actor', label: AUDIT_TEXT.actor },
          { key: 'table', label: AUDIT_TEXT.table },
          { key: 'operation', label: AUDIT_TEXT.operation },
          { key: 'rowKey', label: AUDIT_TEXT.rowKey },
          { key: 'details', label: AUDIT_TEXT.details, action: true },
        ]}
        rows={items.map((item) => ({
          time: formatIst(item.recordedAt),
          dbUser: <AuditText text={item.dbUser} />,
          actor: <AuditText text={item.actorId} />,
          table: <AuditText text={item.tableName} />,
          operation: <AuditText text={item.operation} />,
          rowKey: <AuditText text={item.rowKey == null ? null : compactJson(item.rowKey)} />,
          details: details(item),
        }))}
      />
    );
  }
  return (
    <ConsoleTable
      captionHidden
      caption={AUDIT_TEXT.eventsCaption}
      columns={[
        { key: 'time', label: AUDIT_TEXT.time },
        { key: 'actor', label: AUDIT_TEXT.actor },
        { key: 'role', label: AUDIT_TEXT.role },
        { key: 'action', label: AUDIT_TEXT.action },
        { key: 'object', label: AUDIT_TEXT.object },
        { key: 'ip', label: AUDIT_TEXT.ip },
        { key: 'reason', label: AUDIT_TEXT.reason },
        { key: 'details', label: AUDIT_TEXT.details, action: true },
      ]}
      rows={items.map((item) => ({
        time: formatIst(item.recordedAt),
        actor: <AuditText text={item.actorId} />,
        role: actorRoleLabel(item.actorRole),
        action: <AuditText text={item.action} />,
        object: <AuditText text={objectText(item)} />,
        ip: <AuditText text={item.ip} />,
        reason: <AuditText text={item.reason} />,
        details: details(item),
      }))}
    />
  );
}
