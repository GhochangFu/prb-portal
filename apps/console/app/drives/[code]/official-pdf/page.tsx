// The official PDF ("Information to applicants") of a drive (R1-131, design §8.4): the public PDF, the
// PDF that waits for a second super admin, the last removed one, and the upload. The console decides
// only which controls it shows; the admin group decides what is allowed. The approve and the remove
// forms work with no JavaScript.
import { Button, Notice, PageHeader, ReviewList, formatFileSize } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { ActionForm } from '../../../../components/drives/ActionForm';
import { ReasonForm } from '../../../../components/drives/ReasonForm';
import { LangText, PersonName } from '../../../../components/drives/VersionTable';
import '../../../../components/official-pdf/official-pdf.css';
import { UploadForm } from '../../../../components/official-pdf/UploadForm';
import { DRIVE_CODE, type PersonView } from '../../../../lib/admin-api.server';
import { loadedValue, metadataNotFound } from '../../../../lib/drive-page.server';
import { formatIstDateTime } from '../../../../lib/drive-view';
import { DRIVE_TEXT } from '../../../../lib/messages';
import {
  PDF_TEXT,
  canChangePdf,
  officialPdfPath,
  readPdfNotice,
  type PdfItem,
} from '../../../../lib/official-pdf-view';
import { pdfTokenOf, readOfficialPdf } from '../../../../lib/official-pdf.server';
import type { SearchParams } from '../../../../lib/search-params';

interface Props {
  params: Promise<{ code: string }>;
  searchParams: SearchParams;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { code } = await params;
  if (!DRIVE_CODE.test(code)) notFound();
  metadataNotFound((await readOfficialPdf(code)).loaded);
  const error = readPdfNotice(await searchParams)?.kind === 'reason';
  const title = `${PDF_TEXT.title} – WBPRB Admin Console`;
  return { title: error ? `${DRIVE_TEXT.errorPrefix}${title}` : title };
}

function step(person: PersonView | null, at: string | null): ReactNode {
  return (
    <>
      <PersonName person={person} />
      {at === null ? null : `, ${formatIstDateTime(at)}`}
    </>
  );
}

function rowsOf(pdf: PdfItem): { label: string; value: ReactNode }[] {
  return [
    { label: PDF_TEXT.size, value: formatFileSize(pdf.sizeBytes) },
    { label: PDF_TEXT.uploaded, value: step(pdf.uploadedBy, pdf.uploadedAt) },
    ...(pdf.approvedBy === null
      ? []
      : [{ label: PDF_TEXT.approved, value: step(pdf.approvedBy, pdf.approvedAt) }]),
  ];
}

export default async function OfficialPdfPage({
  params,
  searchParams,
}: Props): Promise<ReactElement> {
  const { code } = await params;
  if (!DRIVE_CODE.test(code)) notFound();
  const path = officialPdfPath(code);
  const { call, loaded } = await readOfficialPdf(code);
  const view = loadedValue(loaded, path);
  const notice = readPdfNotice(await searchParams);
  const canChange = canChangePdf(call.me, code);
  const { waiting, removed } = view;

  const openLink = (pdf: PdfItem): ReactElement => (
    <p>
      <Button variant="secondary" href={`${path}/${pdf.uploadId}/file`}>
        {PDF_TEXT.open}
      </Button>
    </p>
  );
  const removeForm = (
    pdf: PdfItem,
    id: string,
    label: string,
    fieldLabel: string,
  ): ReactElement => (
    <ReasonForm
      url={`${path}/${pdf.uploadId}/act`}
      action="remove"
      token={pdfTokenOf(call.token, code, pdf.uploadId, 'remove')}
      id={id}
      label={label}
      fieldLabel={fieldLabel}
      required
      variant="danger"
      serverError={
        notice?.kind === 'reason' && notice.uploadId === pdf.uploadId ? notice.error : undefined
      }
    />
  );
  const own = waiting !== null && waiting.uploadedBy.id === call.me?.id;

  return (
    <div className="official-pdf">
      <PageHeader title={PDF_TEXT.title} meta={PDF_TEXT.meta(code)} />
      {notice?.kind === 'status' ? (
        <div role="status" tabIndex={-1} autoFocus>
          <Notice tone={notice.tone}>{notice.text}</Notice>
        </div>
      ) : null}
      <p>{PDF_TEXT.lead}</p>

      {waiting === null ? null : (
        <>
          <ReviewList title={PDF_TEXT.waitingHeading} rows={rowsOf(waiting)} locked />
          {openLink(waiting)}
          {!canChange ? (
            <p>{PDF_TEXT.readOnly}</p>
          ) : own ? (
            <p>{PDF_TEXT.ownUpload}</p>
          ) : (
            <>
              <p>{PDF_TEXT.waitingNote}</p>
              <ActionForm
                url={`${path}/${waiting.uploadId}/act`}
                action="approve"
                token={pdfTokenOf(call.token, code, waiting.uploadId, 'approve')}
                label={PDF_TEXT.approve}
              />
            </>
          )}
          {canChange
            ? removeForm(waiting, 'waiting-reason', PDF_TEXT.removeWaiting, PDF_TEXT.removeReason)
            : null}
        </>
      )}

      {view.public === null ? (
        <section aria-labelledby="public-heading">
          <h2 id="public-heading">{PDF_TEXT.publicHeading}</h2>
          <p>{PDF_TEXT.publicNone}</p>
        </section>
      ) : (
        <>
          <ReviewList title={PDF_TEXT.publicHeading} rows={rowsOf(view.public)} locked />
          <p>{PDF_TEXT.publicNote}</p>
          {openLink(view.public)}
          {canChange
            ? removeForm(
                view.public,
                'public-reason',
                PDF_TEXT.removePublic,
                PDF_TEXT.removePublicReason,
              )
            : null}
        </>
      )}

      {canChange && waiting === null ? (
        <section aria-labelledby="upload-heading">
          <h2 id="upload-heading">{PDF_TEXT.uploadHeading}</h2>
          {view.public === null ? null : <p>{PDF_TEXT.uploadReplace}</p>}
          <UploadForm code={code} maxBytes={view.maxBytes} />
          <noscript>
            <p>{PDF_TEXT.noScript}</p>
          </noscript>
        </section>
      ) : null}

      {removed === null ? null : (
        <ReviewList
          title={PDF_TEXT.removedHeading}
          rows={[
            ...rowsOf(removed),
            { label: PDF_TEXT.removedBy, value: step(removed.removedBy, removed.removedAt) },
            { label: PDF_TEXT.reason, value: <LangText text={removed.reason} /> },
          ]}
          locked
        />
      )}
      <p>
        <a href={`/drives/${code}`}>{PDF_TEXT.back}</a>
      </p>
    </div>
  );
}
