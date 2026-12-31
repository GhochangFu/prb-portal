// The way of a candidate from the sign-up to the PDF (R1-144). Each screen is 1 or more steps of the
// guide. The names of the buttons come from the message files of the portal, the sections of the form
// and the documents from the draft of the drive.
import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import { detailsSectionOf, type DraftDocument, type DraftView } from '@prb/application/form';
import {
  GUIDE_FORMAT_VERSION,
  type Guide,
  type GuideField,
  type GuideStep,
} from '../lib/guide-format.ts';
import { formStepId } from '../lib/guide-step.ts';
import {
  createCamera,
  DEVICE_SCALE,
  SETS,
  type Picture,
  type TakenPart,
  type TakeOptions,
} from './camera.ts';
import type { Answers } from './drive-file.ts';
import { fillArea } from './fill.ts';
import { problemOf } from './guard.ts';
import { pdfPaper, photoPaper, signaturePaper } from './papers.ts';
import { drawPdf } from './pdf-page.ts';
import { fieldTextOf, stepTextOf, toText, type TextSource } from './texts.ts';

const MAIN = '#main';
const SECTION = '#rb-apply-section';
const PDF_WAIT_MS = 180_000;
const UPLOAD_WAIT_MS = 60_000;

/** The messages that name the buttons. They change with the portal, not with this script. */
type Messages = Readonly<Record<string, string>>;

function readMessages(): (key: string) => string {
  const files = ['../../../packages/ui/i18n/en.json', '../i18n/account.en.json'];
  const all = files.map(
    (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8')) as Messages,
  );
  return (key) => {
    const text = all.map((messages) => messages[key]).find((value) => value !== undefined);
    if (text === undefined) throw new Error(`There is no message ${key}.`);
    return text;
  };
}

export interface Person {
  mobile: string;
  email: string;
  password: string;
}

export interface WalkOptions {
  page: Page;
  /** An empty page in its own window: 2 pages in 1 window make the first one slow. */
  darkroom: Page;
  texts: TextSource;
  person: Person;
  madeOn: string;
  /** Before a code goes out: the number of messages, or nothing. */
  beforeCode?: () => Promise<void>;
  /** The code that went to the mobile number (+91...) or to the e-mail address. */
  codeFor: (to: string) => Promise<string>;
  /** After the request of the draft PDF: a world with no worker makes it here. */
  afterDraft?: () => Promise<void>;
  /** After the submit: a world with no worker makes the PDF here. */
  afterSubmit?: () => Promise<void>;
  /** 1 line for each screen. No line has a typed value. */
  log: (line: string) => void;
  /** Each text that no picture and no message can show. The walk adds the codes. */
  secrets: string[];
}

export interface WalkResult {
  guide: Guide;
  pictures: Picture[];
}

interface StepName {
  id: string;
  /** The entry of texts/general.json. */
  key?: string;
  title?: string;
}

export async function walk(options: WalkOptions): Promise<WalkResult> {
  const { page, darkroom, texts, person, secrets, log } = options;
  const { drive } = texts;
  const message = readMessages();
  const camera = createCamera({ page, darkroom, secrets: () => secrets });
  const steps: GuideStep[] = [];
  const pictures: Picture[] = [];

  function button(name: string): Locator {
    return page.getByRole('button', { name, exact: true });
  }
  function link(name: string): Locator {
    return page.locator(MAIN).getByRole('link', { name, exact: true });
  }

  function addPart(step: StepName, part: TakenPart, place: { index: number; count: number }): void {
    const named = { id: step.id, key: step.key ?? step.id, title: step.title };
    const fields = part.fields.map(({ mark, boxes }): GuideField => ({
      id: mark.id,
      label: toText(mark.label),
      ...(mark.help === undefined ? {} : { help: toText(mark.help) }),
      ...fieldTextOf(texts, named, mark),
      boxes,
    }));
    const { desktop, phone } = part.pictures;
    pictures.push(desktop, phone);
    steps.push({
      id: place.index === 0 ? step.id : `${step.id}-${String(place.index + 1)}`,
      ...stepTextOf(texts, named, place),
      shots: { desktop: desktop.shot, phone: phone.shot },
      fields,
    });
  }

  async function screen(step: StepName, take: TakeOptions): Promise<void> {
    const number = String(steps.length + 1).padStart(2, '0');
    const parts = await camera.take(`${number}-${step.id}`, take);
    for (const [index, part] of parts.entries())
      addPart(step, part, { index, count: parts.length });
    log(`${step.id}: ${String(parts.length)}`);
  }

  // Waits for the next page. An error of the page stops the script with its text.
  async function next(ready: () => Promise<boolean>, waitMs = 30_000): Promise<void> {
    const end = Date.now() + waitMs;
    while (!(await ready())) {
      const alert = page.locator(`${MAIN} [role="alert"]`).first();
      if (await alert.isVisible()) {
        throw new Error(`The page refuses the answers: ${await alert.innerText()}`);
      }
      if (Date.now() > end)
        throw new Error(`The page ${new URL(page.url()).pathname} does not go on.`);
      await page.waitForTimeout(100);
    }
    await page.waitForLoadState('networkidle');
  }
  const shows = (locator: Locator) => (): Promise<boolean> => locator.first().isVisible();

  async function open(path: string): Promise<void> {
    const response = await page.goto(path);
    if (response?.ok() !== true) throw new Error(`The page ${path} does not open.`);
    await page.waitForLoadState('networkidle');
  }

  /* The account. */

  async function codeStep(id: string, to: string): Promise<void> {
    await options.beforeCode?.();
    await button(message('account.action.sendOtp')).click();
    const boxes = page.locator('.rb-otp input');
    await next(shows(boxes));
    await screen({ id }, { root: MAIN });
    const code = await options.codeFor(to);
    if (!secrets.includes(code)) secrets.push(code);
    await boxes.first().click();
    await page.keyboard.type(code);
    await button(message('account.action.verify')).click();
  }

  async function signUp(): Promise<void> {
    const { name, dateOfBirth } = drive.candidate;
    await open('/sign-up');
    await fillArea(page, MAIN, { name, dob: dateOfBirth, mobile: person.mobile });
    await screen({ id: 'sign-up' }, { root: MAIN });
    await codeStep('mobile-code', `+91${person.mobile}`);
    const email = page.locator(`${MAIN} [name="email"]`);
    await next(shows(email));
    await email.fill(person.email);
    await screen({ id: 'email' }, { root: MAIN });
    await codeStep('email-code', person.email);
    const password = page.locator(`${MAIN} [name="password"]`);
    await next(shows(password));
    // The picture shows the empty boxes: the password goes in after it.
    await screen({ id: 'password' }, { root: MAIN });
    await password.fill(person.password);
    await page.locator(`${MAIN} [name="confirm"]`).fill(person.password);
    await page.locator(`${MAIN} button[type="submit"]`).click();
    await next(() => Promise.resolve(new URL(page.url()).pathname === '/sign-up/done'));
    const profile = link(message('account.done.profile'));
    await screen({ id: 'done' }, { root: MAIN, marks: { profile } });
  }

  /* The profile. */

  async function profile(): Promise<void> {
    const used = new Set<string>();
    for (const section of ['personal', 'aadhaar', 'address', 'education', 'languages']) {
      await open(`/profile?edit=${section}`);
      const add = button(message('profile.education.add'));
      const hasAdd = section === 'education' && (await add.count()) > 0;
      if (hasAdd) await add.click();
      if (section !== 'aadhaar') {
        for (const name of await fillArea(page, MAIN, drive.profile)) used.add(name);
      }
      await screen({ id: `profile-${section}` }, { root: MAIN, marks: hasAdd ? { add } : {} });
      if (section === 'aadhaar') continue;
      await page.locator(`${MAIN} form button[type="submit"]`).click();
      await next(() => Promise.resolve(!new URL(page.url()).searchParams.has('edit')));
    }
    // The last section opens the preview of the full profile (R1-152).
    await next(() => Promise.resolve(new URL(page.url()).pathname === '/profile/preview'));
    const confirm = button(message('profile.preview.confirm'));
    await screen({ id: 'profile-preview' }, { root: MAIN, marks: { confirm }, only: ['confirm'] });
    unused(drive.profile, used, 'profile');
  }

  function unused(values: Answers, used: ReadonlySet<string>, part: string): void {
    const names = Object.keys(values).filter((name) => !used.has(name));
    if (names.length > 0) log(`${part}: no page asked for ${names.join(', ')}`);
  }

  /* The application form. */

  const base = `/drives/${drive.driveCode}`;
  const api = `/candidate/v1/drives/${drive.driveCode}/application`;

  async function draft(): Promise<DraftView> {
    const response = await page.request.get(api);
    if (!response.ok()) throw new Error(`The draft gives ${String(response.status())}.`);
    return (await response.json()) as DraftView;
  }
  const sectionNow = (): string | null => new URL(page.url()).searchParams.get('section');

  async function start(): Promise<DraftView> {
    await open(base);
    await screen(
      { id: 'advertisement' },
      { root: MAIN, marks: { apply: link(message('drives.start')) }, only: ['apply'] },
    );
    // R1-160: this press starts the application. A refusal opens the page of the start.
    const go = link(message('drives.start'));
    const opened = page.waitForURL((url) => url.pathname === `${base}/apply`);
    await go.click();
    await opened;
    if (sectionNow() === null) {
      throw new Error(
        'The candidate of the drive file cannot start: the profile does not agree with the rules, or the drive is not open.',
      );
    }
    await next(shows(page.locator(SECTION)));
    return draft();
  }

  /** The names of the drive file that a page of the form asked for. */
  const answered = new Set<string>();

  async function form(view: DraftView): Promise<void> {
    // The details of the documents (R1-153) are on the upload page.
    const details = detailsSectionOf(view);
    for (const { id, title } of view.form.sections) {
      if (id === details) continue;
      await open(`${base}/apply?section=${encodeURIComponent(id)}`);
      for (const name of await fillArea(page, SECTION, drive.answers)) answered.add(name);
      await screen({ id: formStepId(id), key: 'form', title: title.en }, { root: MAIN });
      await page.locator(`${SECTION} button[type="submit"]`).click();
      await next(() => Promise.resolve(sectionNow() !== null && sectionNow() !== id));
    }
  }

  /* The photograph, the signature and the documents. */

  async function closeRules(kind: string): Promise<void> {
    await page.locator(`#rb-upload-${kind}-rules`).click();
    await page.locator('dialog[open] .rb-modal-close').click();
    const tick = page.locator(`#rb-upload-${kind}-declaration`);
    await tick.check();
    await next(() => tick.isChecked());
  }

  /** The larger view of the first document. */
  async function documentPreview(): Promise<void> {
    await page.locator('.rb-docthumb-open').first().click();
    const dialog = page.locator('dialog[open]');
    await next(shows(dialog.locator('canvas, img')));
    await screen(
      { id: 'document-preview' },
      {
        root: 'dialog[open]',
        overlay: true,
        marks: {
          zoom: dialog.getByRole('button', { name: message('upload.crop.zoomIn') }),
          close: dialog.locator('.rb-modal-close'),
        },
      },
    );
    await dialog.locator('.rb-modal-close').click();
    await dialog.waitFor({ state: 'detached' });
  }

  async function uploads(view: DraftView): Promise<void> {
    await open(`${base}/apply?section=uploads`);
    const papers = {
      photo: await photoPaper(darkroom),
      signature: await signaturePaper(darkroom, drive.candidate.name),
    };
    for (const kind of ['photo', 'signature'] as const) {
      if (!view.files.some(({ slot }) => slot === kind)) continue;
      const card = `.rb-upload-card:has(#rb-upload-${kind}-title)`;
      const rules = page.locator(`#rb-upload-${kind}-rules`);
      await closeRules(kind);
      await screen({ id: kind }, { root: card, marks: { rules } });
      await page.locator(`${card} input[type="file"]`).setInputFiles(papers[kind]);
      const dialog = page.locator('dialog[open]');
      await dialog.waitFor();
      const use = message(kind === 'photo' ? 'upload.crop.usePhoto' : 'upload.crop.useSignature');
      if (kind === 'photo') {
        await screen(
          { id: 'photo-crop' },
          {
            root: 'dialog[open]',
            overlay: true,
            marks: {
              area: dialog.getByRole('application'),
              zoom: dialog.getByRole('button', { name: message('upload.crop.zoomIn') }),
              use: dialog.getByRole('button', { name: use }),
            },
          },
        );
      }
      await dialog.getByRole('button', { name: use }).click();
      await next(shows(page.locator(`${card} .rb-upload[data-state="done"]`)), UPLOAD_WAIT_MS);
    }
    // The details can make 1 more document necessary, so the page says which documents it needs.
    for (const name of await fillArea(page, SECTION, drive.answers)) answered.add(name);
    const needed: DraftDocument[] = [];
    for (const document of view.documents) {
      const input = page.locator(`input[type="file"][name="${document.slot}"]`);
      if ((await input.count()) > 0) needed.push(document);
    }
    if (needed.length > 0) {
      const details = needed.flatMap((document) => document.details ?? []);
      await screen(
        { id: 'documents' },
        { root: MAIN, only: [...needed.map(({ slot }) => slot), ...details, 'next'] },
      );
      for (const { slot, limits } of needed) {
        const file = limits.contentTypes.includes('application/pdf')
          ? pdfPaper(limits.minBytes)
          : papers.photo;
        await page.locator(`input[type="file"][name="${slot}"]`).setInputFiles(file);
        await next(
          async () =>
            (await draft()).files.some((item) => item.slot === slot && item.state === 'checked'),
          UPLOAD_WAIT_MS,
        );
      }
      await documentPreview();
    }
    await page.locator(`${SECTION} button[type="submit"]`).click();
    await next(() => Promise.resolve(sectionNow() === 'preview'));
  }

  /* The preview with the draft PDF and the submit, and the PDF. */

  async function draftPdf(): Promise<void> {
    await button(message('preview.draft.make')).click();
    const open = button(message('preview.draft.open'));
    // The page has the number of the request before the hook of the tests runs.
    await page.getByText(message('preview.draft.waiting')).or(open).first().waitFor();
    await options.afterDraft?.();
    await next(shows(open), PDF_WAIT_MS);
    await open.click();
    const dialog = page.locator('dialog[open]');
    await next(shows(dialog.locator('canvas')));
    await dialog.locator('.rb-modal-close').click();
    await dialog.waitFor({ state: 'detached' });
    await screen({ id: 'draft-pdf' }, { root: '#preview-draft', marks: { open } });
    const tick = page.locator('#rb-draft-tick');
    await tick.click();
    await next(() => tick.isChecked());
  }

  async function submit(): Promise<void> {
    await fillArea(page, SECTION, { checklist: true, declaration: true, place: drive.place });
    const edit = page.locator('.rb-preview-answers a').first();
    await screen({ id: 'preview' }, { root: MAIN, marks: { edit } });
    if ((await draft()).draftPdf !== undefined) await draftPdf();
    await page.locator(`${SECTION} button[type="submit"]`).click();
    await next(() => Promise.resolve(sectionNow() === 'submitted'));
    await page.locator(`${MAIN} a[data-ready="true"]`).waitFor();
    await screen(
      { id: 'submitted' },
      { root: MAIN, marks: { pdf: page.locator(`${MAIN} a[data-ready="true"]`) }, only: ['pdf'] },
    );
  }

  async function pdf(): Promise<void> {
    await options.afterSubmit?.();
    const end = Date.now() + PDF_WAIT_MS;
    let bytes: Buffer | undefined;
    while (bytes === undefined) {
      const response = await page.request.get(`${api}/pdf`);
      if (response.ok()) bytes = await response.body();
      else if (Date.now() > end) {
        throw new Error(`The PDF is not ready: the last answer is ${String(response.status())}.`);
      } else await page.waitForTimeout(3_000);
    }
    const [desktop, phone] = await drawPdf(page.context(), bytes, [
      900,
      SETS.phone.width * DEVICE_SCALE,
    ]);
    if (desktop === undefined || phone === undefined) throw new Error('The PDF has no page.');
    const problem = problemOf(desktop.text, secrets);
    if (problem !== null) throw new Error(`No picture of the PDF: it shows "${problem}".`);
    const name = `${String(steps.length + 1).padStart(2, '0')}-pdf`;
    addPart(
      { id: 'pdf' },
      {
        pictures: {
          desktop: await camera.develop(name, 'desktop', desktop.png),
          phone: await camera.develop(name, 'phone', phone.png),
        },
        fields: [],
      },
      { index: 0, count: 1 },
    );
    log('pdf: 1');
  }

  await signUp();
  await profile();
  const view = await start();
  await form(view);
  await uploads(await draft());
  unused(drive.answers, answered, 'answers');
  await submit();
  await pdf();
  return {
    guide: {
      formatVersion: GUIDE_FORMAT_VERSION,
      driveCode: drive.driveCode,
      configVersion: view.configVersion,
      madeOn: options.madeOn,
      ...(drive.rules === undefined ? {} : { rules: drive.rules }),
      steps,
    },
    pictures,
  };
}
