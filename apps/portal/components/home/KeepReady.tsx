// The files to keep ready, with the file rules of the open drives (R1-97 P9): 1 list when the rules
// are equal, else 1 list for each set of rules with the names of its drives. With no open drive the
// page has no size: it shows the names only.
import type { PublicDrive } from '@prb/eligibility';
import { Icon, type IconName, type Lang, type MessageKey, t } from '@prb/ui';
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { digits, kbText } from '../apply/upload/messages';
import { readySetsOf } from './view';

type Uploads = PublicDrive['uploads'];
type Slot = keyof Uploads;

const SLOTS: readonly { slot: Slot; icon: IconName; label: MessageKey }[] = [
  { slot: 'photo', icon: 'user', label: 'home.ready.photo' },
  { slot: 'signature', icon: 'pen', label: 'home.ready.signature' },
  { slot: 'documents', icon: 'file', label: 'home.ready.documents' },
];

/** A format or a unit: it has Latin letters in each language. */
function latin(text: string): ReactElement {
  return <span lang="en">{text}</span>;
}

/** The text of the key with an element in the place of each placeholder. */
function fill(text: string, values: Readonly<Record<string, ReactNode>>): ReactNode {
  return text
    .split(/\{(\w+)\}/)
    .map((part, index) => <Fragment key={index}>{index % 2 === 1 ? values[part] : part}</Fragment>);
}

function Rule({ lang, rule }: { lang: Lang; rule: Uploads[Slot] }): ReactElement {
  const size = (bytes: number): ReactNode => (
    <>
      {kbText(bytes, lang)} {latin('KB')}
    </>
  );
  // image/jpeg gives JPEG, application/pdf gives PDF.
  const format = rule.contentTypes.map((type) => type.replace(/^.*\//, '').toUpperCase());
  const values = {
    format: latin(format.join(', ')),
    min: size(rule.minBytes),
    max: size(rule.maxBytes),
  };
  return (
    <p className="rb-home-ready-rule">
      {'widthPx' in rule
        ? fill(t(lang, 'home.ready.image'), {
            ...values,
            width: digits(String(rule.widthPx), lang),
            height: digits(String(rule.heightPx), lang),
            unit: latin('px'),
          })
        : fill(t(lang, 'home.ready.file'), values)}
    </p>
  );
}

function Files({ lang, uploads }: { lang: Lang; uploads?: Uploads }): ReactElement {
  return (
    <ul>
      {SLOTS.map(({ slot, icon, label }) => (
        <li key={slot}>
          <span className="rb-home-ready-icon">
            <Icon name={icon} />
          </span>
          <div>
            <p>{t(lang, label)}</p>
            {uploads === undefined ? null : <Rule lang={lang} rule={uploads[slot]} />}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function KeepReady({
  lang,
  open,
}: {
  lang: Lang;
  open: readonly PublicDrive[];
}): ReactElement {
  const sets = readySetsOf(open);
  return (
    <section className="rb-home-sec" aria-labelledby="home-ready">
      <h2 id="home-ready">{t(lang, 'home.ready.heading')}</h2>
      <div className="rb-home-ready">
        {sets.length === 0 ? (
          <>
            <Files lang={lang} />
            <p className="rb-home-empty">{t(lang, 'home.ready.noRule')}</p>
          </>
        ) : (
          sets.map(({ drives, uploads }) => (
            <Fragment key={drives[0]?.driveCode}>
              {sets.length === 1 ? null : (
                <h3>{drives.map((drive) => drive.names[lang]).join(', ')}</h3>
              )}
              <Files lang={lang} uploads={uploads} />
            </Fragment>
          ))
        )}
      </div>
    </section>
  );
}
