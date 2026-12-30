import { useEffect, useMemo, useRef, useState } from "react";
import {
  NO_BANDS,
  runMonteCarlo,
  type McBands,
  type McInput,
} from "../helpers/lane-monte-carlo";
import { createLatestOnly, type LatestOnly } from "../helpers/latest-only";

/** The bands to draw, and whether newer ones are on their way */
export interface Simulation {
  bands: McBands;
  pending: boolean;
}

/** One finished simulation, kept with the request it answers */
interface Answer {
  input: McInput;
  bands: McBands;
}

/**
 * The simulation `input` asks for, run in a worker.
 *
 * It used to run on the main thread, where a drag froze the page for 100 to
 * 200 ms at every stop. Where there is no worker to be had - a browser without
 * them, a file that failed to download, the server-side render the tests use -
 * it still runs here, and gives the same figures.
 *
 * While a new answer is on its way the last one stays on screen, but only if
 * it answers the same QUESTION. Bands drawn for A and B summed must not be
 * shown under one account's name for the moment it takes to switch modes.
 *
 * @param input - The request, or null for no simulation. Its identity is the
 *   dependency, so it has to stand still while the plan does (see useJsonMemo)
 */
export function useMonteCarlo(input: McInput | null): Simulation {
  const [here, setHere] = useState(typeof Worker === "undefined");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const link = useRef<{ worker: Worker; queue: LatestOnly<McInput> } | null>(
    null,
  );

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
      const worker = new Worker(
        new URL("../workers/monte-carlo.worker.ts", import.meta.url),
        { type: "module" },
      );
      const queue = createLatestOnly<McInput>((request) => {
        worker.postMessage(request);
      });
      worker.onmessage = ({ data }: MessageEvent<McBands>) => {
        const answered = queue.answered();
        if (answered) setAnswer({ input: answered, bands: data });
      };
      worker.onerror = () => {
        worker.terminate();
        setHere(true);
      };
      link.current = { worker, queue };
    }
    link.current.queue.ask(input);
  }, [here, input]);

  const computedHere = useMemo(
    () => (here && input !== null ? runMonteCarlo(input) : NO_BANDS),
    [here, input],
  );

  if (input === null) return { bands: NO_BANDS, pending: false };
  if (here) return { bands: computedHere, pending: false };
  const sameQuestion =
    answer !== null &&
    answer.input.mode === input.mode &&
    answer.input.track === input.track;
  return {
    bands: sameQuestion ? answer.bands : NO_BANDS,
    pending: answer?.input !== input,
  };
}
