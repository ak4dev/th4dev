/* ==================================================
 * Lane Context
 *
 * The stored state lanes are built from, for a test that
 * states only what its plan changes.
 * ================================================== */

import type {
  InputValues,
  SliderValues,
  TogglesState,
} from "../../../types/types";
import type { Cashflow } from "../../cashflow-manager";
import type { LaneContext } from "../../lane-model";
import {
  DEFAULT_INPUTS,
  DEFAULT_SLIDERS,
  DEFAULT_TOGGLES,
} from "../../state-manager";

/** The spending rule is a setting of the guide, so it takes both switches */
export const SHARE_OF_BALANCE = {
  spendingGuide: true,
  dynamicWithdrawal: true,
};

/** The app's defaults with the given values over them */
export const laneContext = ({
  sliders = {},
  inputs = {},
  toggles = {},
  cashflows = [],
}: {
  sliders?: Partial<SliderValues>;
  inputs?: Partial<InputValues>;
  toggles?: Partial<TogglesState>;
  cashflows?: readonly Cashflow[];
} = {}): LaneContext => ({
  sliders: { ...DEFAULT_SLIDERS, ...sliders },
  inputs: { ...DEFAULT_INPUTS, ...inputs },
  toggles: { ...DEFAULT_TOGGLES, ...toggles },
  cashflows,
});
