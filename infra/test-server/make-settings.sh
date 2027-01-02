#!/usr/bin/env bash
# Makes the settings of the test server (R1-140): 1 file for each service, with new passwords and
# keys. Run it 1 time, on the server. It prints no secret.
#   PORTAL_HOST=... CONSOLE_HOST=... FILES_BUCKET=... AUDIT_BUCKET=... IMAGE_TAG=... OTP_CODE=... \
#     bash make-settings.sh settings
set -euo pipefail
umask 077

fail() {
  echo "make-settings: $1" >&2
  exit 1
}

out="${1:-settings}"
[ ! -e "$out" ] || fail "$out exists. A new run would replace the keys of the stored data."

need() { # name, pattern
  local value="${!1:-}"
  [[ "$value" =~ $2 ]] || fail "$1 is missing or has a wrong form."
}
host='^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'
bucket='^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'
need PORTAL_HOST "$host"
need CONSOLE_HOST "$host"
need FILES_BUCKET "$bucket"
need AUDIT_BUCKET "$bucket"
need IMAGE_TAG '^[0-9a-f]{7}$'
need OTP_CODE '^[0-9]{6}$'
# The services accept the fixed code only on such a host (R1-139).
[[ "${PORTAL_HOST%.*}" =~ (^|[.-])(test|demo)([.-]|$) ]] ||
  fail "PORTAL_HOST needs the word test or demo, for example test.prb.example."

hex() { openssl rand -hex 32; }
key32() { openssl rand -base64 32; }

region=ap-south-1
postgres_password="$(hex)"
migrator_password="$(hex)"
app_password="$(hex)"
admin_password="$(hex)"
otp_dir_password="$(hex)"
recorder_password="$(hex)"
otp_hmac_key="$(hex)"
notify_job_key="$(key32)"
bot_check_key="$(hex)"
aadhaar_keys="k1:$(key32)"
session_key="$(hex)"
staff_session_key="$(hex)"
staff_totp_key="$(key32)"
pdf_checksum_key="$(hex)"

central() { echo "postgres://$1:$2@postgres:5432/prb_central"; }

work="$(mktemp -d "$(dirname "$out")/.make-settings.XXXXXX")"
trap 'rm -rf "$work"' EXIT

common() {
  echo "NODE_ENV=production"
  echo "LOG_LEVEL=info"
}
store() {
  echo "FILES_S3_BUCKET=$FILES_BUCKET"
  echo "FILES_S3_REGION=$region"
  echo "FILES_S3_PUBLIC_ENDPOINT=https://s3.$region.amazonaws.com"
}
shared_otp() {
  echo "OTP_HMAC_KEY=$otp_hmac_key"
  echo "NOTIFY_JOB_KEY=$notify_job_key"
}
api() { # group, login, password
  common
  echo "API_GROUP=$1"
  echo "PORT=3000"
  echo "TRUST_PROXY_HOPS=1"
  echo "CENTRAL_DATABASE_URL=$(central "$2" "$3")"
  echo "REDIS_URL=redis://redis:6379"
  echo "PORTAL_ORIGIN=https://$PORTAL_HOST"
  echo "AADHAAR_ENC_KEYS=$aadhaar_keys"
  echo "AADHAAR_ENC_ACTIVE_KEY_ID=k1"
  shared_otp
  store
}
bot_check() {
  echo "BOT_CHECK_ADAPTER=pow"
  echo "BOT_CHECK_HMAC_KEY=$bot_check_key"
}

{
  echo "IMAGE_TAG=$IMAGE_TAG"
  echo "PORTAL_HOST=$PORTAL_HOST"
  echo "CONSOLE_HOST=$CONSOLE_HOST"
} >"$work/compose.env"
{
  echo "POSTGRES_USER=prb"
  echo "POSTGRES_PASSWORD=$postgres_password"
  echo "POSTGRES_DB=postgres"
} >"$work/postgres.env"
{
  api candidate prb_app "$app_password"
  bot_check
  echo "SESSION_HMAC_KEY=$session_key"
  echo "TEST_SERVER_OTP_CODE=$OTP_CODE"
  echo "DRAFT_PDF=fallback"
  echo "REUSE_DOCUMENTS_DRIVES="
} >"$work/api-candidate.env"
{
  api admin prb_admin "$admin_password"
  echo "CONSOLE_ORIGIN=https://$CONSOLE_HOST"
  echo "STAFF_SESSION_HMAC_KEY=$staff_session_key"
  echo "STAFF_TOTP_KEY=$staff_totp_key"
  # This server has no virus scan of AWS (R1-173). Production has FILES_SCAN=required.
  echo "FILES_SCAN=off"
} >"$work/api-admin.env"
{
  common
  echo "OTP_PORT=3100"
  echo "TRUST_PROXY_HOPS=1"
  echo "REDIS_URL=redis://redis:6379"
  echo "OTP_DIRECTORY_DATABASE_URL=$(central prb_otp_dir "$otp_dir_password")"
  echo "PORTAL_ORIGIN=https://$PORTAL_HOST"
  shared_otp
  bot_check
  echo "TEST_SERVER_OTP_CODE=$OTP_CODE"
} >"$work/otp.env"
{
  common
  echo "API_GROUP=candidate"
  echo "PORT=3000"
  echo "CENTRAL_DATABASE_URL=$(central prb_app "$app_password")"
  echo "REDIS_URL=redis://redis:6379"
  shared_otp
  store
  # No real SMS and no real e-mail goes out of this server.
  echo "SMS_ADAPTER=fake"
  echo "EMAIL_ADAPTER=memory"
  echo "NOTIFY_ALLOW_FAKE_SENDERS=true"
  echo "EMAIL_FROM=no-reply@prb.example.test"
  echo "SMS_DLT_ENTITY_ID=1001000000000000001"
  echo "AUDIT_S3_BUCKET=$AUDIT_BUCKET"
  echo "AUDIT_S3_REGION=$region"
  echo "AUDIT_RETENTION_DAYS=1"
  echo "APPLICATION_PDF_CHECKSUM_KEY=$pdf_checksum_key"
} >"$work/worker.env"
{
  common
  echo "RECORDER_DATABASE_URL=$(central prb_recorder "$recorder_password")"
  echo "RECORDER_RESERVED_DRIVE_CODES=efr_rifleman_2027"
} >"$work/recorder.env"
{
  common
  echo "CANDIDATE_API_URL=http://api-candidate:3000"
  echo "GUIDES_DIR=/guides"
  echo "PORTAL_BENGALI=0"
  echo "FILES_S3_PUBLIC_ENDPOINT=https://s3.$region.amazonaws.com"
} >"$work/portal.env"
{
  common
  echo "ADMIN_API_URL=http://api-admin:3000"
  echo "TRUST_PROXY_HOPS=1"
  echo "FILES_S3_PUBLIC_ENDPOINT=https://s3.$region.amazonaws.com"
} >"$work/console.env"
{
  common
  echo "BOOTSTRAP_DATABASE_URL=postgres://prb:$postgres_password@postgres:5432/postgres"
  echo "MIGRATION_DATABASE_URL=$(central prb_migrator "$migrator_password")"
  echo "PRB_MIGRATOR_PASSWORD=$migrator_password"
  echo "PRB_APP_PASSWORD=$app_password"
  echo "PRB_ADMIN_PASSWORD=$admin_password"
  echo "PRB_OTP_DIR_PASSWORD=$otp_dir_password"
  echo "PRB_RECORDER_PASSWORD=$recorder_password"
} >"$work/tools.env"

mv "$work" "$out"
trap - EXIT
echo "make-settings: the settings are in $out"
