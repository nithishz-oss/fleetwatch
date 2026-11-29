import {
  LIMITS,
  type CreateVesselInput,
  type LinkDetail,
  type LinkInput,
  type Paged,
  type QualityRuleSummary,
  type UpdateVesselInput,
  type VesselDetail,
  type VesselListItem,
  type VesselSuggestion,
  type VesselsQuery,
} from '@fleet/contracts';
import { offlineAfterSeconds, resolveMissedUpdates, resolveQualityRule } from '@fleet/core';
import { type Db, type DbClient, loadSettings, withTransaction } from '@fleet/db';
import { ConflictError, LimitReachedError, NotFoundError, ValidationError } from '../../shared/errors';
import type { Actor } from '../../shared/http';
import { publishChange } from '../../shared/notify';
import { toPaged, totalFor } from '../../shared/pagination';
import { assertCan } from '../../shared/rbac';
import { iso } from '../../shared/time';
import type { AlertsReader } from '../alerts/alerts.service';
import { createQualityRulesRepo, type QualityRuleRow } from '../quality-rules/quality-rules.repo';
import { createVesselsRepo, type LinkRow, type VesselListRow, type VesselRow } from './vessels.repo';

function toListItem(row: VesselListRow): VesselListItem {
  return {
    id: row.id,
    name: row.name,
    imo: row.imo,
    vesselType: row.vessel_type as VesselListItem['vesselType'],
    status: row.status,
    cause: row.cause as VesselListItem['cause'],
    onBackup: row.on_backup,
    statusSince: iso(row.status_since),
    activeLink:
      row.active_link_id && row.active_provider && row.active_technology && row.active_role
        ? { id: row.active_link_id, provider: row.active_provider, technology: row.active_technology, role: row.active_role }
        : null,
    latest: {
      latencyMs: row.active_link_id ? row.latest_latency_ms : null,
      downloadMbps: row.active_link_id ? row.latest_download_mbps : null,
      uploadMbps: row.active_link_id ? row.latest_upload_mbps : null,
      packetLossPct: row.active_link_id ? row.latest_packet_loss_pct : null,
    },
    breaches: row.active_link_id ? (row.breaches ?? []) : [],
    lastSeenAt: iso(row.last_seen_at),
    isOverdue: row.status === 'OFFLINE',
    uptime24h: row.uptime_24h,
    decommissionedAt: iso(row.decommissioned_at),
  };
}

function toRuleSummary(rule: QualityRuleRow): QualityRuleSummary {
  return {
    id: rule.id,
    name: rule.name,
    latencyMaxMs: rule.latency_max_ms,
    packetLossMaxPct: rule.packet_loss_max_pct,
    downloadMinMbps: rule.download_min_mbps,
    uploadMinMbps: rule.upload_min_mbps,
    matchMode: rule.match_mode,
    sustainSeconds: rule.sustain_seconds,
    recoverySeconds: rule.recovery_seconds,
  };
}

function toLinkDetail(link: LinkRow, vessel: VesselRow, rules: QualityRuleRow[], missedUpdates: number): LinkDetail {
  const resolved = resolveQualityRule(
    { healthProfileId: link.health_profile_id, technology: link.technology },
    rules.map((rule) => ({ ...rule, defaultForTechnology: rule.default_for_technology })),
  );
  return {
    id: link.id,
    provider: link.provider,
    technology: link.technology,
    role: link.role,
    expectedReportIntervalSec: link.expected_report_interval_sec,
    healthProfileId: link.health_profile_id,
    status: link.status ?? 'UNKNOWN',
    statusSince: iso(link.since),
    lastSeenAt: iso(link.last_seen_at),
    latest: {
      latencyMs: link.latest_latency_ms,
      downloadMbps: link.latest_download_mbps,
      uploadMbps: link.latest_upload_mbps,
      packetLossPct: link.latest_packet_loss_pct,
    },
    breaches: link.breaches ?? [],
    isActiveLink: vessel.active_link_id === link.id,
    effectiveQualityRule: { rule: resolved.value ? toRuleSummary(resolved.value) : null, source: resolved.source },
    offlineAfterSeconds: offlineAfterSeconds(link.expected_report_interval_sec, missedUpdates),
  };
}

export function createVesselsService(deps: { db: Db; alerts: AlertsReader }) {
  const repo = createVesselsRepo(deps.db);
  const qualityRules = createQualityRulesRepo(deps.db);

  async function assertImoIsFree(imo: string, exceptId: string | null, client: DbClient) {
    const existing = await repo.findByImo(imo, client);
    if (existing && existing.id !== exceptId) {
      throw new ConflictError(
        `This IMO number is already used by ${existing.name}. Check the number, or edit that vessel instead.`,
        'imo',
      );
    }
  }

  async function assertQualityRulesExist(links: LinkInput[], client: DbClient) {
    for (const [index, link] of links.entries()) {
      if (link.healthProfileId && !(await repo.qualityRuleExists(link.healthProfileId, client))) {
        throw new ValidationError('This quality rule no longer exists. Pick another one.', [
          { field: `links.${index}.healthProfileId`, message: 'This quality rule no longer exists. Pick another one.' },
        ]);
      }
    }
  }

  /** Links with an id are updated, new ones inserted, missing ones switched off (history is kept). */
  async function replaceLinks(vesselId: string, links: LinkInput[], client: DbClient) {
    const existing = await repo.findActiveLinks(vesselId, client);
    const sentIds = links.map((link) => link.id).filter(Boolean);
    const keptIds = new Set(sentIds);
    if (keptIds.size < sentIds.length) throw new ValidationError('Each internet connection can only be listed once.');
    const unknown = links.find((link) => link.id && !existing.some((row) => row.id === link.id));
    if (unknown) throw new ValidationError('One of the internet connections no longer exists. Reload the page and try again.');
    await repo.deactivateLinks(existing.filter((row) => !keptIds.has(row.id)).map((row) => row.id), client);
    await repo.demotePrimaries(vesselId, client);
    for (const link of links) {
      if (link.id) await repo.updateLink(link.id, link, client);
      else await repo.insertLink(vesselId, link, client);
    }
  }

  return {
    async listVessels(query: VesselsQuery): Promise<Paged<VesselListItem>> {
      const rows = await repo.listPage(query);
      return toPaged(rows.map(toListItem), await totalFor(rows, query, () => repo.countMatching(query)), query);
    },

    async suggestVessels(text: string): Promise<VesselSuggestion[]> {
      return repo.suggest(text);
    },

    async getVessel(id: string): Promise<VesselDetail> {
      const vessel = await repo.findVessel(id);
      if (!vessel) throw new NotFoundError('vessel');
      const [links, rules, settings, activeAlerts] = await Promise.all([
        repo.findActiveLinks(id),
        qualityRules.listAll(),
        loadSettings(deps.db),
        deps.alerts.listActiveForVessel(id),
      ]);
      const missed = resolveMissedUpdates({ missedReportsOverride: vessel.missed_reports_override }, settings);
      const lastSeen = links.map((link) => link.last_seen_at).filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0];
      return {
        id: vessel.id,
        name: vessel.name,
        imo: vessel.imo,
        vesselType: vessel.vessel_type as VesselDetail['vesselType'],
        flag: vessel.flag,
        homePort: vessel.home_port,
        missedReportsOverride: vessel.missed_reports_override,
        decommissionedAt: iso(vessel.decommissioned_at),
        createdAt: vessel.created_at.toISOString(),
        status: vessel.status,
        cause: vessel.cause as VesselDetail['cause'],
        onBackup: vessel.on_backup,
        statusSince: iso(vessel.since),
        lastSeenAt: iso(lastSeen ?? null),
        links: links.map((link) => toLinkDetail(link, vessel, rules, missed.value)),
        effectiveMissedUpdates: missed,
        activeAlert: activeAlerts[0] ?? null,
        activeAlertCount: activeAlerts.length,
      };
    },

    async createVessel(actor: Actor, input: CreateVesselInput): Promise<VesselDetail> {
      assertCan(actor, 'manageVessels');
      const counts = await repo.countActive();
      if (counts.active >= LIMITS.maxActiveVessels) throw new LimitReachedError(`You can monitor up to ${LIMITS.maxActiveVessels} vessels.`);
      const id = await withTransaction(deps.db, async (client) => {
        await assertImoIsFree(input.imo, null, client);
        await assertQualityRulesExist(input.links, client);
        const vesselId = await repo.insertVessel(input, actor.id, client);
        await replaceLinks(vesselId, input.links, client);
        return vesselId;
      });
      await publishChange(deps.db, 'vessel_status_changed', { vesselId: id });
      return this.getVessel(id);
    },

    async updateVessel(actor: Actor, id: string, input: UpdateVesselInput): Promise<VesselDetail> {
      assertCan(actor, 'manageVessels');
      await withTransaction(deps.db, async (client) => {
        const vessel = await repo.findVessel(id, client);
        if (!vessel) throw new NotFoundError('vessel');
        if (vessel.decommissioned_at) throw new ConflictError('This vessel is retired and can no longer be changed.');
        if (input.imo) await assertImoIsFree(input.imo, id, client);
        if (input.links) {
          await assertQualityRulesExist(input.links, client);
          await replaceLinks(id, input.links, client);
        }
        await repo.updateVessel(id, input, actor.id, client);
      });
      await publishChange(deps.db, 'settings_changed', { vesselId: id });
      return this.getVessel(id);
    },

    async retireVessel(actor: Actor, id: string): Promise<VesselDetail> {
      assertCan(actor, 'manageVessels');
      await withTransaction(deps.db, async (client) => {
        const vessel = await repo.findVessel(id, client);
        if (!vessel) throw new NotFoundError('vessel');
        if (vessel.decommissioned_at) return;
        await repo.retireVessel(id, actor.id, client);
        await deps.alerts.closeAlertsForRetiredVessel(id, client);
      });
      await publishChange(deps.db, 'vessel_status_changed', { vesselId: id });
      return this.getVessel(id);
    },
  };
}

export type VesselsService = ReturnType<typeof createVesselsService>;
