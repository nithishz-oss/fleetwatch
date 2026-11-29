import { LIMITS, TECHNOLOGY_SPEED_WORD, type Paged, type QualityRuleDto, type QualityRuleInput } from '@fleet/contracts';
import { type Db, withTransaction } from '@fleet/db';
import { ConflictError, LimitReachedError, NotFoundError } from '../../shared/errors';
import type { Actor } from '../../shared/http';
import { publishChange } from '../../shared/notify';
import { offsetFor, toPaged, type PageRequest } from '../../shared/pagination';
import { assertCan } from '../../shared/rbac';
import { createQualityRulesRepo, toQualityRuleDto, type QualityRuleRow } from './quality-rules.repo';

export function createQualityRulesService(deps: { db: Db }) {
  const repo = createQualityRulesRepo(deps.db);

  async function assertNameIsFree(name: string, exceptId: string | null, client: Db | import('@fleet/db').DbClient) {
    const existing = await repo.findByName(name, client);
    if (existing && existing.id !== exceptId) throw new ConflictError('Another quality rule already has this name.', 'name');
  }

  function assertNotInUse(rule: QualityRuleRow) {
    const ships = rule.used_by_vessels ?? 0;
    if (ships > 0) {
      const who = ships === 1 ? '1 ship uses' : `${ships} ships use`;
      throw new ConflictError(`Can't delete while ${who} this rule. Give them another rule first.`);
    }
    if (rule.default_for_technology) {
      throw new ConflictError('This is a standard rule for an internet type. Make another rule the standard first.');
    }
  }

  async function saveRule(input: QualityRuleInput, existingId: string | null): Promise<string> {
    return withTransaction(deps.db, async (client) => {
      await assertNameIsFree(input.name, existingId, client);
      // Only one standard rule per internet type: making this one the standard replaces the old one.
      if (input.defaultForTechnology) await repo.clearDefaultFor(input.defaultForTechnology, existingId, client);
      const values = { ...input, description: input.description ?? null };
      if (existingId) {
        await repo.update(existingId, values, client);
        return existingId;
      }
      return repo.insert(values, client);
    });
  }

  return {
    async listQualityRules(page: PageRequest): Promise<Paged<QualityRuleDto>> {
      const { rows, total } = await repo.listWithUsage(page.pageSize, offsetFor(page));
      return toPaged(rows.map(toQualityRuleDto), total, page);
    },

    async createQualityRule(actor: Actor, input: QualityRuleInput): Promise<QualityRuleDto> {
      assertCan(actor, 'administer');
      if ((await repo.count()) >= LIMITS.maxQualityRules) {
        throw new LimitReachedError(`You can have up to ${LIMITS.maxQualityRules} quality rules.`);
      }
      const id = await saveRule(input, null);
      await publishChange(deps.db, 'settings_changed', { qualityRuleId: id });
      return toQualityRuleDto((await repo.findWithUsage(id)) as NonNullable<Awaited<ReturnType<typeof repo.findWithUsage>>>);
    },

    async updateQualityRule(actor: Actor, id: string, input: QualityRuleInput): Promise<QualityRuleDto> {
      assertCan(actor, 'administer');
      const existing = await repo.findWithUsage(id);
      if (!existing) throw new NotFoundError('quality rule');
      const losesStandard = existing.default_for_technology && existing.default_for_technology !== input.defaultForTechnology;
      if (losesStandard && (existing.used_by_links ?? 0) > 0) {
        const word = TECHNOLOGY_SPEED_WORD[existing.default_for_technology as keyof typeof TECHNOLOGY_SPEED_WORD];
        throw new ConflictError(`Every ${word} internet needs a standard rule. Make another rule the standard for ${word} internet first.`, 'defaultForTechnology');
      }
      await saveRule(input, id);
      await publishChange(deps.db, 'settings_changed', { qualityRuleId: id });
      return toQualityRuleDto((await repo.findWithUsage(id)) as NonNullable<Awaited<ReturnType<typeof repo.findWithUsage>>>);
    },

    async deleteQualityRule(actor: Actor, id: string): Promise<void> {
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
