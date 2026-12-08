// The gallery fixture of the form-step frame (Task 5): form-step-frame.
// Parameters: `current` (1 to 5, default 2; default 5 when locked) and `locked` (`1`).
// Task 9 changes the child panel to `FormSection`.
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
          <section className="rb-panel" aria-labelledby="fixture-step-title">
            <div className="rb-panel-head">
              <h2 id="fixture-step-title">
                {t(lang, FORM_STEP_KEYS[current - 1] ?? 'frame.step2')}
              </h2>
            </div>
            <div className="rb-panel-body">
              <p>{text.body}</p>
            </div>
            <div className="rb-panel-foot">
              <a className="rb-btn rb-btn-tertiary rb-back" href={href('/apply/step-1')}>
                {text.back}
              </a>
              <button className="rb-btn rb-btn-primary" type="button">
                {text.save}
              </button>
            </div>
          </section>
        </FormStepFrame>
      );
    },
  },
};
