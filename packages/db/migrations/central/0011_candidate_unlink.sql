-- R1-50: the unlink of a wrong link (R1-08 owner answer Q7; design §7, §14, §16). A link row is
-- kept for the history. The 4 columns are null while the link is active. An unlink sets all 4
-- columns in 1 statement: the time, the staff member, the reason code and the reason text. After
-- its insert, a link row gets only these 4 columns. No column holds a secret: the redaction list
-- does not change. The audit triggers of 0010 stay on the table and also record an unlink.
alter table candidate_link
  add column unlinked_at        timestamptz,
  add column unlinked_by        uuid,
  add column unlink_reason_code text,
  add column unlink_reason      text,
  add constraint candidate_link_unlinked_by_fkey foreign key (unlinked_by)
    references staff_account (id),
  add constraint candidate_link_unlink_check check (
    num_nonnulls(unlinked_at, unlinked_by, unlink_reason_code, unlink_reason) in (0, 4)),
  add constraint candidate_link_unlink_code_check check (
    unlink_reason_code is null or unlink_reason_code in
      ('different_person', 'wrong_decision', 'data_entry_error', 'other')),
  add constraint candidate_link_unlink_reason_check check (
    unlink_reason is null or char_length(unlink_reason) between 1 and 1000);

-- prb_app can set only the 4 unlink columns. Still no DELETE, and no change of the pair, the
-- entry, linked_at or linked_by.
grant update (unlinked_at, unlinked_by, unlink_reason_code, unlink_reason)
  on candidate_link to prb_app;

-- An unlink is set 1 time (item gate of R1-50): after the 4 unlink columns are set, no login
-- (also not the owner) can clear or change them, so an unlink cannot be undone and its reason
-- cannot change. The function runs with the rights of the caller.
create function candidate_link_unlink_once() returns trigger
  language plpgsql set search_path = pg_catalog, pg_temp
as $$
begin
  if old.unlinked_at is not null
     and (new.unlinked_at is distinct from old.unlinked_at
       or new.unlinked_by is distinct from old.unlinked_by
       or new.unlink_reason_code is distinct from old.unlink_reason_code
       or new.unlink_reason is distinct from old.unlink_reason) then
    raise exception using errcode = 'check_violation', message = 'candidate_link_unlink_once';
  end if;
  return new;
end $$;
revoke all on function candidate_link_unlink_once() from public;
create trigger candidate_link_unlink_once before update of unlinked_at, unlinked_by,
  unlink_reason_code, unlink_reason on candidate_link
  for each row execute function candidate_link_unlink_once();
