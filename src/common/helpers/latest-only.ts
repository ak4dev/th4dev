/* ==================================================
 * Latest Only
 *
 * A queue one deep, for a worker that answers one
 * request at a time.
 * ================================================== */

export interface LatestOnly<Q> {
  /** Sends `request`, or holds it until the one in flight is answered */
  ask(request: Q): void;
  /** Says the request in flight has been answered, and returns it */
  answered(): Q | null;
}

/**
 * Sends one request at a time and, of those that arrive meanwhile, only the
 * last. A slider drag asks for dozens of simulations and only the one it ends
 * on matters; queueing them all would leave the chart seconds behind the thumb.
 */
export function createLatestOnly<Q>(send: (request: Q) => void): LatestOnly<Q> {
  /** Boxed, so a legitimately null request is still "in flight" */
  let inFlight: { request: Q } | null = null;
  let waiting: { request: Q } | null = null;

  const dispatch = (next: { request: Q }) => {
    inFlight = next;
    send(next.request);
  };
  return {
    ask(request) {
      if (inFlight) waiting = { request };
      else dispatch({ request });
    },
    answered() {
      const done = inFlight;
      const next = waiting;
      inFlight = waiting = null;
      if (next) dispatch(next);
      return done ? done.request : null;
    },
  };
}
