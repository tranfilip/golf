/**
 * Decides whether anything may go to the account or come from it. While a hole is being played it is locked, from the moment the hole
 * can be seen until the ball is in: whatever is on its way then is dropped and nothing new begins, see client.ts. All of it is on the device
 * anyway and goes the next time.
 */
let stop = new AbortController();

export const gate = {
  open: true,
  /** Called whenever it opens. For mistakes that wait for it, see report/trap.ts. */
  opened: null as (() => void) | null,
  /** Ends what is on its way when the gate is locked. */
  get signal(): AbortSignal {
    return stop.signal;
  },
  lock(): void {
    if (!gate.open) return;
    gate.open = false;
    stop.abort();
  },
  unlock(): void {
    if (gate.open) return;
    gate.open = true;
    stop = new AbortController();
    gate.opened?.();
  },
};
