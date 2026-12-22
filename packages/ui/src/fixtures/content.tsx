// The gallery fixtures of the content components (Task 7). The values are the sample data of the
// mockups (S), with owner decision 3.
import { AcknowledgementSlip } from '../content/AcknowledgementSlip.js';
import { ApplicationCard } from '../content/ApplicationCard.js';
import { ApplicationStepper } from '../content/ApplicationStepper.js';
import { DataTable, isNew, NewMark } from '../content/DataTable.js';
import { Declaration } from '../content/Declaration.js';
import { EligibilityList } from '../content/EligibilityList.js';
import { EmptyState } from '../content/EmptyState.js';
import { Notice } from '../content/Notice.js';
import { PageHeader } from '../content/PageHeader.js';
import { RecruitmentStages } from '../content/RecruitmentStages.js';
import { ReviewList } from '../content/ReviewList.js';
import { STATUSES, StatusBadge } from '../content/StatusBadge.js';
import { VacancyCard } from '../content/VacancyCard.js';
import { formatMoney } from '../text/format.js';
import { KeepOpenFixture, SessionWarningFixture } from './content-modal.js';
import { S } from './sample.js';
import type { FixtureMap } from './types.js';

/** A fixed clock for the fixtures: 13 January 2027, 6:29 pm IST, 2 days before the last date. */
const NOW = new Date('2027-01-13T12:59:00Z');
const DAY = 24 * 60 * 60 * 1000;

export const contentFixtures: FixtureMap = {
  'page-header': {
    render: () => (
      <PageHeader
        title="Apply for Constable"
        meta={`Advt. no. ${S.advertisement}`}
        lead="Read the advertisement before you apply."
        actions={[
          { label: 'Download advertisement (PDF, 980 KB)', href: '#advt', variant: 'secondary' },
          { label: 'Apply now', href: '#apply', variant: 'primary' },
        ]}
      />
    ),
  },
  'application-stepper': {
    render: ({ lang }) => (
      <ApplicationStepper
        lang={lang}
        label="Registration steps"
        steps={['Your details', 'Email ID', 'Password']}
        current={2}
        hrefs={['#step-1', '#step-2', '#step-3']}
      />
    ),
  },
  'review-list': {
    render: ({ lang }) => (
      <ReviewList
        lang={lang}
        title="Personal details"
        changeHref="#step-1"
        rows={[
          { label: "Candidate's name", value: S.candidate.name.toUpperCase() },
          { label: 'Date of birth', value: '14 August 2003' },
          { label: 'Category', value: S.category },
        ]}
      />
    ),
  },
  declaration: {
    render: ({ lang }) => (
      <form action="#" method="get">
        <Declaration
          lang={lang}
          title="Declaration"
          name="declare"
          statements={[
            'All the information I have given in this application is true and complete.',
            'I meet the eligibility conditions in the advertisement on the cut-off date.',
            'I understand that the Board can cancel my candidature at any stage if any information is false.',
          ]}
          place={
            <div className="rb-field">
              <label className="rb-label" htmlFor="declaration-place">
                Place
              </label>
              <input
                className="rb-input"
                id="declaration-place"
                name="place"
                autoComplete="address-level2"
                required
              />
            </div>
          }
          submitLabel="Submit application"
        />
      </form>
    ),
  },
  'acknowledgement-slip': {
    render: ({ lang }) => (
      <AcknowledgementSlip
        lang={lang}
        applicationNo={S.applicationNumber}
        title="Application submitted"
        rows={[
          { label: 'Post', value: `${S.post}, West Bengal Police` },
          { label: 'Advertisement', value: S.advertisement },
          { label: 'Candidate', value: S.candidate.name.toUpperCase() },
          { label: 'Fee paid', value: `${formatMoney(S.fee)} on 7 December 2026` },
        ]}
        submittedOn={S.lastUpdated}
        pdf={{ href: '#acknowledgement.pdf', size: 92160 }}
        next={
          <>
            <h2>Next: preliminary written test</h2>
            <p>Admit cards come on this portal about 10 days before the test.</p>
          </>
        }
      />
    ),
  },
  'vacancy-card': {
    render: ({ lang }) => (
      <VacancyCard
        lang={lang}
        title="Recruitment of Constables in West Bengal Police, 2026"
        meta={`Advt. no. ${S.advertisement}, published 1 December 2026`}
        facts={[
          { label: 'Vacancies', value: '7,500' },
          { label: 'Qualification', value: 'Madhyamik' },
          { label: 'Age on 1 Jan 2027', value: '18 to 30 years' },
          { label: 'Fee', value: formatMoney(S.fee) },
        ]}
        lastDate={S.lastDate}
        now={NOW}
        actions={
          <>
            <a href="#advt">Read advertisement (PDF, 980 KB)</a>
            <a className="rb-btn rb-btn-primary rb-btn-sm" href="#apply">
              Apply now
            </a>
          </>
        }
      />
    ),
  },
  'application-card': {
    render: ({ lang }) => (
      <div className="rb-stack">
        <ApplicationCard
          lang={lang}
          post={S.post}
          applicationNo={S.applicationNumber}
          status="Payment pending"
          next="Pay the fee by 15 January 2027"
          action={{ label: `Pay ${formatMoney(S.fee)} fee`, href: '#pay' }}
        />
        <ApplicationCard
          lang={lang}
          post="Sub-Inspector (Unarmed Branch), 2025"
          applicationNo="WBPRB/SI/25/0008821"
          status="Not qualified"
          next="Not qualified in the final written test"
        />
        <ApplicationCard lang={lang} post="Constable, 2026" status="Draft" />
      </div>
    ),
  },
  'status-badge': {
    render: ({ lang }) => (
      <ul className="rb-actions">
        {STATUSES.map((status) => (
          <li key={status}>
            <StatusBadge status={status} lang={lang} />
          </li>
        ))}
      </ul>
    ),
  },
  'recruitment-stages': {
    render: ({ lang }) => (
      <RecruitmentStages
        lang={lang}
        stages={[
          {
            title: 'Application',
            state: 'done',
            meta: ['Submitted 7 Dec 2026, fee received'],
            badge: 'Submitted',
          },
          {
            title: 'Preliminary written test',
            state: 'done',
            meta: ['15 Mar 2027, Asansol Engineering College', 'Qualified with 47.5 of 85 marks'],
            badge: 'Qualified',
          },
          {
            title: 'Physical Measurement Test (PMT) and Physical Efficiency Test (PET)',
            state: 'current',
            meta: ['12 Feb 2027, 6:00 am, Barrackpore Police Lines'],
            badge: 'Admit card issued',
          },
          { title: 'Final written test', state: 'upcoming', meta: ['Date to be announced'] },
          { title: 'Interview', state: 'upcoming', meta: ['Date to be announced'] },
          {
            title: 'Medical examination and verification',
            state: 'upcoming',
            meta: ['Date to be announced'],
          },
          { title: 'Final merit list', state: 'upcoming', meta: ['Published on this portal'] },
        ]}
      />
    ),
  },
  'data-table': {
    render: ({ lang }) => (
      <DataTable
        caption="Latest notices"
        columns={[
          { key: 'date', label: 'Date' },
          { key: 'notice', label: 'Notice' },
          { key: 'file', label: 'File' },
        ]}
        rows={[
          {
            date: '13 Jan 2027',
            notice: (
              <>
                Corrigendum: last date for fee payment extended
                {isNew(new Date(NOW.getTime() - DAY), NOW) ? <NewMark lang={lang} /> : null}
              </>
            ),
            file: <a href="#corrigendum.pdf">Download (PDF, 240 KB)</a>,
          },
          {
            date: '1 Dec 2026',
            notice: 'Advertisement: recruitment of Constables in West Bengal Police, 2026',
            file: <a href="#advt.pdf">Download (PDF, 1.2 MB)</a>,
          },
        ]}
      />
    ),
  },
  'data-table-stack': {
    // The admit card table of mockup p18.
    render: () => (
      <DataTable
        caption="Admit cards issued to you"
        stackOnPhone
        columns={[
          { key: 'post', label: 'Post' },
          { key: 'stage', label: 'Stage' },
          { key: 'when', label: 'Date and time' },
          { key: 'venue', label: 'Venue' },
          { key: 'card', label: 'Admit card' },
        ]}
        rows={[
          {
            post: 'Sub-Inspector (Unarmed Branch), 2025',
            stage: 'Physical Measurement Test (PMT) and Physical Efficiency Test (PET)',
            when: '12 Feb 2027, 6:00 am',
            venue: 'Barrackpore Police Lines',
            card: <a href="#admit-card.pdf">Download (PDF, 180 KB)</a>,
          },
        ]}
      />
    ),
  },
  notice: {
    render: () => (
      <div className="rb-stack">
        <Notice tone="info" title="Admit cards for PMT and PET are out">
          Download yours from Admit cards. Bring a printed copy.
        </Notice>
        <Notice tone="success" announce>
          Fee of ₹170 received.
        </Notice>
        <Notice tone="warning">
          Your OBC-A certificate must be issued on or before 15 January 2027.
        </Notice>
        <Notice tone="danger" announce>
          The payment did not go through. No money was taken.
        </Notice>
        <Notice tone="deadline" title="Last date for fee payment: 15 January 2027">
          Applications without the fee are not considered.
        </Notice>
      </div>
    ),
  },
  modal: {
    // `?host=keep`: a host that counts the onClose calls and keeps the dialog open (R1-101).
    render: ({ lang, params }) =>
      params.host === 'keep' ? (
        <KeepOpenFixture lang={lang} />
      ) : (
        <SessionWarningFixture lang={lang} />
      ),
  },
  'empty-state': {
    render: () => (
      <EmptyState
        title="You have no admit card yet"
        body="Your admit card shows here when the Board issues it."
        action={{ label: 'See open advertisements', href: '#advertisements' }}
      />
    ),
  },
  'eligibility-list': {
    render: ({ lang }) => (
      <EligibilityList
        lang={lang}
        rows={[
          {
            rule: 'Age on 1 January 2027: 18 to 30 years',
            result: 'meets',
            value: 'You are 23 years 4 months 18 days',
          },
          {
            rule: 'Qualification: a graduate degree on 1 January 2027',
            result: 'fails',
            value: 'Your profile shows Higher Secondary, 2021',
          },
        ]}
      />
    ),
  },
};
