-- R1-116: the staff lock of a candidate account (design §7, §10, §16). A super admin locks an account
-- that another person took over, with a reason, and unlocks it later. This lock is not the login delay
-- of R1-46, which is only in Redis and ends by itself.
-- The lock is in the row of the account and not in its own table: the lock of that row then makes a
-- lock serial with a password reset, a change of the contact values and the completion of a contact
-- change request (0031 locks the same row first).
-- staff_locked_at, staff_locked_by, staff_lock_reason: the lock of now, or 3 nulls.
-- staff_access_ended_at: the time of the last lock or unlock. A session that started at or before it
-- does not work, and a password that was set at or before it does not work, also after the unlock. It
-- never goes back.
alter table candidate_account
  add column staff_locked_at timestamptz,
  add column staff_locked_by uuid,
  add column staff_lock_reason text,
  add column staff_access_ended_at timestamptz,
  add constraint candidate_account_staff_locked_by_fkey foreign key (staff_locked_by)
    references staff_account (id),
  add constraint candidate_account_staff_lock_check
    check ((staff_locked_at is null) = (staff_locked_by is null)
      and (staff_locked_at is null) = (staff_lock_reason is null)
      and char_length(staff_lock_reason) between 1 and 1000
      and (staff_locked_at is null or staff_access_ended_at is not null));

-- The guard of the state. The detail of a failed table check has the full row (the reason and the
-- contact values), so this trigger checks first and gives a fixed error with no value. A write of the
-- 4 columns is exactly 1 lock or 1 unlock: a second lock and a change of a part are refused.
create function candidate_staff_lock_guard() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if (new.staff_locked_at, new.staff_locked_by, new.staff_lock_reason, new.staff_access_ended_at)
     is not distinct from
     (old.staff_locked_at, old.staff_locked_by, old.staff_lock_reason, old.staff_access_ended_at)
  then
    return new;
  end if;
  if new.staff_access_ended_at is null
     or not pg_catalog.isfinite(new.staff_access_ended_at)
     or new.staff_access_ended_at < old.staff_access_ended_at then
    raise exception 'candidate_staff_lock_refused' using errcode = 'P0001';
  end if;
  if old.staff_locked_at is null then
    -- The lock.
    if new.staff_locked_at is null or new.staff_locked_by is null
       or new.staff_lock_reason is null
       or pg_catalog.char_length(new.staff_lock_reason) not between 1 and 1000
       or new.staff_access_ended_at < new.staff_locked_at then
      raise exception 'candidate_staff_lock_refused' using errcode = 'P0001';
    end if;
  elsif new.staff_locked_at is not null or new.staff_locked_by is not null
     or new.staff_lock_reason is not null then
    -- Not the unlock.
    raise exception 'candidate_staff_lock_refused' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function candidate_staff_lock_guard() from public;
create trigger candidate_staff_lock_guard before update
  of staff_locked_at, staff_locked_by, staff_lock_reason, staff_access_ended_at
  on candidate_account for each row execute function candidate_staff_lock_guard();

-- Only prb_admin (the login of the admin group) writes the lock. prb_app reads it (the select on the
-- table of 0007). The insert on the table of 0007 would let prb_app add a locked account, so prb_app
-- now has the insert on the 10 columns of the registration only. prb_read gets no right here.
revoke insert on candidate_account from prb_app;
grant insert (id, registration_no, name, date_of_birth, mobile, email, password_hash,
  password_changed_at, created_at, updated_at) on candidate_account to prb_app;
grant update (staff_locked_at, staff_locked_by, staff_lock_reason, staff_access_ended_at)
  on candidate_account to prb_admin;
