// The gallery fixtures of the layout-A components (R1-58). Each one needs the portal scope
// (`portal: true`): the gallery root is `rb-root rb-portal`.
// horizontal-stepper: the parameter `current` is `1`, `2` (default) or `5` (TC-R1-58-28 (a),
// TC-R1-58-27, TC-R1-58-28 (b)); other values give the default.
// field-grid: a card with a body paragraph and 6 fields of span 1, 1, 1, 2, 1, 3 (TC-R1-58-04 to
// TC-R1-58-06, TC-R1-58-32).
// step-card: step 2 of 5 with the draft time and "Save draft" (TC-R1-58-39). group-heading: the 2
// group headings, the first with "Edit profile" (TC-R1-58-40). read-only-field: a name, a Bengali
// name, a value of 200 characters and an empty value (TC-R1-58-41). side-column: the 2 cards
// (TC-R1-58-36). layout-a: the full frame of layout A, signed in (TC-R1-58-07, TC-R1-58-34,
// TC-R1-58-35, TC-R1-58-37).
import type { ReactElement } from 'react';
import type { EligibilityRow } from '../content/EligibilityList.js';
import { ChoiceGroup } from '../form/ChoiceGroup.js';
import { SelectField } from '../form/SelectField.js';
import { TextField } from '../form/TextField.js';
import { ApplicationStrip } from '../layout/ApplicationStrip.js';
import { FieldGrid, FieldGridItem } from '../layout/FieldGrid.js';
import { fieldSpan } from '../layout/fieldSpan.js';
import { GroupHeading } from '../layout/GroupHeading.js';
import { ReadOnlyField } from '../layout/ReadOnlyField.js';
import { type HelpLinks, SideColumn } from '../layout/SideColumn.js';
import { WorkspaceLayout } from '../layout/WorkspaceLayout.js';
import { PORTAL_ROUTES } from '../shell/routes.js';
import { languageHref } from '../text/paths.js';
import { HorizontalStepper, type StepperState } from '../layout/HorizontalStepper.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';
import type { FixtureMap } from './types.js';
import { StepCardHost } from './layout-host.js';
import { LA, S } from './sample.js';
import { portalShell } from './shell.js';

/** The states of the 5 steps and the number of the current step, for each value of `current`. */
const STEPPER: Readonly<
  Record<'1' | '2' | '5', { states: readonly StepperState[]; current: number }>
> = {
  '1': { states: ['inProgress', 'notStarted', 'notStarted', 'notStarted', 'locked'], current: 1 },
  '2': { states: ['completed', 'inProgress', 'notStarted', 'notStarted', 'locked'], current: 2 },
  '5': { states: ['completed', 'completed', 'completed', 'completed', 'inProgress'], current: 5 },
};

function stepperSteps(lang: Lang, param: string | undefined) {
  const { states, current } = param === '1' || param === '5' ? STEPPER[param] : STEPPER['2'];
  return LA.steps.map((name, index) => {
    const state = states[index] ?? 'notStarted';
    return {
      name: name[lang],
      state,
      current: index + 1 === current,
      href: state === 'completed' ? `/applications/A1/steps/${String(index + 1)}` : undefined,
    };
  });
}

function pick(lang: Lang, en: string, bn: string): string {
  return lang === 'bn' ? bn : en;
}

/** 4 synthetic districts for the select fields of layout A. */
function districts(lang: Lang): { value: string; label: string }[] {
  return [
    { value: 'bankura', label: pick(lang, 'Bankura', 'বাঁকুড়া') },
    { value: 'hooghly', label: pick(lang, 'Hooghly', 'হুগলি') },
    { value: 'howrah', label: pick(lang, 'Howrah', 'হাওড়া') },
    { value: 'nadia', label: pick(lang, 'Nadia', 'নদিয়া') },
  ];
}

/** The 6 fields of the fixture `field-grid`, with the span of their type. */
function fieldGrid(lang: Lang): ReactElement {
  return (
    <FieldGrid>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 60 })}>
        <TextField
          id="fg-name"
          label={t(lang, 'profile.field.name')}
          lang={lang}
          required
          maxLength={60}
          hint={pick(lang, 'As in your Class 10 certificate', 'দশম শ্রেণির শংসাপত্রের মতো')}
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'pick_list', options: districts(lang) })}>
        <SelectField
          id="fg-district"
          label={t(lang, 'profile.field.district')}
          lang={lang}
          required
          placeholder={t(lang, 'apply.select')}
          options={districts(lang)}
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 60 })}>
        <TextField
          id="fg-father"
          label={t(lang, 'profile.field.fatherName')}
          lang={lang}
          maxLength={60}
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 200 })}>
        <TextField
          id="fg-communication"
          label={t(lang, 'profile.field.communicationAddress')}
          lang={lang}
          maxLength={200}
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 60 })}>
        <TextField
          id="fg-mother"
          label={t(lang, 'profile.field.motherName')}
          lang={lang}
          maxLength={60}
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'address' })}>
        <TextField id="fg-line" label={t(lang, 'profile.field.line')} lang={lang} maxLength={60} />
      </FieldGridItem>
    </FieldGrid>
  );
}

/** The href of "Edit profile" in the language of the page. */
function profileHref(lang: Lang): string {
  return lang === 'bn' ? '/bn/profile#personal' : '/profile#personal';
}

/** A value of 200 characters (TC-R1-58-41 (c)): words, so that the box can wrap. */
const LONG_VALUE = 'Ward 12, '.repeat(22).concat('Kolkata').slice(0, 200);

/**
 * The 9 `profile.field.*` keys with the longest Bengali values (TC-R1-58-34): the labels of the
 * fields of `layout-a`. A label with the optional mark in its text (`profile.field.aadhaar`) is not
 * used: the field adds the mark, so the label would show it 2 times. For the same length, the key in
 * alphabetical order (`email` and `fatherName` of the 4 keys of 9 characters). Found with a one-time
 * script; test/components/SideColumn.test.tsx checks it.
 */
export const LONGEST_LABEL_KEYS = [
  'profile.field.line',
  'profile.field.railwayStation',
  'profile.field.communicationAddress',
  'profile.field.permanentAddress',
  'profile.field.name',
  'profile.field.mobile',
  'profile.field.dateOfBirth',
  'profile.field.email',
  'profile.field.fatherName',
] as const satisfies readonly MessageKey[];

/** The rows of the Eligibility check card in the language of the page. */
function eligibility(lang: Lang): EligibilityRow[] {
  return [
    {
      id: 'age',
      rule: pick(lang, LA.eligibility[0].rule, 'বয়স, ১ জানুয়ারি ২০২৬: ১৮ থেকে ২৭ বছর'),
      result: 'meets',
      value: pick(lang, LA.eligibility[0].value, 'আপনার বয়স ২৩ বছর ৪ মাস'),
    },
    {
      id: 'height',
      rule: pick(lang, LA.eligibility[1].rule, 'উচ্চতা: ১৬৭ সেমি বা বেশি'),
      result: 'fails',
      value: pick(lang, LA.eligibility[1].value, 'আপনি দিয়েছেন ১৬০ সেমি'),
    },
  ];
}

/** The links of the Help card in the language of the page. */
function helpLinks(lang: Lang): HelpLinks {
  return {
    information: languageHref(`${PORTAL_ROUTES.help}#information`, lang),
    howToApply: languageHref(PORTAL_ROUTES.how, lang),
    faq: languageHref(PORTAL_ROUTES.faq, lang),
    query: languageHref(PORTAL_ROUTES.query, lang),
  };
}

/** 4 synthetic railway stations. */
function stations(lang: Lang): { value: string; label: string }[] {
  return [
    { value: 'bandel', label: pick(lang, 'Bandel', 'ব্যান্ডেল') },
    { value: 'howrah', label: pick(lang, 'Howrah', 'হাওড়া') },
    { value: 'kharagpur', label: pick(lang, 'Kharagpur', 'খড়গপুর') },
    { value: 'sealdah', label: pick(lang, 'Sealdah', 'শিয়ালদহ') },
  ];
}

/** The 9 fields of the group "For this advertisement" of `layout-a`, with the span of their type. */
function advertisementFields(lang: Lang): ReactElement {
  const label = (key: (typeof LONGEST_LABEL_KEYS)[number]): string => t(lang, key);
  const [line, station, communication, permanent, name, mobile, birth, email, father] =
    LONGEST_LABEL_KEYS.map(label) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
  return (
    <FieldGrid>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 60 })}>
        <TextField id="la-name" label={name} lang={lang} required maxLength={60} />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'date' })}>
        <TextField
          id="la-birth"
          label={birth}
          lang={lang}
          required
          maxLength={10}
          inputMode="numeric"
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 10 })}>
        <TextField
          id="la-mobile"
          label={mobile}
          lang={lang}
          required
          type="tel"
          maxLength={10}
          inputMode="numeric"
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 60 })}>
        <TextField id="la-email" label={email} lang={lang} type="email" maxLength={60} />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 60 })}>
        <TextField id="la-father" label={father} lang={lang} required maxLength={60} />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'pick_list', options: stations(lang) })}>
        <SelectField
          id="la-station"
          label={station}
          lang={lang}
          required
          placeholder={t(lang, 'apply.select')}
          options={stations(lang)}
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 200 })}>
        <TextField id="la-permanent" label={permanent} lang={lang} required maxLength={200} />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'pick_list', control: 'radios', options: [1, 2] })}>
        <ChoiceGroup
          type="radio"
          name="la-communication"
          legend={communication}
          lang={lang}
          required
          inline
          options={[
            { value: 'same', label: pick(lang, 'Same as permanent', 'স্থায়ী ঠিকানার মতো') },
            { value: 'other', label: pick(lang, 'Other', 'অন্য') },
          ]}
        />
      </FieldGridItem>
      <FieldGridItem span={fieldSpan({ type: 'text', maxLength: 60 })}>
        <TextField id="la-line" label={line} lang={lang} maxLength={60} />
      </FieldGridItem>
    </FieldGrid>
  );
}

/** The 3 profile values of `layout-a`, read-only. */
function profileFields(lang: Lang): ReactElement {
  return (
    <FieldGrid>
      <FieldGridItem>
        <ReadOnlyField
          lang={lang}
          label={t(lang, 'profile.field.motherName')}
          value={pick(lang, 'Rina Mondal', 'রিনা মণ্ডল')}
        />
      </FieldGridItem>
      <FieldGridItem>
        <ReadOnlyField
          lang={lang}
          label={t(lang, 'profile.field.gender')}
          value={pick(lang, 'Female', 'মহিলা')}
        />
      </FieldGridItem>
      <FieldGridItem>
        <ReadOnlyField lang={lang} label={t(lang, 'profile.field.rollNumber')} value="R-2019-114" />
      </FieldGridItem>
    </FieldGrid>
  );
}

/** The post of the sample advertisement. */
function postOf(lang: Lang): string {
  return pick(lang, S.post, 'লেডি কনস্টেবল');
}

export const layoutFixtures: FixtureMap = {
  'application-strip': {
    portal: true,
    render: ({ lang }) => (
      <ApplicationStrip
        lang={lang}
        advtNo={LA.strip.advtNo}
        category={LA.strip.category[lang]}
        fee={LA.strip.fee}
        lastDate={LA.strip.lastDate}
      />
    ),
  },
  'horizontal-stepper': {
    portal: true,
    render: ({ lang, params }) => (
      <HorizontalStepper lang={lang} steps={stepperSteps(lang, params.current)} />
    ),
  },
  'field-grid': {
    portal: true,
    render: ({ lang }) => (
      <div className="rb-la-card rb-compact">
        <p data-testid="body">
          {pick(
            lang,
            'Give the details as in your certificates. You can change them until you submit.',
            'আপনার শংসাপত্রের মতো তথ্য দিন। জমা দেওয়ার আগে পর্যন্ত আপনি সেগুলি বদলাতে পারেন।',
          )}
        </p>
        {fieldGrid(lang)}
      </div>
    ),
  },
  'step-card': {
    portal: true,
    render: ({ lang }) => (
      <StepCardHost
        lang={lang}
        id="step-card"
        title={LA.steps[1][lang]}
        step={2}
        total={5}
        draftSavedAt={LA.draftSavedAt}
      >
        <p>
          {pick(lang, 'Give the details of your present service.', 'আপনার বর্তমান চাকরির তথ্য দিন।')}
        </p>
      </StepCardHost>
    ),
  },
  'group-heading': {
    portal: true,
    render: ({ lang }) => (
      <div className="rb-la-card rb-compact">
        <h2>{LA.steps[0][lang]}</h2>
        <GroupHeading
          lang={lang}
          title={t(lang, 'apply.group.profile')}
          editHref={profileHref(lang)}
        />
        <GroupHeading lang={lang} title={t(lang, 'apply.group.advertisement')} />
      </div>
    ),
  },
  'read-only-field': {
    portal: true,
    render: ({ lang }) => (
      <div className="rb-la-card rb-compact">
        <FieldGrid>
          <FieldGridItem>
            <ReadOnlyField lang={lang} label={pick(lang, 'Name', 'নাম')} value={S.candidate.name} />
          </FieldGridItem>
          <FieldGridItem>
            <ReadOnlyField
              lang={lang}
              label={pick(lang, 'Name', 'নাম')}
              value={S.candidate.nameBn}
            />
          </FieldGridItem>
          <FieldGridItem span={3}>
            <ReadOnlyField
              lang={lang}
              label={t(lang, 'profile.field.permanentAddress')}
              value={LONG_VALUE}
            />
          </FieldGridItem>
          <FieldGridItem>
            <ReadOnlyField lang={lang} label={t(lang, 'profile.field.aadhaar')} value="" />
          </FieldGridItem>
        </FieldGrid>
      </div>
    ),
  },
  'side-column': {
    portal: true,
    render: ({ lang }) => (
      <SideColumn lang={lang} eligibility={eligibility(lang)} help={helpLinks(lang)} />
    ),
  },
  'layout-a': {
    fullPage: true,
    render: ({ lang, params, path }) =>
      portalShell(
        { lang, params: { ...params, signedIn: '1' }, path },
        <>
          <nav aria-label={t(lang, 'frame.breadcrumb')}>
            <ol className="rb-breadcrumb rb-compact">
              <li>
                <a href={languageHref(PORTAL_ROUTES.dashboard, lang)}>{t(lang, 'nav.dashboard')}</a>
              </li>
              <li>
                <a href={languageHref(PORTAL_ROUTES.applications, lang)}>
                  {t(lang, 'nav.applications')}
                </a>
              </li>
              <li aria-current="page">{postOf(lang)}</li>
            </ol>
          </nav>
          <div className="rb-la-title">
            <h1>{postOf(lang)}</h1>
            <ApplicationStrip
              lang={lang}
              advtNo={LA.strip.advtNo}
              category={LA.strip.category[lang]}
              fee={LA.strip.fee}
              lastDate={LA.strip.lastDate}
            />
          </div>
          <HorizontalStepper lang={lang} steps={stepperSteps(lang, '2')} />
          <WorkspaceLayout
            side={<SideColumn lang={lang} eligibility={eligibility(lang)} help={helpLinks(lang)} />}
          >
            <StepCardHost
              lang={lang}
              id="step"
              title={LA.steps[1][lang]}
              step={2}
              total={5}
              draftSavedAt={LA.draftSavedAt}
            >
              <GroupHeading
                lang={lang}
                title={t(lang, 'apply.group.profile')}
                editHref={languageHref('/profile#personal', lang)}
              />
              {profileFields(lang)}
              <GroupHeading lang={lang} title={t(lang, 'apply.group.advertisement')} />
              {advertisementFields(lang)}
            </StepCardHost>
          </WorkspaceLayout>
        </>,
        'applications',
      ),
  },
};
