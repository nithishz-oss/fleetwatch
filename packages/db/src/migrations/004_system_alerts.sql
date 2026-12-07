-- System alerts: alerts that are not about one vessel (for now, "a new quality rule was added").
-- They have no vessel, use the INFO severity, never send emails and stay open until someone dismisses them.
ALTER TABLE alerts ALTER COLUMN vessel_id DROP NOT NULL;
ALTER TABLE alerts DROP CONSTRAINT alerts_type_check;
ALTER TABLE alerts DROP CONSTRAINT alerts_severity_check;
ALTER TABLE alerts ADD CONSTRAINT alerts_type_check CHECK (type IN ('OFFLINE', 'FAILOVER', 'DEGRADED', 'QUALITY_RULE_ADDED'));
ALTER TABLE alerts ADD CONSTRAINT alerts_severity_check CHECK (severity IN ('CRITICAL', 'WARNING', 'INFO'));
-- Vessel alerts always name a vessel; system alerts never do.
ALTER TABLE alerts ADD CONSTRAINT alerts_vessel_matches_type_check
  CHECK ((type = 'QUALITY_RULE_ADDED') = (vessel_id IS NULL));
