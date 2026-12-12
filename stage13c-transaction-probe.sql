BEGIN;
CREATE TEMP TABLE stage13c_rollback_probe (id integer);
INSERT INTO stage13c_rollback_probe VALUES (1);
ROLLBACK;
SELECT to_regclass('pg_temp.stage13c_rollback_probe') AS probe_after_rollback;
