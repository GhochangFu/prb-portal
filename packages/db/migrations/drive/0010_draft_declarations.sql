-- R1-60 (lead decision L1): the upload declarations of a draft, a JSON object
-- { photo?: { textKey, textVersion, lang, tickedAt }, signature?: { ... } }. The default {} lets the
-- R1-14 code of main run on the migrated table. The runner keeps the audit triggers of the table.
alter table application_draft
  add column declarations jsonb not null default '{}'::jsonb,
  add constraint application_draft_declarations_check check (jsonb_typeof(declarations) = 'object'),
  -- A size limit: 2 KiB of JSON text. 2 entries of 4 short values each.
  add constraint application_draft_declarations_size check (octet_length(declarations::text) <= 2048);
