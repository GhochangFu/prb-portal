-- R1-26 (lead decision Q6 (b); design §7, §14): the reason of the confirm that made the link. The
-- unlink of R1-50 writes its own values into the decision columns of the entry, so after an unlink
-- the reason of the confirm is only here. Null: a link made before this file. The value is set
-- only at the insert: prb_app gets no UPDATE right on the column. No column holds a secret: the
-- redaction list does not change. The audit triggers of 0010 stay on the table.
alter table candidate_link
  add column link_reason text,
  add constraint candidate_link_link_reason_check check (
    link_reason is null or char_length(link_reason) between 1 and 1000);
