// R1-161, pull request 3: the look of the detail pages and of the forms. The pages use the parts of
// the console, each part of the version page is in the list of parts, the files are buttons, and
// each confirm page and each reason field is still there.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { VersionFiles } from '../components/drives/VersionFiles.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function sources(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.tsx'))
    .map((file) => join(folder, file).replaceAll('\\', '/'));
}
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const FILES = [...sources('app'), ...sources('components')];

describe('the detail pages and the forms', () => {
  it('TC-R1-161-34 no page uses the table or the review list of the candidate portal', () => {
    const found = FILES.filter((file) => /<(DataTable|ReviewList)\b/.test(read(file)));
    expect(found).toEqual([]);
  });

  it('TC-R1-161-35 each confirm page is there', () => {
    const pages = FILES.filter((file) => file.endsWith('page.tsx'));
    for (const page of [
      'app/drives/[code]/versions/[version]/publish/page.tsx',
      'app/drives/[code]/versions/[version]/recheck/page.tsx',
      'app/drives/config-drafts/[id]/discard/page.tsx',
      'app/drives/config-drafts/[id]/send/page.tsx',
      'app/contact-changes/candidates/[candidateId]/lock/page.tsx',
      'app/master-data/[list]/[code]/active/page.tsx',
      'app/staff/[id]/[action]/page.tsx',
    ]) {
      expect(pages, page).toContain(page);
    }
  });

  it('TC-R1-161-35 each form with a reason still has its reason field', () => {
    const withReason = FILES.filter((file) =>
      /name="reason"|<ReasonField\b/.test(read(file)),
    ).sort();
    expect(withReason).toEqual(
      [
        'components/contact/ContactForm.tsx',
        'components/contact/ReasonActionForm.tsx',
        'components/contact/ReasonField.tsx',
        'components/drive-drafts/AcceptForm.tsx',
        'components/drive-drafts/SendForm.tsx',
        'components/drives/ReasonForm.tsx',
        'components/duplicates/PairActionForm.tsx',
        'components/holds/HoldDecisionForm.tsx',
        'components/master-data/MasterChangeForm.tsx',
        'components/staff/NewStaffForm.tsx',
        'components/staff/StaffActionForm.tsx',
      ].sort(),
    );
  });

  it('TC-R1-161-36 the files of a version are buttons', () => {
    const html = renderToStaticMarkup(<VersionFiles driveCode="kpsi26" version={2} hasTestSet />);
    const links = html.match(/<a [^>]*>/g) ?? [];
    expect(links).toHaveLength(3);
    for (const link of links) expect(link).toContain('rb-btn-secondary');
    expect(html).toContain('id="files"');
  });

  // These links show only after a form is sent, so the browser test of the pages does not see them.
  it.each([
    ['components/drive-drafts/RequestState.tsx', 'DRAFT_TEXT.requestReload'],
    ['components/staff/NewStaffForm.tsx', 'TEXTS.open'],
    ['components/contact/ContactForm.tsx', 'CONTACT_TEXT.showRequests'],
    ['app/drives/config-drafts/[id]/results/page.tsx', 'DRAFT_TEXT.sendLink'],
  ])('TC-R1-161-37 (source) a link to an action is a button: %s', (file, text) => {
    const before = read(file).split(`{${text}}`)[0] ?? '';
    expect(before.slice(before.lastIndexOf('<'))).toMatch(/^<Button variant="secondary" href=/);
  });
});
