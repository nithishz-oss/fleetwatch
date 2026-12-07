/** Delay before the next try: 1, 2, 4, 8 … minutes (exponential backoff). */
export function backoffDelayMs(attemptNumber, baseDelayMs = 60_000) {
  return baseDelayMs * 2 ** Math.max(0, attemptNumber - 1);
}

/** Runs a task, retrying with exponential backoff. Used by the simulator when the API is down. */
export async function retry(task, options) {
  let lastError;
  for (let attempt = 1; attempt <= options.attempts; attempt++) {
    try {
      return await task();
    } catch (error) {
      lastError = error;
      if (attempt < options.attempts)
        await new Promise((r) => setTimeout(r, backoffDelayMs(attempt, options.baseDelayMs)));
    }
  }
  throw lastError;
}
