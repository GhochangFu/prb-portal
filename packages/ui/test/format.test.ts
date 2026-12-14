import { describe, expect, it } from 'vitest';
import {
  daysLeft,
  formatDate,
  formatDateTime,
  formatFileSize,
  formatMoney,
  formatNumber,
  formatPaise,
  formatTime,
  toBengaliDigits,
} from '../src/text/index.js';

const ASCII_DIGIT = /[0-9]/;
/** L: 15 January 2027, 11:59 pm IST. */
const L = new Date('2027-01-15T18:29:00Z');
const HOUR = 60 * 60 * 1000;

describe('numbers, money and file sizes', () => {
  it('TC-R1-38-14 formatNumber uses Indian grouping and Bengali digits', () => {
    const cases: [number, string][] = [
      [0, '0'],
      [999, '999'],
      [1000, '1,000'],
      [99999, '99,999'],
      [100000, '1,00,000'],
      [184233, '1,84,233'],
      [10000000, '1,00,00,000'],
    ];
    for (const [n, text] of cases) expect(formatNumber(n)).toBe(text);
    expect(formatNumber(0, 'bn')).toBe('০');
    expect(formatNumber(184233, 'bn')).toBe('১,৮৪,২৩৩');
    expect(formatNumber(184233, 'en')).toBe('1,84,233');
    expect(() => formatNumber(-1)).toThrow(RangeError);
    expect(() => formatNumber(NaN)).toThrow(RangeError);
    expect(() => formatNumber(1.5)).toThrow(RangeError);
    expect(toBengaliDigits('WBPRB 0123456789')).toBe('WBPRB ০১২৩৪৫৬৭৮৯');
  });

  it('TC-R1-38-14 formatMoney puts the rupee sign before the number', () => {
    expect(formatMoney(170)).toBe('₹170');
    expect(formatMoney(120000)).toBe('₹1,20,000');
    expect(formatMoney(170, 'bn')).toBe('₹১৭০');
    expect(() => formatMoney(-170)).toThrow(RangeError);
  });

  it('TC-R1-38-14 formatFileSize uses KB of 1,024 bytes', () => {
    expect(formatFileSize(92160)).toBe('90 KB');
    // A size that rounds to 1,024 KB is 1.0 MB, not "1,024 KB".
    expect(formatFileSize(1048064)).toBe('1.0 MB');
    expect(formatFileSize(1047551)).toBe('1,023 KB');
    expect(formatFileSize(184320)).toBe('180 KB');
    expect(formatFileSize(421888)).toBe('412 KB');
    const bn = formatFileSize(92160, 'bn');
    expect(bn.startsWith('৯০')).toBe(true);
    expect(bn).not.toMatch(ASCII_DIGIT);
    expect(bn).toBe('৯০ KB');
    // From 1,024 KB after rounding (1,048,064 bytes): one decimal and MB.
    expect(formatFileSize(1048575)).toBe('1.0 MB');
    expect(formatFileSize(1048576)).toBe('1.0 MB');
    expect(formatFileSize(1572864, 'bn')).toBe('১.৫ MB');
    expect(() => formatFileSize(-1)).toThrow(RangeError);
    expect(() => formatFileSize(1.5)).toThrow(RangeError);
  });
});

describe('fees in paise', () => {
  it('TC-R1-13-32 (format) formatPaise gives rupees, never the paise number', () => {
    expect(formatPaise(17000)).toBe('₹170');
    expect(formatPaise(27000)).toBe('₹270');
    expect(formatPaise(2000)).toBe('₹20');
    expect(formatPaise(17050)).toBe('₹170.50');
    expect(formatPaise(12000000)).toBe('₹1,20,000');
    expect(formatPaise(17000, 'bn')).toBe('₹১৭০');
    expect(formatPaise(17000)).not.toContain('17000');
    expect(() => formatPaise(-1)).toThrow(RangeError);
    expect(() => formatPaise(1.5)).toThrow(RangeError);
  });
});

describe('dates and times', () => {
  it('TC-R1-38-15 formatDate writes the date out, in Asia/Kolkata', () => {
    expect(formatDate('2026-12-07', 'en', 'long')).toBe('7 December 2026');
    expect(formatDate('2026-12-07', 'bn', 'long')).toBe('৭ ডিসেম্বর ২০২৬');
    expect(formatDate('2027-01-15', 'en', 'short')).toBe('15 Jan 2027');
    expect(formatDate('2027-01-15', 'bn', 'short')).toBe('১৫ জানুয়ারি ২০২৭');
    expect(formatDate('2026-12-07')).toBe('7 December 2026');
    // Day boundary: midnight in Kolkata is 18:30 UTC.
    expect(formatDate(new Date('2026-12-31T18:29:59Z'))).toBe('31 December 2026');
    expect(formatDate(new Date('2026-12-31T18:30:00Z'))).toBe('1 January 2027');
    expect(formatDate('2026-12-31T18:30:00Z')).toBe('1 January 2027');
    expect(() => formatDate('2026-02-30')).toThrow(RangeError);
    expect(() => formatDate('not a date')).toThrow(RangeError);
  });

  it('TC-R1-38-15 formatDate has the 12 month names in English and Bengali', () => {
    const en = [
      'January',
      'February',
      'March',
      'April',
      'May',
      'June',
      'July',
      'August',
      'September',
      'October',
      'November',
      'December',
    ];
    const short = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    const bn = [
      'জানুয়ারি',
      'ফেব্রুয়ারি',
      'মার্চ',
      'এপ্রিল',
      'মে',
      'জুন',
      'জুলাই',
      'আগস্ট',
      'সেপ্টেম্বর',
      'অক্টোবর',
      'নভেম্বর',
      'ডিসেম্বর',
    ];
    for (let m = 1; m <= 12; m += 1) {
      const iso = `2027-${String(m).padStart(2, '0')}-01`;
      expect(formatDate(iso, 'en', 'long')).toBe(`1 ${en[m - 1] ?? ''} 2027`);
      expect(formatDate(iso, 'en', 'short')).toBe(`1 ${short[m - 1] ?? ''} 2027`);
      expect(formatDate(iso, 'bn', 'long')).toBe(`১ ${bn[m - 1] ?? ''} ২০২৭`);
    }
  });

  it('TC-R1-38-15 formatDateTime uses the 12-hour clock with am and pm', () => {
    expect(formatDateTime(L, 'en')).toBe('15 January 2027, 11:59 pm');
    expect(formatDateTime(new Date('2027-01-15T06:30:00Z'))).toBe('15 January 2027, 12:00 pm');
    expect(formatDateTime(new Date('2027-01-14T18:30:00Z'))).toBe('15 January 2027, 12:00 am');
    expect(formatDateTime('2027-01-15T04:35:00Z')).toBe('15 January 2027, 10:05 am');
    const bn = formatDateTime(L, 'bn');
    expect(bn).toBe('১৫ জানুয়ারি ২০২৭, রাত ১১:৫৯');
    expect(bn).not.toMatch(ASCII_DIGIT);
    expect(() => formatDateTime('nope')).toThrow(RangeError);
  });

  it('TC-R1-38-15 (bn time words) the word before the time follows the hour', () => {
    // IST = UTC + 5:30. Each pair: the UTC time and the Bengali result.
    const cases: [string, string][] = [
      ['2027-01-15T00:29:00Z', 'রাত ৫:৫৯'], // 05:59
      ['2027-01-15T00:30:00Z', 'সকাল ৬:০০'], // 06:00
      ['2027-01-15T06:29:00Z', 'সকাল ১১:৫৯'], // 11:59
      ['2027-01-15T06:30:00Z', 'দুপুর ১২:০০'], // 12:00
      ['2027-01-15T10:29:00Z', 'দুপুর ৩:৫৯'], // 15:59
      ['2027-01-15T10:30:00Z', 'বিকেল ৪:০০'], // 16:00
      ['2027-01-15T12:29:00Z', 'বিকেল ৫:৫৯'], // 17:59
      ['2027-01-15T12:30:00Z', 'সন্ধ্যা ৬:০০'], // 18:00
      ['2027-01-15T14:29:00Z', 'সন্ধ্যা ৭:৫৯'], // 19:59
      ['2027-01-15T14:30:00Z', 'রাত ৮:০০'], // 20:00
      ['2027-01-14T18:30:00Z', 'রাত ১২:০০'], // 00:00
    ];
    for (const [utc, time] of cases) {
      expect(formatDateTime(new Date(utc), 'bn')).toBe(`১৫ জানুয়ারি ২০২৭, ${time}`);
    }
  });

  it('TC-R1-38-59 (daysLeft) whole days rounded up, only for 0 < remaining time <= 72 h', () => {
    const at = (ms: number) => new Date(L.getTime() + ms);
    expect(daysLeft(at(-72 * HOUR - 1000), L)).toBeNull(); // (a) L - 72 h - 1 s
    expect(daysLeft(new Date('2027-01-12T18:29:00Z'), L)).toBe(3); // (b) L - 72 h
    expect(daysLeft(at(-60 * 1000), L)).toBe(1); // (c) L - 1 min
    expect(daysLeft(L, L)).toBeNull(); // (d) L
    expect(daysLeft(at(1000), L)).toBeNull(); // (e) L + 1 s
    expect(daysLeft(at(-48 * HOUR - 1000), L)).toBe(3);
    expect(daysLeft(at(-48 * HOUR), L)).toBe(2);
  });

  it('TC-R1-58-38 (time) formatTime gives the time in Asia/Kolkata', () => {
    expect(formatTime('2026-12-12T09:24:00Z')).toBe('2:54 pm');
    expect(formatTime('2026-12-12T09:24:00Z', 'bn')).toBe('দুপুর ২:৫৪');
    expect(formatTime(new Date('2027-01-15T18:29:00Z'))).toBe('11:59 pm');
    expect(formatTime('2026-12-12T18:30:00Z')).toBe('12:00 am');
    expect(() => formatTime('x')).toThrow(RangeError);
    expect(formatDateTime(new Date('2027-01-15T18:29:00Z'))).toBe('15 January 2027, 11:59 pm');
  });
});
