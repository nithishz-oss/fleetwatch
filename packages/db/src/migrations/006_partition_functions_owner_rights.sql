-- The API and worker sign in as a limited database user that can read and write rows but cannot create,
-- change or drop tables. The worker still has to add and remove the daily reading partitions, so these two
-- functions run with the owner's rights (SECURITY DEFINER) instead. To keep that safe:
--   * search_path is pinned, so no other schema can swap in its own tables or functions;
--   * only the date ranges the app really uses are accepted, so the limited user can't create thousands
--     of tables or drop recent history;
--   * nobody can call them unless granted (the app user is granted EXECUTE when the migrate step sets it up).

CREATE OR REPLACE FUNCTION ensure_metrics_partitions(first_day date, last_day date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  today date := (now() AT TIME ZONE 'UTC')::date;
  day date := first_day;
  created integer := 0;
  partition_name text;
BEGIN
  IF first_day IS NULL OR last_day IS NULL OR first_day < today - 40 OR last_day > today + 7 THEN
    RAISE EXCEPTION 'ensure_metrics_partitions: % to % is outside the allowed range (40 days back to 7 days ahead)',
      first_day, last_day;
  END IF;
  WHILE day <= last_day LOOP
    partition_name := 'metrics_raw_' || to_char(day, 'YYYYMMDD');
    IF to_regclass(partition_name) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE %I PARTITION OF metrics_raw FOR VALUES FROM (%L) TO (%L)',
        partition_name, day::timestamp AT TIME ZONE 'UTC', (day + 1)::timestamp AT TIME ZONE 'UTC'
      );
      created := created + 1;
    END IF;
    day := day + 1;
  END LOOP;
  RETURN created;
END;
$$;

CREATE OR REPLACE FUNCTION drop_metrics_partitions_before(cutoff date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  partition record;
  dropped integer := 0;
BEGIN
  -- Readings are kept 30 days; never drop anything from the last 30 days.
  IF cutoff IS NULL OR cutoff > (now() AT TIME ZONE 'UTC')::date - 30 THEN
    RAISE EXCEPTION 'drop_metrics_partitions_before: % would drop readings from the last 30 days', cutoff;
  END IF;
  FOR partition IN
    SELECT c.relname FROM pg_inherits i
    JOIN pg_class c ON c.oid = i.inhrelid
    JOIN pg_class p ON p.oid = i.inhparent
    WHERE p.relname = 'metrics_raw'
      AND c.relname ~ '^metrics_raw_\d{8}$'
      AND to_date(substring(c.relname from 13), 'YYYYMMDD') < cutoff
  LOOP
    EXECUTE format('DROP TABLE %I', partition.relname);
    dropped := dropped + 1;
  END LOOP;
  RETURN dropped;
END;
$$;

REVOKE EXECUTE ON FUNCTION ensure_metrics_partitions(date, date) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION drop_metrics_partitions_before(date) FROM PUBLIC;

-- Nobody but the owner may create objects in the schema (already the default since Postgres 15).
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
