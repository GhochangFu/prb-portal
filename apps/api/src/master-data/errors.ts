// The error answers of the master data (R1-107). The filter of @prb/http sends only the code.
import { CodedHttpException } from '@prb/http';
import type { MasterChangeError, MasterChangeErrorCode } from '@prb/profile';

const STATUS: Record<MasterChangeErrorCode, number> = {
  master_not_found: 404,
  master_duplicate: 409,
  master_changed: 409,
  no_change: 409,
  master_in_use: 409,
  master_wb_required: 409,
  master_code_invalid: 422,
  master_name_invalid: 422,
  master_parent_unknown: 422,
  master_commissionerate_unknown: 422,
  master_commissionerate_inactive: 422,
  masters_busy: 503,
};

export function masterNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'master_not_found');
}

export function httpErrorOf(error: MasterChangeError): CodedHttpException {
  return new CodedHttpException(STATUS[error.code], error.code);
}
