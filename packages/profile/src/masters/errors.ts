// The errors of the console functions of the master data (R1-107, planner decisions P4 and P7).
// They are not the errors of the loader: MasterLoadError does not go out of these functions.

export type MasterChangeErrorCode =
  | 'master_not_found'
  | 'master_duplicate'
  | 'master_changed'
  | 'no_change'
  | 'master_in_use'
  | 'master_wb_required'
  | 'master_code_invalid'
  | 'master_name_invalid'
  | 'master_parent_unknown'
  | 'master_commissionerate_unknown'
  | 'master_commissionerate_inactive'
  | 'masters_busy';

// The message is the code. There is never a cause: a database error does not go out.
export class MasterChangeError extends Error {
  readonly code: MasterChangeErrorCode;

  constructor(code: MasterChangeErrorCode) {
    super(code);
    this.name = 'MasterChangeError';
    this.code = code;
  }
}

// The loader refuses the state of the tables (the self-check). The message is the loader code,
// never master_wb_required: that code is a MasterChangeError.
export class MasterStateRefused extends Error {
  constructor(loaderCode: string) {
    super(loaderCode);
    this.name = 'MasterStateRefused';
  }
}
