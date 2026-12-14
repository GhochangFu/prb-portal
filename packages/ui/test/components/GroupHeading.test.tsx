// @vitest-environment jsdom
// R1-58 Task 10: the group heading of the step card (revamp §6.2 item 4).
import { describe, expect, it } from 'vitest';
import { GroupHeading } from '../../src/layout/GroupHeading.js';
import { StepCard } from '../../src/layout/StepCard.js';
import { t } from '../../src/text/i18n.js';
import { markup, textOf } from '../support/content-dom.js';

describe('GroupHeading', () => {
  it('TC-R1-58-40 group heading with an optional Edit profile link', () => {
    expect(t('en', 'apply.group.profile')).toBe('From your profile');
    expect(t('en', 'apply.group.advertisement')).toBe('For this advertisement');

    // (a) With the link.
    const a = markup(
      <GroupHeading lang="en" title="From your profile" editHref="/profile#personal" />,
    );
    const head = a.querySelector('.rb-grouphead');
    expect(head?.querySelectorAll('h3')).toHaveLength(1);
    expect(textOf(head?.querySelector('h3'))).toBe('From your profile');
    const link = head?.querySelector('a[href="/profile#personal"]');
    expect(textOf(link)).toBe('Edit profile');

    // (b) No link.
    const b = markup(<GroupHeading lang="en" title="For this advertisement" />);
    expect(b.querySelectorAll('h3')).toHaveLength(1);
    expect(b.querySelectorAll('a')).toHaveLength(0);

    // (c) Bengali.
    const c = markup(
      <GroupHeading
        lang="bn"
        title={t('bn', 'apply.group.profile')}
        editHref="/bn/profile#personal"
      />,
    );
    expect(textOf(c.querySelector('h3'))).toBe(t('bn', 'apply.group.profile'));
    const bnLink = c.querySelector('a');
    expect(bnLink?.getAttribute('href')).toBe('/bn/profile#personal');
    expect(textOf(bnLink)).toBe(t('bn', 'apply.editProfile'));

    // In a step card the group heading is under the h2.
    const card = markup(
      <StepCard lang="en" id="sc" title="Service" step={2} total={5}>
        <GroupHeading lang="en" title="From your profile" editHref="/profile#personal" />
      </StepCard>,
    );
    expect([...card.querySelectorAll('h1, h2, h3, h4')].map((node) => node.tagName)).toEqual([
      'H2',
      'H3',
    ]);
  });
});
