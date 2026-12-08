// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { formFixtures } from '../../src/fixtures/form.js';
import { ChoiceGroup, ErrorSummary, OtpInput } from '../../src/form/index.js';
import type { Lang } from '../../src/text/index.js';

afterEach(cleanup);

const PIN = { field: 'pin', message: 'Enter the PIN code as 6 digits' };
const THREE = [
  PIN,
  { field: 'ps', message: 'Select your police station' },
  { field: 'dob-year', message: 'You must be between 18 and 30 on 1 January 2027' },
];

function Host({
  errors,
  lang,
}: {
  errors: readonly { field: string; message: string }[];
  lang?: Lang;
}) {
  return (
    <>
      <ErrorSummary errors={errors} lang={lang} />
      <label htmlFor="pin">PIN code</label>
      <input id="pin" />
      <label htmlFor="ps">Police station</label>
      <select id="ps" />
      <label htmlFor="dob-year">Year</label>
      <input id="dob-year" />
    </>
  );
}

describe('ErrorSummary', () => {
  it('TC-R1-38-54 (a) 1 error: an alert that takes the focus; a link moves the focus', () => {
    render(<Host errors={[PIN]} />);
    const summary = screen.getByRole('alert');
    expect(summary.className).toBe('rb-errsum');
    expect(summary.getAttribute('tabindex')).toBe('-1');
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('There is a problem');
    const links = screen.getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute('href')).toBe('#pin');
    expect(links[0]?.textContent).toBe('Enter the PIN code as 6 digits');
    expect(document.activeElement).toBe(summary);
    fireEvent.click(links[0] ?? summary);
    expect(document.activeElement).toBe(document.getElementById('pin'));
  });

  it('TC-R1-38-54 (f) a link to a radio group or to the OTP boxes moves the focus there', () => {
    // ux §10 3.3.1: each link goes to its field. The first radio has the id `<name>`; the first
    // OTP box has the id that the host gives.
    render(
      <>
        <ErrorSummary
          errors={[
            { field: 'category', message: 'Select your category' },
            { field: 'otp', message: 'Enter the 6 digit code' },
          ]}
        />
        <ChoiceGroup
          type="radio"
          name="category"
          legend="Category"
          error="Select your category"
          options={[
            { value: 'ur', label: 'Unreserved' },
            { value: 'sc', label: 'SC' },
          ]}
        />
        <OtpInput id="otp" sentTo="+91 98XXXXX210" error="Enter the 6 digit code" />
      </>,
    );
    const [toGroup, toOtp] = screen.getAllByRole('link');
    fireEvent.click(toGroup ?? document.body);
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Unreserved' }));
    fireEvent.click(toOtp ?? document.body);
    expect(document.activeElement).toBe(screen.getAllByRole('textbox')[0]);
    // The other options have their own ids, so no id is used twice.
    expect(screen.getByRole('radio', { name: 'SC' }).id).toBe('category-2');
  });

  it('TC-R1-38-54 (b) 3 errors', () => {
    render(<Host errors={THREE} />);
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('There are 3 problems');
    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['#pin', '#ps', '#dob-year']);
    fireEvent.click(links[2] ?? document.body);
    expect(document.activeElement).toBe(document.getElementById('dob-year'));
  });

  it('TC-R1-38-54 (c) 0 errors render nothing', () => {
    expect(renderToStaticMarkup(<ErrorSummary errors={[]} />)).toBe('');
    const { container } = render(<ErrorSummary errors={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('TC-R1-38-54 (d) Bengali: the count in Bengali digits', () => {
    render(<Host errors={THREE} lang="bn" />);
    const heading = screen.getByRole('heading', { level: 2 }).textContent;
    expect(heading).toBe('৩টি সমস্যা আছে');
    expect(heading).not.toMatch(/[0-9]/);
  });

  it('TC-R1-38-54 (e) a link to a missing field keeps the default action', () => {
    render(<ErrorSummary errors={[{ field: 'nothing', message: 'Missing' }]} />);
    const link = screen.getByRole('link');
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it('TC-R1-38-54 (fixture) error-summary renders the summary with links', () => {
    const fixture = formFixtures['error-summary'];
    if (fixture === undefined) throw new Error('no fixture error-summary');
    for (const lang of ['en', 'bn'] as const) {
      const html = renderToStaticMarkup(fixture.render({ lang, params: {} }));
      expect(html).not.toContain(' style="');
      expect(html).toContain('role="alert"');
      expect(html).toContain('href="#');
    }
  });
});
