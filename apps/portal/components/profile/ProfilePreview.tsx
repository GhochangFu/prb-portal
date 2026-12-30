// The preview of the full profile (R1-152): each section read only, with 1 link "Change" for each
// section, and 1 button "My details are correct". A save that completes the profile opens it, and
// the profile page always has a link to it. The confirmation is not stored and stops nobody.
import type { ProfileView } from '@prb/profile';
import {
  Notice,
  PageHeader,
  PORTAL_ROUTES,
  languageHref,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import { SESSION_COOKIE, loadProfile } from '../../lib/candidate-api.server';
import { loadProfileApplications } from '../../lib/own-applications.server';
import { PREVIEW_PATH, logInHref, sectionEditHref } from '../../lib/profile-paths';
import { sectionsToComplete } from '../../lib/profile-sections';
import { NO_APPLICATIONS, type ProfileApplications } from './applications';
import { ConfirmDetails } from './ConfirmDetails';
import { savedKey as savedKeyOf } from './messages';
import type { PageQuery } from './ProfileScreen';
import { SECTIONS, SECTION_KEYS, profileRows } from './profileRows';
import { SavedText } from './SavedText';
import { SectionRead } from './SectionRead';

/** The page /profile/preview or /bn/profile/preview. No session: the log-in page. */
export async function profilePreviewPage(lang: Lang, query: PageQuery): Promise<ReactElement> {
  const { saved } = await query;
  const savedKey = savedKeyOf(typeof saved === 'string' ? saved : undefined);
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const [profile, applications] = await Promise.all([
    loadProfile(token),
    savedKey === undefined ? NO_APPLICATIONS : loadProfileApplications(token, lang),
  ]);
  if (profile.status !== 'ok') redirect(logInHref(lang, PREVIEW_PATH));
  return (
    <ProfilePreview
      lang={lang}
      profile={profile.value}
      savedKey={savedKey}
      applications={applications}
    />
  );
}

export interface ProfilePreviewProps {
  lang: Lang;
  profile: ProfileView;
  /** The key of the saved text after the save that opened the page. */
  savedKey?: MessageKey | undefined;
  /** The candidate's own applications for the saved text. null: the list did not load. */
  applications?: ProfileApplications | null;
}

export function ProfilePreview({
  lang,
  profile,
  savedKey,
  applications = NO_APPLICATIONS,
}: ProfilePreviewProps): ReactElement {
  const rows = profileRows(lang, profile, { aadhaarActions: false });
  const missing = sectionsToComplete(profile);
  return (
    <>
      <PageHeader title={t(lang, 'profile.preview.title')} lead={t(lang, 'profile.preview.lead')} />
      <p className="rb-profile-previewlink">
        <a href={languageHref(PORTAL_ROUTES.profile, lang)}>{t(lang, 'profile.preview.back')}</a>
      </p>
      <div className="rb-profile-main">
        {savedKey === undefined ? null : (
          <p className="rb-profile-saved" role="status">
            <SavedText lang={lang} text={t(lang, savedKey)} applications={applications} />
          </p>
        )}
        {missing.length === 0 ? null : (
          <Notice tone="warning">
            <p>{t(lang, 'profile.preview.missing')}</p>
            <ul>
              {missing.map((section) => (
                <li key={section}>
                  <a className="rb-profile-notice-link" href={sectionEditHref(lang, section)}>
                    {t(lang, SECTION_KEYS[section])}
                  </a>
                </li>
              ))}
            </ul>
          </Notice>
        )}
        {SECTIONS.map((section) => (
          <SectionRead
            key={section}
            lang={lang}
            id={section}
            title={t(lang, SECTION_KEYS[section])}
            rows={rows[section]}
            changeHref={sectionEditHref(lang, section)}
          />
        ))}
        {missing.length === 0 ? <ConfirmDetails lang={lang} /> : null}
      </div>
    </>
  );
}
