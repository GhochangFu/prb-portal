// @vitest-environment jsdom
// The icons of the text boxes of the portal (R1-96, owner decision 7 of 2026-12-22): 1 icon for
// the type of the content, none when the type is not clear, and none in the console. The values
// are invented.
import { Icon, type IconName } from '@prb/ui';
import { cleanup, render, screen } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cloneElement, createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The lists of the states, districts and police stations: they do not load, except in the test of
// the police station.
const noList = (): Promise<unknown> => new Promise(() => undefined);
let masters: (path: string) => Promise<unknown> = noList;

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock('../lib/candidate-api.client', () => ({
  saveSection: vi.fn(),
  loadMasters: (path: string) => masters(path),
}));

const { LogInForm } = await import('../components/account/LogInForm.js');
const { ResetFlow } = await import('../components/account/ResetFlow.js');
const { SignUpFlow } = await import('../components/account/SignUpFlow.js');
const { ContactChangeFlow } = await import('../components/account/ContactChangeFlow.js');
const { PersonalForm } = await import('../components/profile/PersonalForm.js');
const { AddressForm } = await import('../components/profile/AddressForm.js');
const { AadhaarForm } = await import('../components/profile/AadhaarForm.js');
const { FieldControl } = await import('../components/apply/FieldControl.js');

afterEach(() => {
  cleanup();
  masters = noList;
});

const NAMES: readonly IconName[] = [
  'user',
  'phone',
  'mail',
  'key',
  'calendar',
  'card',
  'pin',
  'house',
  'shield',
  'hash',
  'search',
];
const SHAPES = new Map(
  NAMES.map((name) => [
    renderToStaticMarkup(createElement(Icon, { name })).replace(/^<svg[^>]*>|<\/svg>$/g, ''),
    name,
  ]),
);

function nameOf(svg: Element | null | undefined): IconName | 'unknown' | null {
  if (svg === null || svg === undefined) return null;
  return SHAPES.get(svg.innerHTML) ?? 'unknown';
}

/** The icon before each text box, by the ID of the box. */
function iconsOf(node: ReactElement): Record<string, string | null> {
  const { container } = render(node);
  const out: Record<string, string | null> = {};
  for (const input of container.querySelectorAll<HTMLInputElement>('input.rb-input')) {
    out[input.id] = nameOf(input.previousElementSibling?.querySelector('svg'));
  }
  return out;
}

/** The icon of each locked value, by its label. */
function lockedIcons(node: ReactElement): Record<string, string | null> {
  const { container } = render(node);
  const out: Record<string, string | null> = {};
  for (const field of container.querySelectorAll('.rb-rofield')) {
    const icons = field.querySelectorAll('.rb-rofield-value svg');
    const label = field.querySelector('.rb-label')?.textContent ?? '';
    out[label] = icons.length > 1 ? nameOf(icons[0]) : null;
  }
  return out;
}

const PERSONAL = {
  name: 'TEST CANDIDATE',
  dateOfBirth: '2003-08-14',
  fatherName: null,
  motherName: null,
  gender: null,
  category: null,
  community: null,
  obcCommunity: null,
  maritalStatus: null,
  husbandName: null,
  religion: null,
  religionOther: null,
} as never;

describe('the icons of the portal screens', () => {
  it('TC-R1-96-49 the account forms', () => {
    expect(iconsOf(createElement(LogInForm, { lang: 'en' } as never))).toEqual({
      login: 'user',
      password: 'key',
    });
    cleanup();
    expect(
      iconsOf(createElement(ResetFlow, { lang: 'en', maxTries: 5, helpline: '' } as never)),
    ).toEqual({
      login: 'user',
      // R1-159: the date of birth.
      'dob-day': 'calendar',
      'dob-month': null,
      'dob-year': null,
    });
    cleanup();
    expect(
      iconsOf(
        createElement(SignUpFlow, { lang: 'en', maxTries: 5, now: () => new Date() } as never),
      ),
    ).toEqual({
      name: 'user',
      'dob-day': 'calendar',
      'dob-month': null,
      'dob-year': null,
      mobile: 'phone',
    });
  });

  it('TC-R1-96-49 the form for a new mobile number and a new e-mail address', () => {
    for (const [channel, icon] of [
      ['sms', 'phone'],
      ['email', 'mail'],
    ] as const) {
      const node = createElement(ContactChangeFlow, {
        lang: 'en',
        channel,
        current: 'x',
        maxTries: 5,
      } as never);
      expect(Object.values(iconsOf(node)), channel).toEqual([icon]);
      cleanup();
    }
  });

  it('TC-R1-96-49 the forms of the profile', () => {
    const state = { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true };
    const personal = createElement(PersonalForm, {
      lang: 'en',
      version: 1,
      personal: PERSONAL,
      permanentState: state,
    } as never);
    expect(iconsOf(personal)).toMatchObject({
      // R1-152: fields until the first submitted application.
      name: 'user',
      'dateOfBirth-day': 'calendar',
      fatherName: 'user',
      motherName: 'user',
    });
    cleanup();
    const submitted = [{ name: 'Test Drive 2026', applicationNo: 'ER26000005' }];
    const locked = cloneElement(personal, {
      applications: { submitted, inProgress: [] },
    } as never);
    expect(lockedIcons(locked)).toMatchObject({
      "Candidate's name": 'user',
      'Date of birth': 'calendar',
      'State of permanent residence': 'pin',
    });
    cleanup();
    const address = iconsOf(
      createElement(AddressForm, {
        lang: 'en',
        version: 1,
        address: { permanent: null, communication: null, sameAsPermanent: false },
      } as never),
    );
    expect(address).toMatchObject({
      'permanent-line': 'house',
      'permanent-pinCode': 'pin',
      'permanent-postOffice': null,
      'permanent-railwayStation': null,
    });
    cleanup();
    // The type of this number is not in the list of the owner.
    expect(
      Object.values(
        iconsOf(createElement(AadhaarForm, { lang: 'en', version: 1, remove: false } as never)),
      ),
    ).toEqual([null]);
  });

  it('TC-R1-96-49 the police station: a shield on the text box, no icon on the list', async () => {
    const state = (code: string, nameEn: string) => ({ code, nameEn, nameBn: nameEn });
    masters = (path) =>
      Promise.resolve(
        path === 'states' ? [state('IN-JH', 'Jharkhand'), state('IN-WB', 'West Bengal')] : [],
      );
    const form = (stateCode: string) =>
      createElement(AddressForm, {
        lang: 'en',
        version: 1,
        address: {
          permanent: {
            line: '1 Test Road',
            state: state(stateCode, 'State'),
            district: null,
            policeStation: null,
            districtName: 'TEST DISTRICT',
            policeStationName: 'TEST STATION',
            postOffice: 'TEST',
            pinCode: '700001',
            railwayStation: 'TEST',
          },
          communication: null,
          sameAsPermanent: true,
        },
      } as never);
    const { container } = render(form('IN-JH'));
    const box = await screen.findByDisplayValue('TEST STATION');
    expect(box.id).toBe('permanent-policeStationName');
    expect(nameOf(box.previousElementSibling?.querySelector('svg'))).toBe('shield');
    const district = container.querySelector('#permanent-districtName');
    expect(district).not.toBeNull();
    expect(nameOf(district?.previousElementSibling?.querySelector('svg'))).toBeNull();
    cleanup();
    // In West Bengal the police station is a list: it has only its arrow.
    const list = render(form('IN-WB')).container;
    await vi.waitFor(() => {
      expect(list.querySelector('#permanent-policeStationCode')).not.toBeNull();
    });
    expect(list.querySelector('#permanent-policeStationName')).toBeNull();
    const parts = list.querySelector('#permanent-policeStationCode')?.closest('.rb-field');
    const icons = [...(parts?.querySelectorAll('svg') ?? [])].map(nameOf);
    expect(icons).not.toContain('shield');
    expect(parts?.querySelector('.rb-ctl-lead')).toBeNull();
  });

  it('TC-R1-96-49 the application form: a date has the calendar, no other box has an icon', () => {
    const label = { en: 'Label', bn: 'লেবেল' };
    const view = { fromProfile: [], values: {}, allowedOptions: {} };
    const field = (type: string, extra: object) =>
      createElement(FieldControl, {
        lang: 'en',
        view,
        error: undefined,
        field: { id: 'x', type, required: true, label, ...extra },
      } as never);
    expect(iconsOf(field('date', {}))).toEqual({
      'x-day': 'calendar',
      'x-month': null,
      'x-year': null,
    });
    cleanup();
    expect(iconsOf(field('text', { maxLength: 20 }))).toEqual({ x: null });
    cleanup();
    expect(iconsOf(field('number', { decimals: 0 }))).toEqual({ x: null });
  });

  it('TC-R1-96-49 the application form: a locked date of the profile has the calendar', () => {
    const label = { en: 'Label', bn: 'লেবেল' };
    const shapes = (type: string, value: string): string[] => {
      cleanup();
      const { container } = render(
        createElement(FieldControl, {
          lang: 'en',
          view: { fromProfile: ['x'], values: { x: value }, allowedOptions: {} },
          error: undefined,
          field: { id: 'x', type, required: true, label },
        } as never),
      );
      expect(container.querySelector('input')).toBeNull();
      return Array.from(container.querySelectorAll('#x svg'), (svg) => svg.innerHTML);
    };
    const { container } = render(createElement(Icon, { name: 'calendar' }));
    const calendar = container.querySelector('svg')?.innerHTML;
    expect(calendar).toBeTruthy();
    expect(shapes('date', '2003-08-14')).toContain(calendar);
    expect(shapes('text', 'ANANYA MONDAL')).not.toContain(calendar);
  });
});

/** The .tsx files under a folder of the repository. */
function sources(folder: string): [string, string][] {
  const root = join(process.cwd(), '../..', folder);
  return readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.tsx') && !/node_modules|\.next|test/.test(name))
    .map((name) => [name, readFileSync(join(root, name), 'utf8')]);
}

describe('the password boxes', () => {
  it('TC-R1-96-49 each password box of the portal has the key and the show-password button', () => {
    let boxes = 0;
    for (const [name, text] of sources('apps/portal/components')) {
      for (const tag of text.match(/<TextField\b[^]*?\/>/g) ?? []) {
        if (!tag.includes('type="password"')) continue;
        boxes += 1;
        expect(tag, name).toContain('icon="key"');
        expect(tag, name).toMatch(/\n\s+showPassword\n/);
      }
    }
    expect(boxes).toBe(5);
  });

  it('TC-R1-96-49 the console has no field icon and no show-password button', () => {
    for (const folder of ['apps/console/components', 'apps/console/app']) {
      for (const [name, text] of sources(folder)) {
        for (const tag of text.match(/<(TextField|DateOfBirth)\b[^]*?\/>/g) ?? []) {
          expect(tag, name).not.toMatch(/\bicon\b|showPassword/);
        }
      }
    }
  });
});
