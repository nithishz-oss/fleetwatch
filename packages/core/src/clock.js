/** Injectable time source so waits and windows can be tested instantly. */

export const systemClock = { now: () => new Date() };
