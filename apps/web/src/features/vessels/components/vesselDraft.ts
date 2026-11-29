import {
  LIMITS,
  TECHNOLOGY_FOR_PROVIDER,
  createVesselSchema,
  type CreateVesselInput,
  type LinkRole,
  type Provider,
  type Technology,
  type VesselDetail,
  type VesselType,
} from '@fleet/contracts';

/** One internet block in the form, as the user is editing it. */
export interface LinkDraft {
  key: string;
  id?: string;
  provider: Provider;
  technology: Technology;
  role: LinkRole;
  expectedReportIntervalSec: number;
  healthProfileId: string;
}

export interface VesselDraft {
  name: string;
  imo: string;
  vesselType: VesselType;
  flag: string;
  homePort: string;
  /** '' = same as all ships. */
  missedReportsOverride: string;
  links: LinkDraft[];
}

let keyCounter = 0;
const nextKey = () => `link-${++keyCounter}`;

export function newLinkDraft(role: LinkRole): LinkDraft {
  const provider: Provider = role === 'PRIMARY' ? 'STARLINK' : 'MARLINK_VSAT';
  return {
    key: nextKey(),
    provider,
    technology: TECHNOLOGY_FOR_PROVIDER[provider],
    role,
    expectedReportIntervalSec: role === 'PRIMARY' ? 30 : 60,
    healthProfileId: '',
  };
}

export function emptyDraft(): VesselDraft {
  return {
    name: '',
    imo: '',
    vesselType: 'CONTAINER_FEEDER',
    flag: '',
    homePort: '',
    missedReportsOverride: '',
    links: [newLinkDraft('PRIMARY'), newLinkDraft('BACKUP')],
  };
}

export function draftFromVessel(vessel: VesselDetail): VesselDraft {
  return {
    name: vessel.name,
    imo: vessel.imo.trim(),
    vesselType: vessel.vesselType,
    flag: vessel.flag,
    homePort: vessel.homePort,
    missedReportsOverride: vessel.missedReportsOverride == null ? '' : String(vessel.missedReportsOverride),
    links: vessel.links.map((link) => ({
      key: nextKey(),
      id: link.id,
      provider: link.provider,
      technology: link.technology,
      role: link.role,
      expectedReportIntervalSec: link.expectedReportIntervalSec,
      healthProfileId: link.healthProfileId ?? '',
    })),
  };
}

/** The request body sent to the API. */
export function draftToInput(draft: VesselDraft): CreateVesselInput {
  return {
    name: draft.name,
    imo: draft.imo,
    vesselType: draft.vesselType,
    flag: draft.flag,
    homePort: draft.homePort,
    missedReportsOverride: draft.missedReportsOverride === '' ? null : Number(draft.missedReportsOverride),
    links: draft.links.map((link) => ({
      ...(link.id ? { id: link.id } : {}),
      provider: link.provider,
      technology: link.technology,
      role: link.role,
      expectedReportIntervalSec: link.expectedReportIntervalSec,
      healthProfileId: link.healthProfileId || null,
    })),
  };
}

/** Same checks the server makes (shared schema), as field → message. */
export function validateDraft(draft: VesselDraft): Record<string, string> {
  const result = createVesselSchema.safeParse(draftToInput(draft));
  if (result.success) return {};
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = issue.path.join('.') || 'form';
    errors[field] ??= issue.message;
  }
  return errors;
}

export const canAddLink = (draft: VesselDraft) => draft.links.length < LIMITS.linksPerVessel.max;
