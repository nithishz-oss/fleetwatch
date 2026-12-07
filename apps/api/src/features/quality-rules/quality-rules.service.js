import { LIMITS, TECHNOLOGY_SPEED_WORD } from '@fleet/contracts';
import { withTransaction } from '@fleet/db';
import { ConflictError, LimitReachedError, NotFoundError } from '../../shared/errors.js';
import { publishChange } from '../../shared/notify.js';
import { offsetFor, toPaged } from '../../shared/pagination.js';
import { assertCan } from '../../shared/rbac.js';
import { createQualityRulesRepo, toQualityRuleDto } from './quality-rules.repo.js';

export function createQualityRulesService(deps) {
  const repo = createQualityRulesRepo(deps.db);

  async function assertNameIsFree(name, exceptId, client) {
    const existing = await repo.findByName(name, client);
    if (existing && existing.id !== exceptId)
      throw new ConflictError('Another quality rule already has this name.', 'name');
  }

  function assertNotInUse(rule) {
    const ships = rule.used_by_vessels ?? 0;
    if (ships > 0) {
      const who = ships === 1 ? '1 ship uses' : `${ships} ships use`;
      throw new ConflictError(`Can't delete while ${who} this rule. Give them another rule first.`);
    }
    if (rule.default_for_technology) {
      throw new ConflictError('This is a standard rule for an internet type. Make another rule the standard first.');
    }
  }

  /** `afterInsert(id, client)` runs in the same transaction as a new rule's insert. */
  async function saveRule(input, existingId, afterInsert) {
    return withTransaction(deps.db, async (client) => {
      await assertNameIsFree(input.name, existingId, client);
      // Only one standard rule per internet type: making this one the standard replaces the old one.
      if (input.defaultForTechnology) await repo.clearDefaultFor(input.defaultForTechnology, existingId, client);
      const values = { ...input, description: input.description ?? null };
      if (existingId) {
        await repo.update(existingId, values, client);
        return existingId;
      }
      const id = await repo.insert(values, client);
      if (afterInsert) await afterInsert(id, client);
      return id;
    });
  }

  return {
    async listQualityRules(page) {
      const { rows, total } = await repo.listWithUsage(page.pageSize, offsetFor(page));
      return toPaged(rows.map(toQualityRuleDto), total, page);
    },

    async createQualityRule(actor, input) {
      assertCan(actor, 'administer');
      if ((await repo.count()) >= LIMITS.maxQualityRules) {
        throw new LimitReachedError(`You can have up to ${LIMITS.maxQualityRules} quality rules.`);
      }
      // The rule and its "new quality rule" alert are saved together, so neither exists without the other.
      const id = await saveRule(input, null, (ruleId, client) =>
        deps.alerts.openQualityRuleAddedAlert(actor, { id: ruleId, name: input.name }, client),
      );
      await publishChange(deps.db, 'settings_changed', { qualityRuleId: id });
      await publishChange(deps.db, 'alert_changed', { qualityRuleId: id });
      return toQualityRuleDto(await repo.findWithUsage(id));
    },

    async updateQualityRule(actor, id, input) {
      assertCan(actor, 'administer');
      const existing = await repo.findWithUsage(id);
      if (!existing) throw new NotFoundError('quality rule');
      const losesStandard =
        existing.default_for_technology && existing.default_for_technology !== input.defaultForTechnology;
      if (losesStandard && (existing.used_by_links ?? 0) > 0) {
        const word = TECHNOLOGY_SPEED_WORD[existing.default_for_technology];
        throw new ConflictError(
          `Every ${word} internet needs a standard rule. Make another rule the standard for ${word} internet first.`,
          'defaultForTechnology',
        );
      }
      await saveRule(input, id);
      await publishChange(deps.db, 'settings_changed', { qualityRuleId: id });
      return toQualityRuleDto(await repo.findWithUsage(id));
    },

    async deleteQualityRule(actor, id) {
      assertCan(actor, 'administer');
      await withTransaction(deps.db, async (client) => {
        const existing = await repo.findWithUsage(id, client);
        if (!existing) throw new NotFoundError('quality rule');
        assertNotInUse(existing);
        await repo.detachFromInactiveLinks(id, client);
        await repo.remove(id, client);
      });
      await publishChange(deps.db, 'settings_changed', { qualityRuleId: id });
    },
  };
}
