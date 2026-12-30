// The rows of the 5 sections of the profile, for the profile page and for the preview (R1-152): 1
// builder, so the 2 pages cannot show different values.
import type { AddressView, ProfileView, SectionName } from '@prb/profile';
import { OBC_CATEGORY, obcCommunityName } from '@prb/profile/rules';
import {
  Button,
  Identifier,
  formatDate,
  t,
  toBengaliDigits,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import type { ReactNode } from 'react';
import { aadhaarMask, addressLine, formatMobile } from './format';
import {
  ABILITY_KEYS,
  CATEGORY_KEYS,
  GENDER_KEYS,
  LANGUAGE_KEYS,
  LEVEL_KEYS,
  MARITAL_STATUS_KEYS,
  RELIGION_KEYS,
} from './messages';
import { religionRead } from './religionRead';

export const SECTIONS: readonly SectionName[] = [
  'personal',
  'contact',
  'address',
  'education',
  'languages',
];

// The title of each section. "Language" and the key of the language switch have the same text.
export const SECTION_KEYS: Readonly<Record<SectionName, MessageKey>> = {
  personal: 'profile.section.personal',
  contact: 'profile.section.contact',
  address: 'profile.section.address',
  education: 'profile.section.education',
  languages: 'shell.language',
};

/**
 * The text of a stored code from a closed list. A code that the list does not have shows as it
 * is (the API checks each code, so this does not occur).
 */
function choice(lang: Lang, keys: Readonly<Record<string, MessageKey>>, code: string): string {
  const key = keys[code];
  return key === undefined ? code : t(lang, key);
}

export interface ProfileRow {
  label: string;
  value: ReactNode;
}

/**
 * The label and the value of each row of the 5 sections. aadhaarActions: the buttons that change or
 * remove the Aadhaar number (they open a form of the profile page, so only that page has them).
 */
export function profileRows(
  lang: Lang,
  profile: ProfileView,
  { aadhaarActions }: { aadhaarActions: boolean },
): Readonly<Record<SectionName, readonly ProfileRow[]>> {
  const notGiven = t(lang, 'profile.notGiven');
  const text = (value: string | null): string => value ?? notGiven;
  const address = (value: AddressView | null): string =>
    value === null ? notGiven : addressLine(value, lang);
  const digits = (value: number): string =>
    lang === 'bn' ? toBengaliDigits(String(value)) : String(value);
  const { personal, contact } = profile;
  const obcCommunity = obcCommunityName(personal.obcCommunity);
  const religion = (): ReactNode =>
    personal.religion === null
      ? notGiven
      : religionRead(
          lang,
          personal.religion,
          personal.religionOther,
          choice(lang, RELIGION_KEYS, personal.religion),
        );
  // The rows of the legacy fields (R1-61). The husband's name shows only with the status married.
  const legacyRows: { label: string; value: ReactNode }[] = [
    {
      label: t(lang, 'profile.field.maritalStatus'),
      value:
        personal.maritalStatus === null
          ? notGiven
          : choice(lang, MARITAL_STATUS_KEYS, personal.maritalStatus),
    },
    ...(personal.maritalStatus === 'married'
      ? [{ label: t(lang, 'profile.field.husbandName'), value: text(personal.husbandName) }]
      : []),
    { label: t(lang, 'profile.field.religion'), value: religion() },
  ];

  const aadhaarLabel = t(lang, 'profile.field.aadhaar');
  // The Aadhaar row: no number, the last 4 digits, or a stored number that does not decrypt
  // (owner answer Q11 B).
  const stored = profile.aadhaar;
  const removeAction =
    stored === null || !aadhaarActions ? null : (
      <Button variant="tertiary" size="sm" href="?edit=aadhaar&remove=1#personal">
        {t(lang, 'upload.remove')}
        <span className="rb-sr"> {aadhaarLabel}</span>
      </Button>
    );
  const aadhaar: ReactNode =
    stored !== null && 'unreadable' in stored ? (
      <>
        {t(lang, 'profile.aadhaar.unreadable')}{' '}
        {aadhaarActions ? (
          <Button variant="tertiary" size="sm" href="?edit=aadhaar#personal">
            {t(lang, 'profile.aadhaar.enterAgain')}
            <span className="rb-sr"> {aadhaarLabel}</span>
          </Button>
        ) : null}
        {removeAction}
      </>
    ) : (
      <>
        {stored === null ? notGiven : <Identifier>{aadhaarMask(stored.last4)}</Identifier>}{' '}
        {aadhaarActions ? (
          <Button variant="tertiary" size="sm" href="?edit=aadhaar#personal">
            {t(lang, 'review.change')}
            <span className="rb-sr"> {aadhaarLabel}</span>
          </Button>
        ) : null}
        {removeAction}
      </>
    );

  const communication = (): string => {
    if (profile.address === null) return notGiven;
    if (profile.address.communicationSameAsPermanent === true) {
      return t(lang, 'profile.sameAsPermanent');
    }
    return address(profile.address.communication);
  };

  const education =
    profile.education.length === 0
      ? [{ label: t(lang, 'profile.section.education'), value: notGiven }]
      : profile.education.map((item, index) => ({
          // 2 items of the level "other" can have the same label: the label gets the item number.
          label:
            item.level === 'other'
              ? `${choice(lang, LEVEL_KEYS, item.level)} ${digits(index + 1)}`
              : choice(lang, LEVEL_KEYS, item.level),
          value: (
            <>
              {item.board}, {digits(item.year)}
              {item.rollNumber === null ? null : (
                <>
                  {' '}
                  <span className="rb-dd-sub">
                    {t(lang, 'profile.field.rollNumber')} <Identifier>{item.rollNumber}</Identifier>
                  </span>
                </>
              )}{' '}
              <span className="rb-dd-sub">
                {t(lang, 'profile.field.marks')}{' '}
                {item.marks === null
                  ? notGiven
                  : t(lang, 'profile.read.marks', { marks: digits(item.marks) })}
              </span>{' '}
              <span className="rb-dd-sub">
                {t(lang, 'profile.field.grade')} {item.grade ?? notGiven}
              </span>
            </>
          ),
        }));

  const languages =
    profile.languages.length === 0
      ? [{ label: t(lang, 'shell.language'), value: notGiven }]
      : profile.languages.map((item) => ({
          label: choice(lang, LANGUAGE_KEYS, item.language),
          value: choice(lang, ABILITY_KEYS, item.ability),
        }));

  return {
    personal: [
      {
        label: t(lang, 'profile.field.name'),
        value: (
          <>
            {personal.name} <span className="rb-dd-sub">{t(lang, 'profile.hint.name')}</span>
          </>
        ),
      },
      {
        label: t(lang, 'profile.field.dateOfBirth'),
        value: formatDate(personal.dateOfBirth, lang),
      },
      { label: t(lang, 'profile.field.fatherName'), value: text(personal.fatherName) },
      { label: t(lang, 'profile.field.motherName'), value: text(personal.motherName) },
      {
        label: t(lang, 'profile.field.gender'),
        value: personal.gender === null ? notGiven : choice(lang, GENDER_KEYS, personal.gender),
      },
      // R1-93 (owner answer Q7 b): the locked state of permanent residence.
      {
        label: t(lang, 'profile.field.permanentState'),
        value:
          profile.permanentState === null
            ? notGiven
            : lang === 'bn'
              ? profile.permanentState.nameBn
              : profile.permanentState.nameEn,
      },
      {
        label: t(lang, 'frame.category'),
        value:
          personal.category === null ? notGiven : choice(lang, CATEGORY_KEYS, personal.category),
      },
      // R1-142: the OBC community, only for OBC. The name is English on each page.
      ...(personal.category === OBC_CATEGORY
        ? [
            {
              label: t(lang, 'profile.field.obcCommunity'),
              value: obcCommunity === null ? notGiven : <span lang="en">{obcCommunity}</span>,
            },
          ]
        : []),
      ...legacyRows,
      { label: aadhaarLabel, value: aadhaar },
    ],
    contact: [
      {
        label: t(lang, 'profile.field.mobile'),
        value: (
          <>
            {formatMobile(contact.mobile)}{' '}
            <span className="rb-dd-sub">{t(lang, 'profile.help.mobile')}</span>
          </>
        ),
      },
      {
        label: t(lang, 'profile.field.email'),
        value: (
          <>
            {contact.email} <span className="rb-dd-sub">{t(lang, 'profile.help.email')}</span>
          </>
        ),
      },
    ],
    address: [
      {
        label: t(lang, 'profile.field.permanentAddress'),
        value: address(profile.address?.permanent ?? null),
      },
      { label: t(lang, 'profile.field.communicationAddress'), value: communication() },
    ],
    education,
    languages,
  };
}
