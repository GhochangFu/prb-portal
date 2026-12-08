// The profile page p08 (ux §5.2): the summary, the list of the 5 sections with a tick for each
// complete section, and the read view of each section. React writes each value as text.
import type { AddressView, ProfileView, SectionName } from '@prb/profile';
import {
  Button,
  Icon,
  Identifier,
  PageHeader,
  formatDate,
  languageHref,
  PORTAL_ROUTES,
  t,
  toBengaliDigits,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { loadAccount, loadProfile } from '../../lib/candidate-api.server';
import { aadhaarMask, addressLine, formatMobile } from './format';
import { ProfileSummary } from './ProfileSummary';
import { SectionRead } from './SectionRead';

const SESSION_COOKIE = '__Host-prb_session';

const SECTIONS: readonly SectionName[] = [
  'personal',
  'contact',
  'address',
  'education',
  'languages',
];

// The title of each section. "Language" and the key of the language switch have the same text.
const SECTION_KEYS: Readonly<Record<SectionName, MessageKey>> = {
  personal: 'profile.section.personal',
  contact: 'profile.section.contact',
  address: 'profile.section.address',
  education: 'profile.section.education',
  languages: 'shell.language',
};

const GENDER_KEYS: Readonly<Record<string, MessageKey>> = {
  male: 'profile.gender.male',
  female: 'profile.gender.female',
  transgender: 'profile.gender.transgender',
};

const CATEGORY_KEYS: Readonly<Record<string, MessageKey>> = {
  UR: 'profile.category.UR',
  SC: 'profile.category.SC',
  ST: 'profile.category.ST',
  'OBC-A': 'profile.category.OBC-A',
  'OBC-B': 'profile.category.OBC-B',
};

const LEVEL_KEYS: Readonly<Record<string, MessageKey>> = {
  madhyamik: 'profile.education.level.madhyamik',
  higher_secondary: 'profile.education.level.higher_secondary',
  graduation: 'profile.education.level.graduation',
  post_graduation: 'profile.education.level.post_graduation',
  other: 'profile.education.level.other',
};

const LANGUAGE_KEYS: Readonly<Record<string, MessageKey>> = {
  bengali: 'profile.language.bengali',
  nepali: 'profile.language.nepali',
};

const ABILITY_KEYS: Readonly<Record<string, MessageKey>> = {
  read_write_speak: 'profile.ability.read_write_speak',
  none: 'profile.ability.none',
};

/**
 * The text of a stored code from a closed list. A code that the list does not have shows as it
 * is (the API checks each code, so this does not occur).
 */
function choice(lang: Lang, keys: Readonly<Record<string, MessageKey>>, code: string): string {
  const key = keys[code];
  return key === undefined ? code : t(lang, key);
}

/** The log-in page with the return path of the profile page in the same language. */
export function logInHref(lang: Lang): string {
  const back = languageHref(PORTAL_ROUTES.profile, lang);
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(back)}`;
}

/**
 * The page /profile or /bn/profile: it reads the session cookie and loads the profile and the
 * account from C. No session: the log-in page.
 */
export async function profilePage(lang: Lang): Promise<ReactElement> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [profile, account] = await Promise.all([loadProfile(token), loadAccount(token)]);
  if (profile.status !== 'ok' || account.status !== 'ok') redirect(logInHref(lang));
  return (
    <ProfileScreen
      lang={lang}
      profile={profile.value}
      registrationNumber={account.value.registrationNumber}
    />
  );
}

export interface ProfileScreenProps {
  lang: Lang;
  profile: ProfileView;
  registrationNumber: string;
}

export function ProfileScreen({
  lang,
  profile,
  registrationNumber,
}: ProfileScreenProps): ReactElement {
  const complete = new Set(profile.completeSections);
  const notGiven = t(lang, 'profile.notGiven');
  const text = (value: string | null): string => value ?? notGiven;
  const address = (value: AddressView | null): string =>
    value === null ? notGiven : addressLine(value, lang);
  const digits = (value: number): string =>
    lang === 'bn' ? toBengaliDigits(String(value)) : String(value);
  const { personal, contact } = profile;

  const aadhaarLabel = t(lang, 'profile.field.aadhaar');
  const aadhaar: ReactNode = (
    <>
      {profile.aadhaar === null ? (
        notGiven
      ) : (
        <Identifier>{aadhaarMask(profile.aadhaar.last4)}</Identifier>
      )}{' '}
      <Button variant="tertiary" size="sm" href="?edit=aadhaar">
        {t(lang, 'review.change')}
        <span className="rb-sr"> {aadhaarLabel}</span>
      </Button>
      {profile.aadhaar === null ? null : (
        <Button variant="tertiary" size="sm" href="?edit=aadhaar&remove=1">
          {t(lang, 'upload.remove')}
          <span className="rb-sr"> {aadhaarLabel}</span>
        </Button>
      )}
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
                <span className="rb-dd-sub">
                  {t(lang, 'profile.field.rollNumber')} <Identifier>{item.rollNumber}</Identifier>
                </span>
              )}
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

  return (
    <>
      <PageHeader title={t(lang, 'profile.title')} lead={t(lang, 'profile.intro')} />
      <ProfileSummary
        lang={lang}
        name={personal.name}
        registrationNumber={registrationNumber}
        completeCount={profile.completeSections.length}
      />
      <div className="rb-app rb-app-2">
        <nav className="rb-secnav" aria-label={t(lang, 'profile.sectionsNav')}>
          <ul>
            {SECTIONS.map((section) => (
              <li key={section}>
                <a href={`#${section}`}>
                  {complete.has(section) ? <Icon name="check" /> : null}
                  {t(lang, SECTION_KEYS[section])}
                  {complete.has(section) ? (
                    <span className="rb-sr"> ({t(lang, 'profile.complete')})</span>
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="rb-app-main">
          <SectionRead
            lang={lang}
            id="personal"
            edit="personal"
            title={t(lang, SECTION_KEYS.personal)}
            rows={[
              { label: t(lang, 'profile.field.name'), value: personal.name },
              {
                label: t(lang, 'profile.field.dateOfBirth'),
                value: formatDate(personal.dateOfBirth, lang),
              },
              { label: t(lang, 'profile.field.fatherName'), value: text(personal.fatherName) },
              { label: t(lang, 'profile.field.motherName'), value: text(personal.motherName) },
              {
                label: t(lang, 'profile.field.gender'),
                value:
                  personal.gender === null ? notGiven : choice(lang, GENDER_KEYS, personal.gender),
              },
              {
                label: t(lang, 'frame.category'),
                value:
                  personal.category === null
                    ? notGiven
                    : choice(lang, CATEGORY_KEYS, personal.category),
              },
              { label: aadhaarLabel, value: aadhaar },
            ]}
          />
          <SectionRead
            lang={lang}
            id="contact"
            title={t(lang, SECTION_KEYS.contact)}
            rows={[
              { label: t(lang, 'profile.field.mobile'), value: formatMobile(contact.mobile) },
              { label: t(lang, 'profile.field.email'), value: contact.email },
            ]}
          />
          <SectionRead
            lang={lang}
            id="address"
            edit="address"
            title={t(lang, SECTION_KEYS.address)}
            rows={[
              {
                label: t(lang, 'profile.field.permanentAddress'),
                value: address(profile.address?.permanent ?? null),
              },
              { label: t(lang, 'profile.field.communicationAddress'), value: communication() },
            ]}
          />
          <SectionRead
            lang={lang}
            id="education"
            edit="education"
            title={t(lang, SECTION_KEYS.education)}
            rows={education}
          />
          <SectionRead
            lang={lang}
            id="languages"
            edit="languages"
            title={t(lang, SECTION_KEYS.languages)}
            rows={languages}
          />
        </div>
      </div>
    </>
  );
}
