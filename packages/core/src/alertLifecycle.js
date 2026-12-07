const allowedTransitions = {
  OPEN: { ACKNOWLEDGE: 'ACKNOWLEDGED', RESOLVE: 'RESOLVED' },
  ACKNOWLEDGED: { RESOLVE: 'RESOLVED' },
  RESOLVED: {},
};

export class AlertTransitionError extends Error {}

/** The alert's next state; throws when the action is not allowed from the current state. */
export function nextAlertState(current, action) {
  const next = allowedTransitions[current][action];
  if (!next)
    throw new AlertTransitionError(`Cannot ${action.toLowerCase()} an alert that is ${current.toLowerCase()}.`);
  return next;
}

/** True when the action is allowed from the current state. */
export function canApplyAlertAction(current, action) {
  return allowedTransitions[current][action] !== undefined;
}
