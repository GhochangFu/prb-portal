// The plain pages of the console (R1-24, R1-108 Task 6): the frame of plainPage does not change, and
// valuesPage shows each text of a person as text.
import { describe, expect, it } from 'vitest';
import { plainPage, valuesPage } from '../lib/status-page.js';

const EVIL = '<img src=x onerror=alert(1)>';
const SAFE = '&lt;img src=x onerror=alert(1)&gt;';
const BASE = {
  title: 'Title',
  lead: 'Lead',
  errors: [],
  back: { href: '/drives/config-drafts/x#names', text: 'Back' },
  requestId: 'req-1',
};

describe('the plain pages', () => {
  it('TC-R1-108-49 (page) a conflict shows the present and the typed values as text', () => {
    const html = valuesPage({
      ...BASE,
      title: EVIL,
      lead: EVIL,
      errors: [{ label: EVIL, text: EVIL }],
      rows: [
        { label: EVIL, present: EVIL, typed: EVIL },
        { label: 'Bengali name', present: null, typed: 'নাম "১"' },
      ],
    });
    expect(html).not.toContain('<img');
    // The title 2 times, the lead, the 2 texts of the error and the 3 texts of the row.
    expect(html.split(SAFE)).toHaveLength(9);
    expect(html).not.toMatch(/<script|style/i);
    expect(html).toContain('<caption>');
    for (const header of ['Field', 'Value now', 'Your value']) {
      expect(html).toContain(`<th scope="col">${header}</th>`);
    }
    expect(html).toContain('<td lang="bn">নাম &quot;১&quot;</td>');
    expect(html).toContain('<a href="/drives/config-drafts/x#names">Back</a>');
    expect(html).toContain('Request ID: req-1');
    expect(html).toContain('<a href="/">');
  });

  it('TC-R1-108-56 (page) a refused save has no column of present values', () => {
    const html = valuesPage({
      ...BASE,
      rows: [{ label: 'Post 1: English name', present: null, typed: '<b>x</b>' }],
    });
    expect(html).toContain('<td>&lt;b&gt;x&lt;/b&gt;</td>');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('Value now');
    expect(html).not.toContain('<ul>');
    expect(html).not.toMatch(/<script|style/i);
  });

  it('TC-R1-108-105 (page) the small form has its hidden values as text and an empty field', () => {
    const html = valuesPage({
      ...BASE,
      rows: [{ label: 'Reason', present: null, typed: EVIL }],
      retry: {
        url: `/act?${EVIL}`,
        hidden: [{ name: 'reason', value: EVIL }],
        field: 'code',
        label: 'Code',
        button: 'Send',
      },
    });
    expect(html).not.toContain('<img');
    expect(html).toContain(`<form method="post" action="/act?${SAFE}">`);
    expect(html).toContain(`<input type="hidden" name="reason" value="${SAFE}">`);
    expect(html).toContain('<label for="code">Code</label>');
    expect(html).toContain('<button type="submit">Send</button>');
    expect(html).not.toMatch(/<script|style/i);
    expect(valuesPage({ ...BASE, rows: [] })).not.toContain('<form');
  });

  it('TC-R1-108-56 (frame) plainPage gives the same document as before', () => {
    expect(plainPage('A & B', 'Text', 'req-1')).toBe(
      [
        '<!DOCTYPE html>',
        '<html lang="en">',
        '<head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<meta name="robots" content="noindex">',
        '<title>A &amp; B – WBPRB Admin Console</title>',
        '</head>',
        '<body>',
        '<main>',
        '<h1>A &amp; B</h1>',
        '<p>Text</p>',
        '<p>Request ID: req-1</p>',
        '<p><a href="/">Go to the home page</a></p>',
        '</main>',
        '</body>',
        '</html>',
        '',
      ].join('\n'),
    );
    expect(plainPage('A', undefined, 'req-1')).toContain('<h1>A</h1>\n<p>Request ID');
  });
});
