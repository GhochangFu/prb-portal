// The paths of the drive list page (R1-13), of the page of 1 advertisement (R1-103) and of the
// application page (R1-14).
import { languageHref, PORTAL_ROUTES, type Lang } from '@prb/ui';

/** The step after the last section: the photo, the signature and the documents (R1-15). */
export const UPLOADS_STEP = 'uploads';

/** The last step: the preview, the checklist, the declaration and the final submit (R1-16). */
export const PREVIEW_STEP = 'preview';

/** The query value of the confirmation after the final submit (R1-16). */
export const SUBMITTED_STEP = 'submitted';

/** `/drives/<driveCode>` in the language: the public page of the advertisement (R1-103). */
export function advertHref(driveCode: string, lang: Lang): string {
  return languageHref(`${PORTAL_ROUTES.adverts}/${encodeURIComponent(driveCode)}`, lang);
}

/** `/drives/<driveCode>/official-pdf` in the language: the download of the official PDF (R1-131). */
export function officialPdfHref(driveCode: string, lang: Lang): string {
  return `${advertHref(driveCode, lang)}/official-pdf`;
}

/** `/drives/<driveCode>/how-to-apply` in the language: the guide with pictures (R1-144). */
export function guideHref(driveCode: string, lang: Lang): string {
  return `${advertHref(driveCode, lang)}/how-to-apply`;
}

/** The address of a picture of the guide. It is the same in each language. */
export function guidePictureHref(driveCode: string, file: string): string {
  return `${guideHref(driveCode, 'en')}/${encodeURIComponent(file)}`;
}

/** The query of the advertisement page after a PDF that could not be opened (R1-131). */
export const PDF_FAILED = { name: 'pdf', value: 'unavailable' } as const;

/** `/drives/<driveCode>/apply` in the language (planner decision P12: R1-14 makes the page). */
export function startHref(driveCode: string, lang: Lang): string {
  return languageHref(`${PORTAL_ROUTES.adverts}/${encodeURIComponent(driveCode)}/apply`, lang);
}

/** `/log-in?returnTo=%2Fdrives%2F<code>%2Fapply`, `/bn/log-in?returnTo=%2Fbn%2Fdrives%2F<code>%2Fapply`. */
export function applyLogInHref(driveCode: string, lang: Lang): string {
  const back = startHref(driveCode, lang);
  return `${languageHref(PORTAL_ROUTES.logIn, lang)}?returnTo=${encodeURIComponent(back)}`;
}

/** startHref(driveCode, lang) + `?section=<id>`. */
export function sectionHref(driveCode: string, sectionId: string, lang: Lang): string {
  return `${startHref(driveCode, lang)}?section=${encodeURIComponent(sectionId)}`;
}

/** The query value of the edit of a submitted application in its edit window (R1-22). */
export const EDIT_STEP = 'edit';
