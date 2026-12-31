'use client';
// The answers of the preview step (R1-16 planner decision P14): 1 group for each section of the
// form, then the group of the files. The first group starts with the names of the profile. Only the
// visible fields show; an empty answer shows "Not given". React writes each value as text. The
// "Edit" link of a group is a client link (P15): the step of the link puts the focus on its
// heading.
import type { DraftView } from '@prb/application/form';
import { formatFileSize, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import type { MouseEvent, ReactElement, ReactNode } from 'react';
import { UPLOADS_STEP, sectionHref } from '../../../lib/drive-paths';
import { requestSettle } from '../ApplyLive';
import { profileLineText, readFieldsOf } from '../display';
import { DocumentPreview } from '../files/DocumentPreview';
import { formStepsOf } from '../steps';
import { hasShownDetails } from '../upload/details';
import { DetailsList } from '../upload/DetailsList';
import { shownFileName } from '../upload/file-name';
import { FilePreview } from '../upload/FilePreview';
import { ProfileGroup } from './ProfileGroup';
import { kindOf } from '../upload/slot';

interface Row {
  key: string;
  label: string;
  value: ReactNode;
  /** The row is the full width of the group: a document with its details (R1-160). */
  wide?: boolean;
}

function Group({
  lang,
  title,
  href,
  rows,
  files = false,
  children,
}: {
  lang: Lang;
  title: string;
  /** undefined: no Edit link. */
  href: string | undefined;
  rows: readonly Row[];
  /** The group of the pictures and the documents. */
  files?: boolean;
  /** Below the rows; in the group of the files, above them (near the Edit link). */
  children?: ReactNode;
}): ReactElement {
  const router = useRouter();
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (href === undefined) return;
    event.preventDefault();
    requestSettle();
    router.push(href);
  };
  return (
    <div className="rb-readcard rb-preview-group">
      <div className="rb-grouphead">
        <h3>{title}</h3>
        {href === undefined ? null : (
          <a
            className="rb-grouphead-link"
            href={href}
            aria-label={t(lang, 'preview.editGroup', { group: title })}
            onClick={onClick}
          >
            {t(lang, 'profile.edit')}
          </a>
        )}
      </div>
      {files ? children : null}
      <dl className={files ? 'rb-kv rb-preview-list rb-preview-files' : 'rb-kv rb-preview-list'}>
        {rows.map((row) => (
          <div key={row.key} className={row.wide === true ? 'rb-preview-wide' : undefined}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {files ? null : children}
    </div>
  );
}

/** 1 group for each section of the form, then the group of the files. `edit` false: no Edit link. */
export function PreviewGroups({
  lang,
  view,
  edit,
}: {
  lang: Lang;
  view: DraftView;
  edit: boolean;
}): ReactElement {
  const visible = new Set(view.visibleFields);
  const notGiven = t(lang, 'profile.notGiven');
  const hrefOf = (id: string): string | undefined =>
    edit ? sectionHref(view.driveCode, id, lang) : undefined;
  const names: Row[] = [
    { key: 'applicant.name', label: t(lang, 'profile.field.name'), value: view.applicant.name },
    {
      key: 'applicant.fatherName',
      label: t(lang, 'profile.field.fatherName'),
      value: view.applicant.fatherName ?? notGiven,
    },
    {
      key: 'applicant.motherName',
      label: t(lang, 'profile.field.motherName'),
      value: view.applicant.motherName ?? notGiven,
    },
  ].map((row) => (row.value === '' ? { ...row, value: notGiven } : row));
  const fileTitle = t(lang, 'upload.stepTitle');
  return (
    <>
      {formStepsOf(view).map((section, index) => {
        // R1-93: no EWS line for a profile category EWS; its category says EWS.
        const rows: Row[] = readFieldsOf(view)
          .filter((field) => field.section === section.id && visible.has(field.id))
          .map((field) => {
            const text = profileLineText(field, view, lang);
            return {
              key: field.id,
              label: field.label[lang],
              value: text === '' ? notGiven : text,
            };
          });
        const first = index === 0;
        return (
          <Group
            key={section.id}
            lang={lang}
            title={section.title[lang]}
            href={hrefOf(section.id)}
            rows={first ? [...names, ...rows] : rows}
          >
            {first ? <p className="rb-preview-note">{t(lang, 'preview.profileNote')}</p> : null}
          </Group>
        );
      })}
      <Group
        lang={lang}
        title={fileTitle}
        href={hrefOf(UPLOADS_STEP)}
        files
        rows={view.files.map((file) => {
          const title = file.label[lang];
          const { widthPx, heightPx } = file.limits;
          let value: ReactNode;
          if (file.state !== 'checked') {
            value = t(lang, 'upload.missing', { title });
          } else if (kindOf(file.slot) !== 'document' && widthPx !== null && heightPx !== null) {
            value = (
              <FilePreview
                lang={lang}
                driveCode={view.driveCode}
                slot={file.slot}
                title={title}
                widthPx={widthPx}
                heightPx={heightPx}
              />
            );
          } else {
            value = (
              <>
                {t(lang, 'preview.fileUploaded', {
                  size: formatFileSize(file.sizeBytes ?? 0, lang),
                })}
                <DocumentPreview
                  lang={lang}
                  driveCode={view.driveCode}
                  slot={file.slot}
                  title={title}
                  fileName={shownFileName(title, file.contentType)}
                  checkedAt={file.checkedAt}
                  maxBytes={file.limits.maxBytes}
                />
              </>
            );
          }
          const document = view.documents.find((item) => item.slot === file.slot);
          return {
            key: file.slot,
            label: title,
            wide: document?.details !== undefined,
            value:
              document?.details === undefined ? (
                value
              ) : (
                <div className="rb-preview-doc" data-details={file.slot}>
                  <div>{value}</div>
                  <DetailsList lang={lang} view={view} document={document} />
                </div>
              ),
          };
        })}
      >
        {edit && hasShownDetails(view) ? (
          <p className="rb-preview-note rb-preview-note-first">
            {t(lang, 'upload.details.warning.text')}
          </p>
        ) : null}
      </Group>
      <ProfileGroup profile={view.profile} lang={lang} />
    </>
  );
}
