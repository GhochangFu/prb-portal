-- Indexes for the audit log view (design 14). Item R1-28. The audit tables stay INSERT-only.
create index audit_event_recorded_at_id_idx on audit_event (recorded_at, id);
create index audit_change_recorded_at_id_idx on audit_change (recorded_at, id);
