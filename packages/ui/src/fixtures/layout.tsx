// The gallery fixtures of the layout-A components (R1-58). Each one needs the portal scope
// (`portal: true`): the gallery root is `rb-root rb-portal`.
// horizontal-stepper: the parameter `current` is `1`, `2` (default) or `5` (TC-R1-58-28 (a),
// TC-R1-58-27, TC-R1-58-28 (b)); other values give the default.
// field-grid: a card with a body paragraph and 6 fields of span 1, 1, 1, 2, 1, 3 (TC-R1-58-04 to
// TC-R1-58-06, TC-R1-58-32).
// step-card: step 2 of 5 with the draft time and "Save draft" (TC-R1-58-39). group-heading: the 2
// group headings, the first with "Edit profile" (TC-R1-58-40). read-only-field: a name, a Bengali
// name, a value of 200 characters and an empty value (TC-R1-58-41).
import type { ReactElement } from 'react';
import { SelectField } from '../form/SelectField.js';
import { TextField } from '../form/TextField.js';
import { ApplicationStrip } from '../layout/ApplicationStrip.js';
import { FieldGrid, FieldGridItem } from '../layout/FieldGrid.js';
import { fieldSpan } from '../layout/fieldSpan.js';
import { GroupHeading } from '../layout/GroupHeading.js';
import { ReadOnlyField } from '../layout/ReadOnlyField.js';
import { HorizontalStepper, type StepperState } from '../layout/HorizontalStepper.js';
import { type Lang, t } from '../text/i18n.js';
import type { FixtureMap } from './types.js';
import { StepCardHost } from './layout-host.js';
import { LA, S } from './sample.js';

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
};
