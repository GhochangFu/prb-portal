// R1-108 (TC-R1-108-57): the README tells the operator about the configuration drafts: the pages,
// the 3 tables and their rights, the routes with their audit action, the 2 limits of a start, the
// error codes, and the order of the migrations 0035 to 0037. It also names the process that records a
// draft: its login, its settings, its log lines, the alerts, the files for git, and the runbook.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const README = readFileSync(join(repoRoot, 'README.md'), 'utf8');

// The text of the section with the heading, up to the next heading of the same level or higher.
function sectionOf(heading: string): string {
  const start = README.indexOf(`\n${heading}\n`);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const level = heading.indexOf(' ');
  const body = README.slice(start + heading.length + 1);
  const next = Array.from(body.matchAll(/\n(#+) /g)).find(
    (match) => (match[1] ?? '').length <= level,
  );
  return next === undefined ? body : body.slice(0, next.index);
}

// The text on 1 line: a sentence can go over a line end.
const flat = (text: string): string => text.replace(/\s+/g, ' ');

const HEADING = '## Configuration drafts in the console';

const ROUTES = [
  ['GET /admin/v1/drive-drafts', 'drive_config_draft.list_read'],
  ['GET /admin/v1/drive-drafts/:id', 'drive_config_draft.read'],
  ['GET /admin/v1/drive-drafts/:id/check', 'drive_config_draft.checked'],
  ['GET /admin/v1/drive-drafts/:id/seat-matrix', 'drive_config_draft.read'],
  ['GET /admin/v1/drive-drafts/:id/results', 'drive_config_draft.results_read'],
  ['POST /admin/v1/drive-drafts', 'drive_config_draft.started'],
  ['POST /admin/v1/drive-drafts/:id/basic', 'drive_config_draft.saved'],
  ['POST /admin/v1/drive-drafts/:id/seat-matrix', 'drive_config_draft.saved'],
  ['POST /admin/v1/drive-drafts/:id/results/accept', 'drive_config_draft.results_accepted'],
  ['POST /admin/v1/drive-drafts/:id/send', 'drive_config_draft.sent'],
  ['POST /admin/v1/drive-drafts/:id/send/cancel', 'drive_config_draft.send_cancelled'],
  ['POST /admin/v1/drive-drafts/:id/next-version', 'drive_config_draft.version_moved'],
  ['POST /admin/v1/drive-drafts/:id/discard', 'drive_config_draft.discarded'],
] as const;

describe('the README of the configuration drafts', () => {
  it('TC-R1-108-57 (docs) the section names the pages, the 3 tables, their rights and the limits', () => {
    const section = flat(sectionOf(HEADING));
    expect(section).toContain('`/drives/config-drafts`');
    const pages = sectionOf('### The pages of the console');
    for (const page of [
      '',
      '/new',
      '/<id>',
      '/<id>/seat-matrix',
      '/<id>/results',
      '/<id>/send',
      '/<id>/other-parts',
      '/<id>/discard',
    ]) {
      expect(pages, page).toContain(`| \`/drives/config-drafts${page}\` `);
    }
    expect(pages).toContain('| `/seat-matrix` ');
    expect(pages).toContain('| `/drives/<code>/versions/<n>/files/<name>` ');
    for (const table of ['', '_test_set', '_writer']) {
      expect(section, table).toContain(`\`drive_config_draft${table}\``);
    }
    for (const sentence of [
      'The login `prb_admin` writes the 3 tables; `prb_recorder` reads them and changes only the state of a draft.',
      'No login can delete a row.',
      'The database writes the writer rows',
      'At most 20 drafts can be open at the same time',
      '1 person can start at most 20 drafts in 24 hours',
      '1 person can send at most 20 drafts in 24 hours',
    ]) {
      expect(section, sentence).toContain(sentence);
    }
    expect(flat(README)).not.toContain('The console does not record a version yet.');
  });

  it('TC-R1-108-57 (docs) the section has 1 row for each route, with its audit action, and the error codes', () => {
    const section = sectionOf(HEADING);
    const rows = section.split('\n').filter((line) => /^\| `(GET|POST) /.test(line));
    expect(rows).toHaveLength(ROUTES.length);
    for (const [index, [route, action]] of ROUTES.entries()) {
      expect(rows[index], route).toContain(`| \`${route}\` `);
      expect(rows[index], route).toContain(`\`${action}\``);
    }
    for (const code of [
      'config_draft_not_found',
      'config_draft_changed',
      'config_draft_closed',
      'config_draft_exists',
      'config_draft_open_limit',
      'config_draft_day_limit',
      'config_draft_code_invalid',
      'config_draft_invalid',
      'config_draft_too_large',
      'drive_exists',
      'version_not_found',
      'version_unreadable',
      'test_candidates_missing',
      'config_draft_send_closed',
      'config_draft_version_free',
      'config_draft_not_passed',
      'config_draft_not_acceptable',
      'config_draft_result_unknown',
      'config_draft_send_limit',
    ]) {
      expect(section, code).toContain(`\`${code}\``);
    }
  });

  it('TC-R1-108-57 (docs) the section gives the order of the migrations 0035, 0036 and 0037', () => {
    const section = flat(sectionOf(HEADING));
    expect(section).toContain('`0037_drive_config_draft`');
    expect(section).toMatch(/0035.*0036.*`migration_order`/);
  });

  it('TC-R1-108-115 (docs) runbook entry 28 gives the order of the deployment and the step for a new drive', () => {
    const runbook = flat(sectionOf('## Database operations (runbook)'));
    const start = runbook.indexOf(' 28. **');
    expect(start).toBeGreaterThan(0);
    const entry = runbook.slice(start);
    let last = -1;
    for (const step of [
      'secret manager',
      '`cli bootstrap`',
      '`pnpm --filter @prb/db migrate`',
      'Deploy the admin group and the worker',
      'Start the recorder',
    ]) {
      const at = entry.indexOf(step, last + 1);
      expect(at, step).toBeGreaterThan(last);
      last = at;
    }
    for (const word of [
      'PRB_RECORDER_PASSWORD',
      'RECORDER_DATABASE_URL',
      'RECORDER_RESERVED_DRIVE_CODES',
      'pnpm --filter @prb/db cli create-drive <code>',
      'creating',
      'failed',
      'too_many_attempts',
      'recorder_run_timeout',
      'drive_alert_refused',
    ]) {
      expect(entry, word).toContain(word);
    }
  });

  it('TC-R1-108-117 (docs) the settings, the telemetry name and each log line of the recorder are there', () => {
    const settings = sectionOf('## Settings');
    for (const name of [
      'PRB_RECORDER_PASSWORD',
      'RECORDER_DATABASE_URL',
      'RECORDER_RESERVED_DRIVE_CODES',
    ]) {
      expect(settings, name).toContain(`| \`${name}\` `);
    }
    expect(sectionOf('### Service names')).toContain('`prb-recorder`');
    expect(sectionOf('## Run locally')).toContain('pnpm --filter recorder dev');
    const section = sectionOf(HEADING);
    for (const event of [
      'recorder_request_done',
      'recorder_request_lost',
      'recorder_fault',
      'recorder_run_timeout',
      'recorder_no_reserved_codes',
      'recorder_stopped',
    ]) {
      expect(section, event).toContain(`| \`${event}\` `);
    }
  });

  it('TC-R1-108-146 (docs) the README has the span and the metric of the recorder', () => {
    const traces = sectionOf('### Traces');
    for (const name of ['recorder.run', 'prb.recorder.result', 'prb.recorder.code']) {
      expect(traces, name).toContain(`\`${name}\``);
    }
    const row = sectionOf('### Metrics')
      .split('\n')
      .find((line) => line.startsWith('| `prb.recorder.runs`'));
    for (const result of ['idle', 'fault', 'lost', 'queued', 'recorded', 'refused', 'failed']) {
      expect(row, result).toContain(`\`${result}\``);
    }
    const names = sectionOf('### Service names');
    expect(names).not.toContain('no span');
    const runbook = sectionOf('## Database operations (runbook)');
    const point = runbook.slice(runbook.indexOf('\n17. '), runbook.indexOf('\n18. '));
    expect(point).toContain('5 service names');
    expect(point).toContain('`prb-recorder`');
    expect(point).not.toContain('no span');
  });

  it('TC-R1-108-119 (docs) the README names the queue of the alerts, the 2 e-mails and the log lines', () => {
    const section = sectionOf(HEADING);
    for (const name of [
      'drive-alert',
      'staff_config_recorded_email',
      'staff_config_published_email',
    ]) {
      expect(section, name).toContain(`\`${name}\``);
    }
    for (const event of [
      'drive_alert_disabled',
      'drive_alert_refused',
      'drive_alert_not_added',
      'drive_alert_job_failed',
    ]) {
      expect(section, event).toContain(`| \`${event}\` `);
    }
  });

  it('TC-R1-108-132 (docs) the README and the design give the 2 rules of the persons who approve', () => {
    const publish = sectionOf('### Routes of the configuration publish');
    for (const code of ['approver_changed_draft', 'approver_took_part', 'file_not_found']) {
      expect(publish, code).toContain(`| \`${code}\` `);
    }
    expect(publish).toContain('`drive_config.file_downloaded`');
    const design = flat(
      readFileSync(
        join(repoRoot, 'docs/superpowers/specs/2026-12-05-prb-portal-design.md'),
        'utf8',
      ),
    );
    for (const sentence of [
      'A person who changed or sent the draft of a version cannot approve it.',
      'A person who prepared, approved or published the version cannot approve its re-check',
    ]) {
      expect(design, sentence).toContain(sentence);
      expect(flat(README), sentence).toContain(sentence);
    }
  });
});
