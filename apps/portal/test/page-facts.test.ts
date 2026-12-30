// R1-104: a fact in a help or policy text is equal to the constant or to the default setting of the
// product. When a default changes, change the text and ask the Board about a policy text.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PASSWORD_MIN } from '@prb/accounts/password';
import { DEVICE_COOKIE_MAX_AGE_SECONDS } from '@prb/bot-check';
import { loadOtpConfig } from '@prb/notify';
import { loadSiteSettings, resolveDisplayPost, t, TEXT_SIZES, THEMES } from '@prb/ui';
import { describe, expect, it } from 'vitest';
import accountBn from '../i18n/account.bn.json' with { type: 'json' };
import account from '../i18n/account.en.json' with { type: 'json' };
import { partsOf, textValues } from '../lib/text-values.js';
import { committedTexts, type Block, type TextName } from '../lib/page-texts.js';
import { textSettings } from '../lib/portal-env.js';

const TEXTS = committedTexts();
const root = new URL('../../../', import.meta.url);
const read = (path: string): string => readFileSync(fileURLToPath(new URL(path, root)), 'utf8');

/** A text with the values of the default settings. */
function filled(text: string): string {
  const values = textValues(loadSiteSettings(), textSettings(), 'en');
  return partsOf(text)
    .map((part) => ('name' in part ? values[part.name] : part.text))
    .join('');
}

function answer(start: string): string {
  const blocks: Block[] = TEXTS.help.en.sections.flatMap((section) => [...section.blocks]);
  const all = blocks.flatMap((b) => (typeof b === 'object' && 'questions' in b ? b.questions : []));
  const found = all.filter((q) => q.question.startsWith(start));
  expect(found, start).toHaveLength(1);
  return filled(found[0]?.answer ?? '');
}

function section(name: TextName, id: string): string {
  const found = TEXTS[name].en.sections.find((s) => s.id === id);
  expect(found, `${name} ${id}`).toBeDefined();
  return filled(JSON.stringify(found));
}

describe('the facts of the texts', () => {
  it('TC-R1-104-32 the times and the limit of the codes', () => {
    const otp = loadOtpConfig({
      NODE_ENV: 'test',
      OTP_HMAC_KEY: 'x'.repeat(32),
      NOTIFY_JOB_KEY: Buffer.alloc(32).toString('base64'),
    });
    const text = answer('I did not get the OTP');
    expect(otp.resendCooldownSeconds).toBe(60);
    expect(text).toContain('Wait 1 minute, then');
    expect(text).toContain(`A code is valid for ${String(otp.otpTtlSeconds / 60)} minutes.`);
    expect(otp.recipientWindowSeconds).toBe(3600);
    // TC-R1-122-18
    expect(text).toContain(
      `at most ${String(otp.recipientLimit)} codes in 1 hour, ` +
        `and at most ${String(otp.recipientDayLimit)} codes in a day.`,
    );
  });

  it('TC-R1-104-33 the password, the session, the cookies and the display settings', () => {
    expect(answer('Which password')).toContain(`at least ${String(PASSWORD_MIN)} characters`);
    const idle = `${String(textSettings().sessionIdleSeconds / 60)} minutes with no activity`;
    const longest = `${String(textSettings().sessionAbsoluteSeconds / 3600)} hours`;
    const cookies = section('privacy', 'cookies');
    for (const text of [answer('Why did the portal log me out'), cookies]) {
      expect(text).toContain(idle);
      expect(text).toContain(longest);
    }
    const days = String(textSettings().loginTrustSeconds / 86400);
    expect(cookies).toContain(`It stays for ${days} days.`);
    expect(DEVICE_COOKIE_MAX_AGE_SECONDS).toBe(365 * 86400);
    expect(cookies).toContain('It stays for up to 1 year.');
    expect(cookies).toContain('until you close the browser');
    const { setCookies } = resolveDisplayPost(
      { theme: 'dark', size: '120', returnTo: '/' },
      { secure: true },
    );
    expect(setCookies).toHaveLength(2);
    expect(setCookies.join('\n')).not.toMatch(/max-age|expires/i);

    const names = [
      t('en', 'shell.themeLight'),
      t('en', 'shell.themeDark'),
      t('en', 'shell.themeContrast'),
    ];
    expect(names).toHaveLength(THEMES.length);
    expect(JSON.stringify(TEXTS.accessibility.en)).toContain(
      `${String(TEXT_SIZES.length)} text sizes and ${String(THEMES.length)} colour themes: ` +
        `${String(names[0])}, ${String(names[1])} and ${String(names[2])}.`,
    );
  });

  it('TC-R1-104-42 the names of the controls are those of the screens', () => {
    const forgot = answer('I forgot my password');
    expect(forgot).toContain(`"${account['account.logIn.forgot']}"`);
    const change = answer('How can I change my mobile');
    expect(change).toContain(`"${account['account.contact.changeMobile']}"`);
    expect(change).toContain(`"${account['account.contact.changeEmail']}"`);
    const lost = answer('I do not have my old mobile number');
    expect(lost).toContain(`"${t('en', 'contactRequest.title')}"`);
    expect(lost).toContain(`"${t('en', 'contactRequest.send')}"`);
    const submitted = answer('How do I know that my application');
    expect(submitted).toContain(`"${t('en', 'submitted.title')}"`);
    expect(submitted).toContain(`"${t('en', 'nav.applications')}"`);
    expect(submitted).toContain(`"${t('en', 'status.submitted')}"`);
  });

  it('TC-R1-104-45 the answer about a lost number names the page and the button', () => {
    expect(answer('I do not have my old mobile number')).toMatch(
      /they open a request\. .*"Confirm a contact change".*"Send the codes".*some days/,
    );
  });

  it('TC-R1-153-82 the category answer names the format of the EWS certificate', () => {
    const text = answer('My permanent residence is not in West Bengal. Which category');
    expect(text).toContain('Only Unreserved (UR).');
    expect(text).toContain('Annexure-C');
    expect(text).toMatch(/Annexure-D\) or from another state is not valid/);
  });

  it('TC-R1-153-83 the name is as in the Madhyamik admit card or certificate (was TC-R1-104-46)', () => {
    const card = 'Madhyamik admit card or certificate';
    expect(answer('How must I write my name')).toContain(`Write it as in your ${card},`);
    expect(t('en', 'profile.hint.name')).toBe(`As in your ${card}`);
    expect(account['account.signUp.details.intro']).toContain(`as in your ${card}.`);
    const cardBn = 'মাধ্যমিকের অ্যাডমিট কার্ডে বা শংসাপত্রে যেমন আছে';
    expect(t('bn', 'profile.hint.name')).toBe(cardBn);
    expect(accountBn['account.signUp.details.intro']).toContain(cardBn);
    const texts = ['apps/portal/i18n', 'packages/ui/i18n', 'apps/portal/content/texts'].flatMap(
      (dir) => readdirSync(fileURLToPath(new URL(dir, root))).map((file) => read(`${dir}/${file}`)),
    );
    expect(texts.length).toBeGreaterThan(10);
    // R1-153: no text about the name or the date of birth has only the admit card.
    for (const text of texts) {
      expect(text).not.toMatch(/Madhyamik admit card(?! or certificate)/);
      expect(text).not.toMatch(/অ্যাডমিট কার্ডে যেমন/);
      expect(text).not.toMatch(/form 3/i);
    }
    for (const text of texts)
      expect(text).not.toMatch(/(Madhyamik|মাধ্যমিক) (certificate|শংসাপত্র)/i);
  });

  it('TC-R1-104-47 no correction is possible after the edit window', () => {
    const text = answer('I found an error after the edit window closed');
    expect(text).toContain('No correction is possible after the edit window closes.');
    expect(text).toContain('Only the Board can decide later to open one more edit window');
    expect(text).toContain('different for each recruitment');
    expect(text).toContain(
      'So check the preview before you submit, and use the edit window if there is one.',
    );
    expect(text).not.toMatch(/caste|category|community|request/i);
    const query = section('help', 'query');
    expect(query).toContain('Problem with an upload');
    expect(query).not.toMatch(/category/i);
  });

  it('TC-R1-104-52 the policy names the device and the messages that the portal keeps', () => {
    expect(read('apps/api/src/audit/request-audit.ts')).toContain("req.get('user-agent')");
    expect(JSON.stringify(TEXTS.privacy.en)).toContain(
      'IP address, type of browser and device, time of a log-in or a request, and records of changes',
    );
    expect(section('privacy', 'how-long-we-keep-it')).toContain('the messages that we sent to you');
  });

  it('TC-R1-104-34 the data is kept for 10 years, in the policy and in the design', () => {
    expect(section('privacy', 'how-long-we-keep-it')).toContain(
      'We keep the data of an application, the messages that we sent to you, and the records of changes, for 10 years after the end of the recruitment.',
    );
    const design = read('docs/superpowers/specs/2026-12-05-prb-portal-design.md');
    const lines = design.split('\n');
    const retention = design.slice(design.indexOf('5. **Retention.**')).split('\n\n')[0] ?? '';
    const messages = design.slice(
      design.indexOf('The worker writes one row of `notification_log`'),
    );
    const row = lines.find((line) => line.startsWith('| 3 ')) ?? '';
    for (const part of [retention, messages.split('\n\n')[0] ?? '', row]) {
      expect(part).toMatch(/10\s+years/);
      expect(part).toContain('2026-12-24');
      expect(part).not.toMatch(/is an open item|is open item/);
    }
  });
});
