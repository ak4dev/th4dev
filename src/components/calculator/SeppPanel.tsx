/* ==================================================
 * SEPP Panel
 *
 * The two figures a SEPP check needs that the plan does
 * not already hold, and what the check says about each
 * account.
 *
 * The dollar limit, the age and the years to run appear
 * HERE and nowhere else. The info rows go into the PDF,
 * and a limit printed beside a balance and a rate can be
 * worked back to an age, so the report gets the verdict
 * alone.
 * ================================================== */

import {
  DEFAULT_FIRE_CURRENT_AGE,
  DEFAULT_SEPP_RATE,
  MAX_AGE,
  MAX_SEPP_RATE,
  MIN_AGE,
  MIN_VALUE,
} from "../../common/constants/app-constants";
import type { SliderKey } from "../../common/constants/app-constants";
import { formatCurrency } from "../../common/helpers/format";
import type { Lane } from "../../common/helpers/lane-model";
import type { SeppChecks } from "../../common/helpers/plan-checks";
import { MIN_SERIES_YEARS, type SeppCheck } from "../../common/helpers/sepp";
import type { SliderValues } from "../../common/types/types";
import { CautionNote } from "../ui/primitives";
import { HelperText, InvestmentSlider } from "./NumericInputs";

interface SeppPanelProps {
  lanes: readonly Lane[];
  checks: SeppChecks;
  sliders: SliderValues;
  updateSlider: (key: SliderKey, val: number) => void;
}

/**
 * How long the payments must stay level. "About", because the age is whole
 * years; but the five-year floor is a date that a day's shortfall misses.
 */
const term = (seriesYears: number): string =>
  seriesYears > MIN_SERIES_YEARS
    ? `about ${Number(seriesYears.toFixed(1))} years, until you reach 59½`
    : "five full years";

// The rate is named in the sentence: it is the one input that is a choice, and
// a payment too large at one permitted rate can be allowed at another
const verdict = (lane: Lane, check: SeppCheck, ratePct: number): string => {
  const draw = formatCurrency(lane.withdrawals[0]);
  const balance = formatCurrency(lane.balanceAtStart);
  const limit = formatCurrency(Math.floor(check.monthlyLimit));
  return check.over
    ? `Investment ${lane.id} draws ${draw} a month. By the IRS's three methods at ${ratePct}% interest, a SEPP on its ${balance} could pay at most about ${limit}, so payments this size would not qualify. A balance of about ${formatCurrency(check.balanceNeeded)} would support them.`
    : `Investment ${lane.id} draws ${draw} a month, within the ${limit} or so a SEPP on its ${balance} could pay at ${ratePct}% interest.`;
};

export default function SeppPanel({
  lanes,
  checks,
  sliders,
  updateSlider,
}: SeppPanelProps) {
  const ratePct = sliders.seppRate ?? DEFAULT_SEPP_RATE;
  return (
    <>
      <InvestmentSlider
        label="Current Age"
        // The FIRE panel edits the same figure under the same label
        name="SEPP Current Age"
        value={sliders.fireCurrentAge ?? DEFAULT_FIRE_CURRENT_AGE}
        min={MIN_AGE}
        max={MAX_AGE}
        onChange={(v) => updateSlider("fireCurrentAge", v)}
      />
      <InvestmentSlider
        label="SEPP Interest Rate (%)"
        value={ratePct}
        min={MIN_VALUE}
        max={MAX_SEPP_RATE}
        step={0.01}
        onChange={(v) => updateSlider("seppRate", v)}
      />
      {lanes.map((lane) => {
        const check = checks[lane.id];
        if (!check) {
          return (
            <HelperText key={lane.id}>
              Investment {lane.id} needs no SEPP:{" "}
              {lane.withdrawals.length === 0
                ? "it makes no regular withdrawals."
                : "its withdrawals begin at 59½ or later."}
            </HelperText>
          );
        }
        const detail = (
          <>
            {verdict(lane, check, ratePct)} The payments would have to stay
            level for {term(check.seriesYears)}.
            {check.breaks.length > 0 &&
              ` This plan would break that: ${check.breaks.join(" ")}`}
          </>
        );
        return check.over || check.breaks.length > 0 ? (
          <CautionNote key={lane.id}>{detail}</CautionNote>
        ) : (
          <HelperText key={lane.id}>{detail}</HelperText>
        );
      })}
      <HelperText>
        An estimate, not tax advice. It takes the highest of the three methods
        in IRS Notice 2022-6, for an IRA of your own and on that account's
        balance alone. The rate may be up to 5%, or 120% of the federal mid-term
        rate if that is higher; look the current one up on irs.gov. Breaking a
        SEPP brings back the 10% additional tax on every payment already taken,
        plus interest. Your age is left out of the PDF report.
      </HelperText>
    </>
  );
}
