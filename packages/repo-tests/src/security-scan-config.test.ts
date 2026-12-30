// R1-35: the scans of the CI (secrets, SAST, dependencies) and the pinned images. The allow lists
// are the ones that a person checked, and a hit of a scan stops the CI. A change of an allow list
// needs a change here too, so that the review sees it.
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { allProductSources, repoFiles } from './security-sources.js';
import { text } from './sources.js';

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
  'continue-on-error'?: boolean;
}
interface Job {
  if?: string;
  'continue-on-error'?: boolean;
  container?: string | { image: string };
  services?: Record<string, { image: string }>;
  steps?: Step[];
}
interface Workflow {
  on: Record<string, unknown>;
  jobs: Record<string, Job>;
}

const CI = '.github/workflows/ci.yml';
const workflow = parse(text(CI)) as Workflow;

const HOW_TO =
  'A new entry of an allow list needs a check by a person and a reason in the file. Then change ' +
  'the list in security-scan-config.test.ts too.';

// The lines of a file with no comment line and no empty line.
function entriesOf(file: string): string[] {
  return text(file)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('#'));
}

// The entries of a list file, each with the comment block above it (the reason).
function withReasons(file: string): { entry: string; reason: string }[] {
  const out: { entry: string; reason: string }[] = [];
  let reason: string[] = [];
  for (const line of text(file).split('\n')) {
    if (line.startsWith('#')) reason.push(line.slice(1).trim());
    else if (line.trim() !== '') {
      out.push({ entry: line.trim(), reason: reason.join(' ').trim() });
      reason = [];
    }
  }
  return out;
}

// The ignored vulnerabilities of an osv-scanner.toml, as the raw text of each table.
const OSV_TABLE = /^\s*\[\[?\s*([A-Za-z]+)[^\]]*\]\]?\s*$/;

function osvProblems(config: string): string[] {
  const tables: { name: string; lines: string[] }[] = [];
  const problems: string[] = [];
  for (const raw of config.split('\n')) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) continue;
    const name = OSV_TABLE.exec(line)?.[1];
    if (name !== undefined) tables.push({ name, lines: [] });
    else if (tables.length === 0) problems.push(`a setting for all: ${line}`);
    else tables.at(-1)?.lines.push(line);
  }
  for (const { name, lines } of tables) {
    const value = (key: string): string | undefined =>
      lines.find((line) => line.split('=')[0]?.trim() === key)?.replace(/^[^=]*=\s*/, '');
    const id = value('id') ?? '(no id)';
    // PackageOverrides can ignore each vulnerability of a package, with no ID.
    if (name !== 'IgnoredVulns') problems.push(`${name}: not allowed`);
    else {
      if (!/^"[A-Za-z0-9-]+"/.test(id)) problems.push(`${id}: no ID`);
      if (!/^"[^"]{10,}"/.test(value('reason') ?? '')) problems.push(`${id}: no reason`);
      if (!/^"?\d{4}-\d{2}-\d{2}/.test(value('ignoreUntil') ?? '')) problems.push(`${id}: no end`);
    }
  }
  return problems;
}

// The only step of a job whose command has the text. The step must stop the job on a hit.
function scanCommand(jobName: string, part: string): string {
  const job = workflow.jobs[jobName];
  if (job === undefined) throw new Error(`${CI}: no job ${jobName}`);
  expect(job.if, `${jobName} has no condition`).toBeUndefined();
  expect(job['continue-on-error'], jobName).toBeUndefined();
  const steps = (job.steps ?? []).filter((step) => step.run?.includes(part) === true);
  expect(steps.length, `${jobName}: ${part}`).toBe(1);
  const step = steps[0];
  expect(step?.if, `${jobName}: ${part} has no condition`).toBeUndefined();
  expect(step?.['continue-on-error'], `${jobName}: ${part}`).toBeUndefined();
  const run = (step?.run ?? '').trim();
  // 1 command only: no `|| true`, no pipe, no `;` and no second line that hides the exit code.
  expect(run).not.toMatch(/[|;&\n]|\bset \+e\b/);
  return run;
}

describe('the security scans', () => {
  it('TC-R1-35-23 the allow lists of gitleaks are the present ones', () => {
    const config = entriesOf('.gitleaks.toml');
    // No own rule and no second allow list: only the default rules with this list.
    expect(config.filter((line) => line.startsWith('['))).toEqual(['[extend]', '[allowlist]']);
    expect(config).toContain('useDefault = true');
    expect(
      config.filter((line) => /^[A-Za-z]+\s*=/.test(line)).map((l) => l.split(/\s*=/)[0]),
    ).toEqual(['useDefault', 'description', 'paths', 'regexes']);
    const values = [...config.join('\n').matchAll(/'''(.*?)'''/g)].map((match) => match[1]);
    expect(values, HOW_TO).toEqual([
      String.raw`^\.claude/skills/hallmark/scripts/photos\.json$`,
      '^fake-',
      '^ZmFrZS',
    ]);

    const ignored = withReasons('.gitleaksignore');
    expect(
      ignored.map(({ entry }) => entry),
      HOW_TO,
    ).toEqual([
      'eb638c294585a2c1dd828f6a170944781aa468c5:packages/db/test/audit-tables.test.ts:generic-api-key:19',
      'a065b6cca6cc46fe8c76f592f244bccd33732707:packages/staff/src/first-password.ts:generic-api-key:5',
      'a21b1f6634f429572aca38f58b1f878d7fbe577a:apps/console/test/staff-new-form.test.tsx:generic-api-key:12',
    ]);
    for (const { entry, reason } of ignored) expect(reason.length, entry).toBeGreaterThan(40);
  });

  it('TC-R1-35-23 the allow lists of semgrep and OSV-Scanner are the present ones', () => {
    expect(entriesOf('.semgrepignore'), HOW_TO).toEqual([
      'docs/flow/',
      'docs/discovery/',
      '.claude/skills/',
      'docs/design-system/',
    ]);
    // Until the 7-day rule permits minimatch 11.0.25 (2027-01-01). Then the list is empty again.
    expect(entriesOf('osv-scanner.toml'), HOW_TO).toEqual([
      '[[IgnoredVulns]]',
      'id = "GHSA-p9q2-3w37-w9wr"',
      'ignoreUntil = 2027-01-08T00:00:00Z',
      'reason = "development and test tools only, patterns are not user input; fix blocked by the 7-day release age rule until 2027-01-01"',
    ]);
    expect(osvProblems(text('osv-scanner.toml'))).toEqual([]);

    // A list in another place changes a scan too.
    const others = repoFiles().filter(
      (file) =>
        /(^|\/)(\.?gitleaks[^/]*|\.semgrep[^/]*|osv-scanner[^/]*|\.gitleaksignore)$/.test(file) &&
        !file.startsWith('.claude/'),
    );
    expect(others, HOW_TO).toEqual([
      '.gitleaks.toml',
      '.gitleaksignore',
      '.semgrepignore',
      'osv-scanner.toml',
    ]);
    for (const file of ['package.json', 'pnpm-workspace.yaml']) {
      expect(text(file), `${file}: an ignored vulnerability of pnpm audit`).not.toMatch(
        /auditConfig|ignoreCves|ignoreGhsas/,
      );
    }
  });

  it('TC-R1-35-23 only 1 line of the code has a comment that stops a scan', () => {
    const files = repoFiles('apps', 'packages', 'infra', 'drives', 'masters', '.github').filter(
      (file) => /\.([cm]?[jt]sx?|sql|ya?ml|json|css)$|Dockerfile$/.test(file),
    );
    expect(files.length).toBeGreaterThan(1000);
    // The words have 2 parts, so that this file has no such comment.
    const word = `(${['gitleaks', 'allow'].join(':')}|${['no', 'sem'].join('')})`;
    const comment = new RegExp(`(//|/\\*|--|#).*${word}`);
    const hits = files.flatMap((file) =>
      text(file)
        .split('\n')
        .filter((line) => comment.test(line))
        .map((line) => `${file}: ${line.trim().split(' = ')[0] ?? ''}`),
    );
    expect(comment.test(`const a = 1; // ${['gitleaks', 'allow'].join(':')}`)).toBe(true);
    // The characters of a first password: a list, not a secret.
    expect(hits, HOW_TO).toEqual([
      'packages/staff/src/first-password.ts: export const FIRST_PASSWORD_ALPHABET',
    ]);
    expect(allProductSources()).toContain('packages/staff/src/first-password.ts');
  });

  it('TC-R1-35-23 each scan runs for each pull request, and a hit stops the CI', () => {
    expect(Object.keys(workflow.on)).toEqual(expect.arrayContaining(['pull_request', 'push']));
    // A filter of paths would leave out a change.
    expect(workflow.on.pull_request).toBeNull();

    const gitleaks = scanCommand('secret-scan', 'gitleaks');
    expect(gitleaks).toMatch(/ detect --source \/repo /);
    expect(gitleaks).toContain('--redact');
    expect(gitleaks).toContain('--log-opts="--full-history HEAD"');
    expect(gitleaks).not.toMatch(/--exit-code|--no-git|--config|--baseline-path|--max-target/);

    const semgrep = scanCommand('sast', 'semgrep');
    expect(semgrep).toMatch(/ semgrep scan .*--config p\/default/);
    expect(semgrep).toMatch(/ --error( |$)/);
    expect(semgrep).not.toMatch(/--exclude|--severity|--baseline|--disable-no|--no-error/);

    const audit = scanCommand('dependency-scan', 'pnpm audit');
    expect(audit).toBe('pnpm audit --prod --audit-level high');

    const osv = scanCommand('dependency-scan', 'osv-scanner');
    expect(osv).toMatch(/ scan source --lockfile pnpm-lock\.yaml$/);
  });

  it('TC-R1-35-23 (checks) an ignored vulnerability needs an ID, a reason and an end', () => {
    const table = (...lines: string[]): string => ['[[IgnoredVulns]]', ...lines].join('\n');
    const id = 'id = "GHSA-aaaa-bbbb-cccc"';
    const reason = 'reason = "The function is not used (R1-00)"';
    const end = 'ignoreUntil = 2027-01-31';
    expect(osvProblems(table(id, reason, end))).toEqual([]);
    expect(osvProblems(table(id, end))).toEqual(['"GHSA-aaaa-bbbb-cccc": no reason']);
    expect(osvProblems(table(id, reason))).toEqual(['"GHSA-aaaa-bbbb-cccc": no end']);
    expect(osvProblems(table(reason, end))).toEqual(['(no id): no ID']);
    expect(osvProblems('[[PackageOverrides]]\nignore = true')).toEqual([
      'PackageOverrides: not allowed',
    ]);
  });
});

// --- TC-R1-35-24 ------------------------------------------------------------------------------

// A name with a tag (for the reader) and a digest (for the machine).
const PINNED = /^[a-z0-9][a-z0-9._/-]*:[A-Za-z0-9._-]+@sha256:[0-9a-f]{64}$/;

// The images of the FROM and COPY --from lines of a Dockerfile. A name of an earlier stage is not
// an image.
function dockerfileImages(dockerfile: string): string[] {
  const lines = dockerfile.replace(/\\\n/g, ' ').split('\n');
  const stages = new Set<string>();
  const images: string[] = [];
  for (const line of lines) {
    const from = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (from?.[1] !== undefined) {
      if (!stages.has(from[1])) images.push(from[1]);
      if (from[2] !== undefined) stages.add(from[2]);
    }
    for (const match of line.matchAll(
      /^\s*(?:COPY|ADD|RUN)\s.*?(?:--from=|[, ]from=)([^\s,]+)/gi,
    )) {
      if (match[1] !== undefined && !stages.has(match[1])) images.push(match[1]);
    }
  }
  return images;
}

// The image of each `docker run`, `docker pull` and `docker create` of a script.
const WITH_VALUE = new Set(['-v', '-w', '-e', '-p', '-u', '--name', '--network', '--entrypoint']);

function dockerCommandImages(script: string): string[] {
  const images: string[] = [];
  for (const match of script
    .replace(/\\\n/g, ' ')
    .matchAll(/\bdocker (?:run|pull|create)\b(.*)/g)) {
    const words = (match[1] ?? '').trim().split(/\s+/);
    let index = 0;
    while (words[index]?.startsWith('-') === true) {
      index += WITH_VALUE.has(words[index] ?? '') ? 2 : 1;
    }
    images.push(words[index] ?? '(no image)');
  }
  return images;
}

const OWN_IMAGE = /^ghcr\.io\/ghochangfu\/prb-portal-[a-z]+:\$\{IMAGE_TAG:\?\}$/;
const HOW_TO_PIN = 'Give the tag and the digest: <name>:<tag>@sha256:<64 hex digits>.';

describe('the images', () => {
  const dockerfiles = repoFiles('apps', 'packages', 'infra').filter((file) =>
    /(^|\/)[^/]*Dockerfile[^/]*$/.test(file),
  );

  it('TC-R1-35-24 each image of the Dockerfiles, the CI and the development stack has a digest', () => {
    expect(dockerfiles).toEqual(
      ['api', 'console', 'otp', 'portal', 'recorder', 'worker'].map(
        (app) => `apps/${app}/Dockerfile`,
      ),
    );
    const found = new Map<string, string[]>();
    for (const file of dockerfiles) found.set(file, dockerfileImages(text(file)));

    const workflows = repoFiles('.github').filter((file) => /workflows\/.*\.ya?ml$/.test(file));
    expect(workflows).toEqual([CI]);
    for (const [name, job] of Object.entries(workflow.jobs)) {
      const images = Object.values(job.services ?? {}).map((service) => service.image);
      if (job.container !== undefined) {
        images.push(typeof job.container === 'string' ? job.container : job.container.image);
      }
      for (const step of job.steps ?? []) {
        images.push(...dockerCommandImages(step.run ?? ''));
        if (step.uses?.startsWith('docker://') === true) images.push(step.uses.slice(9));
      }
      if (images.length > 0) found.set(`${CI} (${name})`, images);
    }

    const composeFiles = repoFiles('apps', 'packages', 'infra').filter((file) =>
      /compose[^/]*\.ya?ml$/.test(file),
    );
    expect(composeFiles).toEqual([
      'infra/dev/docker-compose.yml',
      'infra/test-server/docker-compose.yml',
    ]);
    for (const file of composeFiles) {
      const compose = parse(text(file)) as { services: Record<string, { image?: string }> };
      found.set(
        file,
        Object.entries(compose.services)
          .map(([name, { image }]) => image ?? `${name}: no image`)
          // The images of this repository on the test server: the tag is the commit (R1-140).
          .filter((image) => !OWN_IMAGE.test(image)),
      );
    }

    // The walk has each place: 6 Dockerfiles, 3 scans, the services of the tests and the stack.
    expect([...found.keys()]).toEqual(
      expect.arrayContaining([
        ...dockerfiles,
        `${CI} (secret-scan)`,
        `${CI} (sast)`,
        `${CI} (dependency-scan)`,
        'infra/dev/docker-compose.yml',
      ]),
    );
    expect([...found.values()].flat().length).toBeGreaterThanOrEqual(15);
    for (const [place, images] of found) {
      expect(images.length, place).toBeGreaterThan(0);
      expect(
        images.filter((image) => !PINNED.test(image)),
        `${place}: ${HOW_TO_PIN}`,
      ).toEqual([]);
    }
  });

  it('TC-R1-35-24 the build program of each Dockerfile (the syntax line) has a digest', () => {
    // `# syntax=<image>` names the image that reads the Dockerfile and runs the build.
    const open = dockerfiles.flatMap((file) => {
      const image = /^#\s*syntax\s*=\s*(\S+)/im.exec(text(file))?.[1];
      return image === undefined || PINNED.test(image) ? [] : [`${file}: ${image}`];
    });
    expect(open, HOW_TO_PIN).toEqual([]);
  });

  it('TC-R1-35-24 (checks) the scan finds an image with no digest', () => {
    const digest = `@sha256:${'0'.repeat(64)}`;
    expect(PINNED.test(`node:24${digest}`)).toBe(true);
    for (const image of ['node', 'node:24', `node${digest}`, 'node:24@sha256:0']) {
      expect(PINNED.test(image), image).toBe(false);
    }
    expect(
      dockerfileImages(
        'FROM a:1 AS build\nFROM build AS b\nCOPY --from=build /x /x\nCOPY --from=c:2 /y /y',
      ),
    ).toEqual(['a:1', 'c:2']);
    expect(dockerCommandImages('docker run --rm -v "$PWD:/src:ro" -w /src a/b:1 scan')).toEqual([
      'a/b:1',
    ]);
  });
});
