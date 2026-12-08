// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { primitiveFixtures } from '../../src/fixtures/primitives.js';
import { Button, type ButtonProps } from '../../src/primitives/index.js';

afterEach(cleanup);

function textOf(html: string): string {
  return html.replace(/<[^>]*>/g, '');
}

describe('Button', () => {
  it('TC-R1-38-44 (c) a busy submit button does not submit its form again', () => {
    // The reason for busy is "repeated request (double submit)". The guard acts at the time of
    // the click: the type stays "submit", so the first click submits (a type that changes in the
    // render can change before the browser submits), and a click on a busy button is cancelled.
    const submits = vi.fn();
    function Host() {
      const [busy, setBusy] = useState(false);
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            submits();
          }}
        >
          <Button
            variant="primary"
            type="submit"
            busy={busy}
            onClick={() => {
              setBusy(true);
            }}
          >
            Pay ₹170 fee
          </Button>
        </form>
      );
    }
    render(<Host />);
    const button = screen.getByRole('button');
    expect(fireEvent.click(button)).toBe(true);
    expect(fireEvent.click(button)).toBe(false);
    expect(fireEvent.click(button)).toBe(false);
    expect(submits).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('type')).toBe('submit');
    expect(button.getAttribute('aria-busy')).toBe('true');
  });

  it('TC-R1-38-44 (a) a button with href is a link', () => {
    const html = renderToStaticMarkup(
      <Button variant="primary" href="/apply">
        Apply now
      </Button>,
    );
    expect(html).toBe('<a class="rb-btn rb-btn-primary" href="/apply">Apply now</a>');
    expect(html).not.toContain('<button');
  });

  it('TC-R1-38-44 (d) a busy link refuses a click (owner repair 4)', () => {
    // Owner, 2026-12-08: with href, busy had no effect and a click still navigated.
    const onClick = vi.fn();
    render(
      <Button variant="primary" href="/pay" busy busyLabel="Opening…" onClick={onClick}>
        Pay ₹170 fee
      </Button>,
    );
    const link = screen.getByRole('link');
    expect(fireEvent.click(link)).toBe(false);
    expect(onClick).not.toHaveBeenCalled();
    expect(link.getAttribute('aria-busy')).toBe('true');
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.getAttribute('href')).toBe('/pay');
    expect(link.querySelector('.rb-spinner')?.getAttribute('aria-hidden')).toBe('true');
    expect(link.textContent).toBe('Opening…');
  });

  it('TC-R1-38-44 (d) a link that is not busy navigates and calls onClick', () => {
    const onClick = vi.fn();
    render(
      <Button variant="primary" href="/pay" onClick={onClick}>
        Pay ₹170 fee
      </Button>,
    );
    const link = screen.getByRole('link');
    link.addEventListener('click', (event) => {
      event.preventDefault();
    });
    fireEvent.click(link);
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(link.hasAttribute('aria-busy')).toBe(false);
    expect(link.hasAttribute('aria-disabled')).toBe(false);
  });

  it('TC-R1-38-44 (b) a busy button calls onClick 1 time and keeps the focus', () => {
    const spy = vi.fn();
    function Host() {
      const [busy, setBusy] = useState(false);
      return (
        <Button
          variant="primary"
          type="submit"
          busy={busy}
          busyLabel="Submitting…"
          onClick={() => {
            spy();
            setBusy(true);
          }}
        >
          Submit application
        </Button>
      );
    }
    render(<Host />);
    const button = screen.getByRole('button');
    button.focus();
    fireEvent.click(button);
    fireEvent.click(button);
    fireEvent.click(button);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.hasAttribute('disabled')).toBe(false);
    expect(document.activeElement).toBe(button);
    const spinner = button.querySelector('.rb-spinner');
    expect(spinner?.getAttribute('aria-hidden')).toBe('true');
    expect(button.textContent).toBe('Submitting…');
  });

  it('TC-R1-38-44 the variants, the small size and no default label', () => {
    const variants: ButtonProps['variant'][] = ['primary', 'secondary', 'tertiary', 'danger'];
    for (const variant of variants) {
      const html = renderToStaticMarkup(<Button variant={variant}>{''}</Button>);
      expect(html).toContain(`class="rb-btn rb-btn-${variant}"`);
      expect(html).toContain('type="button"');
      expect(textOf(html)).toBe('');
    }
    expect(
      renderToStaticMarkup(
        <Button variant="secondary" size="sm" block>
          Log in
        </Button>,
      ),
    ).toContain('class="rb-btn rb-btn-secondary rb-btn-sm rb-btn-block"');
  });

  it('TC-R1-38-44 (more) name, value, icon and the busy state without a busy label', () => {
    const html = renderToStaticMarkup(
      <Button variant="secondary" type="submit" name="theme" value="dark" icon="download">
        Download
      </Button>,
    );
    expect(html).toMatch(/^<button type="submit" class="rb-btn rb-btn-secondary"/);
    expect(html).toContain(' name="theme"');
    expect(html).toContain(' value="dark"');
    // The icon comes before the text label.
    expect(html).toMatch(/><svg class="rb-icon"[^>]*>.*<\/svg>Download<\/button>$/);
    const busy = renderToStaticMarkup(
      <Button variant="primary" busy>
        Pay
      </Button>,
    );
    expect(busy).toContain('aria-busy="true"');
    expect(textOf(busy)).toBe('Pay');
    expect(busy).not.toContain('disabled');
  });

  it('TC-R1-38-44 (more) the source has the client directive (lead change L9)', () => {
    // The busy guard is a click handler, so Button is a client component. A server component can
    // still render a Button with href or with no onClick.
    // jsdom has its own URL class, which node:fs does not accept: use a plain path.
    const path = join(import.meta.dirname, '../../src/primitives/Button.tsx');
    const source = readFileSync(path, 'utf8');
    expect(source).toMatch(/^'use client';/);
  });

  it('TC-R1-38-44 (fixtures) the button and motion fixtures of the gallery', () => {
    const query = { lang: 'en' as const, params: {} };
    const button = renderToStaticMarkup(primitiveFixtures.button?.render(query));
    for (const variant of ['primary', 'secondary', 'tertiary', 'danger']) {
      expect(button).toContain(`rb-btn-${variant}`);
    }
    expect(button).toContain('rb-btn-sm');
    expect(button).toContain('<a class="rb-btn rb-btn-primary" href="/apply">');
    expect(button).toContain('aria-busy="true"');
    expect(button).not.toMatch(/withdraw/i);

    const motion = renderToStaticMarkup(primitiveFixtures.motion?.render(query));
    expect(motion).toContain('class="rb-spinner"');
    expect(motion.match(/class="rb-skeleton/g)).toHaveLength(3);
    expect(motion).toContain('Save and continue');
    expect(motion).not.toContain(' style="');
  });
});
