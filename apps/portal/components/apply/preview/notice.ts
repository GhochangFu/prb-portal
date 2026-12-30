// The texts of a final submit that the server refused (R1-16): a notice with links for a code that
// is not about a field of the preview, and the field errors of the checklist, the declaration and
// the place. The API gives the codes and the lists; the portal makes the texts in the language of
// the page. No text holds a code or a status number.
import { PLACE_MAX, detailsSectionOf, type DraftView } from '@prb/application/form';
import {
  PORTAL_ROUTES,
  formatDateTime,
  formatNumber,
  languageHref,
  t,
  type Lang,
  type MessageKey,
} from '@prb/ui';
import type { SubmitResult } from '../../../lib/candidate-api.client';
import { UPLOADS_STEP, sectionHref } from '../../../lib/drive-paths';
import { sectionNames } from '../../drives/DriveCard';
import { ruleRowText } from '../messages';
import { formStepsOf } from '../steps';
import { missingDetailsOf } from '../upload/details';

export interface SubmitNotice {
  text: string;
  links: { href: string; text: string }[];
}

/**
 * The notice of a submit that the server refused. undefined: the result has no notice (submitted,
 * unauthorized, or a code that shows as a field error: checklist_not_ticked,
 * declaration_not_ticked, place_*).
 */
export function submitNoticeOf(
  lang: Lang,
  view: DraftView,
  result: SubmitResult,
): SubmitNotice | undefined {
  switch (result.status) {
    case 'profile_incomplete':
      return {
        text: t(lang, 'submit.error.profile', {
          sections: sectionNames(result.missingSections, lang),
        }),
        links: [
          {
            href: languageHref(PORTAL_ROUTES.profile, lang),
            text: t(lang, 'apply.editProfile'),
          },
        ],
      };
    case 'section_incomplete': {
      const steps = formStepsOf(view)
        .filter((section) => result.sections.includes(section.id))
        .map((section) => ({ id: section.id, title: section.title[lang] }));
      // R1-153: the details of the documents are on the upload step. Each missing one is named.
      const details = detailsSectionOf(view);
      const missing =
        details !== null && result.sections.includes(details) ? missingDetailsOf(view, lang) : null;
      if (missing !== null) steps.push({ id: UPLOADS_STEP, title: t(lang, 'upload.stepTitle') });
      const text = t(lang, 'submit.error.sections', {
        steps: steps.map((step) => step.title).join(', '),
      });
      return {
        text:
          missing === null || missing.length === 0
            ? text
            : `${text} ${t(lang, 'submit.error.details', { details: missing.join('; ') })}`,
        links: steps.map((step) => ({
          href: sectionHref(view.driveCode, step.id, lang),
          text: step.title,
        })),
      };
    }
    case 'upload_incomplete': {
      const stepTitle = t(lang, 'upload.stepTitle');
      const names = result.slots.map(
        (slot) => view.files.find((file) => file.slot === slot)?.label[lang] ?? stepTitle,
      );
      return {
        text: t(lang, 'submit.error.uploads', { files: [...new Set(names)].join(', ') }),
        links: [{ href: sectionHref(view.driveCode, UPLOADS_STEP, lang), text: stepTitle }],
      };
    }
    case 'upload_declarations_missing': {
      // The declarations of the upload step (R1-60) by the title of their card; another ID shows
      // the title of the upload step.
      const titles = result.declarations.map((id) =>
        t(
          lang,
          id === 'photo'
            ? 'upload.photo.title'
            : id === 'signature'
              ? 'upload.signature.title'
              : 'upload.stepTitle',
        ),
      );
      return {
        text: t(lang, 'submit.error.uploadDeclarations', {
          items: [...new Set(titles)].join(', '),
        }),
        links: [
          {
            href: sectionHref(view.driveCode, UPLOADS_STEP, lang),
            text: t(lang, 'upload.stepTitle'),
          },
        ],
      };
    }
    case 'refused':
      switch (result.code) {
        case 'drive_not_open':
          return plain(t(lang, 'apply.closed', { date: formatDateTime(view.closesAt, lang) }));
        case 'draft_changed':
          return plain(t(lang, 'apply.changed'));
        case 'profile_changed':
          return plain(t(lang, 'submit.error.profileChanged'));
        case 'draft_pdf_not_confirmed':
          return plain(t(lang, 'preview.draft.changed'));
        case 'not_eligible':
          // The view has the version that the server checked: its rules that fail.
          return plain(
            withRules(
              lang,
              t(lang, 'submit.error.notEligible'),
              view.eligibility.rules
                .filter((rule) => rule.outcome === 'does_not_meet')
                .map((rule) => ruleRowText(lang, rule)),
            ),
          );
        default:
          return undefined;
      }
    case 'unavailable':
      return plain(t(lang, 'apply.unavailable'));
    case 'failed':
      return plain(t(lang, 'submit.error.failed'));
    default:
      return undefined;
  }
}

/** The text and the text of each rule that fails (R1-153). */
export function withRules(lang: Lang, text: string, rules: readonly string[]): string {
  if (rules.length === 0) return text;
  const list = rules.join('; ');
  return `${text} ${t(lang, 'submit.error.rules', { rules: list })}`;
}

function plain(text: string): SubmitNotice {
  return { text, links: [] };
}

/** The id of the box of a checklist item. */
export function checkboxIdOf(itemId: string): string {
  return `preview-check-${itemId}`;
}

/** The id of the declaration box and of the place field. */
export const DECLARATION_ID = 'preview-declaration';
export const PLACE_ID = 'preview-place';
/** The id of the box of the draft PDF (R1-153). */
export const DRAFT_ID = 'preview-draft';

const PLACE_KEYS: Readonly<
  Record<'place_required' | 'place_too_long' | 'place_invalid', MessageKey>
> = {
  place_required: 'preview.error.place',
  place_too_long: 'preview.error.placeLong',
  place_invalid: 'preview.error.placeInvalid',
};

/** The error of the place for a code of parsePlace or of the server. */
export function placeErrorOf(
  lang: Lang,
  code: 'place_required' | 'place_too_long' | 'place_invalid',
): { field: string; message: string } {
  return {
    field: PLACE_ID,
    message: t(lang, PLACE_KEYS[code], { max: formatNumber(PLACE_MAX, lang) }),
  };
}

/** The error of the checklist: the field is the box of the first item that is not ticked. */
export function checklistErrorOf(
  lang: Lang,
  firstItem: string,
): { field: string; message: string } {
  return { field: checkboxIdOf(firstItem), message: t(lang, 'preview.error.checklist') };
}

/** The error of the declaration box. */
export function declarationErrorOf(lang: Lang): { field: string; message: string } {
  return { field: DECLARATION_ID, message: t(lang, 'preview.error.declaration') };
}

/** The error of a draft PDF that is not opened and ticked (R1-153). */
export function draftErrorOf(lang: Lang): { field: string; message: string } {
  return { field: DRAFT_ID, message: t(lang, 'preview.error.draft') };
}

/** The field errors of a result: checklist_not_ticked, declaration_not_ticked, place_*. Else []. */
export function submitErrorsOf(
  lang: Lang,
  view: DraftView,
  result: SubmitResult,
): { field: string; message: string }[] {
  if (result.status === 'checklist_not_ticked') {
    const first = result.items[0] ?? view.checklist[0]?.id ?? '';
    return [checklistErrorOf(lang, first)];
  }
  if (result.status !== 'refused') return [];
  switch (result.code) {
    case 'declaration_not_ticked':
      return [declarationErrorOf(lang)];
    case 'place_required':
    case 'place_too_long':
    case 'place_invalid':
      return [placeErrorOf(lang, result.code)];
    default:
      return [];
  }
}
