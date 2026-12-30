'use client';
// The save of 1 edit form of the profile (planner decision P15). The form gives a check function:
// it reads the fields and calls the check function of @prb/profile/rules. Errors: the error
// summary and the text under each field, and no request. No error: PUT of the section. Saved: the
// read view with ?saved=<section> (or the savedAs value of the form).
import { languageHref, PORTAL_ROUTES, t, type Lang } from '@prb/ui';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { saveSection, type ProfileSection } from '../../lib/candidate-api.client';
import { PREVIEW_PATH, logInHref } from '../../lib/profile-paths';
import { errorKey } from './messages';

export type CheckResult =
  { ok: true; body: unknown } | { ok: false; fields: readonly { path: string; code: string }[] };

export interface ShownError {
  field: string; // the id of the field
  message: string;
}

/** The notice of a save that the server refused. The last 2: the name or the date of birth (R1-152). */
export type SaveNotice = 'conflict' | 'failed' | 'identity_locked' | 'drive_unavailable';

export interface SectionSave {
  errors: readonly ShownError[];
  notice: SaveNotice | undefined;
  busy: boolean;
  /** The error text of the field with the id, or undefined. */
  errorOf: (field: string) => string | undefined;
  /** The submit handler of the form. */
  submit: (form: HTMLFormElement) => void;
  /** The id of the section in the read view: Cancel and Save open the page there. */
  anchor: string;
  /** Removes the errors that show (for example when the rows of a list change). */
  clearErrors: () => void;
}

/** The id of the field of a path: permanent.pinCode gives permanent-pinCode. */
export function fieldIdOf(path: string): string {
  return path.split('.').join('-');
}

// The position of the field in the page: the errors show in the order of the fields.
function byPosition(a: ShownError, b: ShownError): number {
  const first = document.getElementById(a.field);
  const second = document.getElementById(b.field);
  if (first === null || second === null) return first === null ? (second === null ? 0 : 1) : -1;
  if (first === second) return 0;
  return first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
}

export function useSectionSave(options: {
  lang: Lang;
  section: ProfileSection;
  /** Reads the form and checks the values with the rules. */
  check: (data: FormData) => CheckResult;
  /** The id of the field of an error path. Default: fieldIdOf. */
  fieldOf?: (path: string) => string;
  /** Runs after a save, before the read view opens (for example to clear the fields). */
  onSaved?: (form: HTMLFormElement) => void;
  /** The ?saved= value of the read view after a save, or a function of the category of the server
   *  answer (R1-93, owner answer Q9 b). Default: the section. */
  savedAs?: string | ((category: string | null | undefined) => string);
  /** R1-152: false: a save that completes the profile opens the preview. Default: true. */
  profileComplete?: boolean | undefined;
  /** The text of an error that is not in the texts of the profile, or undefined. */
  messageOf?: (path: string, code: string) => string | undefined;
  /** R1-152: the server refused a new name or date of birth (409 identity_locked). */
  onIdentityLocked?: () => void;
}): SectionSave {
  const { lang, section, check, fieldOf = fieldIdOf, onSaved, savedAs = section } = options;
  const { profileComplete = true, messageOf } = options;
  // The Aadhaar row is in the personal section of the read view.
  const anchor = section === 'aadhaar' ? 'personal' : section;
  const router = useRouter();
  const [errors, setErrors] = useState<readonly ShownError[]>([]);
  const [notice, setNotice] = useState<SaveNotice | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  const show = (fields: readonly { path: string; code: string }[]): void => {
    const shown = fields.map((error) => ({
      field: fieldOf(error.path),
      message:
        messageOf?.(error.path, error.code) ?? t(lang, errorKey(section, error.path, error.code)),
    }));
    setErrors([...shown].sort(byPosition));
  };

  const run = async (form: HTMLFormElement): Promise<void> => {
    // The old errors go first, in their own render: the error summary then mounts again and
    // takes the focus, also when the new errors have the same number.
    flushSync(() => {
      setNotice(undefined);
      setErrors([]);
    });
    const checked = check(new FormData(form));
    if (!checked.ok) {
      show(checked.fields);
      return;
    }
    setBusy(true);
    const result = await saveSection(section, checked.body);
    switch (result.status) {
      case 'saved': {
        onSaved?.(form);
        const saved = typeof savedAs === 'string' ? savedAs : savedAs(result.category);
        router.push(
          !profileComplete && result.profileComplete === true
            ? `${languageHref(PREVIEW_PATH, lang)}?saved=${saved}`
            : `${languageHref(PORTAL_ROUTES.profile, lang)}?saved=${saved}#${anchor}`,
        );
        router.refresh();
        return;
      }
      case 'invalid':
        show(result.fields);
        break;
      case 'aadhaar_invalid':
        // The same text as the browser check of the Aadhaar form.
        show([{ path: 'aadhaar', code: 'invalid' }]);
        break;
      case 'identity_locked':
        options.onIdentityLocked?.();
        setNotice('identity_locked');
        break;
      case 'conflict':
      case 'drive_unavailable':
      case 'failed':
        setNotice(result.status);
        break;
      case 'unauthorized':
        window.location.assign(logInHref(lang));
        return;
    }
    setBusy(false);
  };

  return {
    errors,
    notice,
    busy,
    anchor,
    errorOf: (field) => errors.find((error) => error.field === field)?.message,
    submit: (form) => {
      if (busy) return;
      void run(form);
    },
    clearErrors: () => {
      setErrors([]);
    },
  };
}
