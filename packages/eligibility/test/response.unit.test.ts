// The check of the answer of GET /candidate/v1/drives at the portal boundary (item gate, R1-13).
import { describe, expect, it } from 'vitest';
import { parseDriveListResponse } from '../src/response.js';

const ITEM = {
  driveCode: 'wbp_si_2024',
  version: 1,
  names: { en: 'WBP SI / LSI 2024', bn: 'এসআই' },
  advertisementNo: 'SUBINSP2024',
  opensAt: '2024-03-09T06:00:01+05:30',
  closesAt: '2024-04-07T23:59:59+05:30',
  window: 'open',
  eligibility: {
    overall: 'unknown',
    missingSections: [],
    rules: [
      {
        ruleId: 'age',
        outcome: 'meets',
        reason: null,
        text: { en: 'Age', bn: 'বয়স' },
        value: { en: 'You are 28 years', bn: 'আপনার বয়স' },
      },
      {
        ruleId: 'post_gender',
        outcome: 'unknown',
        reason: 'depends_on_form',
        text: { en: 'Post', bn: 'পদ' },
        value: null,
      },
    ],
  },
  fee: { onlinePaise: 27000 },
  canStart: true,
  categoryLabel: null,
};

describe('parseDriveListResponse', () => {
  it('R1-13 (gate) a good answer gives the same value', () => {
    const good = { drives: [ITEM, { ...ITEM, fee: null, window: 'upcoming', canStart: false }] };
    expect(parseDriveListResponse(good)).toStrictEqual(good);
    expect(parseDriveListResponse({ drives: [] })).toStrictEqual({ drives: [] });
  });

  it('R1-13 (gate) an answer with another shape gives null', () => {
    expect(parseDriveListResponse(null)).toBeNull();
    expect(parseDriveListResponse({ items: [] })).toBeNull();
    expect(parseDriveListResponse({ drives: [{ ...ITEM, window: 'closed' }] })).toBeNull();
    expect(
      parseDriveListResponse({
        drives: [{ ...ITEM, eligibility: { ...ITEM.eligibility, overall: 'maybe' } }],
      }),
    ).toBeNull();
    expect(parseDriveListResponse({ drives: [{ ...ITEM, names: { en: 'x' } }] })).toBeNull();
    expect(parseDriveListResponse({ drives: [{ ...ITEM, fee: { onlinePaise: -1 } }] })).toBeNull();
  });

  it('R1-13 (review) a key that a newer API adds is dropped, not refused', () => {
    const newer = {
      drives: [
        {
          ...ITEM,
          posts: 1200,
          eligibility: {
            ...ITEM.eligibility,
            note: 'x',
            rules: ITEM.eligibility.rules.map((rule) => ({ ...rule, extra: true })),
          },
        },
      ],
      generatedAt: '2024-03-10T12:00:00+05:30',
    };
    expect(parseDriveListResponse(newer)).toStrictEqual({ drives: [ITEM] });
  });

  it('R1-13 (review) opensAt and closesAt must be date-times with an offset', () => {
    for (const bad of ['', 'soon', '2024-03-09', '2024-03-09T06:00:01']) {
      expect(parseDriveListResponse({ drives: [{ ...ITEM, opensAt: bad }] }), bad).toBeNull();
      expect(parseDriveListResponse({ drives: [{ ...ITEM, closesAt: bad }] }), bad).toBeNull();
    }
    const utc = { ...ITEM, opensAt: '2024-03-09T00:30:01Z' };
    expect(parseDriveListResponse({ drives: [utc] })).toStrictEqual({ drives: [utc] });
  });

  it('TC-R1-67-07 the check accepts an older answer with no key', () => {
    const OLD: Record<string, unknown> = { ...ITEM };
    delete OLD.categoryLabel;
    // (a) An older API: the key is missing; the check gives null.
    const old = parseDriveListResponse({ drives: [OLD] });
    expect(old).not.toBeNull();
    expect(old).toStrictEqual({ drives: [ITEM] });
    expect(old?.drives[0]?.categoryLabel).toBeNull();
    // (b) null stays null.
    expect(parseDriveListResponse({ drives: [ITEM] })?.drives[0]?.categoryLabel).toBeNull();
    // (c) A text stays the same.
    const label = { ...ITEM, categoryLabel: { en: 'General', bn: 'সাধারণ' } };
    expect(parseDriveListResponse({ drives: [label] })).toStrictEqual({ drives: [label] });
    // (d) A newer API with 1 more key: the key is dropped.
    expect(parseDriveListResponse({ drives: [{ ...label, posts: 1200 }] })).toStrictEqual({
      drives: [label],
    });
  });

  it('TC-R1-67-08 the check refuses a wrong type', () => {
    for (const bad of [
      'General',
      5,
      { en: 'General' },
      { en: 'General', bn: 7 },
      [],
      true,
    ] as unknown[]) {
      expect(
        parseDriveListResponse({ drives: [{ ...ITEM, categoryLabel: bad }] }),
        JSON.stringify(bad),
      ).toBeNull();
    }
  });
});
