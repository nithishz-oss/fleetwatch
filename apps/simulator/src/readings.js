const BASELINES = {
  LEO: { latency: 42, down: 150, up: 20, loss: 0.2 },
  GEO_VSAT: { latency: 650, down: 10, up: 2.2, loss: 0.5 },
  L_BAND: { latency: 880, down: 0.32, up: 0.15, loss: 1 },
};

const jitter = (value, spread) => value * (1 - spread + Math.random() * spread * 2);
const round = (value, digits) => Number(value.toFixed(digits));

function baselineFor(link) {
  const base = BASELINES[link.technology];
  const isSmallPlan = link.technology === 'LEO' && link.downloadMinMbps != null && link.downloadMinMbps < 5;
  const down = isSmallPlan ? 5 : base.down;
  return { ...base, down, up: Math.min(base.up, down / 4) };
}

/** Moves the drift a little each update, staying in a sensible band. */
export function nextDrift(drift) {
  return Math.min(1.2, Math.max(0.85, drift + (Math.random() - 0.5) * 0.06));
}

/** Pushes a value past the link's own quality limit so the problem is visible. */
function applyProblem(values, link, problem) {
  if (problem === 'DEGRADE_LATENCY' || problem === 'DEGRADED' || problem === 'LATENCY_SPIKE') {
    return { ...values, latencyMs: jitter((link.latencyMaxMs ?? 450) * 2.2, 0.2) };
  }
  if (problem === 'DEGRADE_THROUGHPUT') {
    return {
      ...values,
      downloadMbps: jitter((link.downloadMinMbps ?? 1) * 0.35, 0.2),
      uploadMbps: jitter((link.uploadMinMbps ?? 0.5) * 0.35, 0.2),
    };
  }
  if (problem === 'PACKET_LOSS') return { ...values, packetLossPct: jitter((link.packetLossMaxPct ?? 3) * 2.5, 0.2) };
  return values;
}

/** One realistic reading for a link, with any active problem applied. */
export function generateReading(link, condition, problem) {
  const base = baselineFor(link);
  const values = {
    latencyMs: jitter(base.latency * condition.drift, 0.12),
    downloadMbps: jitter(base.down / condition.drift, 0.15),
    uploadMbps: jitter(base.up / condition.drift, 0.15),
    packetLossPct: jitter(base.loss, 0.5),
  };
  const result = problem ? applyProblem(values, link, problem) : values;
  return {
    latencyMs: round(Math.min(result.latencyMs, 9_999), 1),
    downloadMbps: round(result.downloadMbps, 3),
    uploadMbps: round(result.uploadMbps, 3),
    packetLossPct: round(Math.min(result.packetLossPct, 100), 2),
  };
}
