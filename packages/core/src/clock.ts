/** Injectable time source so waits and windows can be tested instantly. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };
