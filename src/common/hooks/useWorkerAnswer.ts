import { useEffect, useMemo, useRef, useState } from "react";
import { createLatestOnly, type LatestOnly } from "../helpers/latest-only";

/** An answer, kept with the question it answers */
export interface Answered<Q, A> {
  input: Q;
  answer: A;
}

/**
 * What `run` makes of `input`, worked out in a worker.
 *
 * It used to run on the main thread, where a drag froze the page for 100 to
 * 200 ms at every stop. Where there is no worker to be had - a browser without
 * them, a file that failed to download, the server-side render the tests use -
 * it still runs here, and gives the same figures.
 *
 * While a new answer is on its way `latest` stays the last one, so a caller can
 * go on showing it. It carries its own question, because by then the screen may
 * be asking a different one.
 *
 * @param input - The question, or null for none. Its identity is the
 *   dependency, so it has to stand still while the plan does (see useJsonMemo)
 * @param run - The pure function the worker runs. Module-level, like `spawn`:
 *   both have to be the same function on every render
 * @param spawn - Starts the worker. Vite finds a worker's file by the literal
 *   `new Worker(new URL(...))`, so each caller has to spell its own out
 */
export function useWorkerAnswer<Q, A>(
  input: Q | null,
  run: (input: Q) => A,
  spawn: () => Worker,
): { latest: Answered<Q, A> | null; pending: boolean } {
  const [here, setHere] = useState(typeof Worker === "undefined");
  const [latest, setLatest] = useState<Answered<Q, A> | null>(null);
  const link = useRef<{ worker: Worker; queue: LatestOnly<Q> } | null>(null);

  useEffect(
    () => () => {
      link.current?.worker.terminate();
      link.current = null;
    },
    [],
  );

  useEffect(() => {
    if (here || input === null) return;
    if (link.current === null) {
      const worker = spawn();
      const queue = createLatestOnly<Q>((request) => {
        worker.postMessage(request);
      });
      worker.onmessage = ({ data }: MessageEvent<A>) => {
        const answered = queue.answered();
        if (answered) setLatest({ input: answered, answer: data });
      };
      worker.onerror = () => {
        worker.terminate();
        setHere(true);
      };
      link.current = { worker, queue };
    }
    link.current.queue.ask(input);
  }, [here, input, spawn]);

  const workedOutHere = useMemo(
    () => (here && input !== null ? { input, answer: run(input) } : null),
    [here, input, run],
  );

  if (input === null) return { latest: null, pending: false };
  if (here) return { latest: workedOutHere, pending: false };
  return { latest, pending: latest?.input !== input };
}
