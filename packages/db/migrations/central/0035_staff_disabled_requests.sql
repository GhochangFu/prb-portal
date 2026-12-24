-- R1-115: the disable of a staff account ends the open contact change requests that this staff
-- member opened (owner answer Q14 of 2026-12-23). A trigger does it, in the transaction of the
-- disable: a rollback of the disable keeps the requests. No login gets a new right, and no row
-- changes here: a waiting request of an account that is already disabled stays (see the README).

-- The list of 0031 with 1 more reason. contact_request_end still refuses it: only the trigger
-- below gives it.
alter table contact_request drop constraint contact_request_end_reason_check;
alter table contact_request add constraint contact_request_end_reason_check
  check ((state = 'invalid') = (end_reason is not null)
    and end_reason in ('replaced', 'value_changed', 'value_taken', 'on_hold', 'linked',
      'notice_failed', 'staff_disabled'));

-- As contact_request_account_changed of 0031: a request that ended by time before the disable
-- becomes expired, with its own end time. ended_by stays null: the audit log has the super admin
-- and the reason. The lock order is the row of staff_account, then the rows of contact_request. No
-- transaction that holds a row of contact_request waits for a row of staff_account: a foreign key
-- takes only a key share lock, which a change of the status does not stop.
create function contact_request_staff_disabled() returns trigger
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
begin
  update public.contact_request r
     set state = case when new.updated_at >= r.expires_at then 'expired' else 'invalid' end,
         end_reason = case when new.updated_at >= r.expires_at then null else 'staff_disabled' end,
         ended_at = least(greatest(new.updated_at, r.requested_at), r.expires_at)
   where r.requested_by = new.id and r.state = 'waiting';
  return null;
end $$;
revoke all on function contact_request_staff_disabled() from public;
create trigger contact_request_staff_disabled after update of status on staff_account
  for each row
  when (old.status is distinct from new.status and new.status = 'disabled')
  execute function contact_request_staff_disabled();

-- The function of 0031 with 1 change: the check of the staff account locks its row (for share). An
-- open and a disable at the same time now run one after the other. The open is first: the disable
-- waits, and its trigger then sees the new request (read committed). The disable is first: the open
-- waits, and then finds no active account. The lock is the first one of the function, so an open
-- that waits holds no lock. The rights stay as 0031 set them.
create or replace function contact_request_open(p_id uuid, p_account_id uuid, p_lost text, p_new_mobile text,
    p_new_email text, p_proof_kind text, p_proof_reference text, p_reason text,
    p_requested_by uuid, p_replaces uuid, p_daily_limit integer, p_now timestamptz)
  returns void
  language plpgsql security definer set search_path = public, pg_temp set timezone = 'UTC'
as $$
declare
  v_mobile text;
  v_email text;
  v_day timestamptz;
  v_count bigint;
  v_open_id uuid;
  v_open_expires timestamptz;
begin
  if p_daily_limit is null or p_daily_limit not between 1 and 100
     or p_id is null or p_now is null or not pg_catalog.isfinite(p_now)
     or p_lost is null or p_lost not in ('mobile', 'email', 'both')
     or (p_lost in ('mobile', 'both')) <> (p_new_mobile is not null)
     or p_new_mobile !~ '^[6-9][0-9]{9}$'
     or (p_lost in ('email', 'both')) <> (p_new_email is not null)
     or pg_catalog.char_length(p_new_email) not between 3 and 254
     or p_proof_kind is null or p_proof_kind !~ '^[a-z_]{1,40}$'
     or p_proof_reference is null
     or pg_catalog.char_length(p_proof_reference) not between 1 and 100
     or p_reason is null or pg_catalog.char_length(p_reason) not between 1 and 1000 then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  perform 1 from public.staff_account s
    where s.id = p_requested_by and s.status = 'active' for share;
  if not found then
    raise exception 'contact_request_staff_not_found' using errcode = 'P0001';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(7270, pg_catalog.hashtext(p_requested_by::text));
  select a.mobile, a.email into v_mobile, v_email
    from public.candidate_account a where a.id = p_account_id for update;
  if not found then
    raise exception 'contact_request_candidate_not_found' using errcode = 'P0001';
  end if;
  v_day := pg_catalog.date_trunc('day', p_now at time zone 'Asia/Kolkata')
    at time zone 'Asia/Kolkata';
  select pg_catalog.count(*) into v_count
    from public.contact_request r
   where r.requested_by = p_requested_by
     and r.requested_at >= v_day and r.requested_at < v_day + interval '24 hours'
     and r.end_reason is distinct from 'notice_failed';
  if v_count >= p_daily_limit then
    raise exception 'contact_request_daily_limit' using errcode = 'P0001';
  end if;
  select r.id, r.expires_at into v_open_id, v_open_expires
    from public.contact_request r
   where r.account_id = p_account_id and r.state = 'waiting' for update;
  if not found then
    if p_replaces is not null then
      raise exception 'contact_request_not_open' using errcode = 'P0001';
    end if;
  elsif p_now >= v_open_expires then
    update public.contact_request set state = 'expired', ended_at = v_open_expires
     where id = v_open_id;
  elsif p_replaces = v_open_id then
    update public.contact_request
       set state = 'invalid', end_reason = 'replaced', ended_at = p_now, ended_by = p_requested_by
     where id = v_open_id;
  else
    raise exception 'contact_request_open' using errcode = 'P0001';
  end if;
  if p_lost = 'mobile' and v_email = '' then
    raise exception 'contact_request_email_required' using errcode = 'P0001';
  end if;
  if p_new_mobile = v_mobile or p_new_email = v_email then
    raise exception 'contact_request_bad_input' using errcode = 'P0001';
  end if;
  insert into public.contact_request (id, account_id, lost, old_mobile, old_email, new_mobile,
      new_email, proof_kind, proof_reference, reason, state, requested_by, requested_at, expires_at)
    values (p_id, p_account_id, p_lost, v_mobile, v_email, p_new_mobile, p_new_email, p_proof_kind,
      p_proof_reference, p_reason, 'waiting', p_requested_by, p_now, p_now + interval '72 hours');
end $$;
