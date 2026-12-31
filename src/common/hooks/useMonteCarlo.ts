import {
  NO_BANDS,
  runMonteCarlo,
  type McBands,
  type McInput,
} from "../helpers/lane-monte-carlo";
import { useWorkerAnswer } from "./useWorkerAnswer";

/** The bands to draw, and whether newer ones are on their way */
export interface Simulation {
  bands: McBands;
  pending: boolean;
}

const spawn = () =>
  new Worker(new URL("../workers/monte-carlo.worker.ts", import.meta.url), {
    type: "module",
  });

/**
 * The simulation `input` asks for (see useWorkerAnswer).
 *
 * While a new answer is on its way the last one stays on screen, but only if
 * it answers the same QUESTION. Bands drawn for A and B summed must not be
 * shown under one account's name for the moment it takes to switch modes.
 */
export function useMonteCarlo(input: McInput | null): Simulation {
  const { latest, pending } = useWorkerAnswer(input, runMonteCarlo, spawn);
  const sameQuestion =
    latest !== null &&
    latest.input.mode === input?.mode &&
    latest.input.track === input.track;
  return { bands: sameQuestion ? latest.answer : NO_BANDS, pending };
}
