import type { DashboardSummary } from '@fleet/contracts';
import type { Db } from '@fleet/db';
import type { AlertsService } from '../alerts/alerts.service';

export function createDashboardService(deps: { db: Db; alerts: AlertsService }) {
  return {
    async getSummary(): Promise<DashboardSummary> {
      const [{ rows }, activeAlerts] = await Promise.all([
        deps.db.query(`
          SELECT count(*) FILTER (WHERE v.decommissioned_at IS NULL) AS total,
                 count(*) FILTER (WHERE v.decommissioned_at IS NULL AND vs.status = 'ONLINE') AS online,
                 count(*) FILTER (WHERE v.decommissioned_at IS NULL AND vs.status = 'DEGRADED') AS degraded,
                 count(*) FILTER (WHERE v.decommissioned_at IS NULL AND vs.status = 'OFFLINE') AS offline,
                 count(*) FILTER (WHERE v.decommissioned_at IS NULL AND coalesce(vs.status, 'UNKNOWN') = 'UNKNOWN') AS unknown,
                 count(*) FILTER (WHERE v.decommissioned_at IS NULL AND vs.on_backup) AS on_backup,
                 count(*) FILTER (WHERE v.decommissioned_at IS NOT NULL) AS retired,
                 extract(epoch FROM now() - min(vs.since) FILTER (WHERE v.decommissioned_at IS NULL AND vs.status = 'OFFLINE')) AS longest_offline,
                 avg(vs.uptime_24h) FILTER (WHERE v.decommissioned_at IS NULL) AS fleet_uptime,
                 (SELECT count(*) FROM links l JOIN vessels lv ON lv.id = l.vessel_id AND lv.decommissioned_at IS NULL WHERE l.is_active) AS links_watched
          FROM vessels v LEFT JOIN vessel_status vs ON vs.vessel_id = v.id`),
        deps.alerts.countActiveBySeverity(),
      ]);
      const row = rows[0];
      return {
        total: row.total,
        online: row.online,
        degraded: row.degraded,
        offline: row.offline,
        unknown: row.unknown,
        onBackup: row.on_backup,
        retired: row.retired,
        linksWatched: row.links_watched,
        longestOfflineSeconds: row.longest_offline == null ? null : Math.round(Number(row.longest_offline)),
        activeAlerts: activeAlerts,
        fleetUptime24h: row.fleet_uptime == null ? null : Math.round(Number(row.fleet_uptime) * 10) / 10,
      };
    },
  };
}
