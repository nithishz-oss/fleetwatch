-- Allow internet connections to send an update every 5, 10, 15, 20 or 25 seconds as well.
ALTER TABLE links DROP CONSTRAINT links_expected_report_interval_sec_check;
ALTER TABLE links ADD CONSTRAINT links_expected_report_interval_sec_check
  CHECK (expected_report_interval_sec IN (5, 10, 15, 20, 25, 30, 60, 120));
