// The group "From your profile" of the preview (R1-61 P12, TC-R1-61-119): all values of the profile
// snapshot that the submit stores, except the Aadhaar number (the snapshot has none). Each empty
// value shows "Not given". React writes each value as text.
import type { DraftAddress, DraftMaster, DraftProfile } from '@prb/application/form';
import { obcCommunityName } from '@prb/profile/rules';
import { formatDate, t, toBengaliDigits, type Lang, type MessageKey } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { formatMobile } from '../../profile/format';
import { religionRead } from '../../profile/religionRead';

interface Row {
  key: string;
  label: string;
  value: ReactNode;
  /** A long value: the row has the full width. */
  wide?: boolean;
}

/** The names of the religion and community lists stay English on the Bengali page (P17, WCAG 3.1.2). */
function english(lang: Lang, value: string): ReactNode {
  return lang === 'bn' ? <span lang="en">{value}</span> : value;
}

/** A long e-mail address breaks after its `@`, not in a word. */
function emailOf(email: string): ReactNode {
  const at = email.lastIndexOf('@') + 1;
  return at === 0 ? (
    email
  ) : (
    <>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </>
  );
}

/** The text of a code of a closed list: the key `<prefix>.<code>`, else the code itself. */
function choiceOf(lang: Lang, prefix: string, code: string): string {
  const text = t(lang, `${prefix}.${code}` as MessageKey) as string | undefined;
  return text ?? code;
}

function digits(lang: Lang, value: string | number): string {
  return lang === 'bn' ? toBengaliDigits(String(value)) : String(value);
}

function masterName(lang: Lang, master: DraftMaster | null, text: string | null): string {
  if (master === null) return text ?? '';
  return lang === 'bn' ? master.nameBn : master.nameEn;
}

/** The 6 values of an address, each with the label of the address in front. */
function addressRows(lang: Lang, prefix: string, title: string, address: DraftAddress): Row[] {
  const label = (key: MessageKey): string => `${title}: ${t(lang, key)}`;
  return [
    {
      key: `${prefix}.state`,
      label: label('profile.field.state'),
      value: masterName(lang, address.state, null),
    },
    {
      key: `${prefix}.line`,
      label: label('profile.field.line'),
      value: address.line,
    },
    {
      key: `${prefix}.district`,
      label: label('profile.field.district'),
      value: masterName(lang, address.district, address.districtName),
    },
    {
      key: `${prefix}.policeStation`,
      label: label('profile.field.policeStation'),
      value: masterName(lang, address.policeStation, address.policeStationName),
    },
    {
      key: `${prefix}.postOffice`,
      label: label('profile.field.postOffice'),
      value: address.postOffice,
    },
    {
      key: `${prefix}.pinCode`,
      label: label('profile.field.pinCode'),
      value: digits(lang, address.pinCode),
    },
    {
      key: `${prefix}.railwayStation`,
      label: label('profile.field.railwayStation'),
      value: address.railwayStation,
    },
  ];
}

/** The rows of the group, in the order of the profile page. */
function rowsOf(profile: DraftProfile, lang: Lang): Row[] {
  const { personal, contact, address, education, languages } = profile;
  const notGiven = t(lang, 'profile.notGiven');
  const obcCommunity = obcCommunityName(personal.obcCommunity);
  const religion: ReactNode =
    personal.religion === null
      ? ''
      : religionRead(
          lang,
          personal.religion,
          personal.religionOther,
          choiceOf(lang, 'profile.religion', personal.religion),
        );
  const rows: Row[] = [
    { key: 'name', label: t(lang, 'profile.field.name'), value: personal.name },
    {
      key: 'dateOfBirth',
      label: t(lang, 'profile.field.dateOfBirth'),
      value: formatDate(personal.dateOfBirth, lang),
    },
    {
      key: 'fatherName',
      label: t(lang, 'profile.field.fatherName'),
      value: personal.fatherName ?? '',
    },
    {
      key: 'motherName',
      label: t(lang, 'profile.field.motherName'),
      value: personal.motherName ?? '',
    },
    {
      key: 'personal.gender',
      label: t(lang, 'profile.field.gender'),
      value: personal.gender === null ? '' : choiceOf(lang, 'profile.gender', personal.gender),
    },
    {
      key: 'personal.category',
      label: t(lang, 'frame.category'),
      value:
        personal.category === null ? '' : choiceOf(lang, 'profile.category', personal.category),
    },
    // R1-142: the OBC community of the snapshot, only when there is one.
    ...(obcCommunity === null
      ? []
      : [
          {
            key: 'obcCommunity',
            label: t(lang, 'profile.field.obcCommunity'),
            value: english(lang, obcCommunity),
          },
        ]),
    {
      key: 'maritalStatus',
      label: t(lang, 'profile.field.maritalStatus'),
      value:
        personal.maritalStatus === null
          ? ''
          : choiceOf(lang, 'profile.maritalStatus', personal.maritalStatus),
    },
  ];
  // The husband's name has a row only when there is a value (the marital status allows it).
  if (personal.husbandName !== null) {
    rows.push({
      key: 'husbandName',
      label: t(lang, 'profile.field.husbandName'),
      value: personal.husbandName,
    });
  }
  rows.push({ key: 'religion', label: t(lang, 'profile.field.religion'), value: religion });
  // R1-141: the profile does not ask the community. Only an older snapshot has a value and a row.
  if (personal.community !== null) {
    rows.push({
      key: 'community',
      label: t(lang, 'profile.field.community'),
      value: english(lang, choiceOf(lang, 'profile.community', personal.community)),
    });
  }
  rows.push(
    { key: 'mobile', label: t(lang, 'profile.field.mobile'), value: formatMobile(contact.mobile) },
    { key: 'email', label: t(lang, 'profile.field.email'), value: emailOf(contact.email) },
  );
  if (address === null) {
    rows.push({ key: 'permanent', label: t(lang, 'profile.field.permanentAddress'), value: '' });
  } else {
    rows.push(
      ...addressRows(
        lang,
        'permanent',
        t(lang, 'profile.field.permanentAddress'),
        address.permanent,
      ),
    );
    const title = t(lang, 'profile.field.communicationAddress');
    if (address.communicationSameAsPermanent === true) {
      rows.push({ key: 'communication', label: title, value: t(lang, 'profile.sameAsPermanent') });
    } else if (address.communication !== null) {
      rows.push(...addressRows(lang, 'communication', title, address.communication));
    } else {
      rows.push({ key: 'communication', label: title, value: '' });
    }
  }
  education.forEach((item, index) => {
    const level = choiceOf(lang, 'profile.education.level', item.level);
    const parts = [item.board, `${t(lang, 'preview.profile.year')}: ${digits(lang, item.year)}`];
    if (item.rollNumber !== null) {
      parts.push(`${t(lang, 'profile.field.rollNumber')}: ${item.rollNumber}`);
    }
    if (item.marks !== null) {
      parts.push(
        `${t(lang, 'profile.field.marks')}: ${t(lang, 'profile.read.marks', { marks: digits(lang, item.marks) })}`,
      );
    }
    if (item.grade !== null) parts.push(`${t(lang, 'profile.field.grade')}: ${item.grade}`);
    rows.push({
      key: `education.${index}`,
      label: item.level === 'other' ? `${level} ${digits(lang, index + 1)}` : level,
      value: parts.join(', '),
      wide: true,
    });
  });
  if (education.length === 0) {
    rows.push({ key: 'education', label: t(lang, 'profile.section.education'), value: '' });
  }
  rows.push({
    key: 'languages',
    label: t(lang, 'preview.profile.languages'),
    wide: true,
    value:
      languages.length === 0
        ? ''
        : languages
            .map(
              (item) =>
                `${choiceOf(lang, 'profile.language', item.language)}: ${choiceOf(lang, 'profile.ability', item.ability)}`,
            )
            .join(', '),
  });
  return rows.map((row) => (row.value === '' ? { ...row, value: notGiven } : row));
}

/** The fifth group of the preview: the profile values, with no Edit link (the profile page edits them). */
export function ProfileGroup({
  profile,
  lang,
}: {
  profile: DraftProfile;
  lang: Lang;
}): ReactElement {
  return (
    <div className="rb-readcard rb-preview-group">
      <div className="rb-grouphead">
        <h3>{t(lang, 'preview.group.profile')}</h3>
      </div>
      <dl className="rb-kv rb-preview-list">
        {rowsOf(profile, lang).map((row) => (
          <div key={row.key} className={row.wide === true ? 'rb-preview-wide' : undefined}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
