// The keys that each item adds to packages/ui/i18n. The test of an older item leaves the keys of
// a later item out of the hash of its tree.

/** The keys of the declaration set `constable2024`, in the order of the item IDs. */
export const CONSTABLE_2024 = ['a', 'b', 'c', 'd', 'e'].map(
  (id) => `declaration.constable2024.${id}`,
);

/** The keys of the declaration set `si2024`, in the order of the item IDs. */
export const SI_2024 = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => `declaration.si2024.${id}`);

/** The new keys of R1-16, in the order of the files. */
export const R1_16_KEYS: readonly string[] = [
  'preview.editGroup',
  'preview.profileNote',
  'preview.fileUploaded',
  'preview.checklist.legend',
  'preview.checklist.lead',
  'preview.check.name',
  'preview.check.field',
  'preview.check.post',
  'preview.check.photo',
  'preview.check.signature',
  'preview.declaration.title',
  'preview.declaration.agree',
  'preview.place',
  'preview.lockNote',
  'preview.submit',
  'preview.error.checklist',
  'preview.error.declaration',
  'preview.error.place',
  'preview.error.placeLong',
  'preview.error.placeInvalid',
  'submit.error.profile',
  'submit.error.sections',
  'submit.error.uploads',
  'submit.error.notEligible',
  'submit.error.failed',
  'submit.locked',
  'submitted.title',
  'submitted.number',
  'submitted.on',
  'submitted.pay',
  'submitted.payNote',
  // After R1-60 (owner decision 2026-12-15): the refusal upload_declarations_missing.
  'submit.error.uploadDeclarations',
  // Owner decision OQ6 (2026-12-15): the refusal profile_changed.
  'submit.error.profileChanged',
  ...CONSTABLE_2024,
  ...SI_2024,
];

/** The new keys of R1-23 ("My applications"), in the order of the files. */
export const R1_23_KEYS: readonly string[] = [
  'applications.intro',
  'applications.state.draft',
  'applications.state.complete',
  'applications.state.feeDue',
  'applications.state.other',
  'applications.action.continue',
  'applications.action.download',
  'applications.changed',
  'applications.empty.title',
  'applications.empty.body',
  'applications.empty.action',
  'applications.started',
];
