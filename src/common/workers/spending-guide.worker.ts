/* ==================================================
 * Spending Guide Worker
 *
 * Runs the guide's search off the main thread, so that
 * dragging a slider does not wait on it. It holds no
 * state: one request in, the guide for it out.
 * ================================================== */

import { spendingGuide, type GuideInput } from "../helpers/spending-guide";

self.onmessage = ({ data }: MessageEvent<GuideInput>) => {
  self.postMessage(spendingGuide(data));
};
