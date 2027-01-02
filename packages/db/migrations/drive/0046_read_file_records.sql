-- R1-171 (owner answer of 2027-01-02): a person with SQL access (a member of prb_read) reads which
-- documents a candidate uploaded: the slot, the state, the type, the size and the times. prb_read
-- gets no right on the paths in the file store (object_key, print_key), the check numbers
-- (sha256, print_sha256), the upload ID and the print columns. So a reader cannot reach a file.
grant select (id, candidate_id, slot, content_type, size_bytes, state, refusal_code, issued_at,
  checked_at) on application_file to prb_read;
