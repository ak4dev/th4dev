/* ==================================================
 * Monte Carlo Worker
 *
 * Runs the simulation off the main thread, so that
 * dragging a slider does not wait on it. It holds no
 * state: one request in, the bands for it out.
 * ================================================== */

import { runMonteCarlo, type McInput } from "../helpers/lane-monte-carlo";

self.onmessage = ({ data }: MessageEvent<McInput>) => {
  self.postMessage(runMonteCarlo(data));
};
