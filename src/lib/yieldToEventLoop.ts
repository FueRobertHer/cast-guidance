interface SchedulerWithYield {
  scheduler?: { yield?: () => Promise<void> };
}

/**
 * Let the event loop run before the caller goes on, so work split into steps
 * is several tasks and not one long one. `scheduler.yield()` where the browser
 * has it (it keeps the continuation's priority), a zero timeout elsewhere.
 */
export function yieldToEventLoop(): Promise<void> {
  const scheduler = (globalThis as SchedulerWithYield).scheduler;
  if (typeof scheduler?.yield === 'function') return scheduler.yield();
  return new Promise((resolve) => setTimeout(resolve, 0));
}
