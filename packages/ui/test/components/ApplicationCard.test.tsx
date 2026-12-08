// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ApplicationCard, STATUSES, type Status } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { S } from '../../src/fixtures/sample.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const pay = { label: 'Pay ₹170 fee', href: '/applications/1/pay' };

/** `null`: a draft with no application number. */
function card(status: Status, applicationNo: string | null = S.applicationNumber) {
  return markup(
    <ApplicationCard
      post={S.post}
      {...(applicationNo === null ? {} : { applicationNo })}
      status={status}
      next="Pay the fee by 15 January 2027"
      action={pay}
    />,
  );
}

describe('ApplicationCard', () => {
  it('TC-R1-38-60 (a) payment pending: title, number, badge, next box and 1 primary action', () => {
    const host = card('Payment pending');
    expect(textOf(host.querySelector('.rb-card h3'))).toBe('Lady Constable');
    expect(host.querySelector('.rb-id')?.textContent).toBe('WBPRB/CON/26/0041273');
    const badge = host.querySelector('.rb-badge');
    expect(badge?.getAttribute('class')).toBe('rb-badge rb-badge-warning');
    expect(textOf(badge)).toBe('Payment pending');
    expect(textOf(host.querySelector('div.rb-next'))).toBe('Pay the fee by 15 January 2027');
    const primary = host.querySelectorAll('.rb-btn-primary');
    expect(primary).toHaveLength(1);
    expect(primary[0]?.tagName).toBe('A');
    expect(primary[0]?.classList.contains('rb-btn')).toBe(true);
    expect(primary[0]?.getAttribute('href')).toBe('/applications/1/pay');
    expect(textOf(primary[0])).toBe('Pay ₹170 fee');
  });

  it('TC-R1-38-60 (b) not qualified: 0 primary buttons', () => {
    expect(card('Not qualified').querySelectorAll('.rb-btn-primary')).toHaveLength(0);
  });

  it('TC-R1-38-60 (c) selected: 0 primary buttons', () => {
    expect(card('Selected').querySelectorAll('.rb-btn-primary')).toHaveLength(0);
  });

  it('TC-R1-38-60 (d) a draft with no application number says Not submitted yet', () => {
    const host = card('Draft', null);
    expect(host.querySelector('.rb-id')).toBeNull();
    expect(host.textContent).toContain('Not submitted yet');
  });

  it('TC-R1-38-60 (more) rejected and absent show no action; no card has a Withdraw action', () => {
    for (const status of ['Rejected', 'Absent'] as const) {
      expect(card(status).querySelector('.rb-btn')).toBeNull();
    }
    for (const status of STATUSES) {
      expect(card(status).textContent).not.toMatch(/withdraw/i);
    }
  });

  it('TC-R1-38-60 (more) Bengali: the number label, the badge word and no next box when none', () => {
    const host = markup(<ApplicationCard lang="bn" post="মহিলা কনস্টেবল" status="Draft" />);
    expect(textOf(host.querySelector('h3'))).toBe('মহিলা কনস্টেবল');
    expect(host.textContent).toContain('এখনও জমা দেওয়া হয়নি');
    expect(textOf(host.querySelector('.rb-badge'))).toBe('খসড়া');
    expect(host.querySelector('.rb-next')).toBeNull();
    expect(host.querySelector('.rb-btn')).toBeNull();
  });

  it('TC-R1-38-60 (fixture) the application-card fixture', () => {
    const host = markup(contentFixtures['application-card']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('.rb-card h3')).not.toBeNull();
    expect(host.querySelector('.rb-badge')).not.toBeNull();
    expect(host.textContent).not.toMatch(/withdraw/i);
  });
});
