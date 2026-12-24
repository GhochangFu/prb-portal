// The error answers of the configuration drafts (R1-108). The filter of @prb/http sends only the
// code, and for config_draft_exists also the ID of the open draft.
import type { DraftRefusal } from '@prb/drive-config/draft';
import { CodedHttpException } from '@prb/http';

const STATUS: Record<DraftRefusal['code'], number> = {
  config_draft_not_found: 404,
  version_not_found: 404,
  config_draft_changed: 409,
  config_draft_exists: 409,
  config_draft_closed: 409,
  config_draft_open_limit: 409,
  drive_exists: 409,
  version_unreadable: 409,
  config_draft_version_free: 409,
  config_draft_send_closed: 409,
  config_draft_code_invalid: 422,
  config_draft_invalid: 422,
  config_draft_too_large: 422,
  test_candidates_missing: 422,
  config_draft_not_passed: 422,
  config_draft_not_acceptable: 422,
  config_draft_result_unknown: 422,
  config_draft_day_limit: 429,
  config_draft_send_limit: 429,
};

// The Retry-After of the 2 limits of a day. The filter has no default for these codes.
const DAY_LIMIT_RETRY_SECONDS = 3600;

export function draftNotFound(): CodedHttpException {
  return new CodedHttpException(404, 'config_draft_not_found');
}

export function httpErrorOf(refusal: DraftRefusal): CodedHttpException {
  const { code } = refusal;
  if (code === 'config_draft_exists') {
    return new CodedHttpException(STATUS[code], code, { details: { draftId: refusal.draftId } });
  }
  return new CodedHttpException(
    STATUS[code],
    code,
    STATUS[code] === 429 ? { retryAfterSeconds: DAY_LIMIT_RETRY_SECONDS } : {},
  );
}
