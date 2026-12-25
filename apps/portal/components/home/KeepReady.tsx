// The files to keep ready, with the file rules of the open drives (R1-97 P9): 1 list when the rules
// are equal, else 1 list for each set of rules with the names of its drives. With no open drive the
// page has no size: it shows the names only. A drive that asks for no document has no row for the
// certificates. When its documents have different rules, that row gives no size.
import type { PublicDrive } from '@prb/eligibility';
import { Icon, type IconName, type Lang, type MessageKey, t } from '@prb/ui';
import { Fragment, type ReactElement, type ReactNode } from 'react';
import { digits, kbText } from '../apply/upload/messages';
import { readySetsOf } from './view';

type Uploads = PublicDrive['uploads'];
type Slot = keyof Uploads;
type FileRule = Uploads['photo'] | Uploads['documents'][number];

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

/** The format, the size and (for a picture) the width and the height of a file, in 1 line. */
export function Rule({ lang, rule }: { lang: Lang; rule: FileRule }): ReactElement {
  const size = (bytes: number): ReactNode => (
    <span className="rb-home-keep">
      {kbText(bytes, lang)} {latin('KB')}
    </span>
  );
  // image/jpeg gives JPEG, application/pdf gives PDF.
  const format = rule.contentTypes.map((type) => type.replace(/^.*\//, '').toUpperCase());
  const values = {
    format: latin(format.join(', ')),
    min: size(rule.minBytes),
    max: size(rule.maxBytes),
  };
  if (!('widthPx' in rule)) {
    return <p className="rb-home-ready-rule">{fill(t(lang, 'home.ready.file'), values)}</p>;
  }
  // The picture size is the last part of the text.
  const text = t(lang, 'home.ready.image');
  const at = text.indexOf('{width}');
  return (
    <p className="rb-home-ready-rule">
      {fill(text.slice(0, at), values)}
      <span className="rb-home-keep">
        {fill(text.slice(at), {
          width: digits(String(rule.widthPx), lang),
          height: digits(String(rule.heightPx), lang),
          unit: latin('px'),
        })}
      </span>
    </p>
  );
}

function Files({ lang, uploads }: { lang: Lang; uploads?: Uploads }): ReactElement {
  const slots = SLOTS.map((item) => ({ ...item, rules: [uploads?.[item.slot] ?? []].flat() }));
  return (
    <ul>
      {slots
        .filter(({ rules }) => uploads === undefined || rules.length > 0)
        .map(({ slot, icon, label, rules: [rule, other] }) => (
          <li key={slot}>
            <span className="rb-home-ready-icon">
              <Icon name={icon} />
            </span>
            <div>
              <p>{t(lang, label)}</p>
              {rule === undefined ? null : other === undefined ? (
                <Rule lang={lang} rule={rule} />
              ) : (
                <p className="rb-home-ready-rule">{t(lang, 'home.ready.noRule')}</p>
              )}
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
