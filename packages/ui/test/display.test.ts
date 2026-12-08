import { describe, expect, it } from 'vitest';
import {
  htmlDisplayAttributes,
  parseDisplaySettings,
  resolveDisplayPost,
  TEXT_SIZE_COOKIE,
  TEXT_SIZES,
  THEME_COOKIE,
  THEMES,
} from '../src/text/index.js';

describe('display settings', () => {
  it('TC-R1-38-19 parseDisplaySettings keeps only the values of the closed lists', () => {
    expect(THEME_COOKIE).toBe('prb_theme');
    expect(TEXT_SIZE_COOKIE).toBe('prb_text_size');
    expect(THEMES).toEqual(['light', 'dark', 'contrast']);
    expect(TEXT_SIZES).toEqual([90, 100, 120]);

    expect(parseDisplaySettings({ prb_theme: 'contrast', prb_text_size: '120' })).toEqual({
      theme: 'contrast',
      textSize: 120,
    });
    expect(parseDisplaySettings({ prb_theme: 'dark' })).toEqual({ theme: 'dark', textSize: 100 });
    expect(parseDisplaySettings({})).toEqual({ theme: 'light', textSize: 100 });
    expect(parseDisplaySettings({ prb_text_size: '90' }).textSize).toBe(90);
    expect(parseDisplaySettings({ prb_text_size: '120' }).textSize).toBe(120);
    expect(parseDisplaySettings({ prb_text_size: '100' }).textSize).toBe(100);

    for (const size of ['89', '121', '150', '0', '-120', '120.0', ' 120', '']) {
      expect({ size, result: parseDisplaySettings({ prb_text_size: size }).textSize }).toEqual({
        size,
        result: 100,
      });
    }
    for (const theme of ['hindi', '', 'LIGHT', '<script>']) {
      expect({ theme, result: parseDisplaySettings({ prb_theme: theme }).theme }).toEqual({
        theme,
        result: 'light',
      });
    }
    expect(() =>
      parseDisplaySettings({ prb_theme: undefined, prb_text_size: undefined }),
    ).not.toThrow();
  });

  it('TC-R1-38-19 htmlDisplayAttributes gives no attribute for the defaults', () => {
    expect(htmlDisplayAttributes({ theme: 'light', textSize: 100 })).toEqual({});
    expect(htmlDisplayAttributes({ theme: 'dark', textSize: 90 })).toEqual({
      'data-theme': 'dark',
      'data-text-size': '90',
    });
    expect(htmlDisplayAttributes({ theme: 'contrast', textSize: 120 })).toEqual({
      'data-theme': 'contrast',
      'data-text-size': '120',
    });
  });

  it('TC-R1-38-30 (rules) resolveDisplayPost sets only closed values and stays on the site', () => {
    const first = resolveDisplayPost({ theme: 'contrast', returnTo: '/bn' }, { secure: false });
    expect(first).toEqual({
      location: '/bn',
      setCookies: ['prb_theme=contrast; Path=/; HttpOnly; SameSite=Lax'],
    });
    // The same request 2 times gives the same result.
    expect(resolveDisplayPost({ theme: 'contrast', returnTo: '/bn' }, { secure: false })).toEqual(
      first,
    );

    expect(
      resolveDisplayPost({ theme: 'dark', returnTo: 'https://evil.example/' }, { secure: false })
        .location,
    ).toBe('/');
    expect(
      resolveDisplayPost({ theme: 'dark', returnTo: '//evil.example/x' }, { secure: false })
        .location,
    ).toBe('/');
    expect(resolveDisplayPost({ theme: '<script>', size: '150' }, { secure: false })).toEqual({
      location: '/',
      setCookies: [],
    });
    expect(
      resolveDisplayPost({ theme: null, size: null, returnTo: null }, { secure: false }),
    ).toEqual({ location: '/', setCookies: [] });

    expect(
      resolveDisplayPost({ theme: 'dark', size: '120', returnTo: '/x' }, { secure: true }),
    ).toEqual({
      location: '/x',
      setCookies: [
        'prb_theme=dark; Path=/; HttpOnly; SameSite=Lax; Secure',
        'prb_text_size=120; Path=/; HttpOnly; SameSite=Lax; Secure',
      ],
    });
    expect(resolveDisplayPost({ size: '90' }, { secure: false }).setCookies).toEqual([
      'prb_text_size=90; Path=/; HttpOnly; SameSite=Lax',
    ]);
    expect(resolveDisplayPost({ size: '120.0' }, { secure: false }).setCookies).toEqual([]);
  });
});
