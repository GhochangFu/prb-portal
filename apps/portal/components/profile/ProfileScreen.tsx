// The profile page p08 (ux §5.2) in layout A (R1-78, revamp §6.5): the page head with the count of
// complete sections (R1-97), the summary strip, the list of the 5 sections with a tick for each
// complete section and with the current section, and next to it the notices of the sections
// that miss a value of the final submit (R1-61 D5) and the card of each section. After a save, the
// saved text is 1 small status in the head of the card of the section (planner decision P6).
// React writes each value as text.
import type { ProfileView, SectionName } from '@prb/profile';
import {
  Button,
  Icon,
  PageHeader,
  formatNumber,
  languageHref,
  loadSiteSettings,
  t,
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
import { PREVIEW_PATH, logInHref } from '../../lib/profile-paths';
import { sectionsToComplete } from '../../lib/profile-sections';
import { ContactRequestPart, type ContactRequestShown } from '../account/ContactRequestPart';
import { at } from '../account/messages';
import { AadhaarForm } from './AadhaarForm';
import { AddressForm } from './AddressForm';
import { NO_APPLICATIONS, type ProfileApplications } from './applications';
import { EducationForm } from './EducationForm';
import { LanguagesForm } from './LanguagesForm';
import { savedKey as savedKeyOf } from './messages';
import { PendingNotices } from './PendingNotices';
import { PersonalForm } from './PersonalForm';
import { SECTIONS, SECTION_KEYS, profileRows } from './profileRows';
import { ProfileSummary, SECTION_COUNT } from './ProfileSummary';
import { savedAnchorOf } from './savedAnchor';
import { SavedText } from './SavedText';
import { SectionNav } from './SectionNav';
import { SectionRead, type EditableSection } from './SectionRead';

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
  const { personal } = profile;
  const rows = profileRows(lang, profile, { aadhaarActions: true });
  const noObcCommunity =
    personal.category === OBC_CATEGORY && obcCommunityName(personal.obcCommunity) === null;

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

  // R1-152: a save that makes the profile complete opens the preview.
  const profileComplete = sectionsToComplete(profile).length === 0;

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
      <p className="rb-profile-previewlink">
        <a href={languageHref(PREVIEW_PATH, lang)}>{t(lang, 'profile.preview.open')}</a>
      </p>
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
                profileComplete={profileComplete}
                version={profile.version}
                personal={personal}
                permanentState={profile.permanentState}
                applications={applications}
              />
            </div>
          ) : edit === 'aadhaar' ? (
            <div id="personal">
              {formStatus('personal')}
              <AadhaarForm
                lang={lang}
                version={profile.version}
                remove={removeAadhaar}
                profileComplete={profileComplete}
              />
            </div>
          ) : (
            <SectionRead
              lang={lang}
              id="personal"
              edit="personal"
              title={t(lang, SECTION_KEYS.personal)}
              status={statusOf('personal')}
              rows={rows.personal}
            />
          )}
          <SectionRead
            lang={lang}
            id="contact"
            title={t(lang, SECTION_KEYS.contact)}
            rows={rows.contact}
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
                profileComplete={profileComplete}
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
              rows={rows.address}
            />
          )}
          {edit === 'education' ? (
            <div id="education">
              {formStatus('education')}
              <EducationForm
                lang={lang}
                profileComplete={profileComplete}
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
              rows={rows.education}
            />
          )}
          {edit === 'languages' ? (
            <div id="languages">
              {formStatus('languages')}
              <LanguagesForm
                lang={lang}
                profileComplete={profileComplete}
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
              rows={rows.languages}
            />
          )}
        </div>
      </div>
    </>
  );
}
