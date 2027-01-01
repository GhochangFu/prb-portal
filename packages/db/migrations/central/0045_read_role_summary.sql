-- R1-170 (owner answer of 2027-01-02): a person with SQL access (a member of prb_read) reads the
-- candidate summary: the applications of all drives in 1 query. Before this file only the
-- administrator login could do it. The table holds no secret and no value that prb_read cannot
-- already read in a drive (v_application). Select only. drive_statistic and drive_statistic_run
-- do not change: prb_read has no right on them. No decision reads the summary (R1-04).
grant select on candidate_summary to prb_read;
