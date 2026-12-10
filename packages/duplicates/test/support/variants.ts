// The variant pairs V01 to V48 of the test-case file of R1-08 (test data, synthetic names). The
// Bengali texts of V23 and V24 have code points that are not visible: they are written with \u
// escapes. A row of kind 'father' is a pair of the father's name (V20, V21).
import type { IdentityInput } from '../../src/index.js';

export interface Variant {
  id: string;
  a: string;
  b: string;
  match: boolean;
  kind: 'name' | 'father';
}

const RAY_NFC = 'রায়'; // রায় with U+09DF
const RAY_NFD = 'রায়'; // রায় with U+09AF U+09BC

export const VARIANTS: readonly Variant[] = [
  { id: 'V01', a: 'ANANYA MONDAL', b: 'ANANYA MONDAL', match: true, kind: 'name' },
  { id: 'V02', a: 'ananya   mondal', b: ' ANANYA MONDAL ', match: true, kind: 'name' },
  { id: 'V03', a: 'ABDUL RAHAMAN', b: 'ABDULRAHAMAN', match: true, kind: 'name' },
  { id: 'V04', a: 'MONDAL ANANYA', b: 'ANANYA MONDAL', match: true, kind: 'name' },
  { id: 'V05', a: 'SK. RAHAMAN', b: 'SHAIKH RAHMAN', match: true, kind: 'name' },
  { id: 'V06', a: 'MOHAMMAD ALI', b: 'MOHAMMED ALI', match: true, kind: 'name' },
  { id: 'V07', a: 'MD. ALI', b: 'MOHAMMAD ALI', match: true, kind: 'name' },
  { id: 'V08', a: 'MD ALI', b: 'MUHAMMAD ALI', match: true, kind: 'name' },
  { id: 'V09', a: 'MOHD ALI', b: 'MD. ALI', match: true, kind: 'name' },
  { id: 'V10', a: 'SK RAHIM', b: 'SHEIKH RAHIM', match: true, kind: 'name' },
  { id: 'V11', a: 'SHEIKH RAHIM', b: 'SHAIKH RAHIM', match: true, kind: 'name' },
  { id: 'V12', a: 'ANANYA CHATTERJEE', b: 'ANANYA CHATTOPADHYAY', match: true, kind: 'name' },
  { id: 'V13', a: 'ANANYA BANERJEE', b: 'ANANYA BANDYOPADHYAY', match: true, kind: 'name' },
  { id: 'V14', a: 'ANANYA MUKHERJEE', b: 'ANANYA MUKHOPADHYAY', match: true, kind: 'name' },
  { id: 'V15', a: 'ANANYA MONDAL', b: 'ANANYA MANDAL', match: true, kind: 'name' },
  { id: 'V16', a: 'PRIYA ROY', b: 'PRIYA RAY', match: true, kind: 'name' },
  { id: 'V17', a: 'SUMAN DAS', b: 'SUMAN DASS', match: true, kind: 'name' },
  { id: 'V18', a: 'SUBRATA K. MONDAL', b: 'SUBRATA KUMAR MONDAL', match: true, kind: 'name' },
  { id: 'V19', a: 'SUBRATA MONDAL', b: 'SUBRATA KUMAR MONDAL', match: true, kind: 'name' },
  { id: 'V20', a: 'LATE SUBRATA MONDAL', b: 'SUBRATA MONDAL', match: true, kind: 'father' },
  { id: 'V21', a: 'SRI SUBRATA MONDAL', b: 'SUBRATA MONDAL', match: true, kind: 'father' },
  { id: 'V22', a: 'অনন্যা মণ্ডল', b: 'অনন্যা মণ্ডল', match: true, kind: 'name' },
  {
    id: 'V23',
    a: `সুদীপ ${RAY_NFC}`,
    b: `সুদীপ ${RAY_NFD}`,
    match: true,
    kind: 'name',
  },
  {
    id: 'V24',
    a: `র‍্যাম ${RAY_NFC}`,
    b: `র্যাম ${RAY_NFC}`,
    match: true,
    kind: 'name',
  },
  { id: 'V25', a: 'মনিরুল ইসলাম', b: 'মনীরুল ইসলাম', match: true, kind: 'name' },
  { id: 'V26', a: 'সুব্রত মণ্ডল', b: 'সূব্রত মণ্ডল', match: true, kind: 'name' },
  { id: 'V27', a: 'অনন্যা মণ্ডল', b: 'অনন্যা মন্ডল', match: true, kind: 'name' },
  { id: 'V28', a: 'মোঃ আলী', b: 'মোহাম্মদ আলী', match: true, kind: 'name' },
  { id: 'V29', a: 'রহিম শেখ', b: 'RAHIM SHEIKH', match: true, kind: 'name' },
  { id: 'V40', a: 'ANANYA MONDAL', b: 'RIYA GHOSH', match: false, kind: 'name' },
  { id: 'V41', a: 'RAHIM SHEIKH', b: 'KARIM SHEIKH', match: false, kind: 'name' },
  { id: 'V42', a: 'ANANYA MONDAL', b: 'ANUPAM MONDAL', match: false, kind: 'name' },
  { id: 'V43', a: 'RAHUL MONDAL', b: 'RAJA MONDAL', match: false, kind: 'name' },
  { id: 'V44', a: 'MOHAMMAD ALI', b: 'MOHAMMAD AKBAR', match: false, kind: 'name' },
  { id: 'V45', a: 'SK RAHIM', b: 'SK KARIM', match: false, kind: 'name' },
  { id: 'V46', a: 'রহিম শেখ', b: 'করিম শেখ', match: false, kind: 'name' },
  { id: 'V47', a: 'অনন্যা মণ্ডল', b: 'অনুপম মণ্ডল', match: false, kind: 'name' },
  { id: 'V48', a: 'A', b: 'B', match: false, kind: 'name' },
];

export function variant(id: string): Variant {
  const found = VARIANTS.find((v) => v.id === id);
  if (found === undefined) throw new Error(`no variant ${id}`);
  return found;
}

// The mother of each side, except where a test gives another mother (owner answer Q1 of
// 2026-12-10: the mother's name is a required field).
export const MOTHER = 'MITA MONDAL';

// The 2 inputs of a row: the date 2000-01-01, the father ABDUL KARIM and the mother MITA MONDAL on
// both sides; a row of kind 'father' has the name SUBRATA MONDAL on both sides and the fathers of
// the row.
export function pair(v: Variant): [IdentityInput, IdentityInput] {
  if (v.kind === 'father') {
    return [
      { name: 'SUBRATA MONDAL', dateOfBirth: '2000-01-01', fatherName: v.a, motherName: MOTHER },
      { name: 'SUBRATA MONDAL', dateOfBirth: '2000-01-01', fatherName: v.b, motherName: MOTHER },
    ];
  }
  return [
    { name: v.a, dateOfBirth: '2000-01-01', fatherName: 'ABDUL KARIM', motherName: MOTHER },
    { name: v.b, dateOfBirth: '2000-01-01', fatherName: 'ABDUL KARIM', motherName: MOTHER },
  ];
}

// An input with a name, a date, a father and a mother (default MITA MONDAL).
export function person(
  name: string,
  dateOfBirth: string,
  fatherName: string | null,
  motherName: string | null = MOTHER,
): IdentityInput {
  return { name, dateOfBirth, fatherName, motherName };
}
