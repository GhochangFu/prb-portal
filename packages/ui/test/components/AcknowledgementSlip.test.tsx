// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AcknowledgementSlip } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { S } from '../../src/fixtures/sample.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const rows = [
  { label: 'Post', value: `${S.post}, West Bengal Police` },
  { label: 'Advertisement', value: S.advertisement },
  { label: 'Candidate', value: S.candidate.name.toUpperCase() },
  { label: 'Fee paid', value: '₹170 on 7 December 2026' },
];

function slip(lang: 'en' | 'bn' = 'en') {
  return (
    <AcknowledgementSlip
      lang={lang}
      applicationNo={S.applicationNumber}
      title="Application submitted"
      rows={rows}
      submittedOn="2026-12-07"
      pdf={{ href: '/applications/1/acknowledgement.pdf', size: 92160 }}
      next={
        <>
          <h2>Next: preliminary written test</h2>
          <p>Admit cards come on this portal about 10 days before the test.</p>
        </>
      }
    />
  );
}

describe('AcknowledgementSlip', () => {
  it('TC-R1-38-58 the logo, the number, the seal, the actions; Copy writes the number', () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const { container } = render(slip());

    const logo = container.querySelector('img.rb-logo.rb-logo-sm');
    expect(logo?.parentElement?.classList.contains('rb-logo-plate')).toBe(true);
    expect(logo?.getAttribute('src')).toBe('/logo/wbprb-logo.png');
    expect(logo?.getAttribute('alt')).toBe('');
    expect(logo?.closest('.rb-ack-brand')).not.toBeNull();

    const number = container.querySelector('p.rb-ack-number');
    const small = number?.firstElementChild;
    expect(small?.tagName).toBe('SMALL');
    expect(textOf(small)).toBe('Application number');
    const id = small?.nextElementSibling;
    expect(id?.getAttribute('class')).toBe('rb-id');
    expect(id?.textContent).toBe('WBPRB/CON/26/0041273');

    const seal = container.querySelector('svg.rb-seal');
    expect(seal?.getAttribute('role')).toBe('img');
    const sealLabel = seal?.getAttribute('aria-label') ?? '';
    expect(sealLabel).toContain('Submitted');
    expect(sealLabel).toContain('7 December 2026');
    expect(textOf(seal?.querySelector('text.s-text'))).toBe('Submitted');

    const download = screen.getByRole('link', { name: 'Download acknowledgement (PDF, 90 KB)' });
    expect(download.getAttribute('href')).toBe('/applications/1/acknowledgement.pdf');
    const print = screen.getByRole('button', { name: 'Print' });
    for (const action of [download, print]) {
      expect(action.closest('.rb-actions.rb-no-print')).not.toBeNull();
    }

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith('WBPRB/CON/26/0041273');
  });

  it('TC-R1-38-58 (more) Print calls window.print; the facts and the next block', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);
    const { container } = render(slip());
    fireEvent.click(screen.getByRole('button', { name: 'Print' }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(textOf(container.querySelector('.rb-ack h1'))).toBe('Application submitted');
    const facts = [...container.querySelectorAll('.rb-ack > dl > dt')].map((dt) => [
      textOf(dt),
      textOf(dt.nextElementSibling),
    ]);
    expect(facts).toEqual(rows.map((row) => [row.label, row.value]));
    expect(textOf(container.querySelector('.rb-ack-next h2'))).toBe(
      'Next: preliminary written test',
    );
    expect(container.innerHTML).not.toMatch(/withdraw/i);
  });

  it('TC-R1-38-58 (more) Bengali: the label, the seal date and the download text', () => {
    const host = markup(slip('bn'));
    expect(textOf(host.querySelector('.rb-ack-number small'))).toBe('আবেদন নম্বর');
    // The identifier stays in Latin characters.
    expect(host.querySelector('.rb-ack-number .rb-id')?.textContent).toBe('WBPRB/CON/26/0041273');
    expect(host.querySelector('svg.rb-seal')?.getAttribute('aria-label')).toBe(
      '৭ ডিসেম্বর ২০২৬ তারিখে জমা দেওয়া হয়েছে',
    );
    expect(host.textContent).toContain('প্রাপ্তিস্বীকার ডাউনলোড করুন (পিডিএফ, ৯০ KB)');
  });

  it('TC-R1-38-58 (more) the source has the client directive', () => {
    const path = join(import.meta.dirname, '../../src/content/AcknowledgementSlip.tsx');
    expect(readFileSync(path, 'utf8')).toMatch(/^'use client';/);
  });

  it('TC-R1-38-58 (fixture) the acknowledgement-slip fixture', () => {
    const host = markup(contentFixtures['acknowledgement-slip']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('.rb-ack svg.rb-seal[role="img"]')).not.toBeNull();
    expect(host.querySelector('.rb-ack-number .rb-id')?.textContent).toBe(S.applicationNumber);
  });
});
