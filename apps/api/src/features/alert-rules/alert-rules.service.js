import { LIMITS, RATE_LIMITS, scopeTargetProblem } from '@fleet/contracts';
import { buildTestEmail } from '@fleet/core';
import { withTransaction } from '@fleet/db';
import { ConflictError, LimitReachedError, NotFoundError, ValidationError } from '../../shared/errors.js';
import { offsetFor, toPaged } from '../../shared/pagination.js';
import { RateCounter } from '../../shared/rateLimit.js';
import { assertCan } from '../../shared/rbac.js';
import { createAlertRulesRepo, toAlertRuleDto } from './alert-rules.repo.js';

const HOUR = 3_600_000;

function rowToInput(row) {
  const dto = toAlertRuleDto(row);
  return {
    name: dto.name,
    events: dto.events,
    notifyOnRecovery: dto.notifyOnRecovery,
    scope: dto.scope,
    vesselIds: dto.vesselIds,
    vesselTypes: dto.vesselTypes,
    minDurationMinutes: dto.minDurationMinutes,
    recipients: dto.recipients,
    reminderMinutes: dto.reminderMinutes,
    enabled: dto.enabled,
  };
}

export function createAlertRulesService(deps) {
  const repo = createAlertRulesRepo(deps.db);
  const testEmailsPerRule = new RateCounter(
    RATE_LIMITS.testEmailsPerRulePerHour,
    HOUR,
    `You've sent ${RATE_LIMITS.testEmailsPerRulePerHour} test emails for this rule in the last hour. Try again later.`,
  );
  const testEmailsPerAdmin = new RateCounter(
    RATE_LIMITS.testEmailsPerAdminPerHour,
    HOUR,
    `You've sent ${RATE_LIMITS.testEmailsPerAdminPerHour} test emails in the last hour. Try again later.`,
  );

  function assertRecipientsAllowed(recipients) {
    const blocked = recipients.findIndex((email) => !deps.emailDomainAllowed(email));
    if (blocked >= 0) {
      const message = 'Emails can only go to company addresses. Use an address on an allowed company domain.';
      throw new ValidationError(message, [{ field: `recipients.${blocked}`, message }]);
    }
  }

  /** A PATCH may change the scope or the chosen ships separately, so the merged rule is checked again. */
  function assertScopeHasTargets(rule) {
    const problem = scopeTargetProblem(rule);
    if (problem) throw new ValidationError(problem, [{ field: 'scope', message: problem }]);
  }

  async function assertVesselsExist(vesselIds, client) {
    if (vesselIds.length === 0) return;
    const { rows } = await client.query('SELECT count(*) AS count FROM vessels WHERE id = ANY($1::uuid[])', [
      vesselIds,
    ]);
    if (rows[0].count < new Set(vesselIds).size) {
      const message = 'One of the chosen ships could not be found. Pick the ships again.';
      throw new ValidationError(message, [{ field: 'vesselIds', message }]);
    }
  }

  async function assertNameIsFree(name, exceptId, client) {
    const existing = await repo.findByName(name, client);
    if (existing && existing.id !== exceptId)
      throw new ConflictError('Another alert rule already has this name.', 'name');
  }

  async function ruleOrThrow(id, client) {
    const rule = await repo.findById(id, client);
    if (!rule) throw new NotFoundError('alert rule');
    return rule;
  }

  return {
    async listAlertRules(page) {
      const { rows, total } = await repo.listPage(page.pageSize, offsetFor(page));
      return toPaged(rows.map(toAlertRuleDto), total, page);
    },

    async createAlertRule(actor, input) {
      assertCan(actor, 'manageAlertRules');
      assertRecipientsAllowed(input.recipients);
      if ((await repo.count()) >= LIMITS.maxAlertRules)
        throw new LimitReachedError(`You can have up to ${LIMITS.maxAlertRules} alert rules.`);
      const id = await withTransaction(deps.db, async (client) => {
        await assertNameIsFree(input.name, null, client);
        if (input.scope === 'VESSELS') await assertVesselsExist(input.vesselIds, client);
        return repo.insert(input, actor.id, client);
      });
      return toAlertRuleDto(await ruleOrThrow(id));
    },

    async updateAlertRule(actor, id, changes) {
      assertCan(actor, 'manageAlertRules');
      await withTransaction(deps.db, async (client) => {
        const existing = await ruleOrThrow(id, client);
        const merged = { ...rowToInput(existing), ...changes };
        assertScopeHasTargets(merged);
        assertRecipientsAllowed(merged.recipients);
        if (changes.vesselIds && merged.scope === 'VESSELS') await assertVesselsExist(merged.vesselIds, client);
        await assertNameIsFree(merged.name, id, client);
        await repo.update(id, merged, actor.id, client);
        if (!merged.enabled) await repo.cancelWaitingEmailsForRule(id, 'Alert rule was turned off', client);
        else if (changes.recipients) {
          await repo.cancelWaitingEmailsToRemovedRecipients(
            id,
            merged.recipients,
            'Address was removed from the alert rule',
            client,
          );
        }
      });
      return toAlertRuleDto(await ruleOrThrow(id));
    },

    async deleteAlertRule(actor, id) {
      assertCan(actor, 'manageAlertRules');
      await withTransaction(deps.db, async (client) => {
        await ruleOrThrow(id, client);
        await repo.cancelWaitingEmailsForRule(id, 'Alert rule was deleted', client);
        await repo.remove(id, client);
      });
    },

    /** Queues a test email to the rule's own recipients only (rate limited). */
    async sendTestEmail(actor, id) {
      assertCan(actor, 'manageAlertRules');
      const rule = await ruleOrThrow(id);
      assertRecipientsAllowed(rule.recipients);
      testEmailsPerRule.hit(id);
      testEmailsPerAdmin.hit(actor.id);
      const message = buildTestEmail(deps.appBaseUrl);
      for (const recipient of rule.recipients) await repo.insertTestEmail(id, recipient, message);
      return { queued: rule.recipients.length };
    },
  };
}
