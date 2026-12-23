// The parts of the helpdesk detail page (R1-25 Task 11), rendered on the server with no browser:
// the profile (a generic walk over the profile view, so a new key of R1-61 shows with no change),
// the table of the applications and the file links of 1 drive. No part has a form control or an
// img, and each file link is a plain `a` to the file route of the console (no signed link).
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApplicationTable } from '../components/helpdesk/ApplicationTable.js';
import { FileList } from '../components/helpdesk/FileList.js';
import { ProfileView } from '../components/helpdesk/ProfileView.js';
import type { HelpdeskCandidateAnswer, HelpdeskFile } from '../lib/admin-api.server.js';
import type { Forward } from '../lib/request-info.js';

const H1 = '0192f4a0-7c5e-7b3a-9d41-3f6c8e2a1b50';

// The ProfileView of H1 (the shape of buildProfileView of @prb/profile, Aadhaar 0124).
function viewOfH1(): Record<string, unknown> {
  const master = (code: string, nameEn: string) => ({ code, nameEn, nameBn: nameEn, active: true });
  return {
    version: 3,
    personal: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      fatherName: 'SUMAN MONDAL',
      motherName: 'RITA MONDAL',
      gender: 'female',
      category: 'general',
    },
    contact: { mobile: '9876543210', email: 'ananya.mondal@example.com' },
    aadhaar: { last4: '0124' },
    address: {
      permanent: {
        state: master('WB', 'West Bengal'),
        line: '1 Park Road',
        district: master('KOL', 'Kolkata'),
        districtName: null,
        subdivision: null,
        policeStation: null,
        policeStationName: null,
        postOffice: 'Park',
        pinCode: '700001',
        railwayStation: '',
      },
      communicationSameAsPermanent: true,
      communication: null,
    },
    education: [{ level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null }],
    languages: [{ language: 'bengali', ability: 'read_write' }],
    completeSections: ['personal', 'contact'],
  };
}

const FILES: HelpdeskFile[] = [
  {
    slot: 'photo',
    label: { en: 'Photograph', bn: 'ছবি' },
    contentType: 'image/jpeg',
    sizeBytes: 38211,
    checkedAt: '2026-12-15T09:00:00.000Z',
  },
  {
    slot: 'signature',
    label: { en: 'Signature', bn: 'স্বাক্ষর' },
    contentType: 'image/jpeg',
    sizeBytes: 20480,
    checkedAt: '2026-12-15T09:01:40.000Z',
  },
  {
    slot: 'document.madhyamik_admit',
    label: { en: 'Madhyamik admit card', bn: 'মাধ্যমিক প্রবেশপত্র' },
    contentType: 'application/pdf',
    sizeBytes: 204800,
    checkedAt: '2026-12-15T09:03:20.000Z',
  },
  {
    slot: 'document.caste_cert',
    label: null,
    contentType: 'application/pdf',
    sizeBytes: 1000,
    checkedAt: '2026-12-15T09:03:20.000Z',
  },
];

const APPLICATIONS: HelpdeskCandidateAnswer['applications'] = [
  {
    driveCode: 'wbpc26',
    applicationNo: null,
    applicationState: 'draft',
    paymentState: null,
    changedAt: '2026-12-16T08:00:00.000Z',
    files: [],
  },
  {
    driveCode: 'kpsi26',
    applicationNo: 'KS26000001',
    applicationState: 'submitted',
    paymentState: 'not_required',
    changedAt: '2026-12-15T10:00:00.000Z',
    files: FILES,
  },
];

// The text of an HTML part: the tags removed, the character references of React read back.
function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

// The texts of the elements that match the pattern.
function texts(html: string, pattern: RegExp): string[] {
  return Array.from(html.matchAll(pattern), (match) => plain(match[1] ?? ''));
}

// The pairs of dt and dd texts of the html, in order (a dd with a nested dl gives its first text).
function terms(html: string): string[] {
  return texts(html, /<dt[^>]*>(.*?)<\/dt>/g);
}

const FORM_CONTROL = /<(input|textarea|select|button|form|img)[\s>]/i;

describe('the parts of the helpdesk detail page', () => {
  it('TC-R1-25-14 (component) ProfileView shows an unknown key', () => {
    const html = renderToStaticMarkup(<ProfileView profile={viewOfH1()} />);
    // The profile is a dl; the known labels and the values of the format functions show.
    expect(html).toMatch(/<dl[\s>]/);
    const dts = terms(html);
    for (const label of [
      'Name',
      'Date of birth',
      "Father's name",
      "Mother's name",
      'Mobile',
      'E-mail',
      'Aadhaar number',
      'PIN code',
      'Board',
    ]) {
      expect(dts, label).toContain(label);
    }
    for (const value of [
      'ANANYA MONDAL',
      '14 Aug 2003',
      '+91 98765 43210',
      'ananya.mondal@example.com',
      'XXXX XXXX 0124',
      '700001',
      'WBBSE',
    ]) {
      expect(html, value).toContain(value);
    }
    expect(html).not.toContain('234567890124');
    // Each group title shows (as a heading of level 3 or a term of a nested list).
    for (const title of ['Personal details', 'Contact', 'Address', 'Education 1', 'Languages']) {
      expect(html, title).toContain(title);
    }

    // A key that the page does not know shows its key as the label; no key is dropped.
    const more = viewOfH1();
    (more['personal'] as Record<string, unknown>)['maritalStatus'] = 'unmarried';
    more['extra'] = { religion: 'x', note: '<b>bold</b>' };
    const moreHtml = renderToStaticMarkup(<ProfileView profile={more} />);
    const moreTerms = terms(moreHtml);
    expect(moreTerms).toContain('maritalStatus');
    expect(moreTerms).toContain('religion');
    expect(moreHtml).toContain('>unmarried<');
    expect(moreHtml).toContain('>extra<');
    for (const term of dts) expect(moreTerms).toContain(term);
    // No value is HTML.
    expect(moreHtml).not.toContain('<b>');
    expect(moreHtml).toContain('&lt;b&gt;bold&lt;/b&gt;');

    // A Bengali value has lang="bn"; an English value has no lang.
    const bengali = viewOfH1();
    (bengali['personal'] as Record<string, unknown>)['name'] = 'রহিম শেখ';
    const bengaliHtml = renderToStaticMarkup(<ProfileView profile={bengali} />);
    expect(texts(bengaliHtml, /<[^>]+lang="bn"[^>]*>(.*?)<\//g)).toContain('রহিম শেখ');
    expect(html).not.toContain('lang=');
    // The Aadhaar of a key that is not in the ring.
    const unreadable = viewOfH1();
    unreadable['aadhaar'] = { unreadable: true };
    expect(renderToStaticMarkup(<ProfileView profile={unreadable} />)).toContain('Cannot be read');
  });

  it('TC-R1-25-73 (component) the page parts have no form control', () => {
    const profile = renderToStaticMarkup(<ProfileView profile={viewOfH1()} />);
    const table = renderToStaticMarkup(<ApplicationTable applications={APPLICATIONS} />);
    const files = renderToStaticMarkup(
      <FileList candidateId={H1} driveCode="kpsi26" files={FILES} />,
    );
    const none = renderToStaticMarkup(<FileList candidateId={H1} driveCode="wbpc26" files={[]} />);
    const down = renderToStaticMarkup(<FileList candidateId={H1} driveCode="kpc26" files={null} />);
    for (const [name, html] of Object.entries({ profile, table, files, none, down })) {
      expect(FORM_CONTROL.test(html), name).toBe(false);
    }

    // The applications: the columns and the words of the values.
    expect(texts(table, /<th scope="col"[^>]*>(.*?)<\/th>/g)).toEqual([
      'Drive',
      'Application number',
      'Application state',
      'Payment state',
      'Last change',
    ]);
    expect(texts(table, /<caption[^>]*>(.*?)<\/caption>/g)).toHaveLength(1);
    const rows = Array.from(table.matchAll(/<tr[^>]*>(.*?)<\/tr>/gs), (m) =>
      texts(m[1] ?? '', /<t[hd][^>]*>(.*?)<\/t[hd]>/g),
    ).slice(1);
    expect(rows).toEqual([
      ['wbpc26', 'Not given yet', 'Draft', 'Not given', '16 Dec 2026, 13:30 IST'],
      ['kpsi26', 'KS26000001', 'Submitted', 'Not required', '15 Dec 2026, 15:30 IST'],
    ]);

    // The file links: plain links to the file route of the console, never a signed link.
    expect(texts(files, /<a [^>]*>(.*?)<\/a>/g)).toEqual([
      'Open the photo',
      'Open the signature',
      'Download Madhyamik admit card',
      'Download caste_cert',
    ]);
    const hrefs = Array.from(files.matchAll(/href="([^"]*)"/g), (m) => m[1]);
    expect(hrefs).toEqual([
      `/helpdesk/candidates/${H1}/files/kpsi26/photo`,
      `/helpdesk/candidates/${H1}/files/kpsi26/signature`,
      `/helpdesk/candidates/${H1}/files/kpsi26/document.madhyamik_admit`,
      `/helpdesk/candidates/${H1}/files/kpsi26/document.caste_cert`,
    ]);
    // The photo and the signature open in a new tab; a document opens as a download (no target).
    const anchors = Array.from(files.matchAll(/<a [^>]*>/g), (m) => m[0]);
    expect(anchors.map((a) => a.includes('target="_blank"'))).toEqual([true, true, false, false]);
    for (const anchor of anchors.slice(0, 2)) {
      expect(anchor).toContain('rel="noopener noreferrer"');
    }
    expect(files).not.toMatch(/X-Amz-|files\/kpsi26\/[a-z2-7]{26}/);
    // The English console shows no Bengali label.
    expect(files).not.toContain('মাধ্যমিক');

    expect(none).toContain('No files');
    expect(none).not.toContain('<a ');
    expect(down).toContain('The files of drive kpc26 cannot be shown now. Try again later.');
    expect(down).not.toContain('<a ');

    // A candidate ID, a drive code or a slot of a bad form gives the text with no link.
    const bad = renderToStaticMarkup(
      <FileList
        candidateId="abc"
        driveCode="kpsi26"
        files={[{ ...FILES[0], slot: 'photo' } as HelpdeskFile]}
      />,
    );
    expect(bad).toContain('Open the photo');
    expect(bad).not.toContain('<a ');
    const badSlot = renderToStaticMarkup(
      <FileList
        candidateId={H1}
        driveCode="kpsi26"
        files={[{ ...FILES[0], slot: '../x' } as HelpdeskFile]}
      />,
    );
    expect(badSlot).not.toContain('<a ');
  });
});

describe('the call of the detail page', () => {
  const ADMIN_API_URL = 'http://api-internal.test:3101';
  const TOKEN = 'A'.repeat(43);
  const FORWARD: Forward = {
    ip: '203.0.113.7',
    userAgent: 'prb-test/1.0',
    requestId: '0b6f6c55-9f2d-4c5e-8d1c-1f0f3c1d2e3f',
  };

  beforeEach(() => {
    vi.stubEnv('ADMIN_API_URL', ADMIN_API_URL);
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('TC-R1-25-73 (unit) getHelpdeskCandidate reads the lower-case ID and makes no call for a bad ID', async () => {
    const answer = { candidateId: H1, registrationNo: 'WBPRB26R0000001', contactRequests: [] };
    const fetchMock = vi.fn(() => Promise.resolve(Response.json(answer, { status: 200 })));
    vi.stubGlobal('fetch', fetchMock);
    vi.resetModules();
    const api = await import('../lib/admin-api.server.js');
    expect(await api.getHelpdeskCandidate(TOKEN, FORWARD, H1.toUpperCase())).toEqual({
      status: 'ok',
      value: answer,
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe(`${ADMIN_API_URL}/admin/v1/helpdesk/candidates/${H1}`);
    expect(init.method ?? 'GET').toBe('GET');
    expect(init.cache).toBe('no-store');
    for (const bad of ['abc', '00000000-0000-0000-0000-000000000000', `${H1}/../x`, `${H1} `]) {
      expect(await api.getHelpdeskCandidate(TOKEN, FORWARD, bad), bad).toEqual({
        status: 'not_found',
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // The drive code rule of the file links is the rule of the server module.
    const view = await import('../lib/helpdesk-view.js');
    expect(view.FILE_DRIVE_CODE.source).toBe(api.DRIVE_CODE.source);
  });
});
