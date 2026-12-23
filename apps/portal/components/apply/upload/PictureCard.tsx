'use client';
// The photo card and the signature card of the upload step (R1-60, revamp §8.1, §8.2). In this
// order: the title of the page language with the required mark, the title of the other language,
// the 4 chips, (photo) the short rule line, the field (FileUpload headless in UploadField),
// (signature) the applicant name and the match note, the button "See the rules and samples", the
// declaration checkbox, the open list of the rules, and the caution box with the limits of the
// drive. The step keeps the state of the declaration and of the rules window. The parts are in 4
// groups (R1-97): the head, the field, the declaration and the side. In a wide card the side is at
// the right of the 2 others; the order of the page does not change.
import type { DraftFile } from '@prb/application/form';
import {
  KeepUnits,
  Notice,
  SamplePhotoCorrect,
  SamplePhotoMistakes,
  SampleSignatureCorrect,
  SampleSignatureWrong,
  t,
  type Lang,
} from '@prb/ui';
import { useState, type ReactElement, type ReactNode } from 'react';
import { cardTitleOf, declarationTextOf, type PictureKind } from './card-texts';
import { DeclarationCheckbox } from './DeclarationCheckbox';
import { cautionOf, chipsOf, cropCautionOf } from './file-rules';
import { PhotoRules, SignatureRules } from './RulesList';
import { RulesWindow, type RulesTab } from './RulesWindow';
import { UploadField } from './UploadField';
import type { UploadQueue } from './useUpload';

export { CARD_TITLE_KEYS, cardTitleOf, declarationTextOf, type PictureKind } from './card-texts';

const REPLACE_KEYS = {
  photo: 'upload.replacePhoto',
  signature: 'upload.replaceSignature',
} as const;

const RULES_TITLE_KEYS = {
  photo: 'upload.photo.rulesTitle',
  signature: 'upload.signature.rulesTitle',
} as const;

/** The fixed ids of the parts of a card (the error summary and the e2e tests use them). */
export function cardIdsOf(kind: PictureKind): {
  title: string;
  rules: string;
  declaration: string;
  hint: string;
  chips: string;
  caution: string;
} {
  const base = `rb-upload-${kind}`;
  return {
    title: `${base}-title`,
    rules: `${base}-rules`,
    declaration: `${base}-declaration`,
    hint: `${base}-hint`,
    chips: `${base}-chips`,
    caution: `${base}-caution`,
  };
}

/** The sample pictures of each tab of the rules window (the 4 components of @prb/ui, D4). */
export function rulesSamplesOf(lang: Lang): Readonly<Record<RulesTab, ReactNode>> {
  return {
    photo: (
      <>
        <SamplePhotoCorrect lang={lang} />
        <SamplePhotoMistakes lang={lang} />
      </>
    ),
    signature: (
      <>
        <SampleSignatureCorrect lang={lang} />
        <SampleSignatureWrong lang={lang} />
      </>
    ),
  };
}

export interface PictureCardProps {
  lang: Lang;
  kind: PictureKind;
  driveCode: string;
  /** The last date of the drive: the text of the notice after a refusal drive_not_open. */
  closesAt: string;
  /** true: the candidate can change some answers after the submit (R1-97). */
  editLater: boolean;
  file: DraftFile;
  applicantName: string;
  /** The error of "Save and continue" for a missing file. */
  missing?: string | undefined;
  queue: UploadQueue;
  versionOf: () => number;
  setVersion: (next: number) => void;
  onChecked: (slot: string) => void;
  onError: (slot: string, message: string | undefined) => void;
  declaration: { checked: boolean; enabled: boolean; onChange: (next: boolean) => void };
  onOpenRules: () => void;
}

/** The heading of a card: the title of the page language and, under it, the other language. */
function CardTitle(props: { lang: Lang; kind: PictureKind; id: string }): ReactElement {
  const { lang, kind, id } = props;
  const other: Lang = lang === 'en' ? 'bn' : 'en';
  return (
    <>
      <h3 id={id}>
        {cardTitleOf(kind, lang)}
        <span className="rb-req" aria-hidden="true">
          *
        </span>
        <span className="rb-sr">{t(lang, 'upload.card.required')}</span>
      </h3>
      <p className="rb-upload-card-alt" lang={other}>
        {cardTitleOf(kind, other)}
      </p>
    </>
  );
}

/** The applicant name and the match note of the signature card (revamp §8.2). */
function NameCheck({ lang, applicantName }: { lang: Lang; applicantName: string }): ReactElement {
  return (
    <div className="rb-upload-namecheck">
      <p className="rb-upload-name">{t(lang, 'upload.applicantName', { name: applicantName })}</p>
      <p className="rb-hint">{t(lang, 'upload.signature.matchNote')}</p>
    </div>
  );
}

export function PictureCard(props: PictureCardProps): ReactElement {
  const { lang, kind, driveCode, file, applicantName, missing, declaration, onOpenRules } = props;
  const ids = cardIdsOf(kind);
  const title = cardTitleOf(kind, lang);
  const caution = cautionOf(kind, file.limits, lang);
  return (
    <section className="rb-upload-card" aria-labelledby={ids.title}>
      <div className="rb-upload-head">
        <CardTitle lang={lang} kind={kind} id={ids.title} />
        <ul className="rb-chips" id={ids.chips}>
          {chipsOf(kind, file.limits, lang).map((chip) => (
            <li key={chip} className="rb-chip">
              {chip}
            </li>
          ))}
        </ul>
      </div>
      <div className="rb-upload-pick">
        {kind === 'photo' ? (
          <p className="rb-upload-ruleline">{t(lang, 'upload.photo.ruleLine')}</p>
        ) : null}
        <UploadField
          lang={lang}
          driveCode={driveCode}
          closesAt={props.closesAt}
          editLater={props.editLater}
          file={file}
          missing={missing}
          queue={props.queue}
          versionOf={props.versionOf}
          setVersion={props.setVersion}
          onChecked={props.onChecked}
          onError={props.onError}
          card={{
            title,
            replaceLabel: t(lang, REPLACE_KEYS[kind]),
            describedBy: `${ids.chips} ${ids.caution}`,
            applicantName,
            caution: cropCautionOf(kind, file.limits, lang),
          }}
        />
      </div>
      {kind === 'signature' ? <NameCheck lang={lang} applicantName={applicantName} /> : null}
      <div className="rb-upload-declare">
        <button
          type="button"
          id={ids.rules}
          className="rb-btn rb-btn-tertiary rb-btn-sm"
          onClick={onOpenRules}
        >
          {t(lang, 'upload.rules.link')}
        </button>
        <DeclarationCheckbox
          lang={lang}
          id={ids.declaration}
          label={declarationTextOf(kind, lang)}
          hintId={ids.hint}
          enabled={declaration.enabled}
          checked={declaration.checked}
          onChange={declaration.onChange}
        />
      </div>
      <div className="rb-upload-side">
        <details className="rb-upload-rulelist" open>
          <summary>{t(lang, RULES_TITLE_KEYS[kind])}</summary>
          {kind === 'photo' ? <PhotoRules lang={lang} /> : <SignatureRules lang={lang} />}
        </details>
        <Notice tone="warning">
          <p id={ids.caution}>
            <strong>{t(lang, 'upload.caution.lead')}</strong> <KeepUnits text={caution} />
          </p>
        </Notice>
      </div>
    </section>
  );
}

/**
 * The button "See the rules and samples" with its window, for the read-only view after the close
 * (revamp §8.7): the window only shows the rules; no declaration changes.
 */
export function RulesButton(props: {
  lang: Lang;
  kind: PictureKind;
  applicantName: string;
}): ReactElement {
  const { lang, kind, applicantName } = props;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="rb-btn rb-btn-tertiary rb-btn-sm"
        onClick={() => {
          setOpen(true);
        }}
      >
        {t(lang, 'upload.rules.link')}
      </button>
      {open ? (
        <RulesWindow
          lang={lang}
          initialTab={kind}
          applicantName={applicantName}
          samples={rulesSamplesOf(lang)}
          onClose={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
