// Static rules of @prb/ui (Task 9 of R1-38): no inline style (TC-R1-38-82), no third party and no
// key (TC-R1-38-85), no withdraw (TC-R1-38-87, owner decision 3), and the module boundary of the
// package (TC-R1-38-89 (package)). The tests read the files of the repository and render each
// fixture of the gallery. Each rule is a function over file texts: a test with a bad file in
// memory shows that the rule finds each bad line.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STATUSES } from '../src/content/StatusBadge.js';
import { formFixtures } from '../src/fixtures/form.js';
import { frameFixtures } from '../src/fixtures/frame.js';
import { layoutFixtures } from '../src/fixtures/layout.js';
import { sampleFixtures } from '../src/fixtures/samples.js';
import { fixtures } from '../src/fixtures/index.js';
import { shellFixtures } from '../src/fixtures/shell.js';
import type { FixtureMap } from '../src/fixtures/types.js';
import * as ui from '../src/index.js';
import { packageDir, repoDir } from './support/css.js';

interface TextFile {
  /** The path from the root of the repository. */
  path: string;
  text: string;
}

/** Each file under a folder (recursive), with an absolute path. A missing folder gives []. */
function filesUnder(folder: string): string[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (name === 'node_modules' || name === '.next') return [];
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });
}

function load(paths: readonly string[]): TextFile[] {
  return paths
    .filter((path) => existsSync(path))
    .map((path) => ({ path: relative(repoDir, path), text: readFileSync(path, 'utf8') }));
}

/** The names of the files whose text matches one of the patterns, with the pattern. */
function matches(files: readonly TextFile[], patterns: readonly RegExp[]): string[] {
  return files.flatMap((file) =>
    patterns.filter((pattern) => pattern.test(file.text)).map((p) => `${file.path}: ${String(p)}`),
  );
}

// ---- The rules ----

/** TC-R1-38-82: no inline style in a source file. */
const INLINE_STYLE = [/style=\{/, /dangerouslySetInnerHTML/, /<style[\s>]/, /\.style\./];

/** TC-R1-38-85: no font service, no content delivery network. */
const THIRD_PARTY = [
  /fonts\.googleapis\.com/i,
  /fonts\.gstatic\.com/i,
  /use\.typekit\.net/i,
  /cdn\.jsdelivr\.net/i,
  /unpkg\.com/i,
  /cdnjs\.cloudflare\.com/i,
  /@import url\(http/i,
];

/** TC-R1-38-85: each http or https URL other than the SVG name space. */
function otherUrls(files: readonly TextFile[]): string[] {
  return files.flatMap((file) =>
    [...file.text.matchAll(/https?:\/\/[^\s'"`)<>]+/gi)]
      .map((match) => match[0])
      .filter((url) => url !== 'http://www.w3.org/2000/svg')
      .map((url) => `${file.path}: ${url}`),
  );
}

/** TC-R1-38-85: no text that looks like a key. */
const KEYS = [/sitekey/i, /recaptcha/i, /api_key/i];

/** TC-R1-38-87: the 2 forbidden texts, in 2 parts so that this file does not find itself. */
const WITHDRAWN = new RegExp(['With', 'drawn'].join(''));
const WITHDRAW_TEXTS = [new RegExp(['Withdraw', ' application'].join('')), WITHDRAWN];

/** TC-R1-38-89: the packages that read or change data. */
const DATA_PACKAGES = [
  '@prb/db',
  '@prb/audit',
  '@prb/http',
  '@prb/notify',
  'pg',
  'ioredis',
  'bullmq',
];

/** TC-R1-38-89: each import of a data package. */
function dataImports(files: readonly TextFile[]): string[] {
  return files.flatMap((file) =>
    [...file.text.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)]
      .map((match) => match[1] ?? '')
      .filter((module) =>
        DATA_PACKAGES.some((name) => module === name || module.startsWith(`${name}/`)),
      )
      .map((module) => `${file.path}: ${module}`),
  );
}

/** TC-R1-38-89: no request from the package, and not the legacy exam id. */
const REQUESTS = [/fetch\(/, /XMLHttpRequest/, /ExamID/, /examId/];

/** TC-R1-38-87: names or values that have withdraw. */
function withWithdraw(values: readonly string[]): string[] {
  return values.filter((value) => /withdraw/i.test(value));
}

function withBengaliWithdraw(values: readonly string[]): string[] {
  return values.filter((value) => value.includes('প্রত্যাহার'));
}

// ---- The files ----

/** The source files of the package: the TypeScript files of src. */
const sourceFiles = load(filesUnder(join(packageDir, 'src'))).filter((file) =>
  /\.(ts|tsx)$/.test(file.path),
);

/** The files of TC-R1-38-85, without the 3 license files. */
const textFiles = load([
  ...filesUnder(join(packageDir, 'src')),
  ...filesUnder(join(packageDir, 'i18n')),
  ...filesUnder(join(packageDir, 'scripts')),
  join(packageDir, 'README.md'),
  join(packageDir, 'site-settings.json'),
  join(packageDir, 'package.json'),
  ...filesUnder(join(repoDir, 'apps/portal/app')),
  ...filesUnder(join(repoDir, 'apps/console/app')),
]).filter((file) => !/LICENSE-[a-z-]+\.txt$/.test(file.path));

function messages(name: 'en' | 'bn'): string[] {
  const json = readFileSync(join(packageDir, `i18n/${name}.json`), 'utf8');
  return Object.values(JSON.parse(json) as Record<string, string>);
}

/** A file in memory that breaks each rule once. */
const BAD: TextFile[] = [
  {
    path: 'bad.tsx',
    text: [
      "import { Pool } from 'pg';",
      "const q = await import('@prb/db/client');",
      '<div style={{ color: "red" }} />',
      '<div dangerouslySetInnerHTML={{ __html: "" }} />',
      '<style>{css}</style>',
      'element.style.color = "red";',
      '@import url(https://fonts.googleapis.com/css2);',
      '<link href="https://fonts.gstatic.com/x.woff2" />',
      'https://use.typekit.net https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com',
      'const sitekey = 1; const recaptcha = 2; const api_key = 3;',
      `const a = '${['Withdraw', ' application'].join('')}'; const b = '${['With', 'drawn'].join('')}';`,
      'await fetch("/x"); new XMLHttpRequest(); const ExamID = 1; const examId = 2;',
      '<svg xmlns="http://www.w3.org/2000/svg" />',
    ].join('\n'),
  },
];

/** The values of the parameters that the fixtures read (one set for each render). */
const PARAMS: readonly Readonly<Record<string, string>>[] = [
  {},
  ...['light', 'dark', 'contrast'].map((theme) => ({ theme })),
  ...['90', '100', '120'].map((size) => ({ size })),
  { signedIn: '1' },
  { signedIn: '1', flow: '1' },
  { flow: '1' },
  { helpline: 'long' },
  { helpline: 'empty' },
  ...['1', '2', '3', '4', '5'].map((current) => ({ current })),
  { current: '5', locked: '1' },
  { locked: '1' },
  { error: '1' },
  ...['empty', 'dragover', 'uploading', 'done', 'error'].map((state) => ({ state })),
  { signedOut: '1' },
];

/** The maps whose fixtures the gallery also shows in Bengali. */
const BENGALI: readonly FixtureMap[] = [
  shellFixtures,
  frameFixtures,
  formFixtures,
  layoutFixtures,
  sampleFixtures,
];

describe('static rules of @prb/ui', () => {
  it('TC-R1-38-82 no fixture markup has an inline style attribute', () => {
    const withStyle: string[] = [];
    let renders = 0;
    for (const [name, entry] of Object.entries(fixtures)) {
      const langs = BENGALI.some((map) => Object.hasOwn(map, name))
        ? (['en', 'bn'] as const)
        : (['en'] as const);
      for (const lang of langs) {
        for (const params of PARAMS) {
          const html = renderToStaticMarkup(entry.render({ lang, params }));
          renders += 1;
          if (html.includes(' style="')) {
            withStyle.push(`${name} ${lang} ${JSON.stringify(params)}`);
          }
        }
      }
    }
    expect(withStyle).toEqual([]);
    // 50 fixtures in English, and the 16 of the shell, the frame and the form, the layout-A
    // fixtures (R1-58) and the 4 samples (R1-60) also in Bengali.
    expect(renders).toBe((50 + 16 + 8 + 4) * PARAMS.length);
  }, 60_000); // About 100 renders: 0.7 s alone, more than 5 s when turbo runs all packages at once.

  it('TC-R1-38-82 no source file writes an inline style', () => {
    expect(sourceFiles.length).toBeGreaterThan(50);
    expect(matches(sourceFiles, INLINE_STYLE)).toEqual([]);
  });

  it('TC-R1-38-85 the files are there, with the README of the package', () => {
    expect(textFiles.length).toBeGreaterThan(60);
    expect(textFiles.map((file) => file.path)).toContain('packages/ui/README.md');
  });

  it('TC-R1-38-85 no file names a font service or a content delivery network', () => {
    expect(matches(textFiles, THIRD_PARTY)).toEqual([]);
  });

  it('TC-R1-38-85 each http or https URL is the SVG name space', () => {
    expect(otherUrls(textFiles)).toEqual([]);
  });

  it('TC-R1-38-85 no text looks like a key', () => {
    expect(matches(textFiles, KEYS)).toEqual([]);
  });

  it('TC-R1-38-87 no export name of @prb/ui has withdraw', () => {
    const names = Object.keys(ui);
    expect(names.length).toBeGreaterThan(40);
    expect(withWithdraw(names)).toEqual([]);
  });

  it('TC-R1-38-87 no translation has withdraw', () => {
    expect(withWithdraw(messages('en'))).toEqual([]);
    expect(withBengaliWithdraw(messages('bn'))).toEqual([]);
  });

  it('TC-R1-38-87 no source file has the withdraw texts, and no status is withdrawn', () => {
    expect(matches(sourceFiles, WITHDRAW_TEXTS)).toEqual([]);
    expect(STATUSES.filter((status) => WITHDRAWN.test(status))).toEqual([]);
  });

  it('TC-R1-38-89 (package) the package is @prb/ui and depends on no data package', () => {
    const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8')) as {
      name: string;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    expect(manifest.name).toBe('@prb/ui');
    const dependencies = Object.keys({
      ...manifest.dependencies,
      ...manifest.devDependencies,
      ...manifest.peerDependencies,
    });
    expect(dependencies.filter((name) => DATA_PACKAGES.includes(name))).toEqual([]);
  });

  it('TC-R1-38-89 (package) no source file imports a data package', () => {
    expect(dataImports(sourceFiles)).toEqual([]);
  });

  it('TC-R1-38-89 (package) no source file makes a request or names the legacy exam id', () => {
    expect(matches(sourceFiles, REQUESTS)).toEqual([]);
  });

  it('TC-R1-38-89 (package) the 23 components and the new parts are exports of @prb/ui', () => {
    const names = [
      // The 23 components of the design system (proposal P2).
      'PortalShell',
      'PageHeader',
      'Button',
      'TextField',
      'SelectField',
      'ChoiceGroup',
      'DateOfBirth',
      'OtpInput',
      'FileUpload',
      'FormSection',
      'ErrorSummary',
      'ApplicationStepper',
      'ReviewList',
      'Declaration',
      'AcknowledgementSlip',
      'VacancyCard',
      'ApplicationCard',
      'StatusBadge',
      'RecruitmentStages',
      'DataTable',
      'Notice',
      'Modal',
      'EmptyState',
      // The new parts (proposal P2). The display settings and the language switch are parts of
      // UtilityBar, not exports of their own.
      'UtilityBar',
      'PortalHeader',
      'PortalFooter',
      'MenuButton',
      'FormStepFrame',
      'ConsoleShell',
      'ConsoleSideNav',
      'DriveSwitch',
      'FigureRow',
      'EligibilityList',
      'Icon',
    ];
    const exported = ui as Record<string, unknown>;
    expect(names.filter((name) => typeof exported[name] !== 'function')).toEqual([]);
  });

  it('TC-R1-58-46 no source file of the layout and the shell has a console call', () => {
    const files = sourceFiles.filter((file) => /src\/(layout|shell)\//.test(file.path));
    expect(files.length).toBeGreaterThanOrEqual(14);
    expect(matches(files, [/console\./])).toEqual([]);
    expect(
      matches([{ path: 'src/layout/bad.tsx', text: 'console.log(name);' }], [/console\./]),
    ).toEqual(['src/layout/bad.tsx: /console\\./']);
  });

  it('TC-R1-58-33 (package) the layout-A components are exports of @prb/ui', () => {
    const names = [
      'ApplicationStrip',
      'HorizontalStepper',
      'FieldGrid',
      'FieldGridItem',
      'fieldSpan',
      'StepCard',
      'GroupHeading',
      'ReadOnlyField',
      'SideColumn',
      'EligibilityCard',
      'HelpCard',
      'WorkspaceLayout',
      'formatTime',
    ];
    const exported = ui as Record<string, unknown>;
    expect(names.filter((name) => typeof exported[name] !== 'function')).toEqual([]);
  });

  it('TC-R1-38-82, -85, -87, -89 (package) each rule finds each bad line of a bad file', () => {
    expect(matches(BAD, INLINE_STYLE)).toHaveLength(INLINE_STYLE.length);
    expect(matches(BAD, THIRD_PARTY)).toHaveLength(THIRD_PARTY.length);
    expect(otherUrls(BAD)).toEqual([
      'bad.tsx: https://fonts.googleapis.com/css2',
      'bad.tsx: https://fonts.gstatic.com/x.woff2',
      'bad.tsx: https://use.typekit.net',
      'bad.tsx: https://cdn.jsdelivr.net',
      'bad.tsx: https://unpkg.com',
      'bad.tsx: https://cdnjs.cloudflare.com',
    ]);
    expect(matches(BAD, KEYS)).toHaveLength(KEYS.length);
    expect(matches(BAD, WITHDRAW_TEXTS)).toHaveLength(WITHDRAW_TEXTS.length);
    expect(dataImports(BAD)).toEqual(['bad.tsx: pg', 'bad.tsx: @prb/db/client']);
    expect(matches(BAD, REQUESTS)).toHaveLength(REQUESTS.length);
    expect(withWithdraw(['FormSection', 'WithdrawModal', 'withdrawApplication'])).toEqual([
      'WithdrawModal',
      'withdrawApplication',
    ]);
    expect(withBengaliWithdraw(['আবেদন', 'আবেদন প্রত্যাহার করুন'])).toEqual(['আবেদন প্রত্যাহার করুন']);
  });
});
