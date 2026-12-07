import { formatLatency, formatLoss, formatSpeedPair, providerName } from '../../../shared/format';

const isBreached = (breaches, ...metrics) => breaches.some((breach) => metrics.includes(breach.metric));

/** Red + bold when a value breaks the ship's quality rule. */
export const breachClass = (breached) => (breached ? 'font-bold text-offline-text' : '');

export function latencyCell(vessel) {
  return {
    text: formatLatency(vessel.latest.latencyMs),
    className: breachClass(isBreached(vessel.breaches, 'latency')),
  };
}

export function speedCell(vessel) {
  return {
    text: formatSpeedPair(vessel.latest),
    className: breachClass(isBreached(vessel.breaches, 'download', 'upload')),
  };
}

export function lossCell(vessel) {
  return {
    text: formatLoss(vessel.latest.packetLossPct),
    className: breachClass(isBreached(vessel.breaches, 'packetLoss')),
  };
}

/** "Starlink · main", "Marlink VSAT · backup", or "—" when nothing is working. */
export function internetInUse(vessel) {
  if (!vessel.activeLink) return '—';
  return `${providerName(vessel.activeLink.provider)} · ${vessel.activeLink.role === 'PRIMARY' ? 'main' : 'backup'}`;
}
