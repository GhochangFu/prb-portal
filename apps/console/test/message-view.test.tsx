// The checks of the form and the results of the page Messages (R1-114), rendered on the server with
// no browser.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessageResults } from '../components/messages/MessageResults.js';
import { MESSAGES_TEXT } from '../lib/message-text.js';
import {
  FIELD_KIND,
  FIELD_VALUE,
  validateMessageSearch,
  type MessageAnswerView,
  type MessageItemView,
} from '../lib/message-view.js';

const SHOWN: MessageItemView = {
  id: '1',
  queuedAt: '2026-12-28T06:25:00.000Z',
  finishedAt: '2026-12-28T06:25:01.000Z',
  channel: 'email',
  templateCode: 'application_complete_email_en',
  recipient: 'a1***@example.test',
  status: 'sent',
  provider: 'fake',
  providerMessageId: 'fake-1',
  errorCode: null,
  subject: 'Application complete',
  text: 'Your application for Sub-Inspector is complete.',
  textState: 'shown',
  codeEndsAt: null,
};
const LIVE: MessageItemView = {
  ...SHOWN,
  id: '2',
  channel: 'sms',
  templateCode: 'otp_registration_sms',
  recipient: '98******01',
  subject: null,
  text: null,
  textState: 'code_live',
  codeEndsAt: '2026-12-28T06:36:00.000Z',
};
const answer = (
  items: MessageItemView[],
  change: Partial<MessageAnswerView> = {},
): MessageAnswerView => ({ kind: 'mobile', applicationFound: null, more: false, items, ...change });
const html = (value: MessageAnswerView): string =>
  renderToStaticMarkup(<MessageResults answer={value} />);

// The largest e-mail address is 254 characters (64, the @, then labels of at most 63).
const longEmail = (length: number): string => {
  const labels = `${'a'.repeat(64)}@${'d'.repeat(63)}.${'e'.repeat(63)}.`;
  return `${labels}${'f'.repeat(length - labels.length - 3)}.in`;
};

describe('the form of the page Messages', () => {
  it('TC-R1-114-34 the checks of the 3 values, with no value in an error text', () => {
    const right: [string, string, string][] = [
      ['mobile', '9876500001', '9876500001'],
      ['mobile', '+91 98765-00001', '9876500001'],
      ['mobile', '919876500001', '9876500001'],
      ['mobile', '09876500001', '9876500001'],
      ['email', '  A1@Example.TEST ', 'a1@example.test'],
      ['email', longEmail(254), longEmail(254)],
      ['application_no', '  ks26000001 ', 'KS26000001'],
      ['application_no', 'KS2600000001', 'KS2600000001'],
    ];
    for (const [kind, value, normal] of right) {
      expect(validateMessageSearch({ kind, value }), value).toEqual({
        ok: true,
        body: { kind, value: normal },
      });
    }
    const bad: [string, string][] = [
      ['mobile', '987650000'],
      ['mobile', '98765000011'],
      ['mobile', '5876500001'],
      ['mobile', '৯৮৭৬৫০০০০১'],
      ['mobile', `9876500001${' '.repeat(11)}`],
      ['email', 'a1'],
      ['email', 'a1@'],
      ['email', longEmail(255)],
      ['application_no', 'KS2700000'],
      ['application_no', 'KS27000000001'],
    ];
    for (const [kind, value] of bad) {
      const empty = validateMessageSearch({ kind, value: '   ' });
      expect(empty).toEqual({
        ok: false,
        errors: [{ field: FIELD_VALUE, message: MESSAGES_TEXT.enterText }],
      });
      const checked = validateMessageSearch({ kind, value });
      if (checked.ok) throw new Error(`${kind} ${value} is accepted`);
      expect(checked.errors.map((error) => error.field)).toEqual([FIELD_VALUE]);
      expect(checked.errors[0]?.message).not.toBe(MESSAGES_TEXT.enterText);
      expect(checked.errors[0]?.message).not.toContain(value.trim());
    }
    for (const kind of ['', 'name_dob', 'toString']) {
      expect(validateMessageSearch({ kind, value: '9876500001' })).toEqual({
        ok: false,
        errors: [{ field: FIELD_KIND, message: MESSAGES_TEXT.chooseKind }],
      });
    }
  });
});

describe('the results of the page Messages', () => {
  it('TC-R1-114-35 each state of a text has its own words', () => {
    const page = html(
      answer(
        [
          SHOWN,
          LIVE,
          { ...LIVE, id: '3', codeEndsAt: null },
          { ...SHOWN, id: '4', subject: null, text: null, textState: 'not_saved' },
          {
            ...LIVE,
            id: '5',
            status: 'failed',
            errorCode: 'provider_refused',
            providerMessageId: null,
          },
        ],
        { more: true },
      ),
    );
    expect(page).toContain('Your application for Sub-Inspector is complete.');
    expect(page).toContain('Application complete');
    expect(page).toContain(MESSAGES_TEXT.codeLiveUntil('28 Dec 2026, 12:06:00 IST'));
    expect(page).toContain(MESSAGES_TEXT.codeLive);
    expect(page).toContain(MESSAGES_TEXT.notSaved);
    const texts = [
      MESSAGES_TEXT.codeLive,
      MESSAGES_TEXT.codeLiveUntil('x'),
      MESSAGES_TEXT.notSaved,
    ];
    expect(new Set(texts).size).toBe(3);
    expect(page).toContain('Failed');
    expect(page).toContain('provider_refused');
    expect(page).toContain('28 Dec 2026, 11:55:00 IST');
    expect(page).not.toMatch(/null|undefined/);
    expect(page).toContain(MESSAGES_TEXT.more);
    expect(html(answer([SHOWN]))).not.toContain(MESSAGES_TEXT.more);

    const none = html(answer([]));
    const unknown = html(answer([], { kind: 'application_no', applicationFound: false }));
    const known = html(answer([], { kind: 'application_no', applicationFound: true }));
    expect(none).toContain(MESSAGES_TEXT.emptyTitle);
    expect(known).toContain(MESSAGES_TEXT.emptyTitle);
    expect(unknown).toContain(MESSAGES_TEXT.unknownTitle);
    expect(unknown).not.toContain(MESSAGES_TEXT.emptyTitle);
  });

  it('TC-R1-114-36 a message shows as text, never as HTML', () => {
    const attack = '<img src=x onerror=alert(1)>';
    const escaped = '&lt;img src=x onerror=alert(1)&gt;';
    const page = html(
      answer([
        {
          ...SHOWN,
          subject: attack,
          text: attack,
          templateCode: attack,
          providerMessageId: attack,
          errorCode: attack,
        },
        { ...SHOWN, id: '2', text: 'See https://prb.example.test/x\nপশ্চিমবঙ্গ পুলিশ' },
      ]),
    );
    expect(page.split(escaped)).toHaveLength(6);
    expect(page).not.toMatch(/<img|<script|<a /);
    expect(page).toContain('See https://prb.example.test/x\nপশ্চিমবঙ্গ পুলিশ');
  });
});
