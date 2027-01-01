'use client';
// The form of a new staff account (/staff/new, R1-106) and the screens after it. The first password
// comes from the admin group to this page only and shows 1 time: it is in React state, never in a
// URL, a cookie, the storage of the browser or a log. When the person leaves the page, the state
// goes away (pagehide), and a page that comes back from the cache of the browser loads again. The
// form renders only after the hydration (plan P9), so the browser never sends it by itself and no
// field goes into a URL.
import {
  Button,
  DetailCard,
  ErrorSummary,
  FormGrid,
  Icon,
  Notice,
  SelectField,
  TextField,
} from '@prb/ui';
import { STAFF_ROLES } from '@prb/staff/catalogue';
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { flushSync } from 'react-dom';
import { createStaff } from '../../lib/admin-api.client';
import { formatIst } from '../../lib/audit-view';
import { roleLabel } from '../../lib/navigation';
import { endedPath } from '../../lib/session-ended';
import { createOutcome, newStaffErrors, type NewStaffField } from '../../lib/staff-new';
import { STAFF_TEXT } from '../../lib/staff-text';
import { staffHref } from '../../lib/staff-view';
import { fieldText, useFormErrors, type FormErrors } from '../sign-in/useFormErrors';

const PAGE = '/staff/new';
const LIST = '/staff';
const TEXTS = STAFF_TEXT.new;

// The ids of the fields: the links of the ErrorSummary.
const FIELD_ID: Readonly<Record<NewStaffField, string>> = {
  name: 'staff-name',
  email: 'staff-email',
  role: 'staff-role',
  reason: 'staff-reason',
};

type CopyState = 'idle' | 'copied' | 'failed';

type Phase =
  | { kind: 'form' }
  | { kind: 'created'; id: string; password: string; expiresAt: string }
  | { kind: 'maybe' }
  | { kind: 'left' };

// False in the server markup and in the first render of the hydration, then true (the pattern of
// DashboardLive.tsx).
function subscribe(): () => void {
  return () => undefined;
}

function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

/** The fields and the submit button of the form. */
export function NewStaffFields({
  errors,
  busy,
}: {
  errors: FormErrors;
  busy: boolean;
}): ReactElement {
  const reasonId = FIELD_ID.reason;
  const reasonError = errors.errorOf(reasonId);
  const describedBy =
    reasonError === undefined ? `${reasonId}-hint` : `${reasonId}-hint ${reasonId}-error`;
  return (
    <FormGrid>
      <TextField
        id={FIELD_ID.name}
        name="name"
        label={STAFF_TEXT.fields.name}
        required
        autoComplete="off"
        spellCheck={false}
        error={errors.errorOf(FIELD_ID.name)}
      />
      <TextField
        id={FIELD_ID.email}
        name="email"
        type="email"
        label={STAFF_TEXT.fields.email}
        required
        autoComplete="off"
        spellCheck={false}
        error={errors.errorOf(FIELD_ID.email)}
      />
      <SelectField
        id={FIELD_ID.role}
        name="role"
        label={STAFF_TEXT.fields.role}
        required
        placeholder={STAFF_TEXT.selectRole}
        options={STAFF_ROLES.map((role) => ({ value: role, label: roleLabel(role) }))}
        error={errors.errorOf(FIELD_ID.role)}
      />
      <div className={reasonError === undefined ? 'rb-field' : 'rb-field rb-field-error'}>
        <label className="rb-label" htmlFor={reasonId}>
          {STAFF_TEXT.reasonField}
          <span className="rb-req" aria-hidden="true">
            *
          </span>
        </label>
        <p className="rb-hint" id={`${reasonId}-hint`}>
          {STAFF_TEXT.reasonHint}
        </p>
        <textarea
          className="rb-input rb-textarea"
          id={reasonId}
          name="reason"
          rows={4}
          required
          autoComplete="off"
          aria-invalid={reasonError === undefined ? undefined : 'true'}
          aria-describedby={describedBy}
        />
        {reasonError === undefined ? null : (
          <p className="rb-error-msg" id={`${reasonId}-error`}>
            <Icon name="alert" />
            {reasonError}
          </p>
        )}
      </div>
      <div className="rb-actions">
        <Button variant="primary" type="submit" busy={busy}>
          {TEXTS.submit}
        </Button>
      </div>
    </FormGrid>
  );
}

/** The screen after the create: the first password, 1 time. Its heading takes the focus. */
export function CreatedPanel({
  password,
  expiresAt,
  id,
  copy,
  onCopy,
  onAnother,
}: {
  password: string;
  expiresAt: string;
  id: string;
  copy: CopyState;
  onCopy: () => void;
  onAnother: () => void;
}): ReactElement {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <DetailCard title={TEXTS.createdHeading} focusable titleRef={heading}>
      <Notice tone="warning">{TEXTS.warning}</Notice>
      <p>
        <code>{password}</code>
      </p>
      <p>{TEXTS.ends(formatIst(expiresAt))}</p>
      <div className="rb-actions">
        <Button variant="primary" onClick={onCopy}>
          {TEXTS.copy}
        </Button>
      </div>
      <p role="status">
        {copy === 'copied' ? TEXTS.copied : copy === 'failed' ? TEXTS.copyFailed : ''}
      </p>
      {/* No click handler on the links: a link that opens in a new tab must not remove the
          password from this page. */}
      <p>
        <Button variant="secondary" href={staffHref(id)}>
          {TEXTS.open}
        </Button>
      </p>
      <p>
        <a href={LIST}>{TEXTS.toList}</a>
      </p>
      <div className="rb-actions">
        <Button variant="secondary" onClick={onAnother}>
          {TEXTS.another}
        </Button>
      </div>
    </DetailCard>
  );
}

// The answer of the create did not arrive (decision L2). The box takes the focus: the form, which
// had it, is gone.
function MaybePanel(): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <div tabIndex={-1} ref={box}>
      <Notice tone="warning" title={TEXTS.maybeTitle}>
        <p>{TEXTS.maybe}</p>
        <p>
          <a href={LIST}>{TEXTS.toList}</a>
        </p>
      </Notice>
    </div>
  );
}

export function NewStaffForm(): ReactElement | null {
  const hydrated = useHydrated();
  const [phase, setPhase] = useState<Phase>({ kind: 'form' });
  const [copy, setCopy] = useState<CopyState>('idle');
  const errors = useFormErrors();

  useEffect(() => {
    // The password leaves the page before the browser can keep the page in its cache.
    const onHide = (): void => {
      flushSync(() => {
        setPhase({ kind: 'left' });
      });
    };
    const onShow = (event: PageTransitionEvent): void => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  // An answer that arrives after the person left does not show.
  const goTo = (next: Phase): void => {
    setPhase((now) => (now.kind === 'left' ? now : next));
  };

  // An error of the whole form: at the top only, no field is marked.
  const failForm = (message: string): void => {
    errors.show([{ field: FIELD_ID.name, message }], []);
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    errors.run(async () => {
      errors.clear();
      const input = {
        name: fieldText(data, 'name'),
        email: fieldText(data, 'email'),
        role: fieldText(data, 'role'),
        reason: fieldText(data, 'reason'),
      };
      const found = newStaffErrors(input);
      if (found.length > 0) {
        errors.show(found.map(({ field, message }) => ({ field: FIELD_ID[field], message })));
        errors.setBusy(false);
        return;
      }
      const outcome = createOutcome(await createStaff(input));
      switch (outcome.kind) {
        case 'ended':
          window.location.assign(endedPath(PAGE));
          return;
        case 'created': {
          const { id, password, expiresAt } = outcome;
          setCopy('idle');
          goTo({ kind: 'created', id, password, expiresAt });
          break;
        }
        case 'maybe-exists':
          goTo({ kind: 'maybe' });
          break;
        case 'field-error':
          errors.show([{ field: FIELD_ID[outcome.field], message: outcome.message }]);
          break;
        case 'check':
          failForm(TEXTS.check);
          break;
        case 'not-created':
          failForm(TEXTS.notCreated);
          break;
        case 'no-access':
          failForm(STAFF_TEXT.noAccess);
          break;
      }
      errors.setBusy(false);
    });
  };

  const onCopy = async (password: string): Promise<void> => {
    // The region is empty first, so that the same result is announced again.
    setCopy('idle');
    try {
      await navigator.clipboard.writeText(password);
      setCopy('copied');
    } catch {
      setCopy('failed');
    }
  };

  const onAnother = (): void => {
    errors.clear();
    flushSync(() => {
      setPhase({ kind: 'form' });
    });
    // The button that had the focus is gone.
    document.getElementById(FIELD_ID.name)?.focus();
  };

  if (!hydrated || phase.kind === 'left') return null;
  if (phase.kind === 'maybe') return <MaybePanel />;
  if (phase.kind === 'created') {
    const { id, password, expiresAt } = phase;
    return (
      <CreatedPanel
        password={password}
        expiresAt={expiresAt}
        id={id}
        copy={copy}
        onCopy={() => {
          void onCopy(password);
        }}
        onAnother={onAnother}
      />
    );
  }
  return (
    <DetailCard>
      <form method="post" noValidate className="rb-form" onSubmit={onSubmit}>
        <ErrorSummary key={errors.attempt} errors={errors.summary} />
        <NewStaffFields errors={errors} busy={errors.busy} />
      </form>
    </DetailCard>
  );
}
