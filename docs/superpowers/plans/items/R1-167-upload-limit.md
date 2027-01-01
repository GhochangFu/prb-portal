# R1-167: more uploads in 1 hour

This file is written in ASD-STE100 Simplified Technical English.

**Problem (2027-01-01).** A candidate could ask for 20 upload links in 1 hour for each drive. The
largest application of the constable drives of 2026 needs 15 files (13 documents, the photograph and
the signature). So only 5 uploads stayed for corrections. The message said "Wait a minute", but the
wait can be up to 1 hour.

**Owner decision (2027-01-01).** 60 files in 1 hour, and a correct message.

**Change.**

- The default of `UPLOAD_LINKS_PER_HOUR` is 60. The range (1 to 1000) does not change. The same
  setting limits the official PDF uploads of a staff member.
- `upload.error.too_many_uploads` gives the longest wait and says that the uploaded files are saved.
- The first step of the guide "How to apply" says: do not sign up again if you have an account.

**Test cases.** TC-R1-15-43 (the default), TC-R1-15-15, TC-R1-85-12 and TC-R1-131-09 (the limit; these
tests set 20 links), and the upload step tests of the portal (the message).
