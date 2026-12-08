// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Declaration } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const statements = [
  'All the information I have given in this application is true and complete.',
  'I meet the eligibility conditions in the advertisement on the cut-off date.',
  'I understand that the Board can cancel my candidature at any stage if any information is false.',
];

const place = (
  <div className="rb-field" data-testid="place">
    <label className="rb-label" htmlFor="place">
      Place
    </label>
    <input className="rb-input" id="place" name="place" required />
  </div>
);

describe('Declaration', () => {
  it('TC-R1-38-57 the statements, the place, an unticked checkbox, the lock line, then the button', () => {
    const host = markup(
      <Declaration
        title="Declaration"
        statements={statements}
        place={place}
        submitLabel="Submit application"
        name="declare"
      />,
    );
    const panel = host.querySelector('section.rb-declare');
    expect(panel).not.toBeNull();
    expect(textOf(panel?.querySelector('h2'))).toBe('Declaration');
    expect([...(panel?.querySelectorAll('ol > li') ?? [])].map((li) => textOf(li))).toEqual(
      statements,
    );
    expect(panel?.querySelector('[data-testid="place"]')).not.toBeNull();

    const boxes = host.querySelectorAll('input[type="checkbox"]');
    expect(boxes).toHaveLength(1);
    const box = boxes[0] as HTMLInputElement;
    expect(box.hasAttribute('checked')).toBe(false);
    expect(box.hasAttribute('required')).toBe(true);
    expect(box.getAttribute('name')).toBe('declare');
    const label = box.closest('label');
    expect(label?.classList.contains('rb-choice')).toBe(true);
    expect(textOf(label)).toBe('I have read the statements above and declare that they are true');

    const warning = host.querySelector('p.rb-inline-warning');
    expect(warning?.querySelector('svg.rb-icon')?.getAttribute('aria-hidden')).toBe('true');
    // The lock icon (the rect of the Lucide lock shape).
    expect(warning?.querySelector('svg rect')).not.toBeNull();
    expect(textOf(warning)).toBe('After you submit, the application is locked.');

    const buttons = host.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    const button = buttons[0];
    expect(textOf(button)).toBe('Submit application');
    expect(button?.getAttribute('type')).toBe('submit');
    expect(button?.getAttribute('class')).toBe('rb-btn rb-btn-primary');
    expect(button?.hasAttribute('disabled')).toBe(false);
    // The warning comes before the button.
    expect(
      warning !== null &&
        button !== undefined &&
        (warning.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    ).toBe(true);
    expect(host.querySelector('.rb-notice')).toBeNull();
  });

  it('TC-R1-38-57 (more) Bengali texts and a title that names the panel', () => {
    const host = markup(
      <Declaration title="ঘোষণা" statements={['এক']} submitLabel="আবেদন জমা দিন" lang="bn" />,
    );
    const panel = host.querySelector('section.rb-declare');
    const h2 = panel?.querySelector('h2');
    expect(panel?.getAttribute('aria-labelledby')).toBe(h2?.id);
    expect(h2?.id).not.toBe('');
    expect(textOf(host.querySelector('label.rb-choice'))).toBe(
      'আমি ওপরের বিবৃতিগুলি পড়েছি এবং ঘোষণা করছি যে সেগুলি সত্য',
    );
    expect(textOf(host.querySelector('.rb-inline-warning'))).toBe(
      'জমা দেওয়ার পরে আবেদনটি আর বদলানো যাবে না।',
    );
  });

  it('TC-R1-38-57 (fixture) the declaration fixture', () => {
    const host = markup(contentFixtures.declaration?.render(fixtureQuery()) ?? null);
    expect(
      host.querySelector('section.rb-declare input[type="checkbox"][required]'),
    ).not.toBeNull();
    expect(host.querySelector('.rb-notice')).toBeNull();
    expect(host.textContent).not.toMatch(/withdraw/i);
  });
});
