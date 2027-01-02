// The keys that later items add to en.json and bn.json. The hash tests of an earlier item leave
// them out (R1-60 plan, X1 and L9).

/** The new keys of R1-60 with their English text (plan Task 1), in the order of the files. */
export const R1_60_EN: Readonly<Record<string, string>> = {
  'upload.warning.recentPhoto':
    'Upload a recent passport-size photograph, taken in the last 3 months before the date of your application. The Board compares it with the photographs taken at each stage of the recruitment. If one does not match, your candidature can be rejected.',
  'upload.photo.title': 'Photograph',
  'upload.signature.title': 'Full signature in longhand',
  'upload.chip.jpeg': 'JPEG',
  'upload.chip.pdf': 'PDF',
  'upload.chip.cm': '{width} cm × {height} cm',
  'upload.rules.typesOr': '{a} or {b}',
  'upload.rules.line': '{types}, {size}',
  'upload.photo.ruleLine':
    'Face forward, eyes open, no head covering, no dark glasses, background in clear contrast.',
  'upload.replacePhoto': 'Replace photo',
  'upload.replaceSignature': 'Replace signature',
  'upload.rules.link': 'See the rules and samples',
  'upload.rules.title': 'Rules and samples',
  'upload.rules.tabPhoto': 'Photo',
  'upload.rules.tabSignature': 'Signature',
  'upload.photo.rulesTitle': 'Photo rules',
  'upload.photo.lead1':
    'Check how your uploaded photo must look. The pictures below are samples only.',
  'upload.photo.lead2': 'To prevent a rejection at any stage, your photo must obey these rules:',
  'upload.photo.rule1': 'A recent photo, facing forward and looking straight at the camera.',
  'upload.photo.rule2': 'Nothing covers the face.',
  'upload.photo.rule3': 'The background is in clear contrast to you.',
  'upload.photo.rule4': 'No head covering.',
  'upload.photo.rule5': 'Eyes open and visible, with no reflection or glare from glasses.',
  'upload.photo.rule6': 'No sunglasses, tinted glasses, glass frames or hair over the eyes.',
  'upload.photo.rule7': 'No "red eye".',
  'upload.photo.rule8': 'No shadows in the picture.',
  'upload.photo.rule9': 'A normal expression.',
  'upload.caution.lead': 'Caution:',
  'upload.photo.caution':
    'Check that your photo fits well inside the white box. If it does not, scan the photo again and upload it again. Keep the proportion: {pixels}, or {cm}.',
  'upload.signature.rulesTitle': 'Signature rules',
  'upload.signature.lead1': 'How to sign in longhand. The pictures below are samples only.',
  'upload.signature.lead2': 'Obey this rule when you upload the full signature in longhand:',
  'upload.signature.rule':
    'Sign your full name as you wrote it in "Applicant\'s name", in longhand.',
  'upload.signature.exampleA': "Example a) Applicant's name: ABC DEF. Signature: Abc Def",
  'upload.signature.exampleB': "Example b) Applicant's name: MD. ABC DEF. Signature: Md. Abc Def",
  'upload.signature.caution':
    'Check that your signature fits inside the white box. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size {size}; {pixels}, or {cm}.',
  'upload.signature.matchNote': 'Check that the signature matches the name in your application.',
  'upload.applicantName': 'Applicant name: {name}',
  'upload.declaration.photo':
    'I have seen how the photo must look, and I uploaded and cropped it accordingly.',
  'upload.declaration.signature':
    'I have seen how to sign, and I uploaded and cropped it accordingly.',
  'upload.declaration.hint': 'Open "See the rules and samples" first.',
  'upload.declaration.ticked': 'Ticked: {text}',
  'upload.declaration.openPhoto': 'Open the photo rules and samples, then tick the declaration.',
  'upload.declaration.openSignature':
    'Open the signature rules and samples, then tick the declaration.',
  'upload.declaration.tick': 'Tick the declaration: {title}',
  'upload.declaration.failed': 'We could not save your tick. Try again.',
  'upload.declaration.outdated':
    'The text of this declaration changed. Read it again, then tick it.',
  'upload.crop.rotateLeft': 'Rotate left',
  'upload.crop.rotateRight': 'Rotate right',
  'upload.crop.reset': 'Reset',
  'upload.crop.keysAll':
    'Use the arrow keys to move the picture, + and - to zoom, [ and ] to rotate, 0 to reset, and Enter to use it.',
  'upload.crop.helpPhoto':
    'Move and zoom the picture until your face fits inside the oval and the frame.',
  'upload.crop.helpSignature':
    'Move and zoom the picture until your whole signature fills the frame. Do not cut the tails or tops of letters.',
  'upload.crop.printPreview': 'Print size preview',
  'upload.crop.previewSmaller': 'Shown smaller than the print size',
  'upload.docs.caption': 'Documents',
  'upload.docs.colDocument': 'Document',
  'upload.docs.colNeeded': 'Needed because',
  'upload.docs.colRules': 'File rules',
  'upload.docs.colStatus': 'Status',
  'upload.docs.colAction': 'Action',
  'upload.docs.notNeeded': 'Not needed',
  'upload.docs.notUploaded': 'Not uploaded',
  'upload.docs.uploaded': 'Uploaded',
  'upload.docs.download': 'Download',
  'upload.docs.downloadFailed': 'We could not get the file. Try again.',
  'upload.needed.all': 'Needed for every applicant',
  'upload.needed.generic': 'Needed for some answers in this form',
  'upload.needed.is': '{field} is {value}',
  'upload.needed.isNot': '{field} is not {value}',
  'upload.needed.gte': '{field} is {value} or more',
  'upload.needed.gt': '{field} is more than {value}',
  'upload.needed.lte': '{field} is {value} or less',
  'upload.needed.lt': '{field} is less than {value}',
  'upload.needed.isSet': '{field} is answered',
  'upload.needed.listOr': '{list} or {last}',
  'upload.needed.and': '{a} and {b}',
  'upload.needed.or': '{a}, or {b}',
  'sample.photoCorrect.alt':
    'Sample of a correct photo: head and shoulders, face forward, plain light background.',
  'sample.photoMistakes.alt':
    'Samples of 4 wrong photos: with a cap, with dark glasses, with the face to the side, with a dark background.',
  'sample.signatureCorrect.alt': 'Sample of a correct signature: Abc Def in longhand.',
  'sample.signatureWrong.alt':
    'Samples of 2 wrong signatures: initials only, and a signature with the tails cut.',
  'sample.label.cap': 'Cap',
  'sample.label.darkGlasses': 'Dark glasses',
  'sample.label.sideFace': 'Side face',
  'sample.label.darkBackground': 'Dark background',
  'sample.label.initials': 'Initials only',
  'sample.label.tailsCut': 'Tails cut',
  'upload.card.required': ' (required)',
  'upload.crop.cautionPhoto':
    'Check that your photo fits well inside the frame. If it does not, scan the photo again and upload it again. Keep the proportion: {pixels}, or {cm}.',
  'upload.crop.cautionSignature':
    'Check that your signature fits inside the frame. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size {size}; {pixels}, or {cm}.',
  'upload.size.kb': '{size} KB',
  'upload.size.mb': '{size} MB',
};

/** The new keys of R1-60. */
export const R1_60_KEYS: readonly string[] = Object.keys(R1_60_EN);

/** The new keys of R1-69 (zero-fee drives, lead decisions L4, L5). */
export const R1_69_KEYS: readonly string[] = [
  'frame.noFee',
  'drives.noFee',
  'drives.lastDateNoFee',
  'submitted.complete',
];

/** The 8 religion codes, the 3 community codes and the 2 marital statuses (R1-61, `@prb/profile`). */
export const R1_61_RELIGIONS = [
  'hinduism',
  'islam',
  'christianity',
  'sikhism',
  'jainism',
  'buddhism',
  'jewish',
  'other',
] as const;
export const R1_61_COMMUNITIES = ['rajbansi', 'garwali', 'gorkha'] as const;
export const R1_61_MARITAL = ['unmarried', 'married'] as const;

/** The 11 option names of R1-61 (`bn` equals `en` until the translation review). */
export const R1_61_OPTION_KEYS: readonly string[] = [
  ...R1_61_RELIGIONS.map((code) => `profile.religion.${code}`),
  ...R1_61_COMMUNITIES.map((code) => `profile.community.${code}`),
];

/** The new keys of R1-61 (legacy fields, D5 notices, profile checklist boxes, `_v2` declarations). */
export const R1_61_KEYS: readonly string[] = [
  ...R1_61_OPTION_KEYS,
  'profile.maritalStatus.unmarried',
  'profile.maritalStatus.married',
  'profile.field.maritalStatus',
  'profile.field.husbandName',
  'profile.field.religion',
  'profile.field.religionOther',
  'profile.field.community',
  'profile.field.confirmState',
  'profile.field.marks',
  'profile.field.grade',
  'profile.select.maritalStatus',
  'profile.select.religion',
  'profile.select.community',
  'profile.hint.name',
  'profile.help.mobile',
  'profile.help.email',
  'profile.pending.personal',
  'profile.pending.education',
  'profile.pending.link',
  'profile.read.religionOther',
  'profile.read.marks',
  'profile.error.maritalStatus.required',
  'profile.error.maritalStatus.value_not_allowed',
  'profile.error.husbandName.required',
  'profile.error.husbandName.too_long',
  'profile.error.husbandName.name_invalid',
  'profile.error.husbandName.name_mixed_script',
  'profile.error.husbandName.not_allowed',
  'profile.error.religion.value_not_allowed',
  'profile.error.religionOther.required',
  'profile.error.religionOther.too_long',
  'profile.error.religionOther.invalid_character',
  'profile.error.religionOther.not_allowed',
  'profile.error.community.value_not_allowed',
  'profile.error.community.community_category',
  'profile.error.confirmPermanentStateCode.required',
  'profile.error.confirmPermanentStateCode.confirm_mismatch',
  'profile.error.marks.required',
  'profile.error.marks.marks_out_of_range',
  'profile.error.marks.too_many_decimals',
  'profile.error.grade.required',
  'profile.error.grade.too_long',
  'profile.error.grade.invalid_character',
  'preview.group.profile',
  'preview.profile.year',
  'preview.profile.languages',
  'preview.check.profile.fatherName',
  'preview.check.profile.motherName',
  'preview.check.profile.district',
  'preview.check.profile.policeStation',
  'preview.check.profile.postOffice',
  'preview.check.profile.pinCode',
  'preview.check.profile.community',
  'preview.check.exempted',
  'preview.check.sportsPerson',
  ...['constable2024_v2', 'si2024_v2'].flatMap((set) => [
    ...(set === 'si2024_v2' ? ['a', 'b', 'c', 'e', 'f'] : ['a', 'b', 'c', 'e']).map(
      (id) => `declaration.${set}.${id}`,
    ),
    `declaration.${set}.d.yes`,
    `declaration.${set}.d.no`,
    `declaration.${set}.d.none`,
  ]),
];

/** The new key of R1-68 (the state text of a cancelled application). */
export const R1_68_KEYS: readonly string[] = ['applications.state.cancelled'];
/** The new keys of R1-17 (plan "Fixed values": the PDF labels and the texts of the PDF link). */
export const R1_17_KEYS: readonly string[] = [
  'pdf.form.title',
  'pdf.form.advertisementNo',
  'pdf.form.submittedOn',
  'pdf.form.photo',
  'pdf.form.signature',
  'pdf.download',
  'pdf.note',
  'pdf.notReady',
  'pdf.unavailable',
  // TC-R1-17-64 (lead request of 2026-12-16): the PDF action of a card on My applications.
  'applications.action.download',
];

/** The new keys of R1-62 (plan Task 3): the overall badge of a drive card and the dashboard lead. */
export const R1_62_KEYS: readonly string[] = [
  'drives.badge.eligible',
  'drives.badge.not_eligible',
  'drives.badge.unknown',
  'drives.badge.profile_incomplete',
  'dashboard.lead',
  // Owner answer OQ3 (b) of 2026-12-17: the empty line of the minimal Admit cards page.
  'admitCards.empty',
];

/** The new keys of R1-22 (plan Task 8): the edit of a submitted application in its edit window. */
export const R1_22_KEYS: readonly string[] = [
  'applications.action.edit',
  'edit.title',
  'edit.left.one',
  'edit.left.many',
  'edit.left.oneMore',
  'edit.left.manyMore',
  'edit.closesOn',
  'edit.closed',
  'edit.notOpen',
  'edit.used',
  'edit.held',
  'edit.sendOtp',
  'edit.otpSent',
  'edit.otpLabel',
  'edit.save',
  'edit.saved',
  'edit.error.otp',
  'edit.error.verification',
  'edit.error.otpWait',
  'edit.error.notEligible',
  'edit.error.field',
  'edit.error.value',
  'edit.error.category',
  'edit.error.noChange',
  'edit.error.fee',
  'edit.error.document',
  'edit.error.unavailable',
  'edit.error.generic',
  // Owner answer Q13 (b) of 2026-12-18: the line of the application PDF after an edit.
  'pdf.form.editedOn',
  // Owner answer Q5 (b) of 2026-12-18: an SMS OTP and an e-mail OTP.
  'edit.otpSentBoth',
  'edit.otpEmailSent',
  'edit.otpEmailLabel',
  'edit.error.otpEmail',
  'edit.error.emailRequired',
];

/** The new keys of R1-65 and R1-43 (plan D18): the texts of the audit chain status page. */
export const R1_65_KEYS: readonly string[] = [
  'console.audit.anchorLate',
  'console.audit.rowsNotChecked',
];

/**
 * The new keys of R1-93: the category EWS in the application form, the UR rule for an address in
 * another state, and an option that the drive category does not allow.
 */
export const R1_93_KEYS: readonly string[] = [
  'profile.saved.addressCategoryUr',
  'profile.hint.categoryOtherState',
  'profile.error.category.other_state_ur_only',
  'apply.categoryEws',
  'apply.error.option_not_allowed',
  // Owner answer Q7 b (2026-12-22): the locked state of permanent residence.
  'profile.field.permanentState',
  'profile.hint.stateLocked',
  'profile.notice.stateWarning',
  'profile.error.stateCode.state_locked',
  'profile.error.permanentStateCode.required',
  'profile.error.permanentStateCode.master_unknown',
  'profile.error.permanentStateCode.master_inactive',
  'profile.error.permanentStateCode.state_locked',
];

/** The keys of R1-96 (owner decision 7 of 2026-12-22): the names of the show-password button. */
export const R1_96_KEYS: readonly string[] = ['field.showPassword', 'field.hidePassword'];

/** The keys of package A of R1-97 (the home page), in the order of the files. */
export const R1_97_HOME_KEYS: readonly string[] = [
  'home.hero.title',
  'home.hero.lead',
  'home.hero.dashboard',
  'home.open.heading',
  'home.open.pill',
  'home.open.lastDate',
  'home.open.timeLeft',
  'home.open.fee',
  'home.open.edit',
  'home.open.see',
  'home.open.seeLogIn',
  'home.open.unavailable',
  'home.soon.heading',
  'home.soon.opens',
  'home.fee.none',
  'home.fee.range',
  'home.edit.range',
  'timeLeft.day',
  'timeLeft.days',
  'timeLeft.hour',
  'timeLeft.hours',
  'timeLeft.minute',
  'timeLeft.minutes',
  'timeLeft.underMinute',
  'home.steps.heading',
  'home.steps.1.title',
  'home.steps.2.title',
  'home.steps.3.title',
  'home.steps.4.title',
  'home.steps.1.body',
  'home.steps.2.body',
  'home.steps.3.body',
  'home.steps.4.body',
  'home.steps.4.bodyFee',
  'home.steps.4.bodyFeeSome',
  'home.ready.heading',
  'home.ready.photo',
  'home.ready.signature',
  'home.ready.documents',
  'home.ready.image',
  'home.ready.file',
  'home.ready.noRule',
  'home.notices.heading',
  'home.notices.none',
  'home.notices.unavailable',
  'home.notice.open',
  'home.notice.near',
  'home.notice.edit',
  'home.search.label',
  'home.search.clear',
  'home.search.none',
  'home.search.count1',
  'home.search.count',
];

/** The keys of package B of R1-97 (the dashboard), in the order of the files. */
export const R1_97_DASH_KEYS: readonly string[] = [
  'dashboard.next.heading',
  'dashboard.next.continue',
  'dashboard.next.progress',
  'dashboard.next.nextStep',
  'dashboard.next.profile',
  'dashboard.next.profileAction',
  'dashboard.next.edit',
  'dashboard.next.start',
  'dashboard.next.adverts',
  'dashboard.next.unavailable',
  'dashboard.next.noProgress',
  'dashboard.tile.lastDate',
  'dashboard.tile.timeLeft',
  'dashboard.tile.profile',
  'dashboard.tile.profileCount',
  'dashboard.tile.profileNote',
  'dashboard.tile.applications',
  'dashboard.tile.applicationsCount',
  'dashboard.tile.admit',
  'dashboard.tile.noDate',
  'dashboard.tile.unavailable',
  'dashboard.apps.heading',
  'dashboard.apps.seeAll',
  'dashboard.apps.advertisement',
  'dashboard.apps.date',
  'dashboard.apps.status',
  'dashboard.apps.unavailable',
  'dashboard.dates.heading',
  'dashboard.dates.lastDate',
  'dashboard.dates.lastDateFee',
  'dashboard.dates.editWindow',
  'dashboard.dates.none',
  'dashboard.dates.unavailable',
];

/** The keys of package C of R1-97 (owner answer Q10: a drive with an edit window). */
export const R1_97_EDIT_KEYS: readonly string[] = [
  'preview.lockEdit.one',
  'preview.lockEdit.many',
  'preview.lockEdit.fields',
  'submit.lockedEdit',
];

/** The keys of R1-97 in `packages/ui/i18n`: the page layouts of the orange and navy look. */
export const R1_97_KEYS: readonly string[] = [
  ...R1_97_HOME_KEYS,
  ...R1_97_DASH_KEYS,
  ...R1_97_EDIT_KEYS,
];

/** The keys of R1-97 in `apps/portal/i18n/account.*.json`: the live password rule at sign-up. */
export const R1_97_ACCOUNT_KEYS: readonly string[] = [
  'account.password.rule.length',
  'account.password.rule.met',
  'account.password.rule.notMet',
  'account.password.rule.announce',
];

/**
 * The 1 old text that R1-97 changes (owner answer 2026-12-23): the live rule says the length, so
 * the hint of a new password has no longer this first sentence. The rest of the hint is the same.
 */
const R1_97_CUT: Readonly<Record<string, string>> = {
  'Do not use your name, mobile number or date of birth. Do not use a password from another website.':
    'At least 10 characters. ',
  'আপনার নাম, মোবাইল নম্বর বা জন্ম তারিখ ব্যবহার করবেন না। অন্য কোনো ওয়েবসাইটের পাসওয়ার্ড ব্যবহার করবেন না।':
    'অন্তত ১০টি অক্ষর। ',
};

/** The text of a key before R1-97: only the exact new hint of the password gets its old text. */
export function beforeR197([key, text]: [string, string]): [string, string] {
  return key === 'account.password.rules' ? [key, `${R1_97_CUT[text] ?? ''}${text}`] : [key, text];
}

/** The new keys of R1-105 (the contact change request in the portal), in the order of the files. */
export const R1_105_KEYS: readonly string[] = [
  'contactRequest.link',
  'contactRequest.title',
  'contactRequest.person.h2',
  'contactRequest.person.intro',
  'contactRequest.person.wait',
  'contactRequest.field.hint',
  'contactRequest.send',
  'contactRequest.sending',
  'contactRequest.codes.h2',
  'contactRequest.codes.sent',
  'contactRequest.codes.sms',
  'contactRequest.codes.smsHint',
  'contactRequest.codes.email',
  'contactRequest.codes.emailHint',
  'contactRequest.codes.resendHint',
  'contactRequest.codes.valid',
  'contactRequest.codes.submit',
  'contactRequest.codes.busy',
  'contactRequest.done.h2',
  'contactRequest.done.text',
  'contactRequest.back',
  'contactRequest.help',
  'contactRequest.error.registrationNoRequired',
  'contactRequest.error.registrationNo',
  'contactRequest.error.smsCode',
  'contactRequest.error.emailCode',
  'contactRequest.error.codes',
  'contactRequest.error.noTries',
  'contactRequest.error.expired',
  'contactRequest.error.unknown',
  'contactRequest.banner.title',
  'contactRequest.banner.mobile',
  'contactRequest.banner.email',
  'contactRequest.banner.both',
  'contactRequest.banner.from',
  'contactRequest.banner.notYet',
  'contactRequest.banner.ask',
  'contactRequest.banner.unavailable',
  'contactRequest.refuse',
  'contactRequest.confirm.title',
  'contactRequest.confirm.text',
  'contactRequest.confirm.yes',
  'contactRequest.confirm.busy',
  'contactRequest.confirm.no',
  'contactRequest.ended.title',
  'contactRequest.ended.text',
  'contactRequest.ended.help',
  'contactRequest.gone.title',
  'contactRequest.gone.text',
  'contactRequest.gone.help',
];

/** The new key of R1-116 (the staff lock of an account) in `apps/portal/i18n/account.*.json`. */
export const R1_116_ACCOUNT_KEYS: readonly string[] = ['account.error.staffLocked'];

/** The new keys of R1-121 (the edit dates on the submitted page), in the order of the files. */
export const R1_121_KEYS: readonly string[] = ['submitted.edit.one', 'submitted.edit.many'];

/** The new keys of R1-104 (the help and policy pages), in the order of the files. */
export const R1_104_KEYS: readonly string[] = [
  'footer.linkAbout',
  'text.draftTitle',
  'text.draftBody',
  'text.onlyEnglish',
  'text.sections',
  'sitemap.lead',
  'sitemap.start',
  'text.code',
  'text.codes',
];

/** The new keys of R1-122 (the limit of the codes of 1 day), in `packages/ui` and the account files. */
export const R1_122_KEYS: readonly string[] = [
  'edit.error.otpDayLimit',
  'account.error.otpDayLimit',
  'account.reset.noCode',
];

/** The new keys of R1-103 (the public advertisement page), in the order of the files. */
export const R1_103_KEYS: readonly string[] = [
  'advert.apply',
  'advert.from',
  'advert.closed',
  'advert.dates',
  'advert.opens',
  'advert.lastDate',
  'advert.lastDatePay',
  'advert.ageOn',
  'advert.version',
  'advert.editNotOpen',
  'advert.posts',
  'advert.all',
  'advert.others',
  'advert.feeOffline',
  'advert.firstRow',
  'advert.normalRow',
  'advert.who',
  'advert.age',
  'advert.ageLead',
  'advert.ageRange',
  'advert.service',
  'advert.afterService',
  'advert.rules',
  'advert.moreRules',
  'advert.check',
  'advert.files',
  'advert.noDocuments',
  'advert.unavailable',
];

/** The new keys of R1-131 (the official PDF on the public advertisement page). */
export const R1_131_KEYS: readonly string[] = [
  'advert.pdf',
  'advert.pdfLink',
  'advert.pdfDate',
  'advert.pdfFailed',
];

/** The 1 old text that R1-103 removes: an advertisement needs no log-in. */
const R1_103_REMOVED = {
  en: 'Log in to see the advertisement',
  bn: 'বিজ্ঞপ্তি দেখতে লগ ইন করুন',
} as const;

/** The new key of R1-85: a save during the upload of a file. */
const R1_85_KEYS: readonly string[] = ['edit.error.uploading'];

/** The new keys of R1-142: the OBC community of the profile and the warning of a new category. */
export const R1_142_KEYS: readonly string[] = [
  'profile.field.obcCommunity',
  'profile.select.obcCommunity',
  'profile.hint.obcCommunity',
  'profile.pending.obcCommunity',
  'profile.warning.submitted',
  'profile.error.obcCommunity.required',
  'profile.error.obcCommunity.value_not_allowed',
  'profile.error.obcCommunity.not_allowed',
];

/** The new keys of R1-144 (the guide "How to apply"), in the order of the files. */
export const R1_144_KEYS: readonly string[] = [
  'guide.title',
  'guide.for',
  'guide.lead',
  'guide.invented',
  'guide.old',
  'guide.toAdvert',
  'guide.link',
  'guide.steps',
  'guide.step',
  'guide.picture',
  'guide.onPage',
  'guide.controls',
  'guide.play',
  'guide.pause',
  'guide.again',
  'guide.previous',
  'guide.next',
  'guide.field',
  'guide.made',
];

/** The new keys of R1-147: the messages about a changed profile (owner decision of 2026-12-29). */
export const R1_147_KEYS: readonly string[] = [
  'profile.change.submitted',
  'profile.change.inProgress',
  'profile.change.new',
  'profile.change.unknown',
  'profile.change.aadhaar',
  'profile.savedKept.one',
  'profile.savedKept.many',
  'submitted.asOn',
  'submitted.asOnEdited',
  'apply.profileChanged',
];

/** The new key of R1-150, in the order of the files. */
export const R1_150_KEYS: readonly string[] = ['side.newTab'];

/** R1-151: the button that shows the digits of an OTP. */
export const R1_151_KEYS: readonly string[] = ['otp.show'];

/** R1-152: the change of the name and the date of birth, the preview of the profile and the exam
 *  year of the profile. */
export const R1_152_KEYS: readonly string[] = [
  'profile.identity.hint',
  'profile.identity.locked',
  'profile.identity.refused',
  'profile.identity.unavailable',
  'profile.preview.open',
  'profile.preview.title',
  'profile.preview.lead',
  'profile.preview.back',
  'profile.preview.missing',
  'profile.preview.confirm',
  'profile.preview.confirmed',
  'profile.preview.drives',
  'apply.examYear.missing',
  'apply.examYear.add',
  'apply.examYear.link',
  'apply.examYear.required',
];

/** The 1 old text that R1-85 changes: the candidate now uploads the document in the edit window. */
const R1_85_OLD_DOCUMENT_ERROR = {
  en: 'This change needs a new document. You cannot make it in the edit now.',
  bn: 'এই পরিবর্তনের জন্য একটি নতুন নথি লাগবে। আপনি এখন সংশোধনে এই পরিবর্তন করতে পারবেন না।',
} as const;

/**
 * The 2 old texts that R1-153 removes (owner decision: the marks and the grade are both optional), each
 * with the key before it.
 */
export const R1_153_REMOVED = {
  'profile.pending.education': {
    after: 'profile.pending.personal',
    en: 'Add the percentage of marks or the grade for each qualification. You cannot submit an application until you add them.',
    bn: 'প্রতিটি যোগ্যতার জন্য নম্বরের শতাংশ বা গ্রেড যোগ করুন। এগুলি যোগ না করা পর্যন্ত কোনো আবেদন জমা দিতে পারবেন না।',
  },
  'profile.error.marks.required': {
    after: 'profile.error.confirmPermanentStateCode.confirm_mismatch',
    en: 'Enter the percentage of marks or the grade',
    bn: 'নম্বরের শতাংশ বা গ্রেড লিখুন',
  },
} as const;

/**
 * The old text that R1-153 changes (owner approved): the name is as in the Madhyamik admit card or
 * certificate. `beforeR1104` gives the text from before R1-104, so it needs no line here.
 */
export const R1_153_OLD_NAME_HINT = {
  en: 'As in your Madhyamik admit card',
  bn: 'মাধ্যমিকের অ্যাডমিট কার্ডে যেমন আছে',
} as const;

/** The same words in the intro of the sign-up (`apps/portal/i18n/account.*.json`). */
export function beforeR1153Account(text: string): string {
  return text
    .replace('Madhyamik admit card or certificate', 'Madhyamik admit card')
    .replace('অ্যাডমিট কার্ডে বা শংসাপত্রে', 'অ্যাডমিট কার্ডে');
}

/** R1-159: the 2 new account keys (the date of birth in the password reset). */
export const R1_159_ACCOUNT_KEYS: readonly string[] = [
  'account.error.resetDetails',
  'account.reset.dateOfBirth.hint',
];

/**
 * The old texts that R1-159 changes (owner requests of 2026-12-31): names only in English letters on the
 * English pages, and the Aadhaar-linked mobile number. Only the exact new text gets its old text.
 */
const R1_159_OLD: Readonly<Record<string, string>> = {
  "Father's name can have only English letters, spaces, full stops, apostrophes and hyphens":
    "Father's name can have only letters, spaces, full stops, apostrophes and hyphens",
  "Write your father's name in English letters":
    "Write your father's name in English or in Bengali, not in both",
  "Mother's name can have only English letters, spaces, full stops, apostrophes and hyphens":
    "Mother's name can have only letters, spaces, full stops, apostrophes and hyphens",
  "Write your mother's name in English letters":
    "Write your mother's name in English or in Bengali, not in both",
  "Husband's name can have only English letters, spaces, full stops, apostrophes and hyphens":
    "Husband's name can have only letters, spaces, full stops, apostrophes and hyphens",
  "Write your husband's name in English letters":
    "Write your husband's name in English or in Bengali, not in both",
  'Names: only English letters, spaces, full stops, apostrophes and hyphens.':
    'Names: only letters, spaces, full stops, apostrophes and hyphens. English or Bengali letters, not both.',
  'Enter your name in English letters. Use 100 characters or fewer.':
    'Enter your name in English letters or in Bengali letters, not both. Use 100 characters or fewer.',
  'Write it in English letters. No title such as Sri or Smt.':
    'Write it in English letters or in Bengali letters, not both. No title such as Sri or Smt.',
  'Preferably, enter your Aadhaar-linked mobile number. 10 digits. We send a 6-digit code to this number.':
    '10 digits. We send a 6-digit code to this number.',
  'সম্ভব হলে আধারের সঙ্গে যুক্ত মোবাইল নম্বর লিখুন। ১০টি অঙ্ক। আমরা এই নম্বরে ৬ অঙ্কের একটি কোড পাঠাই।':
    '১০টি অঙ্ক। আমরা এই নম্বরে ৬ অঙ্কের একটি কোড পাঠাই।',
  // R1-167: the message about too many uploads gives the correct waiting time.
  'Too many uploads in 1 hour. Wait some time, at most 1 hour, and try again. The files that you already uploaded are saved.':
    'Too many uploads. Wait a minute and try again.',
  '১ ঘণ্টায় অনেক বেশি আপলোড হয়েছে। কিছু সময়, সর্বোচ্চ ১ ঘণ্টা, অপেক্ষা করে আবার চেষ্টা করুন। আপনার আগে আপলোড করা ফাইলগুলি সংরক্ষিত আছে।':
    'অনেক বেশি আপলোড হয়েছে। এক মিনিট অপেক্ষা করে আবার চেষ্টা করুন।',
};

/** The messages before R1-159: with no new key, and with the old texts. */
export function beforeR1159(messages: Readonly<Record<string, string>>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(messages)
      .filter(([key]) => !R1_159_ACCOUNT_KEYS.includes(key))
      .map(([key, text]) => [key, R1_159_OLD[text] ?? text]),
  );
}

/** The messages before R1-85 (which came after R1-103) and before R1-131, R1-142, R1-144, R1-147, R1-150, R1-151, R1-152, R1-153, R1-157 and R1-159: with no new key, and with the old text. */
function beforeR185(messages: Readonly<Record<string, string>>): Record<string, string> {
  const before: Record<string, string> = {};
  const lang = messages['footer.policyTerms'] === 'Terms of use' ? 'en' : 'bn';
  for (const [key, text] of Object.entries(beforeR1159(messages))) {
    if (
      [
        ...R1_85_KEYS,
        ...R1_131_KEYS,
        ...R1_142_KEYS,
        ...R1_144_KEYS,
        ...R1_147_KEYS,
        ...R1_150_KEYS,
        ...R1_151_KEYS,
        ...R1_152_KEYS,
        ...R1_153_KEYS,
        ...R1_157_KEYS,
        ...R1_160_KEYS,
        ...R1_163_KEYS,
        ...R1_172_KEYS,
        ...R1_174_KEYS,
      ].includes(key)
    )
      continue;
    if (key === 'profile.hint.name') before[key] = R1_153_OLD_NAME_HINT[lang];
    else before[key] = key === 'edit.error.document' ? R1_85_OLD_DOCUMENT_ERROR[lang] : text;
    for (const [removed, old] of Object.entries(R1_153_REMOVED)) {
      if (old.after === key) before[removed] = old[lang];
    }
  }
  return before;
}

/** The messages before R1-103 (and before R1-85 and R1-122): with no new key, and with the removed text in its old place. */
export function beforeR1103(messages: Readonly<Record<string, string>>): Record<string, string> {
  const before: Record<string, string> = {};
  const lang = messages['footer.policyTerms'] === 'Terms of use' ? 'en' : 'bn';
  for (const [key, text] of Object.entries(beforeR185(messages))) {
    if (R1_103_KEYS.includes(key) || R1_122_KEYS.includes(key)) continue;
    before[key] = text;
    if (key === 'home.open.see') before['home.open.seeLogIn'] = R1_103_REMOVED[lang];
  }
  return before;
}

/** The 1 old text that R1-104 removes (owner decision of 2026-12-24): the portal takes no payment. */
const R1_104_REMOVED = {
  en: 'Refund and cancellation policy',
  bn: 'ফেরত ও বাতিল নীতি',
} as const;

/** The 1 old text that R1-104 changes (owner answer Q4 of 2026-12-25): the document of the name. */
const R1_104_OLD_NAME_HINT = {
  en: 'As in your Madhyamik certificate',
  bn: 'মাধ্যমিক শংসাপত্রে যেমন আছে',
} as const;

/**
 * The 1 old text that R1-151 changes (owner answer of 2026-12-30): the text after the submit says no
 * more that there is no fee. Only the exact new text gets its old second sentence.
 */
const R1_151_CUT: Readonly<Record<string, string>> = {
  'Your application is complete.': ' No fee is required for this application.',
  'আপনার আবেদন সম্পূর্ণ হয়েছে।': ' এই আবেদনের জন্য কোনো ফি লাগবে না।',
};

/**
 * The messages before R1-104, before R1-103 and before R1-151 (which came later): with no new key, with the old text of the name hint, and with the
 * removed text in its old place.
 */
export function beforeR1104(messages: Readonly<Record<string, string>>): Record<string, string> {
  const before: Record<string, string> = {};
  const lang = messages['footer.policyTerms'] === 'Terms of use' ? 'en' : 'bn';
  for (const [key, text] of Object.entries(beforeR1103(messages))) {
    if (R1_104_KEYS.includes(key)) continue;
    if (key === 'profile.hint.name') before[key] = R1_104_OLD_NAME_HINT[lang];
    else before[key] = key === 'submitted.complete' ? `${text}${R1_151_CUT[text] ?? ''}` : text;
    if (key === 'footer.policyTerms') {
      before['footer.policyRefund'] = R1_104_REMOVED[lang];
    }
  }
  return before;
}

/** The new keys of R1-153, in the order of the files. */
export const R1_153_KEYS: readonly string[] = [
  'apply.error.future_date',
  'submit.error.details',
  'submit.error.rules',
  'upload.needed.date.gt',
  'upload.needed.date.gte',
  'upload.needed.date.lt',
  'upload.needed.date.lte',
  'upload.preview.open',
  'upload.preview.loading',
  'upload.preview.failed',
  'upload.preview.none',
  'upload.preview.page',
  'upload.preview.previous',
  'upload.preview.next',
  'preview.draft.title',
  'preview.draft.lead',
  'preview.draft.make',
  'preview.draft.waiting',
  'preview.draft.slow',
  'preview.draft.open',
  'preview.draft.failed',
  'preview.draft.fallback',
  'preview.draft.agree',
  'preview.draft.agreePage',
  'preview.draft.changed',
  'preview.draft.noLoad',
  'preview.error.draft',
  'ews.certificate',
  'upload.details.warning.title',
  'upload.details.warning.text',
  'upload.details.numberHint',
  'pdf.documents.title',
  'pdf.documents.serial',
  'pdf.documents.name',
  'pdf.documents.number',
  'pdf.documents.date',
  'pdf.documents.authority',
];

/** The new keys of R1-157, in the order of the files. */
export const R1_157_KEYS: readonly string[] = [
  'apply.hint.range',
  'apply.hint.notFuture',
  'apply.hint.length',
  'apply.error.rule',
  'profile.rules.names',
  'profile.rules.address',
  'profile.rules.education',
];

/** The new key of R1-160. */
export const R1_160_KEYS: readonly string[] = ['guide.rules'];

/** The new key of R1-163. */
export const R1_163_KEYS: readonly string[] = ['otp.emailWhere'];

/** The new keys of R1-172, in the order of the files. */
export const R1_172_KEYS: readonly string[] = [
  'upload.earlier.line',
  'upload.earlier.number',
  'upload.earlier.view',
  'upload.earlier.use',
  'upload.earlier.uploadNew',
  'upload.earlier.added',
  'upload.earlier.gone',
  'upload.earlier.changed',
];

/** The new keys of R1-174, in the order of the files. */
export const R1_174_KEYS: readonly string[] = [
  'upload.error.password_protected',
  'upload.rules.noPassword',
];
