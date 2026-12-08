// The gallery fixture of the form-step frame (Task 5): form-step-frame.
// Parameters: `current` (1 to 5, default 2; default 5 when locked) and `locked` (`1`).
// The child is a `FormSection` with the back link and `Save and continue` (TC-R1-38-40).
import { FormSection } from '../form/FormSection.js';
import { FORM_STEP_KEYS, FormStepFrame } from '../frame/FormStepFrame.js';
import { loadSiteSettings } from '../text/site-settings.js';
import { languageHref } from '../text/paths.js';
import { t } from '../text/i18n.js';
import type { Lang } from '../text/i18n.js';
import type { FixtureMap } from './types.js';
import { S, TEST_SETTINGS } from './sample.js';

/** The sample texts of the fixture that are not keys of the translation files. */
const SAMPLE: Readonly<
  Record<
    Lang,
    {
      title: string;
      drive: string;
      crumb: string;
      post: string;
      help: string;
      body: string;
      back: string;
      save: string;
    }
  >
> = {
  en: {
    title: 'Apply for Lady Constable, 2026',
    drive: 'Constable 2026',
    crumb: 'Application',
    post: S.post,
    help: 'Check each answer before you submit.',
    body: 'The fields of the step come here.',
    back: 'Back to personal details',
    save: 'Save and continue',
  },
  bn: {
    title: 'মহিলা কনস্টেবল, ২০২৬-এর আবেদন',
    drive: 'কনস্টেবল ২০২৬',
    crumb: 'আবেদন',
    post: 'মহিলা কনস্টেবল',
    help: 'জমা দেওয়ার আগে প্রতিটি উত্তর দেখে নিন।',
    body: 'ধাপের তথ্যগুলি এখানে থাকবে।',
    back: 'ব্যক্তিগত তথ্যে ফিরে যান',
    save: 'সংরক্ষণ করে এগিয়ে যান',
  },
};

const SETTINGS = { ...loadSiteSettings(), ...TEST_SETTINGS };

export const frameFixtures: FixtureMap = {
  'form-step-frame': {
    render: ({ lang, params }) => {
      const locked = params.locked === '1';
      const current = params.current === undefined ? (locked ? 5 : 2) : Number(params.current);
      const text = SAMPLE[lang];
      const href = (path: string): string => languageHref(path, lang);
      return (
        <FormStepFrame
          lang={lang}
          current={current}
          locked={locked}
          stepHrefs={[1, 2, 3, 4, 5].map((k) => href(`/apply/step-${String(k)}`))}
          title={text.title}
          breadcrumb={[
            { label: t(lang, 'nav.dashboard'), href: href('/dashboard') },
            { label: text.drive, href: href('/advertisements/wbp-con-26') },
            { label: text.crumb },
          ]}
          applicationNo={S.applicationNumber}
          summary={{
            post: text.post,
            advtNo: S.advertisement,
            category: S.category,
            fee: S.fee,
            lastDate: S.lastDate,
          }}
          help={text.help}
          settings={SETTINGS}
        >
          <FormSection
            title={t(lang, FORM_STEP_KEYS[current - 1] ?? 'frame.step2')}
            lang={lang}
            id="fixture-step"
            backHref={href('/apply/step-1')}
            backLabel={text.back}
            primaryLabel={text.save}
          >
            <p>{text.body}</p>
          </FormSection>
        </FormStepFrame>
      );
    },
  },
};
