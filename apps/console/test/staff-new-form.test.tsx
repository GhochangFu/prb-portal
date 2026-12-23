// The components of the new staff account (R1-106 Task 5), rendered on the server with no browser:
// the fields with their errors, the "created" screen, and the server markup of the form (empty: the
// form shows only after the hydration, plan P9). The password here is synthetic, and no assertion
// message has it: the tests compare true, false and numbers.
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CreatedPanel, NewStaffFields, NewStaffForm } from '../components/staff/NewStaffForm.js';
import type { FormErrors } from '../components/sign-in/useFormErrors.js';
import { STAFF_TEXT } from '../lib/staff-text.js';

const PASSWORD = 'fake-first-password-01';
const ID = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const SOURCE = readFileSync(
  new URL('../components/staff/NewStaffForm.tsx', import.meta.url),
  'utf8',
);

// The error state of a form with these errors (the key is the id of the field).
function errorsOf(fields: Readonly<Record<string, string>>): FormErrors {
  return {
    summary: Object.entries(fields).map(([field, message]) => ({ field, message })),
    attempt: 1,
    busy: false,
    errorOf: (field) => fields[field],
    show: () => undefined,
    clear: () => undefined,
    run: () => undefined,
    setBusy: () => undefined,
  };
}

function created(expiresAt: string, copy: 'idle' | 'copied' | 'failed' = 'idle'): string {
  return renderToStaticMarkup(
    <CreatedPanel
      password={PASSWORD}
      expiresAt={expiresAt}
      id={ID}
      copy={copy}
      onCopy={() => undefined}
      onAnother={() => undefined}
    />,
  );
}

// The texts of the elements that match the pattern (the tags inside are removed).
function texts(html: string, pattern: RegExp): string[] {
  return Array.from(html.matchAll(pattern), (match) => (match[1] ?? '').replace(/<[^>]*>/g, ''));
}

describe('the form of the new staff account', () => {
  it('TC-R1-106-26 (fields) each error shows at its field, in the order of the fields', () => {
    const { errors } = STAFF_TEXT.new;
    const messages = {
      'staff-name': errors.name,
      'staff-email': errors.email,
      'staff-role': errors.role,
      'staff-reason': STAFF_TEXT.formErrors.reason_required,
    };
    const html = renderToStaticMarkup(<NewStaffFields errors={errorsOf(messages)} busy={false} />);
    const shown = Array.from(
      html.matchAll(/<p class="rb-error-msg" id="([^"]*)-error">(.*?)<\/p>/g),
      (match) => [match[1], (match[2] ?? '').replace(/<[^>]*>/g, '')],
    );
    expect(shown).toEqual(Object.entries(messages));
    for (const [id, name] of [
      ['staff-name', 'name'],
      ['staff-email', 'email'],
      ['staff-role', 'role'],
      ['staff-reason', 'reason'],
    ] as const) {
      const [tag = ''] =
        html.match(new RegExp(`<(?:input|select|textarea)[^>]* id="${id}"[^>]*>`)) ?? [];
      expect(tag, id).toContain(`name="${name}"`);
      expect(tag, id).toContain('aria-invalid="true"');
      expect(tag, id).toMatch(new RegExp(`aria-describedby="[^"]*${id}-error"`));
    }
    expect(texts(html, /<option value="[a-z_]+"[^>]*>(.*?)<\/option>/g)).toEqual([
      'Super admin',
      'PRB admin',
      'PRB user',
      'VLE operator',
    ]);
    expect(texts(html, /<button type="submit"[^>]*>(.*?)<\/button>/g)).toEqual([
      'Make the account',
    ]);

    const plain = renderToStaticMarkup(<NewStaffFields errors={errorsOf({})} busy={false} />);
    expect(plain).not.toContain('aria-invalid');
    expect(plain).not.toContain('rb-error-msg');
    // A form with the method GET would put the values into the URL.
    expect(SOURCE).toContain('<form method="post" noValidate');
    expect(SOURCE).not.toMatch(/method="get"/i);
  });
});

describe('the "created" screen', () => {
  it('TC-R1-106-28 it shows the first password 1 time, its end in IST and the warning', () => {
    for (const [expiresAt, ist] of [
      ['2026-12-11T07:00:00.000Z', '11 Dec 2026, 12:30:00 IST'],
      ['2026-12-31T18:30:00.000Z', '1 Jan 2027, 00:00:00 IST'],
    ] as const) {
      const html = created(expiresAt);
      expect(html.includes(`The first password ends at ${ist}.`), ist).toBe(true);
      expect(html.includes('The first password shows only now')).toBe(true);
      expect(html.includes('in a safe way')).toBe(true);
      expect(html.split(PASSWORD).length - 1).toBe(1);
      expect(html.includes(`<code>${PASSWORD}</code>`)).toBe(true);
      expect(html.includes(`href="/staff/${ID}"`)).toBe(true);
      expect(html.includes('href="/staff"')).toBe(true);
    }
    expect(STAFF_TEXT.new.title.includes(PASSWORD)).toBe(false);
  });

  it('TC-R1-106-28 the result of the copy is in the only live region', () => {
    const status = /<p role="status">(.*?)<\/p>/g;
    const end = '2026-12-11T07:00:00.000Z';
    // The region is in the page before the copy, so a screen reader announces its first text.
    expect(texts(created(end), status)).toEqual(['']);
    expect(texts(created(end, 'copied'), status)).toEqual([STAFF_TEXT.new.copied]);
    const [failed = ''] = texts(created(end, 'failed'), status);
    expect(failed).toContain('copy it by hand');
    expect(created(end, 'failed').split('role="status"').length - 1).toBe(1);
  });

  it('TC-R1-106-28 the server markup has no form, no field and no password', () => {
    const html = renderToStaticMarkup(<NewStaffForm />);
    expect(html).not.toContain('<form');
    expect(html).not.toContain('<input');
    expect(html.includes(PASSWORD)).toBe(false);
  });

  it('TC-R1-106-28 (source) the component keeps the password in the React state only', () => {
    for (const text of [
      'localStorage',
      'sessionStorage',
      'document.cookie',
      'console.',
      'pushState',
      'document.title',
    ]) {
      expect(SOURCE.includes(text), text).toBe(false);
    }
  });
});
