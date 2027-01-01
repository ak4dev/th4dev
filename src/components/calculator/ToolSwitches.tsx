/* ==================================================
 * Tool Switches
 *
 * What the options panel switches on, and what Monte
 * Carlo adds beneath it. Both are memoized: together
 * they are nineteen switches, each with a popover for
 * its hint, and none of them has anything to say about
 * a slider being dragged.
 * ================================================== */

import { memo } from "react";
import { styled } from "../../../stitches.config";
import {
  MAX_VOLATILITY,
  MIN_VALUE,
  type SliderKey,
} from "../../common/constants/app-constants";
import { isRollover } from "../../common/helpers/lane-model";
import type { FeatureToggles, TogglesState } from "../../common/types/types";
import { HelperText, ToggleSection } from "../ui/primitives";
import { InvestmentSlider, ToggleSwitch } from "./NumericInputs";

/* ---------------- Styles ---------------- */

/** Below this the two volatility sliders no longer fit side by side */
const NARROW = "@media(max-width:480px)";

/** Fixed-width columns so toggle labels and switches align vertically */
// The options panel runs a notch smaller than the rest of the app: it is a
// dense two-column list of switches that the user sets once and then reads
// past, not something they work in. Scaled together rather than piecemeal -
// the switch, its label and the gaps all step down by about a tenth - so the
// column keeps its proportions instead of just crowding.
//
// Two abreast only where both fit: 150px is the longest single-word name with
// its info button and switch, and in less the switch covered the button.
const TogglesGrid = styled("div", {
  display: "grid",
  gap: "10px",
  gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
});

const SectionLabel = styled("span", {
  fontSize: "0.65rem",
  fontWeight: 600,
  color: "$label",
  textTransform: "uppercase",
  letterSpacing: "0.08em",
});

const VolatilityRow = styled("div", {
  display: "flex",
  gap: "1rem",
  alignItems: "flex-start",
  "& > *": { flex: 1 },
  [NARROW]: { flexDirection: "column", "& > *": { width: "100%" } },
});

/* ---------------- Toggles ---------------- */

/**
 * Every tool switch, with the one sentence its info button shows.
 *
 * The hints are drawn from what the app already documents about each tool -
 * the landing page's feature list and the engines' own comments - rather than
 * written fresh, so a switch cannot come to describe something the code stopped
 * doing. Each says what the tool CHANGES, not what it is called: "Fees" needs
 * no gloss, but "Indexed Spending" reads as a display option and is in fact
 * worth about 45% of a 30-year plan's ending balance.
 */
const TOOL_TOGGLES: [keyof FeatureToggles, string, string][] = [
  [
    "rollover",
    "Rollover",
    "Rolls A's ending balance into B at A's finish year, so B compounds on the larger base. Declined, not stretched, if A outlasts B.",
  ],
  [
    "fees",
    "Fees",
    "An annual percentage of the balance, charged every month on what is left after that month's withdrawal and growth. The panel reports the total paid.",
  ],
  [
    "portfolio",
    "Portfolio",
    "Splits the balance across a stock allocation, with live prices and the share price each holding must reach to keep pace.",
  ],
  [
    "monteCarlo",
    "Monte Carlo",
    "Replaces the plan line with a range: P10-P90 bands from randomised returns, plus each account's chance of running out.",
  ],
  [
    "fire",
    "FIRE",
    "The balance that sustains your annual expenses at a chosen withdrawal rate, and the age the plan reaches it.",
  ],
  [
    "scenarios",
    "Scenarios",
    "Saves the whole plan under a name, so several can be compared side by side and reloaded later.",
  ],
  [
    "budget",
    "Budget",
    "A monthly budget by category. Its total can be pushed into the withdrawal slider, and feeds FIRE's expenses.",
  ],
  [
    "cashflows",
    "Cashflows",
    "Income and expenses with dates: a pension, Social Security, school fees, a house sale. Income pays for the withdrawal first, so the investment sells less.",
  ],
  [
    "spendingGuide",
    "Spending Guide",
    "The withdrawal with the chance of lasting you choose, and the balances at which to cut or raise it. Also sets the rule: a fixed sum, or a share of the balance.",
  ],
  [
    "taxes",
    "Taxes",
    "One flat rate on every dollar drawn. The withdrawal figures then show what you SPEND; the plan sells more to deliver it.",
  ],
  [
    "spendingKeepsPace",
    "Indexed Spending",
    "The fixed withdrawal becomes a today's-dollars figure that rises with inflation. Worth about 45% of a 30-year ending balance.",
  ],
  [
    "sepp",
    "SEPP Limit",
    "Checks withdrawals before 59½ against the most the IRS's equal-payment rule could allow, and names anything in the plan that would break it.",
  ],
  [
    "earlyAccess",
    "Early Access",
    "Draws on an account before its withdrawals begin, from Roth contributions and from conversions once each has aged five years.",
  ],
];

/* ---------------- Components ---------------- */

type UpdateToggle = <K extends keyof TogglesState>(
  key: K,
  val: TogglesState[K],
) => void;

/** The two core switches and, in advanced mode, one for every tool */
export const ToolSwitches = memo(function ToolSwitches({
  toggles,
  rolloverApplied,
  rolloverAtEnd,
  updateToggle,
}: {
  toggles: TogglesState;
  /** Whether the rollover that is switched on can actually happen */
  rolloverApplied: boolean;
  /** Whether it happens as B ends too, which leaves B no time to grow on it */
  rolloverAtEnd: boolean;
  updateToggle: UpdateToggle;
}) {
  return (
    <ToggleSection>
      <SectionLabel>Core</SectionLabel>
      <TogglesGrid>
        <ToggleSwitch
          label="Advanced"
          hint="Unlocks Investment B, contributions, withdrawals and every tool below. Off stops them running, not just showing; your settings are kept."
          checked={toggles.advanced}
          onCheckedChange={(v) => updateToggle("advanced", v)}
        />
        {/* Display-only, and now genuinely so: it re-reads the same
            stored nominal plan in today's dollars. It used to re-solve
            each lane against the converted target and write the solved
            levers back, so a look at the real figures moved the user's
            withdrawal. buildLane's displayTarget does the conversion. */}
        <ToggleSwitch
          label="Inflated"
          hint="Shows every figure in today's dollars rather than the cash the plan will hold. Display only: it moves no input."
          checked={toggles.showInflation}
          onCheckedChange={(v) => updateToggle("showInflation", v)}
        />
      </TogglesGrid>

      {toggles.advanced && (
        <>
          <SectionLabel>Tools</SectionLabel>
          <TogglesGrid>
            {TOOL_TOGGLES.map(([key, label, hint]) => (
              <ToggleSwitch
                key={key}
                label={label}
                hint={hint}
                checked={toggles[key]}
                onCheckedChange={(v) => updateToggle(key, v)}
              />
            ))}
          </TogglesGrid>
          {isRollover(toggles) && !rolloverApplied && (
            <HelperText>
              Rollover is on but cannot land: Investment A finishes after
              Investment B's horizon ends, so there is no B left to roll into.
              Shorten A's Years or lengthen B's.
            </HelperText>
          )}
          {rolloverAtEnd && (
            <HelperText>
              Rollover lands on the last day: Investment B ends when A does, so
              the two run side by side and A's money never grows in B. Shorten
              A's Years or lengthen B's.
            </HelperText>
          )}
        </>
      )}
    </ToggleSection>
  );
});

/**
 * How the simulation is run, and what its settings mean. The Spending Guide
 * simulates the same markets, so it shows these too; the settings and the
 * sentences that are about the cone are for Monte Carlo alone.
 */
export const MonteCarloSettings = memo(function MonteCarloSettings({
  cone,
  volatilityA,
  volatilityB,
  returnModel,
  mode,
  updateSlider,
  updateToggle,
}: {
  /** Whether a cone is being drawn from these markets */
  cone: boolean;
  volatilityA: number;
  volatilityB: number;
  returnModel: TogglesState["returnModel"];
  mode: TogglesState["monteCarloMode"];
  updateSlider: (key: SliderKey, val: number) => void;
  updateToggle: UpdateToggle;
}) {
  return (
    <ToggleSection>
      {/* min is MIN_VALUE, like every other slider: zero
          volatility is the one setting that collapses the cone onto
          the plan line, which is both the engine's parity contract
          with the deterministic calculator and the most useful thing
          a reader can do to sanity-check a chart. A stored 0 was
          always legal; only the control forbade it. */}
      <VolatilityRow>
        <InvestmentSlider
          label="Volatility A (σ %)"
          value={volatilityA}
          min={MIN_VALUE}
          max={MAX_VOLATILITY}
          onChange={(v) => updateSlider("volatilityA", v)}
        />
        <InvestmentSlider
          label="Volatility B (σ %)"
          value={volatilityB}
          min={MIN_VALUE}
          max={MAX_VOLATILITY}
          onChange={(v) => updateSlider("volatilityB", v)}
        />
      </VolatilityRow>
      <ToggleSwitch
        label="Return model"
        hint="Clustered puts bad years in runs, as 2000-02 and 2008-09 did, which is what empties a portfolio being drawn down. Independent draws each year alone."
        suffix={returnModel === "clustered" ? "Clustered" : "Independent"}
        checked={returnModel === "clustered"}
        onCheckedChange={(v) =>
          updateToggle("returnModel", v ? "clustered" : "normal")
        }
      />
      {cone && (
        <>
          <ToggleSwitch
            label="Monte Carlo mode"
            hint="Combined draws one cone for A and B summed; Individual draws a cone per account."
            suffix={mode === "combined" ? "Combined" : "Individual"}
            checked={mode === "individual"}
            onCheckedChange={(v) =>
              updateToggle("monteCarloMode", v ? "individual" : "combined")
            }
          />
          <HelperText>
            The return rate is the average annual return, so the simulated
            median sits a little below the plan line: compounding a volatile
            return loses ground to compounding a steady one. The same inputs
            always draw the same cone.
          </HelperText>
        </>
      )}
      <HelperText>
        Clustered is the default: bad years arrive in runs, the way 1973–74,
        2000–02 and 2008–09 did, which is what actually empties a portfolio
        being drawn down. Independent makes every year a fresh coin toss. Both
        keep the average return and the volatility above exactly as set, at
        every horizon — what changes is when the bad years arrive and how deep
        the worst of them go.
      </HelperText>
      <HelperText>
        σ is the spread of the annual rate the plan compounds monthly, so the
        calendar years it produces are about 1.1× as wide — at a 10% return, σ
        18 gives years averaging 12.1% with a 20-point spread, which is the US
        large-cap record. Set σ to 0 to collapse the cone onto the plan line.
      </HelperText>
    </ToggleSection>
  );
});
