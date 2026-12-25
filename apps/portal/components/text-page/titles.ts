// The titles of the help and policy pages, from the texts of the interface (R1-104).
import type { MessageKey } from '@prb/ui';
import type { TextName } from '../../lib/page-texts';

export const TEXT_TITLES: Readonly<Record<TextName, MessageKey>> = {
  help: 'footer.linkHelp',
  about: 'footer.linkAbout',
  website: 'footer.policyWebsite',
  privacy: 'footer.policyPrivacy',
  terms: 'footer.policyTerms',
  hyperlink: 'footer.policyHyperlink',
  copyright: 'footer.policyCopyright',
  accessibility: 'footer.policyAccessibility',
};
