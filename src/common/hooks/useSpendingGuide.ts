import {
  spendingGuide,
  type Guide,
  type GuideInput,
} from "../helpers/spending-guide";
import { useWorkerAnswer, type Answered } from "./useWorkerAnswer";

const spawn = () =>
  new Worker(new URL("../workers/spending-guide.worker.ts", import.meta.url), {
    type: "module",
  });

/**
 * The guide `input` asks for (see useWorkerAnswer), in a worker of its own: it
 * costs several times what the cone does, and the cone should not wait for it.
 *
 * The last answer is handed back with its question while the next is worked
 * out, so what is on screen always describes one plan and not a mix of two.
 */
export const useSpendingGuide = (
  input: GuideInput | null,
): { latest: Answered<GuideInput, Guide> | null; pending: boolean } =>
  useWorkerAnswer(input, spendingGuide, spawn);
