// The shared values of the test cases ("Shared values" of R1-38-ui-foundation.test-cases.md).
// All values are synthetic sample data of the mockups.

/** The address of the Board (ADDR). */
export const ADDR =
  'Araksha Bhaban (5th floor), 6th Cross Road, Block DJ, Sector II, Salt Lake City, Kolkata 700091';

/** The 5 steps of the application form (STEPS), in this order. */
export const STEPS = [
  'Personal and educational details',
  'Communication and other details',
  'Upload photo and signature',
  'Preview and declaration',
  'Payment',
] as const;

/** The 9 functions of the console (CONSOLE9), in this order. */
export const CONSOLE9 = [
  'Dashboard',
  'Drive configuration',
  'Seat matrix',
  'Helpdesk search',
  'Payment reconciliation',
  'Duplicate check',
  'Templates',
  'Staff accounts',
  'Audit log',
] as const;

/** The sample data of the mockups (S). */
export const S = {
  candidate: { name: 'Ananya Mondal', nameBn: 'অনন্যা মণ্ডল' },
  registrationNumber: 'WBPRB25R0412887',
  applicationNumber: 'WBPRB/CON/26/0041273',
  post: 'Lady Constable',
  advertisement: 'WBPRB/CON/2026/01',
  category: 'OBC-A',
  fee: 170,
  /** 15 January 2027, 11:59 pm IST (L). */
  lastDate: new Date('2027-01-15T18:29:00Z'),
  lastUpdated: '2026-12-07',
  staff: { name: 'Sourav Pal', role: 'PRB admin' },
  drives: [
    { id: 'd-wbp-con-26', name: 'WBP Constable 2026 (sample)' },
    { id: 'd-kp-si-26', name: 'KP Sub-Inspector 2026 (sample)' },
  ],
  address: ADDR,
  steps: STEPS,
  consoleFunctions: CONSOLE9,
} as const;

/** Synthetic site settings for the tests. */
export const TEST_SETTINGS = {
  helpline: 'TEST-HELPLINE-1',
  email: 'help@prb.example.test',
} as const;
