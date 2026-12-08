import { describe, expect, it } from 'vitest';
import { ADDR } from '../src/fixtures/sample.js';
import { loadSiteSettings } from '../src/text/index.js';

const VALID = {
  address: ADDR,
  addressBn: 'ঠিকানা',
  helpline: 'TEST-HELPLINE-1',
  hours: '10 am to 5 pm',
  email: 'help@prb.example.test',
};

describe('site settings', () => {
  it('TC-R1-38-23 (b) a missing address stops the load', () => {
    const noAddress: Record<string, string> = { ...VALID };
    delete noAddress.address;
    expect(() => loadSiteSettings(noAddress)).toThrow(
      new Error('site settings: address is required'),
    );
    expect(() => loadSiteSettings({ ...VALID, address: '' })).toThrow(
      new Error('site settings: address is required'),
    );
    expect(() => loadSiteSettings({ ...VALID, addressBn: '' })).toThrow(
      new Error('site settings: addressBn is required'),
    );
    expect(() => loadSiteSettings({ ...VALID, email: 7 })).toThrow(
      new Error('site settings: email is required'),
    );
    expect(() => loadSiteSettings(null)).toThrow(new Error('site settings: address is required'));
  });

  it('TC-R1-38-23 (b) the committed file loads, with the values of the Board still empty', () => {
    expect(loadSiteSettings()).toEqual({
      address: ADDR,
      addressBn: 'আরক্ষা ভবন (পাঁচতলা), ৬ষ্ঠ ক্রস রোড, ব্লক ডিজে, সেক্টর ২, সল্টলেক সিটি, কলকাতা ৭০০০৯১',
      helpline: '',
      hours: '',
      email: '',
    });
  });

  it('TC-R1-38-23 (b) an empty helpline is accepted and only the 5 values are kept', () => {
    const settings = loadSiteSettings({ ...VALID, helpline: '', extra: 'x' });
    expect(settings).toEqual({ ...VALID, helpline: '' });
  });
});
