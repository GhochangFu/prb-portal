// The texts of the configuration drafts (R1-108), in the shape of MASTER_TEXT. A file of its own:
// messages.ts does not change. No message shows a code of the API or a detail (§16).

// The labels of the fields. The key is the name of the field.
const LABELS = {
  'names-nameEn': 'English name',
  'names-nameBn': 'Bengali name',
  'names-advertisementNo': 'Advertisement number',
  'dates-opensAt': 'Opening time (IST)',
  'dates-closesAt': 'Closing time (IST)',
  'dates-ageReferenceDate': 'Age reference date',
  'edit-window-enabled': 'Edit window',
  'edit-window-opensAt': 'Edit window opens (IST)',
  'edit-window-closesAt': 'Edit window closes (IST)',
  'edit-window-maxEdits': 'Number of edits',
  'fees-enabled': 'e-Sahaj channel',
  'fees-chargePaise': 'e-Sahaj charge',
} as const;

export const DRAFT_TEXT = {
  errorPrefix: 'Error: ',
  pageTitle: (name: string) => `${name} – WBPRB Admin Console`,
  // The list of the drafts.
  listHeading: 'Configuration drafts',
  listCaption: 'Open drafts',
  driveColumn: 'Drive',
  nameColumn: 'Name',
  versionLabel: 'Version',
  sourceLabel: 'Source',
  sourceOf: (code: string, version: number) => `${code} version ${String(version)}`,
  lastWriter: 'Last writer',
  lastChange: 'Last change',
  emptyTitle: 'No open drafts',
  startHelp:
    'To start a draft, open a version of a drive and select "Make a draft from this version".',
  readHelp: 'A super admin starts a draft from a version of a drive.',
  makeDraft: 'Make a draft from this version',
  // The start page.
  startHeading: 'Start a draft',
  startLead: (source: string) => `The draft starts as a copy of ${source}.`,
  startHint:
    'Keep the code to make the next version of this drive. Type a new code to make a new drive. The code of a draft never changes.',
  startButton: 'Start the draft',
  noTestCandidates: 'This version has no test candidates. You cannot copy it.',
  backToVersion: 'Back to the version',
  // The page of a draft.
  draftHeading: (code: string) => `Draft of ${code}`,
  backToList: 'Back to the configuration drafts',
  detailsHeading: 'Draft details',
  driveCodeLabel: 'Drive code',
  state: 'State',
  states: { open: 'Open', discarded: 'Discarded' },
  discardedBy: 'Discarded by',
  discardedOn: 'Discarded on',
  unknown: 'Unknown',
  notSet: 'Not set',
  namesHeading: 'Names and advertisement number',
  datesHeading: 'Dates',
  editWindowHeading: 'Edit window',
  postsHeading: 'Posts',
  noPosts: 'This configuration has no posts.',
  feesHeading: 'Fees',
  // The forms of a draft.
  revision: 'Revision',
  formsHelp:
    'Each part has its own save button. Save a part before you change the next one: a save keeps only the values of its part.',
  savedValue: (text: string) => `Saved value: ${text}`,
  saveNames: 'Save the names',
  saveDates: 'Save the dates',
  saveEditWindow: 'Save the edit window',
  savePosts: 'Save the posts',
  saveFees: 'Save the fees',
  editWindowHint: 'In the edit window a candidate can change a submitted application.',
  esahajHint: 'With "Yes", a candidate can also apply at an e-Sahaj kiosk.',
  maxEditsHint: 'How many times a candidate can change the application, from 1 to 10.',
  datesHelp:
    'The times are Indian time (IST). The age of a candidate is the age on the age reference date.',
  postsHelp:
    'A code has English letters, digits and underscores. A new post has no entry in the seat matrix. The seat entry in the console is not built yet.',
  postLegend: (row: number) => `Post ${String(row)}`,
  addPost: 'Add a post',
  removePost: (row: number) => `Remove post ${String(row)}`,
  postStepsHelp:
    '"Add a post" and "Remove" also save the values that you typed. A removed post loses its entry in the seat matrix.',
  feesHelp:
    'Type each amount in rupees, for example 150 or 20.50. Type 0 for no fee. A technical person must change which candidates a fee row is for.',
  feeLegend: (row: number, id: string) => `Fee row ${String(row)}: ${id}`,
  // An error in the list at the top: the name of the input, then the sentence.
  errorAt: (label: string, text: string) => `${label} – ${text}`,
  // The warnings of a draft.
  warningsTitle: 'Look at these points before you go on',
  warnings: {
    closes_in_past: 'The closing time is in the past.',
    edit_window_no_fields:
      'The edit window names no field, so a candidate cannot change an application in it. A technical person must add the fields.',
    source_years:
      'The opening time or the age reference date is not the one of the source. The form fields and the rules can have fixed years of the source, for example the last year of passing. A technical person must check them.',
  },
  // The corrigendum (design §8.4), for version 2 or higher.
  corrigendumHeading: 'Corrigendum',
  corrigendumLead:
    'This drive already has a version. If the drive is open, this draft is a corrigendum: a change to the published rules. The steps are:',
  corrigendumSteps: [
    'A super admin makes the new version, and a second person approves it.',
    'The system checks all drafts and all submitted applications against the new version. It lists the applications that are not eligible now, and the fee differences.',
    'A PRB admin checks the list and approves it. The system changes nothing before this approval.',
    'The system applies the result and tells each candidate on the list by SMS and email.',
    'Each application keeps its original version and the result of the new check.',
  ],
  corrigendumLimit: 'The system cannot yet apply a corrigendum to the applications (R1-54).',
  // The check of a draft.
  checkHeading: 'Check',
  checkHelp:
    'The check tests the configuration and runs each test candidate. It does not change the draft.',
  checkLink: 'Check the draft',
  checkAgain: 'Check the draft again',
  checkRevision: (revision: number) =>
    `This result is for revision ${String(revision)} of the draft.`,
  checkTitles: {
    passed: 'The check passed',
    failed: 'The check did not pass',
    invalid_config: 'The configuration has errors',
    invalid_file: 'The file of the test candidates has errors',
  },
  checkPassed: 'The configuration has no errors, and each test candidate has the expected result.',
  checkResultsChanged: (failed: string, total: string) =>
    `${failed} of ${total} test candidates have another result than the expected one.`,
  checkAccept: 'A person must accept each changed result. This step is not built yet.',
  checkGaps:
    'Some groups of candidates have no age band or no fee row. A technical person must correct this.',
  checkNotRun: 'The test candidates did not run.',
  checkChanged: 'The draft changed during the check. Check the draft again.',
  checkUnavailable: 'The check cannot be done now. The draft did not change. Try again later.',
  candidatesHeading: 'Test candidates',
  candidatesTotal: 'Candidates in the test',
  candidatesPassed: 'Passed',
  candidatesFailed: 'Failed',
  candidatesGaps: 'Groups of candidates with no age band or no fee row',
  generalErrors: 'Errors that this page cannot correct',
  basicErrors: 'Errors in the basic data',
  samePrefix: (drive: string, start: string) =>
    `The application numbers of this drive and of ${drive} both start with ${start}, so 2 applications can have the same number. The start comes from the drive code and the year of the opening time.`,
  // The discard of a draft.
  discardLink: 'Discard this draft',
  discardLead:
    'A discarded draft is closed. You cannot change it or open it again. The drive code is then free for a new draft.',
  discardButton: 'Discard the draft',
  discardReasonHint: 'The audit log keeps the reason.',
  discardClosed: 'This draft is not open. You cannot discard it.',
  // The parts with no form.
  otherPartsHeading: 'Other parts of the draft',
  otherPartsLink: 'Show the other parts',
  otherPartsRule:
    'A technical person must change the rules, the form fields, the documents and the declarations until the full editor (R1-30) is built.',
  backToDraftPage: 'Back to the draft',
  ageBands: 'Age bands',
  eligibilityRules: 'Eligibility rules',
  sections: 'Form sections',
  fields: 'Form fields',
  documents: 'Documents',
  declarations: 'Declarations',
  seatMatrix: 'Seat matrix',
  noAgeBands: 'This configuration has no age bands.',
  noEligibilityRules: 'This configuration has no eligibility rules.',
  noSections: 'This configuration has no form sections.',
  noFields: 'This configuration has no form fields.',
  noDocuments: 'This configuration has no documents.',
  noDeclarations: 'This configuration has no declarations.',
  noSeatMatrix: 'This configuration has no seat matrix.',
  seatMatrixHidden:
    'The page shows the seat matrix after the errors of the check of this draft are corrected.',
  idColumn: 'ID',
  minAge: 'Lowest age',
  maxAge: 'Highest age',
  condition: 'Has a condition',
  sectionColumn: 'Section',
  typeColumn: 'Type',
  requiredColumn: 'Required',
  englishText: 'English text',
  bengaliText: 'Bengali text',
  none: 'None',
  yes: 'Yes',
  no: 'No',
  labels: LABELS,
  // The fields of a row, after the number of the row.
  postRow: (row: number, field: string) => `Post ${String(row)}: ${field}`,
  postLabels: {
    code: 'code',
    nameEn: 'English name',
    nameBn: 'Bengali name',
    total: 'total',
  },
  feeRow: (row: number, field: string) => `Fee row ${String(row)}: ${field}`,
  feeLabels: {
    id: 'ID',
    applicationFee: 'application fee',
    processingCharge: 'processing charge',
  },
  driveCode: 'Drive code of the draft',
  reason: 'Reason',
  // The notices after an action.
  notices: {
    started: 'The draft is started.',
    exists: 'This drive already has an open draft. The page shows this draft.',
    closed: 'This draft is not open. Nothing changed.',
    discarded: 'The draft is discarded.',
    'names-saved': 'The names and the advertisement number are saved.',
    'dates-saved': 'The dates are saved.',
    'edit-window-saved': 'The edit window is saved.',
    'posts-saved': 'The posts are saved.',
    'fees-saved': 'The fees are saved.',
  },
  // The refusals of a start, beside the field of the drive code.
  startErrors: {
    code_invalid:
      'Enter a drive code with 1 to 53 characters: a small letter first, then small letters, digits and underscores',
    drive_exists: 'This drive already has a version. Start the draft from the last version of it',
    version_not_found: 'The source version is not there. Select a version again',
    test_candidates_missing: 'This version has no test candidates. You cannot copy it',
    open_limit: 'There are too many open drafts. Discard a draft that you do not need',
    day_limit: 'You started too many drafts in the last 24 hours. Try again later',
  },
  // The values that the console cannot send.
  formErrors: {
    amount_invalid:
      'Enter an amount in rupees from 0 to 1000000, with 2 decimal places at most and no comma',
    not_a_number: 'Enter a number with the digits 0 to 9, with no comma',
  },
  reasonErrors: {
    reason_required: 'Enter the reason',
    reason_too_long: 'The reason must be 1000 characters or fewer',
  },
  // The plain pages of a refused save and of a conflict.
  formRefusedTitle: 'The values are not saved',
  formRefused: 'Nothing is saved. Correct these values. This page shows each value that you typed.',
  saveRefusedTitle: 'The values are not saved',
  saveRefused:
    'The system did not accept the values. Nothing is saved. This page shows each value that you typed.',
  conflictTitle: 'This draft changed after you opened it',
  conflict: (name: string, time: string) =>
    `${name} changed this draft on ${time}. Your values are not saved. Compare the values, then open the draft and type your changes again.`,
  conflictUnknown:
    'The draft changed after you opened the page. Your values are not saved. Open the draft and type your changes again.',
  unknownPerson: 'Another person',
  backToDraft: 'Go back to the draft',
  // The errors of the check: 1 sentence for each code.
  checkErrors: {
    missing: 'Enter a value.',
    missing_label: 'Enter the text.',
    invalid_value: 'The value is not valid.',
    too_long: (max: string) => `The text is too long. It can have ${max} characters at most.`,
    too_long_unknown: 'The text is too long.',
    not_nfc: 'The text has characters in a form that is not standard. Save the text again.',
    invalid_date: 'Enter a date that is in the calendar.',
    invalid_datetime: 'Enter a date and a time.',
    invalid_timezone: 'The time must be Indian time (IST).',
    closes_before_opens: 'The closing time must be after the opening time.',
    edit_before_close:
      'The edit window must open after the closing time of the drive. Correct one of the 2 times.',
    reference_date_mismatch:
      'The age rules use another reference date. Save the dates again to correct this.',
    duplicate_code: 'Another post has this code. Each post must have its own code.',
    esahaj_channel_mismatch:
      'The e-Sahaj charge of a fee row is not the e-Sahaj charge of the drive. Save the fees again to correct this.',
    seat_total_mismatch: (total: string, seats: string) =>
      `The total of the post is ${total}, but the seat matrix has ${seats} seats. Correct the total. If the total is correct, a technical person must correct the seat matrix.`,
    seat_post_missing: (post: string) =>
      `The post "${post}" has no entry in the seat matrix. The seat entry in the console is not built yet.`,
    unknown_key: 'The configuration has a key that the system does not know.',
    unknown_code: 'The code of an area is not in the master data.',
    legacy_layout_overflow: 'The text is too long for the page of the application PDF.',
    other: 'A part of the configuration is not valid.',
  },
  // A value that is not valid, for the fields with a rule of their own.
  invalidValues: {
    name: 'Enter the text with no space at the start or the end.',
    advertisementNo:
      'Use only the letters A to Z, digits, full stops, hyphens, underscores and slashes.',
    maxEdits: 'Enter a whole number from 1 to 10.',
    posts: 'The list must have 1 to 50 posts.',
    postCode: 'Enter a code with 1 to 32 letters, digits and underscores.',
    postTotal: 'Enter a whole number from 0 to 1000000.',
    amount: 'Enter an amount from 0 to 1000000 rupees.',
  },
  // The place and the last sentence of an error of the general list.
  errorPlaces: {
    config: (path: string) => `In the configuration, at ${path}: `,
    candidates: 'In the test candidates: ',
    openPoints: 'In the open points: ',
  },
  technicalPerson: 'A technical person must correct this.',
  // The plain pages of the act routes.
  badRequest: 'The form is not valid. Open the page again.',
  noAccess: 'You do not have access to this page',
  notFound: 'Draft not found',
  notFoundTitle: 'Draft not found – WBPRB Admin Console',
  actionFailedTitle: 'The action cannot be done now',
  actionFailed: 'The action cannot be done now. Try again later.',
} as const;
