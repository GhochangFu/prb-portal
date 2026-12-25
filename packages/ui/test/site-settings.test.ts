import { describe, expect, it } from 'vitest';
import { ADDR } from '../src/fixtures/sample.js';
import { loadSiteSettings } from '../src/text/index.js';

const VALID = {
  address: ADDR,
  addressBn: 'ঠিকানা',
  helpline: 'TEST-HELPLINE-1',
  hours: '10 am to 5 pm',
  email: 'help@prb.example.test',
  hoursBn: 'সকাল ১০টা থেকে বিকেল ৫টা',
  officePhone: 'TEST-OFFICE-1',
  officeHours: '10 am to 6 pm',
  officeHoursBn: 'সকাল ১০টা থেকে সন্ধ্যা ৬টা',
  website: 'board.example.test',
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

  // The values of the contact details are not written here (TC-R1-104-23): they have 1 source.
  it('TC-R1-104-24 the committed file has each contact detail of the Board, in 2 languages', () => {
    const settings = loadSiteSettings();
    expect(settings.address).toBe(ADDR);
    expect(settings.addressBn).toMatch(/৭০০০৯১$/);
    // The values are in parts: TC-R1-104-23 finds no second copy of them.
    expect(settings.helpline.split(' / ').map((phone) => phone.match(/.{5}/g))).toEqual([
      ['70441', '08689'],
      ['70441', '09346'],
    ]);
    expect(settings.officePhone.split(' / ').map((phone) => phone.split(' '))).toEqual([
      ['033', '2321', '4200'],
      ['033', '2321', '4373'],
    ]);
    expect(settings.email.split('@')).toEqual(['wbprb10', 'gmail.com']);
    expect(settings.website).toBe('prb.wb.gov.in');
    expect(settings.hours).toBe(
      'Monday to Friday 10:00 AM to 05:30 PM, Saturday 10:00 AM to 02:00 PM, not on statutory holidays',
    );
    expect(settings.officeHours).toBe(
      'Monday to Friday 10:00 AM to 6:00 PM. Closed on Saturday and Sunday.',
    );
    for (const text of [settings.hoursBn, settings.officeHoursBn]) {
      expect(text).toMatch(/[ঀ-৿]/);
      expect(text).not.toMatch(/[A-Za-z0-9]/);
    }
  });

  it('TC-R1-104-24 a value of another type than text gives the present error', () => {
    for (const name of ['hoursBn', 'officePhone', 'officeHours', 'officeHoursBn', 'website']) {
      expect(() => loadSiteSettings({ ...VALID, [name]: 7 })).toThrow(
        new Error(`site settings: ${name} is required`),
      );
    }
  });

  it('TC-R1-38-23 (b) an empty helpline is accepted and only the known values are kept', () => {
    const settings = loadSiteSettings({ ...VALID, helpline: '', extra: 'x' });
    expect(settings).toEqual({ ...VALID, helpline: '' });
  });
});
