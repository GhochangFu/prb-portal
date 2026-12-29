// The profile page p08 (ux §5.2) in layout A (R1-78, revamp §6.5): the page head with the count of
// complete sections (R1-97), the summary strip, the list of the 5 sections with a tick for each
// complete section and with the current section, and next to it the notices of the sections
// that miss a value of the final submit (R1-61 D5) and the card of each section. After a save, the
// saved text is 1 small status in the head of the card of the section (planner decision P6).
// React writes each value as text.
import type { AddressView, ProfileView, SectionName } from '@prb/profile';
import {
  Button,
  Icon,
  Identifier,
  PageHeader,
  formatDate,
  formatNumber,
  languageHref,
  loadSiteSettings,
  t,
  toBengaliDigits,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import { OBC_CATEGORY, obcCommunityName } from '@prb/profile/rules';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement, ReactNode } from 'react';
import { ACCOUNT_ROUTES } from '../../lib/account-paths';
import {
  SESSION_COOKIE,
  loadAccount,
  loadContactRequest,
  loadProfile,
} from '../../lib/candidate-api.server';
import { logFailure } from '../../lib/failure-log.server';
import { loadProfileApplications } from '../../lib/own-applications.server';
import { logInHref } from '../../lib/profile-paths';
import { ContactRequestPart, type ContactRequestShown } from '../account/ContactRequestPart';
import { at } from '../account/messages';
import { AadhaarForm } from './AadhaarForm';
import { AddressForm } from './AddressForm';
import { NO_APPLICATIONS, type ProfileApplications } from './applications';
import { EducationForm } from './EducationForm';
import { aadhaarMask, addressLine, formatMobile } from './format';
import { LanguagesForm } from './LanguagesForm';
import {
  ABILITY_KEYS,
  CATEGORY_KEYS,
  GENDER_KEYS,
  LANGUAGE_KEYS,
  LEVEL_KEYS,
  MARITAL_STATUS_KEYS,
  RELIGION_KEYS,
  savedKey as savedKeyOf,
} from './messages';
import { PendingNotices } from './PendingNotices';
import { PersonalForm } from './PersonalForm';
import { religionRead } from './religionRead';
import { ProfileSummary, SECTION_COUNT } from './ProfileSummary';
import { savedAnchorOf } from './savedAnchor';
import { SavedText } from './SavedText';
import { SectionNav } from './SectionNav';
import { SectionRead, type EditableSection } from './SectionRead';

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

/**
 * The text of a stored code from a closed list. A code that the list does not have shows as it
 * is (the API checks each code, so this does not occur).
 */
function choice(lang: Lang, keys: Readonly<Record<string, MessageKey>>, code: string): string {
  const key = keys[code];
  return key === undefined ? code : t(lang, key);
}

// The forms of the page (?edit=<form>, planner decision P15): the edit form of each section, and
// the Aadhaar form (in place of the personal details).
type EditForm = EditableSection | 'aadhaar';
const EDIT_FORMS: readonly EditForm[] = [
  'personal',
  'address',
  'education',
  'languages',
  'aadhaar',
];

export type PageQuery = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// The profile shows without this part, so the part does not get the full time of a page.
const CONTACT_REQUEST_TIMEOUT_MS = 4000;

/** The open contact change request. A failed read is a notice on the page and 1 log line. */
async function contactRequestOf(
  token: string | undefined,
): Promise<ContactRequestShown | 'unauthorized'> {
  try {
    const loaded = await loadContactRequest(token, CONTACT_REQUEST_TIMEOUT_MS);
    if (loaded.status !== 'ok') return 'unauthorized';
    return loaded.value.open ? loaded.value : undefined;
  } catch (error) {
    logFailure('profile_part_failed', error, { part: 'contact_request' });
    return 'failed';
  }
}

/**
 * The page /profile or /bn/profile: it reads the session cookie and loads the profile and the
 * account from C. No session: the log-in page. ?edit=<section> shows the edit form of the section
 * in place of its read view; ?saved=<value> shows the saved text in the card of the section.
 */
export async function profilePage(lang: Lang, query: PageQuery): Promise<ReactElement> {
  const params = await query;
  const editParam = one(params.edit);
  const edit = EDIT_FORMS.find((form) => form === editParam);
  const remove = edit === 'aadhaar' && one(params.remove) === '1';
  const savedKey = savedKeyOf(one(params.saved));
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [profile, account, request, applications] = await Promise.all([
    loadProfile(token),
    loadAccount(token),
    contactRequestOf(token),
    // R1-147: only a form and a saved text use the applications.
    edit === undefined && savedKey === undefined
      ? NO_APPLICATIONS
      : loadProfileApplications(token, lang),
  ]);
  if (profile.status !== 'ok' || account.status !== 'ok' || request === 'unauthorized') {
    redirect(logInHref(lang));
  }
  return (
    <ProfileScreen
      lang={lang}
      profile={profile.value}
      registrationNumber={account.value.registrationNumber}
      edit={edit}
      removeAadhaar={remove}
      savedKey={savedKey}
      contactRequest={request}
      applications={applications}
      helpline={request === undefined ? undefined : loadSiteSettings().helpline}
    />
  );
}

export interface ProfileScreenProps {
  lang: Lang;
  profile: ProfileView;
  registrationNumber: string;
  /** The form that shows in place of the read view of its section. */
  edit?: EditForm | undefined;
  /** With edit 'aadhaar': the confirmation of the removal of the number. */
  removeAadhaar?: boolean | undefined;
  /** The key of the saved text after a save. */
  savedKey?: MessageKey | undefined;
  /** The open contact change request (R1-105): its banner, or the notice, shows above the profile. */
  contactRequest?: ContactRequestShown;
  helpline?: string | undefined;
  /** The candidate's own applications for the forms and the saved text (R1-142, R1-147). null: the
   *  list did not load. */
  applications?: ProfileApplications | null;
}

export function ProfileScreen({
  lang,
  profile,
  registrationNumber,
  edit,
  removeAadhaar = false,
  savedKey,
  contactRequest,
  helpline = '',
  applications = NO_APPLICATIONS,
}: ProfileScreenProps): ReactElement {
  // A pending section has no tick and does not count (R1-61 P19).
  const pending = new Set<SectionName>(profile.pendingSections);
  const complete = new Set(profile.completeSections.filter((section) => !pending.has(section)));
  const allComplete = complete.size === SECTION_COUNT;
  const notGiven = t(lang, 'profile.notGiven');
  const text = (value: string | null): string => value ?? notGiven;
  const address = (value: AddressView | null): string =>
    value === null ? notGiven : addressLine(value, lang);
  const digits = (value: number): string =>
    lang === 'bn' ? toBengaliDigits(String(value)) : String(value);
  const { personal, contact } = profile;
  const obcCommunity = obcCommunityName(personal.obcCommunity);
  const noObcCommunity = personal.category === OBC_CATEGORY && obcCommunity === null;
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
    stored === null ? null : (
      <Button variant="tertiary" size="sm" href="?edit=aadhaar&remove=1#personal">
        {t(lang, 'upload.remove')}
        <span className="rb-sr"> {aadhaarLabel}</span>
      </Button>
    );
  const aadhaar: ReactNode =
    stored !== null && 'unreadable' in stored ? (
      <>
        {t(lang, 'profile.aadhaar.unreadable')}{' '}
        <Button variant="tertiary" size="sm" href="?edit=aadhaar#personal">
          {t(lang, 'profile.aadhaar.enterAgain')}
          <span className="rb-sr"> {aadhaarLabel}</span>
        </Button>
        {removeAction}
      </>
    ) : (
      <>
        {stored === null ? notGiven : <Identifier>{aadhaarMask(stored.last4)}</Identifier>}{' '}
        <Button variant="tertiary" size="sm" href="?edit=aadhaar#personal">
          {t(lang, 'review.change')}
          <span className="rb-sr"> {aadhaarLabel}</span>
        </Button>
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

  // The saved text shows in the head of the card of its section, or above the form of the section
  // when the section shows its form (planner decision P6).
  const savedAt = savedAnchorOf(savedKey);
  const statusOf = (section: EditableSection): ReactNode =>
    savedAt === section && savedKey !== undefined ? (
      <SavedText lang={lang} text={t(lang, savedKey)} applications={applications} />
    ) : undefined;
  const formStatus = (section: EditableSection): ReactNode => {
    const status = statusOf(section);
    return status === undefined ? null : (
      <p className="rb-profile-saved" role="status">
        {status}
      </p>
    );
  };

  const languages =
    profile.languages.length === 0
      ? [{ label: t(lang, 'shell.language'), value: notGiven }]
      : profile.languages.map((item) => ({
          label: choice(lang, LANGUAGE_KEYS, item.language),
          value: choice(lang, ABILITY_KEYS, item.ability),
        }));

  return (
    <>
      <div className="rb-inner-head">
        <PageHeader title={t(lang, 'profile.title')} lead={t(lang, 'profile.intro')} />
        <span className={`rb-badge rb-badge-${allComplete ? 'success' : 'neutral'}`}>
          {allComplete ? <Icon name="check" /> : null}
          {t(lang, 'profile.sectionsComplete', { n: formatNumber(complete.size, lang) })}
        </span>
      </div>
      <ContactRequestPart
        lang={lang}
        request={contactRequest}
        returnTo={languageHref('/profile', lang)}
        helpline={helpline}
      />
      <ProfileSummary
        lang={lang}
        name={personal.name}
        registrationNumber={registrationNumber}
        completeCount={complete.size}
        canApply={profile.completeSections.length === SECTION_COUNT}
      />
      <div className="rb-profile-layout">
        <SectionNav
          label={t(lang, 'profile.sectionsNav')}
          completeText={t(lang, 'profile.complete')}
          current={edit === 'aadhaar' ? 'personal' : (edit ?? savedAt ?? 'personal')}
          sections={SECTIONS.map((section) => ({
            id: section,
            title: t(lang, SECTION_KEYS[section]),
            complete: complete.has(section),
          }))}
        />
        <div className="rb-profile-main">
          <PendingNotices
            lang={lang}
            pendingSections={profile.pendingSections}
            personalKeys={[
              ...(personal.maritalStatus === null ? (['profile.pending.personal'] as const) : []),
              ...(noObcCommunity ? (['profile.pending.obcCommunity'] as const) : []),
            ]}
          />
          {edit === 'personal' ? (
            <div id="personal">
              {formStatus('personal')}
              <PersonalForm
                lang={lang}
                version={profile.version}
                personal={personal}
                permanentState={profile.permanentState}
                applications={applications}
              />
            </div>
          ) : edit === 'aadhaar' ? (
            <div id="personal">
              {formStatus('personal')}
              <AadhaarForm lang={lang} version={profile.version} remove={removeAadhaar} />
            </div>
          ) : (
            <SectionRead
              lang={lang}
              id="personal"
              edit="personal"
              title={t(lang, SECTION_KEYS.personal)}
              status={statusOf('personal')}
              rows={[
                {
                  label: t(lang, 'profile.field.name'),
                  value: (
                    <>
                      {personal.name}{' '}
                      <span className="rb-dd-sub">{t(lang, 'profile.hint.name')}</span>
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
                  value:
                    personal.gender === null
                      ? notGiven
                      : choice(lang, GENDER_KEYS, personal.gender),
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
                    personal.category === null
                      ? notGiven
                      : choice(lang, CATEGORY_KEYS, personal.category),
                },
                // R1-142: the OBC community, only for OBC. The name is English on each page.
                ...(personal.category === OBC_CATEGORY
                  ? [
                      {
                        label: t(lang, 'profile.field.obcCommunity'),
                        value:
                          obcCommunity === null ? notGiven : <span lang="en">{obcCommunity}</span>,
                      },
                    ]
                  : []),
                ...legacyRows,
                { label: aadhaarLabel, value: aadhaar },
              ]}
            />
          )}
          <SectionRead
            lang={lang}
            id="contact"
            title={t(lang, SECTION_KEYS.contact)}
            rows={[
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
                    {contact.email}{' '}
                    <span className="rb-dd-sub">{t(lang, 'profile.help.email')}</span>
                  </>
                ),
              },
            ]}
            foot={
              <>
                <Button variant="secondary" href={languageHref(ACCOUNT_ROUTES.changeMobile, lang)}>
                  {at(lang, 'account.contact.changeMobile')}
                </Button>
                <Button variant="secondary" href={languageHref(ACCOUNT_ROUTES.changeEmail, lang)}>
                  {at(lang, 'account.contact.changeEmail')}
                </Button>
              </>
            }
          />
          {edit === 'address' ? (
            <div id="address">
              {formStatus('address')}
              <AddressForm
                lang={lang}
                version={profile.version}
                address={profile.address}
                category={personal.category}
                permanentState={profile.permanentState}
                applications={applications}
              />
            </div>
          ) : (
            <SectionRead
              lang={lang}
              id="address"
              edit="address"
              title={t(lang, SECTION_KEYS.address)}
              status={statusOf('address')}
              rows={[
                {
                  label: t(lang, 'profile.field.permanentAddress'),
                  value: address(profile.address?.permanent ?? null),
                },
                { label: t(lang, 'profile.field.communicationAddress'), value: communication() },
              ]}
            />
          )}
          {edit === 'education' ? (
            <div id="education">
              {formStatus('education')}
              <EducationForm
                lang={lang}
                version={profile.version}
                items={profile.education}
                applications={applications}
              />
            </div>
          ) : (
            <SectionRead
              lang={lang}
              id="education"
              edit="education"
              title={t(lang, SECTION_KEYS.education)}
              status={statusOf('education')}
              rows={education}
            />
          )}
          {edit === 'languages' ? (
            <div id="languages">
              {formStatus('languages')}
              <LanguagesForm
                lang={lang}
                version={profile.version}
                items={profile.languages}
                applications={applications}
              />
            </div>
          ) : (
            <SectionRead
              lang={lang}
              id="languages"
              edit="languages"
              title={t(lang, SECTION_KEYS.languages)}
              status={statusOf('languages')}
              rows={languages}
            />
          )}
        </div>
      </div>
    </>
  );
}
