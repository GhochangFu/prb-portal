// R1-35: the rights in the database, read from the catalogue (design §16). PUBLIC has no right, and
// each right to change something is in a fixed list.
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { driveDb, withAdmin } from './support/clients.js';
import { startWorld, type World } from './support/world.js';

const CENTRAL = 'prb_central';
const DRIVE = driveDb('drive_a');
const DATABASES = [CENTRAL, DRIVE];
const LOGINS = ['prb_admin', 'prb_app', 'prb_otp_dir', 'prb_read', 'prb_recorder'];
const DECIDE =
  'The rights in the database differ from the list of this test. A new right needs a decision, add it here.';

const insert = (...tables: string[]): string[] => tables.map((t) => `INSERT ${t}`);
const update = (table: string, ...columns: string[]): string[] =>
  columns.map((c) => `UPDATE ${table}.${c}`);
const updateAll = (...tables: string[]): string[] => tables.map((t) => `UPDATE ${t}`);
const execute = (...functions: string[]): string[] => functions.map((f) => `EXECUTE ${f}`);

const insertColumns = (table: string, ...columns: string[]): string[] =>
  columns.map((c) => `INSERT ${table}.${c}`);

// ---- The gap of R1-118: rights of prb_app that only functions of the admin group use today. ----
// R1-118 moves them to prb_admin: then move the lines to the list ADMIN_ONLY too.
const R1_118_CENTRAL = [
  // The staff accounts. The candidate group and the worker have no code for them.
  ...insert('staff_account', 'staff_permission_grant', 'staff_recovery_code'),
  ...update('staff_account', 'role', 'status', 'password_hash', 'password_must_change'),
  ...update('staff_account', 'first_password_expires_at', 'totp_secret_enc', 'totp_enabled_at'),
  ...update('staff_account', 'updated_at'),
  ...update('staff_permission_grant', 'revoked_at'),
  ...update('staff_recovery_code', 'used_at'),
  // The publish steps of a drive version. The candidate group only reads the live version.
  ...insert('drive_config_publish', 'drive_config_recheck', 'drive_config_recheck_item'),
  ...update('drive_config_publish', 'state', 'content_hash', 'prepared_by', 'prepared_at'),
  ...update('drive_config_publish', 'decided_by', 'decided_at', 'refusal_reason', 'published_by'),
  ...update('drive_config_publish', 'published_at', 'live_at', 'superseded_at', 'withdrawn_by'),
  ...update('drive_config_publish', 'withdrawn_at', 'withdrawal_reason'),
  ...update('drive_config_recheck', 'state', 'decided_by', 'decided_at', 'reason'),
  // The decision about a possible duplicate, the link and the unlink. (The worker inserts the entry.)
  ...update('duplicate_entry', 'status', 'decided_at', 'decided_by', 'decision_reason'),
  ...insert('candidate_link'),
  ...update('candidate_link', 'unlinked_at', 'unlinked_by', 'unlink_reason_code', 'unlink_reason'),
  // Only the trigger hold_check_enqueue of candidate_link writes this row, with the rights of the
  // caller: this right must move together with the rights on candidate_link.
  ...insert('hold_check_work'),
  // The start of a contact request by the helpdesk. (The candidate completes or refuses it.)
  ...execute(
    'contact_request_open(uuid,uuid,text,text,text,text,text,text,uuid,uuid,integer,timestamp with time zone)',
    'contact_request_warned(uuid,timestamp with time zone)',
  ),
];
const R1_118_DRIVE = [
  // The decision of a PRB admin. (The submit and the worker set the other 3 columns too.)
  ...update('application_hold', 'decided_by', 'decision_reason'),
];

// ---- The rights of prb_app that the candidate group or the worker needs. ----
const AUDIT = [
  ...insert('audit_event', 'audit_change', 'audit_copy'),
  ...execute('audit_link(text)', 'audit_trigger_problems()'),
];
const APP_CENTRAL = [
  'CONNECT database prb_central',
  ...AUDIT,
  ...insert('audit_chain_check', 'audit_anchor_run'),
  // The account and the profile of the candidate.
  'USAGE candidate_registration_no_seq',
  // Not the 4 columns of the staff lock (R1-116): prb_app cannot add a locked account.
  ...insertColumns('candidate_account', 'id', 'registration_no', 'name', 'date_of_birth'),
  ...insertColumns('candidate_account', 'mobile', 'email', 'password_hash', 'password_changed_at'),
  ...insertColumns('candidate_account', 'created_at', 'updated_at'),
  ...insert('candidate_profile'),
  ...update('candidate_account', 'password_hash', 'password_changed_at', 'mobile', 'email'),
  // R1-152: the name and the date of birth change until the first submitted application.
  ...update('candidate_account', 'updated_at', 'name', 'date_of_birth'),
  ...update('candidate_profile', 'version', 'updated_at', 'father_name', 'mother_name', 'gender'),
  ...update('candidate_profile', 'category', 'marital_status', 'husband_name', 'community'),
  ...update('candidate_profile', 'religion', 'religion_other', 'residence_state_code'),
  ...update('candidate_profile', 'obc_community'),
  ...update('candidate_profile', 'aadhaar_ciphertext', 'aadhaar_key_id', 'education', 'languages'),
  ...update('candidate_profile', 'perm_line', 'perm_state_code', 'perm_district_code'),
  ...update('candidate_profile', 'perm_district_name', 'perm_subdivision_code'),
  ...update('candidate_profile', 'perm_police_station_code', 'perm_police_station_name'),
  ...update('candidate_profile', 'perm_post_office', 'perm_railway_station', 'perm_pin_code'),
  ...update('candidate_profile', 'comm_same_as_perm', 'comm_line', 'comm_state_code'),
  ...update('candidate_profile', 'comm_district_code', 'comm_district_name'),
  ...update('candidate_profile', 'comm_subdivision_code', 'comm_police_station_code'),
  ...update('candidate_profile', 'comm_police_station_name', 'comm_post_office'),
  ...update('candidate_profile', 'comm_railway_station', 'comm_pin_code'),
  ...execute(
    'contact_request_complete(uuid,timestamp with time zone)',
    'contact_request_end(uuid,text,text,uuid,text,timestamp with time zone)',
  ),
  // The jobs of the worker.
  ...insert('notification_log', 'duplicate_check_work', 'duplicate_entry'),
  // R1-152: the check opens a decided pair again.
  ...update('duplicate_entry', 'score', 'match_fields', 'detected_at', 'reopened'),
  ...update('duplicate_check_work', 'processed_at'),
  ...update('hold_check_work', 'processed_at', 'attempts', 'next_attempt_at', 'failed_at'),
  ...insert('candidate_summary', 'drive_statistic', 'drive_statistic_run'),
  ...updateAll('candidate_summary', 'drive_statistic', 'drive_statistic_run'),
  'DELETE drive_statistic',
  // The worker marks a sent alert (R1-108). No right to add an alert: a trigger does it.
  ...update('drive_config_alert', 'processed_at'),
];
const APP_DRIVE = [
  `CONNECT database ${DRIVE}`,
  ...AUDIT,
  'USAGE application_id_seq',
  'USAGE application_no_seq',
  ...insert('application', 'application_draft', 'application_edit', 'application_file'),
  ...insert('application_document', 'application_message', 'application_hold'),
  ...updateAll('application', 'application_draft', 'application_file'),
  ...insert('application_draft_pdf'),
  ...update(
    'application_draft_pdf',
    'state',
    'error_code',
    'made_at',
    'opened_at',
    'confirmed_at',
    'confirmed_kind',
    'removed_at',
  ),
  ...update('application_hold', 'valid_application_id', 'status', 'decided_at'),
  ...update('summary_outbox', 'processed_at'),
];

// ---- The rights that only prb_admin has. It also has each right of prb_app (R1-117). ----
const AREAS = ['state', 'commissionerate', 'district', 'subdivision', 'police_station'];
const ADMIN_ONLY = [
  // The master data (R1-107).
  ...AREAS.flatMap((t) => insertColumns(t, 'code', 'name_en', 'name_bn', 'active')),
  ...AREAS.flatMap((t) => update(t, 'name_en', 'name_bn', 'active', 'updated_at')),
  ...insertColumns('subdivision', 'district_code'),
  ...insertColumns('police_station', 'subdivision_code', 'commissionerate_code'),
  ...update('police_station', 'commissionerate_code'),
  // The staff lock of a candidate account (R1-116): prb_app only reads it.
  ...update('candidate_account', 'staff_locked_at', 'staff_locked_by', 'staff_lock_reason'),
  ...update('candidate_account', 'staff_access_ended_at'),
  // The drafts of a drive configuration (R1-108). No right to write a writer row: a trigger does it.
  ...insertColumns('drive_config_draft', 'drive_code', 'version', 'config', 'source_drive_code'),
  ...insertColumns('drive_config_draft', 'source_version', 'source_content_hash'),
  ...insertColumns('drive_config_draft', 'created_by', 'updated_by'),
  ...update('drive_config_draft', 'config', 'revision', 'state', 'updated_by', 'updated_at'),
  ...insertColumns('drive_config_draft_test_set', 'draft_id', 'candidates', 'open_points'),
  // The accept of a test result, the move to a later version, the send and its cancel (R1-108).
  ...update('drive_config_draft', 'version'),
  ...update('drive_config_draft_test_set', 'candidates'),
  ...insertColumns('drive_config_record_request', 'draft_id', 'drive_code', 'version'),
  ...insertColumns('drive_config_record_request', 'draft_revision', 'content_hash'),
  ...insertColumns('drive_config_record_request', 'candidates_hash', 'open_points_hash'),
  ...insertColumns('drive_config_record_request', 'requested_by', 'reason'),
  ...update('drive_config_record_request', 'state'),
  // The official PDF of an advertisement (R1-131): not the file, the checksum or the uploader.
  ...insertColumns('drive_official_pdf', 'drive_code', 'upload_id', 'object_key', 'size_bytes'),
  ...insertColumns('drive_official_pdf', 'sha256', 'uploaded_by', 'issued_at'),
  ...update('drive_official_pdf', 'state', 'refusal_code', 'checked_at', 'approved_by'),
  ...update('drive_official_pdf', 'approved_at', 'ended_by', 'ended_at', 'end_reason'),
  // The background run of a re-check and the check of the late applications (R1-92).
  ...insert('drive_config_recheck_mark'),
  ...update('drive_config_recheck_mark', 'marks'),
  ...update('drive_config_recheck', 'total', 'checked', 'not_eligible', 'fee_changed', 'cancelled'),
  ...update('drive_config_recheck', 'undecided', 'late', 'marker_count', 'marker_last_id'),
  ...update('drive_config_recheck', 'marker_sum', 'heartbeat_at', 'failure'),
  ...update('drive_config_recheck_item', 'status', 'channel', 'age_result', 'failed_rules'),
  ...update('drive_config_recheck_item', 'old_fee_paise', 'old_fee_code', 'new_fee_paise'),
  ...update('drive_config_recheck_item', 'new_fee_code', 'difference_paise', 'dropped'),
];

// ---- The rights of the process that records a sent draft (R1-108, migration 0038). ----
const RECORDER = [
  'CONNECT database prb_central',
  ...insertColumns('drive_config_version', 'drive_code', 'version', 'content_hash', 'content'),
  ...insertColumns('drive_config_version', 'rules_version'),
  ...insertColumns('drive_config_test_set', 'drive_code', 'version', 'candidates', 'open_points'),
  // Its own audit event. The audit triggers write the change rows with the rights of the owner.
  ...insert('audit_event'),
  ...update('drive_config_record_request', 'state', 'attempts', 'next_attempt_at', 'claimed_at'),
  ...update('drive_config_record_request', 'finished_at', 'result_code', 'expected_version'),
  ...update('drive_config_draft', 'state'),
];

const EXPECTED: Record<string, Record<string, string[]>> = {
  [CENTRAL]: {
    prb_app: [...APP_CENTRAL, ...R1_118_CENTRAL],
    prb_admin: ADMIN_ONLY,
    prb_otp_dir: ['CONNECT database prb_central', ...execute('candidate_has_mobile(text)')],
    prb_read: [],
    prb_recorder: RECORDER,
  },
  [DRIVE]: {
    prb_app: [...APP_DRIVE, ...R1_118_DRIVE],
    prb_admin: [],
    prb_otp_dir: [],
    prb_read: [],
    prb_recorder: [],
  },
};

interface Grant {
  grantee: string; // 'public' for PUBLIC
  kind: 'relation' | 'column' | 'function' | 'database' | 'schema';
  name: string; // without the schema when it is public
  right: string;
  grantable: boolean;
}

// Each right of a role that is not the owner, on each object outside the system schemas. An object
// with no access list has the default of PostgreSQL (acldefault), which can give rights to PUBLIC.
async function grantsOf(client: pg.Client): Promise<Grant[]> {
  const result = await client.query<Grant>(
    // "space" is each schema of the product, "item" each object with its owner and its access list.
    "with space as (select oid, nspname, nspowner, nspacl from pg_namespace where nspname <> 'information_schema' and nspname not like 'pg\\_%' ), item(kind, name, owner, acl) as (select 'relation', c.oid::regclass::text, c.relowner, coalesce(c.relacl, acldefault(case c.relkind when 'S' then 's' else 'r' end::\"char\", c.relowner)) from pg_class c join space s on s.oid = c.relnamespace where c.relkind in ('r', 'v', 'm', 'p', 'f', 'S') union all select 'column', c.oid::regclass::text || '.' || a.attname, c.relowner, a.attacl from pg_class c join space s on s.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid and not a.attisdropped union all select 'function', p.oid::regprocedure::text, p.proowner, coalesce(p.proacl, acldefault('f', p.proowner)) from pg_proc p join space s on s.oid = p.pronamespace union all select 'schema', nspname, nspowner, coalesce(nspacl, acldefault('n', nspowner)) from space union all select 'database', datname, datdba, coalesce(datacl, acldefault('d', datdba)) from pg_database where datname = current_database() ) select case x.grantee when 0 then 'public' else pg_get_userbyid(x.grantee)::text end as grantee, i.kind, i.name, x.privilege_type as right, x.is_grantable as grantable from item i cross join lateral aclexplode(i.acl) x where x.grantee <> i.owner",
  );
  return result.rows;
}

const textOf = (g: Grant): string =>
  g.kind === 'database' || g.kind === 'schema'
    ? `${g.right} ${g.kind} ${g.name}`
    : `${g.right} ${g.name}`;

// The rights of 1 role as the texts of the lists above. SELECT changes nothing.
const changesOf = (grants: Grant[], role: string): string[] =>
  grants
    .filter((g) => g.grantee === role && g.right !== 'SELECT')
    .map(textOf)
    .sort();
const publicRights = (grants: Grant[]): string[] =>
  grants
    .filter((g) => g.grantee === 'public')
    .map(textOf)
    .sort();

let world: World;

beforeAll(async () => {
  world = await startWorld();
  await world.drives('drive_a');
});

afterAll(async () => {
  await world.stop();
});

describe('rights in the database (R1-35)', () => {
  it('TC-R1-35-30 PUBLIC has no right on a table, column, sequence, function or database, and no CREATE', async () => {
    for (const database of DATABASES) {
      await withAdmin(world, database, async (admin) => {
        const grants = await grantsOf(admin);
        // The walk finds each kind of object, so an empty list for PUBLIC says something.
        expect([...new Set(grants.map((g) => g.kind))].sort(), database).toEqual([
          'column',
          'database',
          'function',
          'relation',
          'schema',
        ]);
        // USAGE on the schema only lets a login look up a name.
        expect(publicRights(grants), `${database}: ${DECIDE}`).toEqual(['USAGE schema public']);

        // A default right would give PUBLIC a right on each later object.
        const defaults = await admin.query(
          'select d.defaclobjtype, x.privilege_type from pg_default_acl d cross join lateral aclexplode(d.defaclacl) x where x.grantee = 0',
        );
        expect(defaults.rows, database).toEqual([]);

        // Control: the walk sees a right of PUBLIC of each kind.
        await admin.query('begin');
        try {
          await admin.query('grant select on audit_event to public');
          await admin.query('grant update (actor_id) on audit_event to public');
          await admin.query('grant usage on sequence audit_event_id_seq to public');
          await admin.query('grant execute on function audit_link(text) to public');
          await admin.query('grant create on schema public to public');
          expect(publicRights(await grantsOf(admin)), database).toEqual([
            'CREATE schema public',
            'EXECUTE audit_link(text)',
            'SELECT audit_event',
            'UPDATE audit_event.actor_id',
            'USAGE audit_event_id_seq',
            'USAGE schema public',
          ]);
        } finally {
          await admin.query('rollback');
        }
      });
    }
  });

  it('TC-R1-35-31 each right of the 5 roles to change something is in the fixed list', async () => {
    for (const database of DATABASES) {
      await withAdmin(world, database, async (admin) => {
        const grants = await grantsOf(admin);
        for (const role of LOGINS) {
          expect(changesOf(grants, role), `${database}, ${role}: ${DECIDE}`).toEqual(
            [...(EXPECTED[database]?.[role] ?? [])].sort(),
          );
        }
        // No other role has a grant, and no role can give its right to another role.
        const others = grants.filter(
          (g) => !['public', 'pg_database_owner', ...LOGINS].includes(g.grantee),
        );
        expect(others, `${database}: ${DECIDE}`).toEqual([]);
        expect(
          grants.filter((g) => g.grantable),
          database,
        ).toEqual([]);

        // The effective rights too (a membership or PUBLIC can give a right with no own grant):
        // prb_read and prb_otp_dir write nothing, and prb_recorder writes only in the central database.
        // Control: prb_app and prb_admin do.
        const writers = await admin.query<{ role: string }>(
          "select distinct r.role from unnest($1::text[]) r(role) cross join pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') and (has_any_column_privilege(r.role, c.oid, 'INSERT, UPDATE') or has_table_privilege(r.role, c.oid, 'DELETE, TRUNCATE, TRIGGER')) order by 1",
          [LOGINS],
        );
        expect(
          writers.rows.map((r) => r.role),
          database,
        ).toEqual(['prb_admin', 'prb_app', ...(database === CENTRAL ? ['prb_recorder'] : [])]);

        // Control: a new right makes a difference.
        await admin.query('begin');
        try {
          await admin.query('grant truncate on audit_event to prb_app');
          const more = changesOf(await grantsOf(admin), 'prb_app');
          expect(more, database).toContain('TRUNCATE audit_event');
          expect(more, database).toHaveLength((EXPECTED[database]?.prb_app?.length ?? 0) + 1);
        } finally {
          await admin.query('rollback');
        }
      });
    }
  });

  it('TC-R1-35-31 (2) none of the 5 roles owns an object, is a superuser or is a member of prb_owner', async () => {
    await withAdmin(world, CENTRAL, async (admin) => {
      // pg_shdepend has the owners of each database of the server.
      const owners = await admin.query<{ owner: string }>(
        "select distinct pg_get_userbyid(refobjid)::text as owner from pg_shdepend where refclassid = 'pg_authid'::regclass and deptype = 'o'",
      );
      const names = owners.rows.map((r) => r.owner);
      expect(names).toContain('prb_owner');
      expect(names.filter((name) => LOGINS.includes(name))).toEqual([]);

      const roles = await admin.query(
        "select rolname::text as role, rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls as strong, pg_has_role(rolname, 'prb_owner', 'MEMBER') as owner from pg_roles where rolname = any($1) order by 1",
        [LOGINS],
      );
      expect(roles.rows).toEqual(LOGINS.map((role) => ({ role, strong: false, owner: false })));

      // The only membership is prb_admin in prb_app (R1-117). Control: prb_migrator is a member of prb_owner.
      const members = await admin.query(
        'select member::regrole::text as member, roleid::regrole::text as role from pg_auth_members where member::regrole::text = any($1) order by 1, 2',
        [[...LOGINS, 'prb_migrator']],
      );
      expect(members.rows).toEqual([
        { member: 'prb_admin', role: 'prb_app' },
        { member: 'prb_migrator', role: 'prb_owner' },
      ]);
    });
  });
});
