import { describe, expect, it } from 'vitest';
import { langOfPath, languageHref, pageTitle, safePath } from '../src/text/index.js';

describe('paths and page titles', () => {
  it('TC-R1-38-16 languageHref moves between / and /bn', () => {
    expect(languageHref('/', 'bn')).toBe('/bn');
    expect(languageHref('/bn', 'en')).toBe('/');
    expect(languageHref('/profile', 'bn')).toBe('/bn/profile');
    expect(languageHref('/bn/profile?tab=2', 'en')).toBe('/profile?tab=2');
    expect(languageHref('/bnx', 'bn')).toBe('/bn/bnx');
    expect(languageHref('', 'bn')).toBe('/bn');
    expect(languageHref('//evil.example/x', 'bn')).toBe('/bn');
  });

  it('TC-R1-38-16 (more) languageHref keeps the query and stays on the site', () => {
    expect(languageHref('/bn/profile', 'bn')).toBe('/bn/profile');
    expect(languageHref('/profile', 'en')).toBe('/profile');
    expect(languageHref('/bn?x=1', 'en')).toBe('/?x=1');
    expect(languageHref('/?x=1', 'bn')).toBe('/bn?x=1');
    expect(languageHref('/bn#top', 'en')).toBe('/#top');
    expect(languageHref('/bn//evil.example/x', 'en')).toBe('/');
  });

  it('TC-R1-38-16 pageTitle joins the parts with an en dash', () => {
    expect(pageTitle(['Communication and other details', 'Apply for Constable'])).toBe(
      'Communication and other details – Apply for Constable – WBPRB',
    );
    expect(pageTitle(['Dashboard'], { app: 'console' })).toBe('Dashboard – WBPRB admin console');
    expect(pageTitle(['Page not found'], { error: true })).toBe('Error: Page not found – WBPRB');
    expect(pageTitle([])).toBe('WBPRB');
    expect(pageTitle([], { app: 'portal' })).toBe('WBPRB');
  });

  it('TC-R1-14-59 (gate) pageTitle has the error prefix of the language of the page', () => {
    expect(pageTitle(['Service', 'Constable'], { error: true, lang: 'en' })).toBe(
      'Error: Service – Constable – WBPRB',
    );
    expect(pageTitle(['পরিষেবা'], { error: true, lang: 'bn' })).toBe('ত্রুটি: পরিষেবা – WBPRB');
    expect(pageTitle(['পরিষেবা'], { lang: 'bn' })).toBe('পরিষেবা – WBPRB');
    expect(pageTitle(['Page not found'], { error: true })).toBe('Error: Page not found – WBPRB');
  });

  it('TC-R1-38-16 (safePath) only a path of this site is kept', () => {
    expect(safePath('/bn/profile?tab=2')).toBe('/bn/profile?tab=2');
    // A Location header holds only ASCII: a raw non-ASCII path made `POST /display` give 500. A
    // browser sends such a path percent-encoded, and that form is kept.
    expect(safePath('/প')).toBe('/');
    expect(safePath('/%E0%A6%AA')).toBe('/%E0%A6%AA');
    expect(() => new Headers({ Location: safePath('/a\u00e9') })).not.toThrow();
    expect(safePath('/')).toBe('/');
    expect(safePath('/\\evil')).toBe('/');
    expect(safePath('https://evil.example/')).toBe('/');
    expect(safePath('javascript:alert(1)')).toBe('/');
    expect(safePath('//evil.example/x')).toBe('/');
    expect(safePath('/a\nb')).toBe('/');
    expect(safePath('/a\u007Fb')).toBe('/');
    expect(safePath('')).toBe('/');
    expect(safePath(null)).toBe('/');
    expect(safePath(undefined)).toBe('/');
  });

  it('TC-R1-38-16 (langOfPath) the language comes from the first segment', () => {
    expect(langOfPath('/bn')).toBe('bn');
    expect(langOfPath('/bn/profile')).toBe('bn');
    expect(langOfPath('/bn?x=1')).toBe('bn');
    expect(langOfPath('/bn#top')).toBe('bn');
    expect(langOfPath('/bnx')).toBe('en');
    expect(langOfPath('/')).toBe('en');
    expect(langOfPath('/profile/bn')).toBe('en');
    expect(langOfPath('//bn')).toBe('en');
  });
});
