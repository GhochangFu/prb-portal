// The gallery fixtures of the form fields (Task 6): text-field, select-field, choice-group,
// date-of-birth, otp-input, file-upload, form-section, error-summary, form-fields.
// The sample texts come in English and Bengali; the values are synthetic.
import type { ReactElement } from 'react';
import { ChoiceGroup } from '../form/ChoiceGroup.js';
import { DateOfBirth } from '../form/DateOfBirth.js';
import { ErrorSummary } from '../form/ErrorSummary.js';
import { FileUpload, type FileUploadState } from '../form/FileUpload.js';
import { FormSection } from '../form/FormSection.js';
import { OtpInput } from '../form/OtpInput.js';
import { SelectField } from '../form/SelectField.js';
import { TextField } from '../form/TextField.js';
import { Button } from '../primitives/Button.js';
import type { IconName } from '../primitives/Icon.js';
import type { Lang } from '../text/i18n.js';
import { STEPS } from './sample.js';
import type { FixtureMap } from './types.js';

/** The 23 districts of West Bengal, in alphabetical order. */
const DISTRICTS = [
  'Alipurduar',
  'Bankura',
  'Birbhum',
  'Cooch Behar',
  'Dakshin Dinajpur',
  'Darjeeling',
  'Hooghly',
  'Howrah',
  'Jalpaiguri',
  'Jhargram',
  'Kalimpong',
  'Kolkata',
  'Malda',
  'Murshidabad',
  'Nadia',
  'North 24 Parganas',
  'Paschim Bardhaman',
  'Paschim Medinipur',
  'Purba Bardhaman',
  'Purba Medinipur',
  'Purulia',
  'South 24 Parganas',
  'Uttar Dinajpur',
].map((d) => ({ value: d, label: d }));

const POLICE_STATIONS = ['Asansol (North)', 'Asansol (South)', 'Durgapur', 'Kulti'].map((p) => ({
  value: p,
  label: p,
}));

/** The categories of the Board, in its order. */
const CATEGORIES = ['General (Unreserved)', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'].map((c) => ({
  value: c,
  label: c,
}));

const UPLOAD_STATES: readonly FileUploadState[] = [
  'empty',
  'dragover',
  'uploading',
  'done',
  'error',
];

const AGE = 'Your age on 1 January 2027: 23 years 4 months 18 days';
const PHOTO_SPEC = ['JPG, 10 to 50 KB, 3.5 × 4.5 cm, white background, taken in the last 3 months'];
const SIGN_SPEC = ['JPG, 10 to 30 KB, black ink on white paper'];
const DOC_SPEC = ['PDF, up to 500 KB'];
const CERTIFICATE = { name: 'obc-a-certificate.pdf', size: 421888 };

/** The English or the Bengali sample text. */
function pick(lang: Lang, en: string, bn: string): string {
  return lang === 'bn' ? bn : en;
}

function mobileField(lang: Lang, id: string, error?: string): ReactElement {
  return (
    <TextField
      id={id}
      label={pick(lang, 'Mobile number', 'মোবাইল নম্বর')}
      lang={lang}
      hint={pick(lang, 'We send the OTP to this number.', 'এই নম্বরে আমরা ওটিপি পাঠাব।')}
      error={error}
      prefix="+91"
      required
      width="md"
      autoComplete="tel-national"
      inputMode="numeric"
      maxLength={10}
    />
  );
}

function districtField(lang: Lang, id: string): ReactElement {
  return (
    <SelectField
      id={id}
      label={pick(lang, 'District', 'জেলা')}
      lang={lang}
      required
      placeholder={pick(lang, 'Select district', 'জেলা বেছে নিন')}
      options={DISTRICTS}
    />
  );
}

function categoryGroup(lang: Lang, name: string): ReactElement {
  return (
    <ChoiceGroup
      type="radio"
      name={name}
      legend={pick(lang, 'Category', 'শ্রেণি')}
      lang={lang}
      required
      hint={pick(
        lang,
        'Choose the category on your certificate issued by the Government of West Bengal.',
        'পশ্চিমবঙ্গ সরকারের দেওয়া শংসাপত্রে যে শ্রেণি লেখা আছে সেটি বেছে নিন।',
      )}
      options={CATEGORIES}
    />
  );
}

function specialGroup(lang: Lang, name: string): ReactElement {
  return (
    <ChoiceGroup
      type="checkbox"
      name={name}
      legend={pick(lang, 'Special categories', 'বিশেষ শ্রেণি')}
      lang={lang}
      options={[
        {
          value: 'ex-serviceman',
          label: pick(lang, 'I am an ex-serviceman', 'আমি একজন প্রাক্তন সেনাকর্মী'),
          hint: pick(lang, 'You will upload your discharge book', 'আপনি ডিসচার্জ বই আপলোড করবেন'),
        },
        {
          value: 'home-guard',
          label: pick(
            lang,
            'I am a Home Guard volunteer of West Bengal',
            'আমি পশ্চিমবঙ্গের একজন হোম গার্ড স্বেচ্ছাসেবক',
          ),
        },
      ]}
    />
  );
}

function dateOfBirth(lang: Lang, id: string, withError: boolean): ReactElement {
  return (
    <DateOfBirth
      id={id}
      legend={pick(lang, 'Date of birth', 'জন্ম তারিখ')}
      lang={lang}
      name={id}
      required
      ageText={AGE}
      defaultValue={{ day: '14', month: withError ? '18' : '08', year: '2003' }}
      error={
        withError
          ? pick(lang, 'Enter a month from 1 to 12', '১ থেকে ১২-র মধ্যে একটি মাস লিখুন')
          : undefined
      }
      invalidPart={withError ? 'month' : undefined}
    />
  );
}

function upload(lang: Lang, state: FileUploadState): ReactElement {
  switch (state) {
    case 'empty':
      return (
        <FileUpload
          kind="photo"
          title={pick(lang, 'Photograph', 'ছবি')}
          lang={lang}
          spec={PHOTO_SPEC}
          accept="image/jpeg"
          required
          state="empty"
        />
      );
    case 'dragover':
      return (
        <FileUpload
          kind="signature"
          title={pick(lang, 'Signature', 'স্বাক্ষর')}
          lang={lang}
          spec={SIGN_SPEC}
          accept="image/jpeg"
          required
          state="dragover"
        />
      );
    case 'uploading':
      return (
        <FileUpload
          kind="document"
          title="OBC-A certificate"
          lang={lang}
          spec={DOC_SPEC}
          accept=".pdf"
          required
          state="uploading"
          progress={64}
          file={CERTIFICATE}
        />
      );
    case 'done':
      return (
        <FileUpload
          kind="photo"
          title={pick(lang, 'Photograph', 'ছবি')}
          lang={lang}
          spec={PHOTO_SPEC}
          accept="image/jpeg"
          required
          state="done"
          file={{ name: 'ananya-photo.jpg', size: 38912 }}
        />
      );
    case 'error':
      return (
        <FileUpload
          kind="signature"
          title={pick(lang, 'Signature', 'স্বাক্ষর')}
          lang={lang}
          spec={SIGN_SPEC}
          accept="image/jpeg"
          required
          state="error"
          error={pick(
            lang,
            'This file is 84 KB. Upload a signature between 10 KB and 30 KB',
            'এই ফাইলটি ৮৪ KB। ১০ KB থেকে ৩০ KB-র মধ্যে একটি স্বাক্ষর আপলোড করুন',
          )}
        />
      );
  }
}

const LONG_EN = 'A LONG INVENTED VALUE THAT FILLS THE BOX '.repeat(3);
const LONG_BN = 'একটি দীর্ঘ উদাহরণ যা ঘরটি ভরে দেয় '.repeat(3);

/** Each icon, each state and a password box; the values are invented and longer than the box. */
function FieldTypes({ lang }: { lang: Lang }): ReactElement {
  const long = pick(lang, LONG_EN, LONG_BN);
  const boxes: readonly [IconName, string, string][] = [
    ['user', 'Name', 'নাম'],
    ['mail', 'Email ID', 'ইমেল আইডি'],
    ['card', 'Registration number', 'নিবন্ধন নম্বর'],
    ['house', 'House, street and locality', 'বাড়ি, রাস্তা ও এলাকা'],
    ['shield', 'Police station', 'থানা'],
    ['hash', 'Certificate number', 'শংসাপত্রের নম্বর'],
    ['search', 'Search', 'খুঁজুন'],
  ];
  const mobile = pick(lang, 'Mobile number', 'মোবাইল নম্বর');
  return (
    <div className="rb-form">
      {boxes.map(([icon, en, bn]) => (
        <TextField
          key={icon}
          id={`ft-${icon}`}
          label={pick(lang, en, bn)}
          lang={lang}
          icon={icon}
          required
          defaultValue={long}
        />
      ))}
      <TextField
        id="ft-pin"
        label={pick(lang, 'PIN code', 'পিন কোড')}
        lang={lang}
        icon="pin"
        required
        width="sm"
        defaultValue="700091"
      />
      <DateOfBirth
        id="ft-date"
        legend={pick(lang, 'Date of birth', 'জন্ম তারিখ')}
        lang={lang}
        icon
        required
        defaultValue={{ day: '28', month: '12', year: '2003' }}
      />
      <TextField
        id="ft-prefix"
        label={mobile}
        lang={lang}
        icon="phone"
        prefix="+91"
        readOnly
        required
        width="md"
        defaultValue="98765 00001"
      />
      <TextField
        id="ft-password"
        label={pick(lang, 'Password', 'পাসওয়ার্ড')}
        lang={lang}
        type="password"
        icon="key"
        showPassword
        required
        autoComplete="off"
        defaultValue={long}
      />
      <TextField
        id="ft-normal"
        label={mobile}
        lang={lang}
        icon="phone"
        required
        defaultValue="98765 00001"
      />
      <TextField
        id="ft-ok"
        label={mobile}
        lang={lang}
        icon="phone"
        required
        success={pick(lang, 'Verified', 'যাচাই করা হয়েছে')}
        defaultValue="98765 00001"
      />
      <TextField
        id="ft-error"
        label={mobile}
        lang={lang}
        icon="phone"
        required
        error={pick(lang, 'Enter all 10 digits.', '১০টি সংখ্যাই লিখুন।')}
        defaultValue="98765"
      />
      <TextField
        id="ft-locked"
        label={pick(lang, 'State of permanent residence', 'স্থায়ী বাসস্থানের রাজ্য')}
        lang={lang}
        icon="pin"
        readOnly
        required
        hint={pick(lang, 'You cannot change it.', 'আপনি এটি বদলাতে পারবেন না।')}
        defaultValue={long}
      />
    </div>
  );
}

function isUploadState(value: string | undefined): value is FileUploadState {
  return UPLOAD_STATES.some((state) => state === value);
}

export const formFixtures: FixtureMap = {
  // The icons, the states and the show-password button of a text box (R1-96).
  'field-types': {
    render: ({ lang }) => <FieldTypes lang={lang} />,
  },
  'text-field': {
    render: ({ lang }) => (
      <div className="rb-form">
        {mobileField(lang, 'tf-mobile')}
        {mobileField(
          lang,
          'tf-mobile-error',
          pick(
            lang,
            'Enter your mobile number as 10 digits, like 9876543210',
            'মোবাইল নম্বরটি ১০ সংখ্যায় লিখুন, যেমন 9876543210',
          ),
        )}
        <TextField
          id="tf-email"
          label={pick(lang, 'Email ID', 'ইমেল আইডি')}
          lang={lang}
          type="email"
          width="md"
          autoComplete="email"
        />
        <TextField
          id="tf-name"
          label={pick(lang, "Candidate's name", 'প্রার্থীর নাম')}
          lang={lang}
          hint={pick(lang, 'From your profile.', 'আপনার প্রোফাইল থেকে।')}
          required
          width="md"
          defaultValue="ANANYA MONDAL"
          readOnly
        />
      </div>
    ),
  },
  'select-field': {
    render: ({ lang }) => (
      <div className="rb-form">
        {districtField(lang, 'sf-district')}
        <SelectField
          id="sf-ps"
          label={pick(lang, 'Police station', 'থানা')}
          lang={lang}
          required
          placeholder={pick(lang, 'Select a police station', 'একটি থানা বেছে নিন')}
          options={POLICE_STATIONS}
          error={pick(lang, 'Select your police station', 'আপনার থানা বেছে নিন')}
        />
      </div>
    ),
  },
  'choice-group': {
    render: ({ lang }) => (
      <div className="rb-form">
        {categoryGroup(lang, 'cg-category')}
        <ChoiceGroup
          type="radio"
          name="cg-gender"
          legend={pick(lang, 'Gender', 'লিঙ্গ')}
          lang={lang}
          required
          inline
          options={[
            { value: 'male', label: pick(lang, 'Male', 'পুরুষ') },
            { value: 'female', label: pick(lang, 'Female', 'মহিলা') },
            { value: 'transgender', label: pick(lang, 'Transgender', 'রূপান্তরকামী') },
          ]}
        />
        {specialGroup(lang, 'cg-special')}
        <ChoiceGroup
          type="radio"
          name="cg-case"
          legend={pick(
            lang,
            'Is a criminal case pending against you?',
            'আপনার বিরুদ্ধে কি কোনো ফৌজদারি মামলা চলছে?',
          )}
          lang={lang}
          required
          inline
          error={pick(lang, 'Select Yes or No', 'হ্যাঁ অথবা না বেছে নিন')}
          options={[
            { value: 'yes', label: pick(lang, 'Yes', 'হ্যাঁ') },
            { value: 'no', label: pick(lang, 'No', 'না') },
          ]}
        />
      </div>
    ),
  },
  'date-of-birth': {
    render: ({ lang }) => (
      <div className="rb-form">
        {dateOfBirth(lang, 'dob', false)}
        {dateOfBirth(lang, 'dob-wrong', true)}
      </div>
    ),
  },
  'otp-input': {
    render: ({ lang, params }) => (
      <OtpInput
        sentTo="+91 98XXXXX210"
        lang={lang}
        name="otp"
        resendAfter={42}
        error={
          params['error'] === '1'
            ? pick(
                lang,
                'This OTP is not correct. Check the SMS and enter the OTP again.',
                'এই ওটিপি সঠিক নয়। এসএমএস দেখে আবার ওটিপি লিখুন।',
              )
            : undefined
        }
      />
    ),
  },
  'file-upload': {
    render: ({ lang, params }) => {
      const state = params['state'];
      const states = isUploadState(state) ? [state] : UPLOAD_STATES;
      return (
        <div className="rb-uploads">
          {states.map((s) => (
            <div key={s}>{upload(lang, s)}</div>
          ))}
        </div>
      );
    },
  },
  'form-section': {
    render: ({ lang }) => (
      <FormSection
        title={STEPS[1]}
        lang={lang}
        id="fs-step2"
        lead={pick(
          lang,
          'Where you live permanently, and where the Board sends letters.',
          'আপনার স্থায়ী ঠিকানা, এবং যেখানে বোর্ড চিঠি পাঠাবে।',
        )}
        status={pick(lang, 'Draft saved at 5:42 pm', 'খসড়া সংরক্ষিত হয়েছে বিকেল ৫:৪২-এ')}
        backHref="#"
        backLabel={pick(lang, 'Back to personal details', 'ব্যক্তিগত তথ্যে ফিরুন')}
        primaryLabel={pick(lang, 'Save and continue', 'সংরক্ষণ করে এগিয়ে যান')}
      >
        <TextField
          id="fs-address"
          label={pick(lang, 'House, street and locality', 'বাড়ি, রাস্তা ও এলাকা')}
          lang={lang}
          required
          autoComplete="address-line1"
        />
        {districtField(lang, 'fs-district')}
      </FormSection>
    ),
  },
  'error-summary': {
    render: ({ lang }) => {
      const psError = pick(lang, 'Select your police station', 'আপনার থানা বেছে নিন');
      const pinError = pick(
        lang,
        'Enter the PIN code as 6 digits, like 713303',
        'পিন কোড ৬ সংখ্যায় লিখুন, যেমন 713303',
      );
      return (
        <div className="rb-form">
          <ErrorSummary
            lang={lang}
            errors={[
              { field: 'es-ps', message: psError },
              { field: 'es-pin', message: pinError },
            ]}
          />
          <SelectField
            id="es-ps"
            label={pick(lang, 'Police station', 'থানা')}
            lang={lang}
            required
            placeholder={pick(lang, 'Select a police station', 'একটি থানা বেছে নিন')}
            options={POLICE_STATIONS}
            error={psError}
          />
          <TextField
            id="es-pin"
            label={pick(lang, 'PIN code', 'পিন কোড')}
            lang={lang}
            required
            width="sm"
            inputMode="numeric"
            autoComplete="postal-code"
            maxLength={6}
            defaultValue="71330"
            error={pinError}
          />
        </div>
      );
    },
  },
  'form-fields': {
    render: ({ lang }) => (
      <div className="rb-form">
        {mobileField(lang, 'ff-mobile')}
        {districtField(lang, 'ff-district')}
        {categoryGroup(lang, 'ff-category')}
        {specialGroup(lang, 'ff-special')}
        {dateOfBirth(lang, 'ff-dob', false)}
        <OtpInput sentTo="+91 98XXXXX210" lang={lang} name="ff-otp" />
        <div className="rb-actions">
          <Button variant="primary" type="submit">
            {pick(lang, 'Save and continue', 'সংরক্ষণ করে এগিয়ে যান')}
          </Button>
          <Button variant="secondary" size="sm">
            {pick(lang, 'Change mobile number', 'মোবাইল নম্বর বদলান')}
          </Button>
        </div>
      </div>
    ),
  },
};
