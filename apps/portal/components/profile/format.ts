// The text forms of the values of the profile read view (p08).
import type { AddressView } from '@prb/profile';
import type { Lang } from '@prb/ui';

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function firstGrapheme(word: string): string {
  for (const { segment } of graphemes.segment(word)) return segment;
  return '';
}

/**
 * The first grapheme of the first and of the last word: 'ANANYA MONDAL' gives 'AM'. Each white
 * space separates 2 words.
 */
export function initialsOf(name: string): string {
  const words = name.split(/\s+/u).filter((word) => word !== '');
  const first = words[0];
  const last = words.at(-1);
  if (first === undefined || last === undefined) return '';
  if (words.length === 1) return firstGrapheme(first);
  return `${firstGrapheme(first)}${firstGrapheme(last)}`;
}

/** '9876500001' gives '+91 98765 00001'. */
export function formatMobile(mobile: string): string {
  return `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}`;
}

/** 'XXXX XXXX 2346': only the last 4 digits, in Latin digits in each language (an identifier). */
export function aadhaarMask(last4: string): string {
  return `XXXX XXXX ${last4}`;
}

/** The line, the police station, the district and the PIN code of an address. */
export function addressLine(address: AddressView, lang: Lang): string {
  const name = (master: { nameEn: string; nameBn: string }): string =>
    lang === 'bn' ? master.nameBn : master.nameEn;
  const station =
    address.policeStation === null ? address.policeStationName : name(address.policeStation);
  const district = address.district === null ? address.districtName : name(address.district);
  return `${address.line}, ${station ?? ''}, ${district ?? ''} ${address.pinCode}`;
}
