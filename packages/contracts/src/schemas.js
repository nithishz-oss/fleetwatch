import { z } from 'zod';
import {
  ALERT_TYPES,
  ALL_ALERT_TYPES,
  LINK_ROLES,
  MATCH_MODES,
  NOTIFICATION_KINDS,
  NOTIFICATION_STATUSES,
  PROVIDERS,
  REMINDER_MINUTES,
  REPORT_INTERVALS_SECONDS,
  ROLES,
  RULE_SCOPES,
  SCENARIOS,
  STATUSES,
  TECHNOLOGIES,
  VESSEL_TYPES,
  WAIT_MINUTES,
} from './enums.js';
import { plainErrorMap } from './errorMap.js';
import { LIMITS } from './limits.js';
import { isValidImo } from './imo.js';

// Every schema below (API and web forms) reports Zod's built-in problems in plain English.
z.setErrorMap(plainErrorMap);

// ---------- small building blocks ----------

const isBlank = (value) => value === null || (typeof value === 'string' && value.trim() === '');

/** An empty or whitespace-only string counts as "not given". */
const blankToUndefined = (value) => (isBlank(value) ? undefined : value);

/** Trimmed text; an empty string counts as "not given". */
const optionalText = (max) =>
  z.preprocess(blankToUndefined, z.string().trim().max(max, `Use ${max} characters or fewer.`).optional());

/**
 * Trimmed text that must be filled in. Gives exactly one message per field:
 * "Enter the vessel name." when empty, otherwise the first rule that fails (length, then pattern).
 */
function requiredText(min, max, label, pattern) {
  const enterMessage = `Enter ${label}.`;
  const problemWith = (value) => {
    if (value.length < min) return `${capitalise(label)} must be at least ${min} characters.`;
    if (value.length > max) return `${capitalise(label)} must be ${max} characters or fewer.`;
    if (pattern && !pattern.regex.test(value)) return pattern.message;
    return null;
  };
  return z.preprocess(
    blankToUndefined,
    z
      .string({ required_error: enterMessage, invalid_type_error: enterMessage })
      .trim()
      .superRefine((value, ctx) => {
        const problem = problemWith(value);
        if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem });
      }),
  );
}

function capitalise(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** A closed list with one plain message for a missing or unknown value. */
const choice = (values, message) => z.enum(values, { errorMap: () => ({ message }) });

const literalNumberUnion = (values, message) =>
  z.coerce.number({ errorMap: () => ({ message }) }).refine((value) => values.includes(value), { message });

export const uuidSchema = z.string().uuid('This link looks broken. Go back and try again.');
export const idParamsSchema = z.object({ id: uuidSchema }).strict();

const ENTER_EMAIL = 'Enter an email address.';
const INVALID_EMAIL = 'Enter a valid email address, like name@company.com.';
const plainEmailFormat = z.string().email();

/** Trimmed, lower-cased email address with one plain message per problem. */
export const emailSchema = z.preprocess(
  blankToUndefined,
  z
    .string({ required_error: ENTER_EMAIL, invalid_type_error: ENTER_EMAIL })
    .trim()
    .toLowerCase()
    .superRefine((value, ctx) => {
      if (value.length > LIMITS.emailLength)
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'This email address is too long.' });
      else if (!plainEmailFormat.safeParse(value).success)
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: INVALID_EMAIL });
    }),
);

const isoDate = (label) =>
  z
    .string({ required_error: `Pick ${label}.`, invalid_type_error: `Pick ${label}.` })
    .datetime({ offset: true, message: 'Use a date and time like 2026-11-24T14:00:00Z.' })
    .transform((value) => new Date(value));

const booleanFromQuery = z.preprocess((value) => value === 'true' || value === true, z.boolean());

const PAGE_MESSAGE = 'The page number must be 1 or more.';
const PAGE_SIZE_MESSAGE = `Show between 1 and ${LIMITS.pageSizeMax} rows per page.`;

export const pageQuerySchema = z.object({
  page: z.coerce
    .number({ errorMap: () => ({ message: PAGE_MESSAGE }) })
    .int(PAGE_MESSAGE)
    .min(1, PAGE_MESSAGE)
    .default(1),
  pageSize: z.coerce
    .number({ errorMap: () => ({ message: PAGE_SIZE_MESSAGE }) })
    .int(PAGE_SIZE_MESSAGE)
    .min(1, PAGE_SIZE_MESSAGE)
    .max(LIMITS.pageSizeMax, PAGE_SIZE_MESSAGE)
    .default(LIMITS.pageSizeDefault),
});

const searchText = optionalText(LIMITS.searchText);

// ---------- auth & users ----------

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z
      .string({ required_error: 'Enter your password.', invalid_type_error: 'Enter your password.' })
      .min(1, 'Enter your password.')
      .max(LIMITS.password.max, `Use ${LIMITS.password.max} characters or fewer for the password.`),
  })
  .strict();

/** True for a time zone the browser and server understand, like "Asia/Dubai". */
function isKnownTimeZone(timeZone) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const updateMeSchema = z
  .object({
    name: requiredText(LIMITS.userName.min, LIMITS.userName.max, 'a name').optional(),
    timezone: optionalText(64).refine((value) => value === undefined || isKnownTimeZone(value), {
      message: 'Pick a time zone from the list, like Asia/Dubai.',
    }),
  })
  .strict();

/** A password someone sets: long enough, not too long. */
function newPassword(what = 'a password') {
  return z
    .string({ required_error: `Enter ${what}.`, invalid_type_error: `Enter ${what}.` })
    .min(LIMITS.password.min, `Use at least ${LIMITS.password.min} characters for the password.`)
    .max(LIMITS.password.max, `Use ${LIMITS.password.max} characters or fewer for the password.`);
}

export const createUserSchema = z
  .object({
    name: requiredText(LIMITS.userName.min, LIMITS.userName.max, 'a name'),
    email: emailSchema,
    role: choice(ROLES, 'Pick a role: Admin, Operator or Viewer.'),
    password: newPassword(),
  })
  .strict();

/** Signed-in user changes their own password. */
export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ required_error: 'Enter your current password.', invalid_type_error: 'Enter your current password.' })
      .min(1, 'Enter your current password.')
      .max(LIMITS.password.max, `Use ${LIMITS.password.max} characters or fewer for the password.`),
    newPassword: newPassword('a new password'),
  })
  .strict()
  .refine((value) => value.newPassword !== value.currentPassword, {
    path: ['newPassword'],
    message: 'Pick a new password that is different from the current one.',
  });

/** Admin sets a new temporary password for someone. */
export const resetPasswordSchema = z.object({ password: newPassword('a new password') }).strict();

export const updateUserSchema = z
  .object({
    role: choice(ROLES, 'Pick a role: Admin, Operator or Viewer.').optional(),
    isActive: z.boolean({ invalid_type_error: 'Choose whether this person has access.' }).optional(),
  })
  .strict();

export const usersQuerySchema = pageQuerySchema.strict();

// ---------- vessels & internet links ----------

export const linkInputSchema = z
  .object({
    id: uuidSchema.optional(),
    provider: choice(PROVIDERS, 'Pick an internet provider.'),
    technology: choice(TECHNOLOGIES, 'Pick an internet type.'),
    role: choice(LINK_ROLES, 'Pick main or backup.'),
    expectedReportIntervalSec: literalNumberUnion(
      REPORT_INTERVALS_SECONDS,
      'Pick 5, 10, 15, 20, 25 or 30 seconds, 1 minute or 2 minutes.',
    ),
    healthProfileId: uuidSchema.nullable().default(null),
  })
  .strict();

const vesselNameSchema = requiredText(LIMITS.vesselName.min, LIMITS.vesselName.max, 'the vessel name', {
  regex: /^[\p{L}\d .'-]+$/u,
  message: "Use only letters, numbers, spaces and . - ' in the vessel name.",
});

const ENTER_IMO = 'Enter the IMO number.';
const imoSchema = z.preprocess(
  blankToUndefined,
  z
    .string({ required_error: ENTER_IMO, invalid_type_error: ENTER_IMO })
    .trim()
    .superRefine((value, ctx) => {
      if (!/^\d{7}$/.test(value)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'The IMO number must be exactly 7 digits.' });
      } else if (!isValidImo(value)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'This IMO number is not valid: the last digit (check digit) does not match. Check the number.',
        });
      }
    }),
);

const MISSED_UPDATES_MESSAGE = `Enter a whole number from ${LIMITS.missedUpdates.min} to ${LIMITS.missedUpdates.max}.`;
const missedUpdatesSchema = z.coerce
  .number({ errorMap: () => ({ message: MISSED_UPDATES_MESSAGE }) })
  .int(MISSED_UPDATES_MESSAGE)
  .min(LIMITS.missedUpdates.min, MISSED_UPDATES_MESSAGE)
  .max(LIMITS.missedUpdates.max, MISSED_UPDATES_MESSAGE);

const vesselFields = {
  name: vesselNameSchema,
  imo: imoSchema,
  vesselType: choice(VESSEL_TYPES, 'Pick a vessel type.'),
  flag: requiredText(LIMITS.flagOrPort.min, LIMITS.flagOrPort.max, 'the flag'),
  homePort: requiredText(LIMITS.flagOrPort.min, LIMITS.flagOrPort.max, 'the home port'),
  missedReportsOverride: missedUpdatesSchema.nullable().default(null),
};

// The "exactly one main" rule is only checked once the number of connections is right (one message at a time).
const hasAllowedLinkCount = (links) =>
  links.length >= LIMITS.linksPerVessel.min && links.length <= LIMITS.linksPerVessel.max;

const linksArraySchema = z
  .array(linkInputSchema)
  .min(LIMITS.linksPerVessel.min, 'Add at least one internet connection.')
  .max(LIMITS.linksPerVessel.max, `A vessel can have up to ${LIMITS.linksPerVessel.max} internet connections.`)
  .refine((links) => !hasAllowedLinkCount(links) || links.filter((link) => link.role === 'PRIMARY').length === 1, {
    message: 'Pick exactly one main internet.',
  });

export const createVesselSchema = z.object({ ...vesselFields, links: linksArraySchema }).strict();

export const updateVesselSchema = z
  .object({ ...vesselFields, links: linksArraySchema })
  .partial()
  .strict();

export const VESSEL_SORTS = ['problems_first', 'name', '-name', 'imo', 'lastSeen', '-lastSeen', 'uptime', '-uptime'];

export const vesselsQuerySchema = pageQuerySchema
  .extend({
    search: searchText,
    status: z.enum(STATUSES).optional(),
    onBackup: booleanFromQuery.optional(),
    provider: z.enum(PROVIDERS).optional(),
    technology: z.enum(TECHNOLOGIES).optional(),
    type: z.enum(VESSEL_TYPES).optional(),
    includeDecommissioned: booleanFromQuery.optional(),
    sort: z.enum(VESSEL_SORTS).default('problems_first'),
  })
  .strict();

const SUGGEST_MESSAGE = 'Type a vessel name or IMO number to search.';
export const vesselSuggestQuerySchema = z
  .object({
    q: z
      .string({ required_error: SUGGEST_MESSAGE, invalid_type_error: SUGGEST_MESSAGE })
      .trim()
      .min(1, SUGGEST_MESSAGE)
      .max(LIMITS.searchText, `Search text can be up to ${LIMITS.searchText} characters.`),
  })
  .strict();

export const timeRangeQuerySchema = z
  .object({
    from: isoDate('a start time'),
    to: isoDate('an end time'),
    linkId: uuidSchema.optional(),
  })
  .strict();

// ---------- quality rules (health profiles) ----------

const optionalLimit = (min, max, label) => {
  const message = `${label} must be between ${min} and ${max}.`;
  return z.coerce
    .number({ errorMap: () => ({ message }) })
    .min(min, message)
    .max(max, message)
    .nullable()
    .default(null);
};

const WINDOW_MESSAGE = 'Pick between 5 seconds and 30 minutes.';
const windowSeconds = z.coerce
  .number({ errorMap: () => ({ message: WINDOW_MESSAGE }) })
  .int(WINDOW_MESSAGE)
  .min(LIMITS.sustainSeconds.min, WINDOW_MESSAGE)
  .max(LIMITS.sustainSeconds.max, WINDOW_MESSAGE);

const qualityRuleFields = {
  name: requiredText(LIMITS.qualityRuleName.min, LIMITS.qualityRuleName.max, 'a rule name'),
  description: optionalText(LIMITS.qualityRuleDescription.max).nullable().default(null),
  latencyMaxMs: optionalLimit(LIMITS.latencyMs.min, LIMITS.latencyMs.max, 'Latency limit'),
  packetLossMaxPct: optionalLimit(LIMITS.packetLossPct.min, LIMITS.packetLossPct.max, 'Packet loss limit'),
  downloadMinMbps: optionalLimit(LIMITS.speedMbps.min, LIMITS.speedMbps.max, 'Download limit'),
  uploadMinMbps: optionalLimit(LIMITS.speedMbps.min, LIMITS.speedMbps.max, 'Upload limit'),
  matchMode: choice(MATCH_MODES, 'Pick whether any check or all checks must fail.').default('ANY'),
  sustainSeconds: windowSeconds.default(120),
  recoverySeconds: windowSeconds.default(120),
  defaultForTechnology: choice(TECHNOLOGIES, 'Pick an internet type.').nullable().default(null),
};

const hasAtLeastOneCheck = (rule) =>
  [rule.latencyMaxMs, rule.packetLossMaxPct, rule.downloadMinMbps, rule.uploadMinMbps].some((v) => v != null);

export const createQualityRuleSchema = z
  .object(qualityRuleFields)
  .strict()
  .refine(hasAtLeastOneCheck, { message: 'Turn on at least one check.', path: ['latencyMaxMs'] });

export const updateQualityRuleSchema = createQualityRuleSchema;

// ---------- alerts ----------

export const alertsQuerySchema = pageQuerySchema
  .extend({
    state: choice(['open', 'closed'], 'Pick open or closed alerts.').default('open'),
    type: choice(ALL_ALERT_TYPES, 'Pick Offline, Switched to backup, Degraded or Quality rule added.').optional(),
    vesselId: uuidSchema.optional(),
  })
  .strict();

export const addNoteSchema = z
  .object({
    body: z
      .string({ required_error: 'Write a note first.', invalid_type_error: 'Write a note first.' })
      .trim()
      .min(LIMITS.noteLength.min, 'Write a note first.')
      .max(LIMITS.noteLength.max, `Notes can be up to ${LIMITS.noteLength.max} characters.`),
  })
  .strict();

// ---------- alert rules ----------

const alertRuleFields = {
  name: requiredText(LIMITS.alertRuleName.min, LIMITS.alertRuleName.max, 'a rule name'),
  events: z
    .array(choice(ALERT_TYPES, 'Pick Offline, Switched to backup or Degraded.'), {
      required_error: 'Pick at least one problem.',
      invalid_type_error: 'Pick at least one problem.',
    })
    .min(1, 'Pick at least one problem.')
    .max(ALERT_TYPES.length, 'Pick each problem only once.')
    .refine((list) => new Set(list).size === list.length, 'Pick each problem only once.'),
  notifyOnRecovery: z.boolean().default(false),
  scope: choice(RULE_SCOPES, 'Pick which ships this rule covers.').default('ALL'),
  vesselIds: z
    .array(z.string().uuid('One of the chosen ships could not be found. Pick the ships again.'))
    .max(LIMITS.ruleVesselIds, `Pick up to ${LIMITS.ruleVesselIds} ships.`)
    .default([]),
  vesselTypes: z
    .array(choice(VESSEL_TYPES, 'Pick a vessel type.'))
    .max(VESSEL_TYPES.length, 'Pick each ship type only once.')
    .default([]),
  minDurationMinutes: literalNumberUnion(WAIT_MINUTES, 'Pick how long to wait.').default(0),
  recipients: z
    .array(emailSchema, {
      required_error: 'Add at least one email address.',
      invalid_type_error: 'Add at least one email address.',
    })
    .min(LIMITS.recipientsPerRule.min, 'Add at least one email address.')
    .max(LIMITS.recipientsPerRule.max, `Up to ${LIMITS.recipientsPerRule.max} email addresses per rule.`)
    .refine((list) => new Set(list).size === list.length, 'This email address is already on the list.'),
  reminderMinutes: literalNumberUnion(REMINDER_MINUTES, 'Pick how often to remind.').nullable().default(null),
  enabled: z.boolean().default(true),
};

/** "Some ships" needs at least one ship and "Ship types" at least one type. Returns the problem, or null. */
export function scopeTargetProblem(rule) {
  if (rule.scope === 'VESSELS' && (rule.vesselIds ?? []).length === 0) return 'Pick at least one ship.';
  if (rule.scope === 'VESSEL_TYPES' && (rule.vesselTypes ?? []).length === 0) return 'Pick at least one ship type.';
  return null;
}

const addScopeProblem = (rule, ctx) => {
  const problem = scopeTargetProblem(rule);
  if (problem) ctx.addIssue({ code: z.ZodIssueCode.custom, message: problem, path: ['scope'] });
};

export const createAlertRuleSchema = z.object(alertRuleFields).strict().superRefine(addScopeProblem);

/** Partial update. The scope check runs here only when the scope is sent; the API re-checks the merged rule. */
export const updateAlertRuleSchema = z
  .object(alertRuleFields)
  .partial()
  .strict()
  .superRefine((rule, ctx) => {
    if (rule.scope !== undefined) addScopeProblem(rule, ctx);
  });

// ---------- settings ----------

export const updateSettingsSchema = z
  .object({
    missedReportsDefault: missedUpdatesSchema.optional(),
    pollIntervalSeconds: literalNumberUnion(LIMITS.pollIntervalSecondsOptions, 'Pick 15, 30 or 60 seconds.').optional(),
  })
  .strict();

// ---------- email history ----------

export const emailHistoryQuerySchema = pageQuerySchema
  .extend({
    status: z.enum(NOTIFICATION_STATUSES).optional(),
    kind: z.enum(NOTIFICATION_KINDS).optional(),
  })
  .strict();

// ---------- test data (simulator) ----------

export const simulatorSpeedSchema = z.object({ speed: literalNumberUnion([1, 5, 10], 'Pick 1×, 5× or 10×.') }).strict();

export const startScenarioSchema = z
  .object({
    vesselId: uuidSchema,
    scenario: choice(SCENARIOS, 'Pick a problem to cause.'),
    durationMinutes: literalNumberUnion([5, 15], 'Pick 5 or 15 minutes.').nullable().default(null),
  })
  .strict();

// ---------- ingestion ----------

export const metricReportSchema = z
  .object({
    linkId: uuidSchema,
    recordedAt: isoDate('the time of the reading'),
    latencyMs: z.number().min(0).max(10_000),
    downloadMbps: z.number().min(0).max(100_000),
    uploadMbps: z.number().min(0).max(100_000),
    packetLossPct: z.number().min(0).max(100),
  })
  .strict();

export const ingestBatchSchema = z
  .object({
    reports: z
      .array(z.unknown(), { required_error: 'Send a list of reports.', invalid_type_error: 'Send a list of reports.' })
      .min(1, 'Send at least one report.')
      .max(LIMITS.ingestBatch, `Send up to ${LIMITS.ingestBatch} reports at a time.`),
  })
  .strict();
