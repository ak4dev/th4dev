/* ==================================================
 * Investment Calculator Component
 * ================================================== */
import { memo, useCallback, useDeferredValue, useMemo } from "react";
import type { Dispatch, SetStateAction } from "react";
import * as Popover from "@radix-ui/react-popover";
import { addMonths } from "date-fns/addMonths";
import { differenceInCalendarMonths } from "date-fns/differenceInCalendarMonths";
import { styled, keyframes } from "../../stitches.config";
import {
  planAnchor,
  toMonths,
} from "../common/helpers/investment-growth-calculator";
import { formatCurrency, formatRisk } from "../common/helpers/format";
import {
  buildLanes,
  isDynamic,
  isRollover,
  isTool,
  solveLaneTarget,
  type Lane,
} from "../common/helpers/lane-model";
import { guideInput, guideSimulates } from "../common/helpers/spending-guide";
import { planCaveats, seppChecks } from "../common/helpers/plan-checks";
import type { SeppCheck } from "../common/helpers/sepp";
import {
  CautionNote,
  PanelContainer,
  ToggleSection,
  focusRing,
} from "./ui/primitives";
import {
  guideMetrics,
  planAssumptions,
  type PdfKeyValue,
} from "../common/helpers/pdf-report-data";
import DateAmountTable from "./date-amount-table";
import { InvestmentLineChart } from "./investment-line-chart";
import PortfolioPanel from "./portfolio/PortfolioPanel";
import { portfolioLane } from "./portfolio/portfolio-lane";
import LanePanel from "./calculator/LanePanel";
import SeppPanel from "./calculator/SeppPanel";
import SpendingGuidePanel from "./calculator/SpendingGuidePanel";
import { InvestmentSlider } from "./calculator/NumericInputs";
import { MonteCarloSettings, ToolSwitches } from "./calculator/ToolSwitches";
import FirePanel from "./fire/FirePanel";
import ScenarioPanel from "./scenarios/ScenarioPanel";
import PdfExportButton from "./export/PdfExportButton";
import BudgetPanel from "./budget/BudgetPanel";
import CashflowPanel from "./cashflows/CashflowPanel";
import type { BudgetItem } from "../common/helpers/budget-manager";
import type { Cashflow } from "../common/helpers/cashflow-manager";
import { datedTotals } from "../common/helpers/plan-flows";
import type { ScenarioSnapshot } from "../common/helpers/scenario-manager";
import {
  DEFAULT_INFLATION_RATE,
  DEFAULT_FIRE_ANNUAL_EXPENSES,
  DEFAULT_FIRE_SWR,
  DEFAULT_FIRE_CURRENT_AGE,
  DEFAULT_FIRE_RETIREMENT_AGE,
  DEFAULT_SEPP_RATE,
  DEFAULT_GUIDE_TARGET,
  DEFAULT_GUIDE_CUT,
  DEFAULT_GUIDE_RAISE,
  MAX_INFLATION_RATE,
  DEFAULT_VOLATILITY,
  MONTE_CARLO_SEED,
  MIN_VALUE,
} from "../common/constants/app-constants";
import type {
  InputKey,
  OptionalSliderKey,
  SliderKey,
} from "../common/constants/app-constants";
import {
  resolveMcMode,
  toMcParams,
  type McInput,
} from "../common/helpers/lane-monte-carlo";
import { useJsonMemo } from "../common/hooks/useJsonMemo";
import { useMonteCarlo } from "../common/hooks/useMonteCarlo";
import { useSpendingGuide } from "../common/hooks/useSpendingGuide";
import type { PercentileBand } from "../common/helpers/monte-carlo";
import { clampSlider } from "../common/helpers/state-manager";
import type { PortfolioHolding } from "../common/types/portfolio-types";
import type {
  InputValues,
  PlanInputs,
  SliderValues,
  TH4State,
  TogglesState,
} from "../common/types/types";

/* ---------------- Styles & Animations ---------------- */
const fadeInUp = keyframes({
  "0%": { opacity: 0, transform: "translateY(6px)" },
  "100%": { opacity: 1, transform: "translateY(0)" },
});
/**
 * Below this the panel is narrower than two switches, or two totals, side by
 * side. Held to two columns, they pushed every panel past the page's frame.
 */
const NARROW = "@media(max-width:480px)";

const Container = styled("main", {
  backgroundColor: "$background",
  color: "$foreground",
  fontFamily: "$body",
  minHeight: "100vh",
  padding: "24px",
  borderRadius: "16px",
  border: "2px solid $cyan",
  transition: "border-color 0.3s ease",
  [NARROW]: { padding: "12px" },
});
/** The page's own heading, for a reader who navigates by them */
const PageHeading = styled("h1", {
  position: "absolute",
  width: "1px",
  height: "1px",
  overflow: "hidden",
  clipPath: "inset(50%)",
  whiteSpace: "nowrap",
});
const Grid = styled("div", {
  display: "grid",
  gap: "24px",
  gridTemplateColumns: "1fr",
  "@media(min-width:1024px)": { gridTemplateColumns: "1fr 1fr 1fr" },
});
const AmountsGrid = styled("div", {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: "24px",
  marginTop: "24px",
  [NARROW]: { gridTemplateColumns: "1fr", gap: "12px" },
});
/**
 * The totals box IS the popover trigger rather than a <div> inside one: a
 * <button> may not contain a <div>, the wrapper drew UA button chrome around
 * the styled box, and the hover/cursor styling belonged on the element the
 * user actually activates. `all: unset` clears that chrome, so the three
 * properties it also clears are restored explicitly.
 */
const AmountBox = styled(Popover.Trigger, {
  all: "unset",
  boxSizing: "border-box",
  display: "block",
  width: "100%",
  backgroundColor: "$currentLine",
  color: "$foreground",
  borderRadius: "8px",
  padding: "12px 16px",
  fontWeight: 600,
  fontSize: "1.25rem",
  textAlign: "center",
  boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
  cursor: "pointer",
  transition: "all 0.2s ease",
  "&:hover": { boxShadow: "0 6px 16px rgba(0,0,0,0.25)" },
  ...focusRing,
});
/** Which account a total is, how far out, and in which dollars */
const AmountCaption = styled("span", {
  display: "block",
  marginTop: "2px",
  fontSize: "0.75rem",
  fontWeight: 500,
  color: "$label",
});
const PopoverContent = styled(Popover.Content, {
  backgroundColor: "$currentLine",
  color: "$foreground",
  borderRadius: "12px",
  padding: "16px",
  minWidth: "200px",
  boxShadow: "0 8px 24px rgba(0,0,0,0.3)",
  animation: `${fadeInUp.toString()} 0.2s ease`,
});
const Caveats = styled("div", {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  marginTop: "20px",
});
const InfoGrid = styled("div", {
  display: "grid",
  gap: "8px",
  gridTemplateColumns: "1fr",
  marginTop: "16px",
});
const InfoRow = styled("div", {
  display: "flex",
  justifyContent: "space-between",
  fontSize: "0.875rem",
  fontWeight: 500,
  color: "$label",
});
/* ---------------- Info Panel Rows ---------------- */

const InfoRows = memo(function InfoRows({ items }: { items: PdfKeyValue[] }) {
  return (
    <InfoGrid>
      {items.map((item) => (
        <InfoRow key={item.label}>
          <span>{item.label}:</span>
          <span>{item.value}</span>
        </InfoRow>
      ))}
    </InfoGrid>
  );
});

// Fractional year offsets are converted to whole months so partial years
// (e.g. 10.5) render the correct mid-year date.
//
// All three take the plan's anchor rather than reading the clock: they used
// to call `new Date()` once apiece, so a row printed either side of midnight
// could disagree with the matrix dates and with the row above it.
const dateAfterMonths = (today: Date, months: number): string =>
  addMonths(today, months).toDateString();
const dateAfterYears = (today: Date, years: number): string =>
  dateAfterMonths(today, Math.round(years * 12));
const yearsFromToday = (today: Date, d: Date): number =>
  differenceInCalendarMonths(d, today) / 12;

const hasIncome = (l: Lane): boolean =>
  l.plan.cashflows?.some((c) => c.kind === "income") ?? false;

/**
 * What a plan actually paid, per month, in NOMINAL dollars - which is what
 * the schedule records whichever display mode the panel is in.
 *
 * The last payment before the money ran out is the BALANCE, not the amount the
 * plan asked for, so it is stripped: leaving it in prints a dying gasp of $107
 * as the bottom of what reads like a policy range. Both callers below share
 * this so that the range means the same thing in both rows - they did not, and
 * the fixed one printed the gasp while the dynamic one filtered it.
 *
 * A month that dated income pays for in full is one the account paid nothing
 * in, and the bottom of the range. Dropped as a month with no withdrawal, it
 * left "$1" there: the last dollar a rising pension had yet to cover.
 */
const paidRange = (l: Lane): number[] => {
  const covered = hasIncome(l);
  const beforeRunningDry = l.calc
    .getWithdrawalSchedule()
    .slice(toMonths(l.plan.withdrawalStartYear), l.calc.getDepletedAtMonth())
    .filter((m) => m > 0 || covered);
  return beforeRunningDry.length > 0 ? beforeRunningDry : l.withdrawals;
};

/** Early draws paid in full; the month they first fell short pays only what was left */
const earlyPaid = (l: Lane): number[] => {
  const inFull = l.calc
    .getEarlyDrawSchedule()
    .slice(0, l.calc.getEarlyShortAtMonth())
    .filter((m) => m > 0);
  return inFull.length > 0 ? inFull : l.earlyDraws;
};

/** "$X/mo", or "$X–$Y/mo" where the two ends differ */
const moRange = (values: number[]): string => {
  const low = formatCurrency(Math.min(...values));
  const high = formatCurrency(Math.max(...values));
  return low === high ? `${low}/mo` : `${low}–${high}/mo`;
};

/**
 * What a tax leaves the user out of a range that LEFT the portfolio.
 *
 * Both rows below print a drawn figure, so both owe the reader the other half
 * of it. Without this the dynamic row was byte-identical at 0% and at 40% tax:
 * a percentage-of-balance rate is deliberately not grossed up, so nothing in
 * the drawn figure moved, and the row never named what was actually spendable.
 */
const spendableNote = (l: Lane, paid: number[]): string[] => {
  const tax = l.plan.withdrawalTaxPct ?? 0;
  if (!tax) return [];
  return [`${moRange(paid.map((m) => m * (1 - tax / 100)))} spendable`];
};

/**
 * The word below is "drawn", never "gross": the "Growth covers draw from" row
 * in the same panel already prints "$X/mo gross" for a growth figure, where
 * gross means before fees and inflation. Two orthogonal senses of one word in
 * one info panel is how a reader ends up confidently misreading both.
 *
 * The two ends of a policy's range each moved in meaning once the floor and
 * the ceiling became inflation-indexed: a floor equal to the ceiling still
 * spans a range, because both rise with inflation. So the range collapses to a
 * single figure only when the policy never moved, and the notes say why.
 */
const dynamicWithdrawalRange = (
  l: Lane,
  { ratePct }: NonNullable<PlanInputs["dynamicWithdrawal"]>,
): string => {
  const paid = paidRange(l);
  const notes = [`${ratePct}% of balance`];
  // A binding ceiling has turned the policy into a fixed withdrawal, and the
  // default ceiling is the slider span rather than a figure anyone picked, so
  // the row says so instead of printing a flat number that looks like a policy
  if (l.ceilingBinds) notes.push("held at the ceiling");
  if (l.plan.inflationPct > 0) notes.push("floor and ceiling indexed");
  notes.push(...spendableNote(l, paid));
  return `${moRange(paid)} drawn nominal (${notes.join(", ")})`;
};

/**
 * What a FIXED withdrawal actually costs the portfolio, and what reaches the
 * user, once tax and indexed spending have had their say.
 */
const fixedWithdrawalRange = (l: Lane): string => {
  if (l.withdrawals.length === 0) return "N/A";
  const paid = paidRange(l);
  const notes = [`${formatCurrency(l.plan.monthlyWithdrawal)}/mo spendable`];
  if (hasIncome(l)) notes.push("net of income");
  if (l.plan.spendingKeepsPace) notes.push("indexed");
  return `${moRange(paid)} drawn nominal (${notes.join(", ")})`;
};

/** What the dated items come to, so that one entered wrong shows as a total */
const cashflowRow = (l: Lane): PdfKeyValue[] => {
  if (!l.plan.cashflows) return [];
  const { income, expense } = datedTotals(l.plan);
  const totals = [
    ...(income > 0 ? [`${formatCurrency(income)} in`] : []),
    ...(expense > 0 ? [`${formatCurrency(expense)} out`] : []),
  ];
  return [
    {
      label: `(${l.id}) Cashflows`,
      value: `${totals.join(", ")} (nominal, whole plan)`,
    },
  ];
};

/** What early access paid, when it first could not, and what converting cost */
const earlyAccessRows = (l: Lane, today: Date): PdfKeyValue[] => {
  if (!l.plan.earlyAccess) return [];
  const shortAt = l.calc.getEarlyShortAtMonth();
  const tax = l.calc.getConversionTax();
  return [
    {
      label: `(${l.id}) Early Draws`,
      value:
        l.earlyDraws.length > 0
          ? `${moRange(earlyPaid(l))} drawn nominal${l.plan.spendingKeepsPace ? " (indexed)" : ""}`
          : "None reachable",
    },
    {
      // Not "Runs Out": the account can be full and the money still waiting
      label: `(${l.id}) Early Draws Fall Short`,
      value:
        shortAt === undefined
          ? "Not before withdrawals start"
          : `From ${dateAfterMonths(today, shortAt)} (plan line)`,
    },
    ...(tax > 0
      ? [{ label: `(${l.id}) Conversion Tax`, value: formatCurrency(tax) }]
      : []),
  ];
};

/**
 * The SEPP verdict for the info panel and the PDF, in words. No limit, age or
 * end date: see SeppPanel, which is the only place those are shown.
 */
const seppRow = (l: Lane, check: SeppCheck | undefined): PdfKeyValue[] =>
  check
    ? [
        {
          label: `(${l.id}) SEPP Check`,
          value: check.over
            ? "Above the estimated limit"
            : check.breaks.length > 0
              ? "Within the limit, but the plan would break the series"
              : "Within the estimated limit",
        },
      ]
    : [];

/**
 * Percentile summary of one band set at its horizon.
 *
 * These three rows describe ONE POOL - the portfolio the band set was drawn
 * on - and nothing else is allowed to share their label. The depletion figure
 * used to, and that was the whole defect: in combined mode "(A+B) Chance of
 * Running Out" sat under "(A+B) 10th Percentile" while measuring something
 * else entirely (see ruinRows). On a plan whose first lane draws 9% a year
 * beside a second lane that only saves, the two rows read as one story about
 * one pot and were in fact a statement about the small lane's survival next
 * to a percentile made almost entirely of the large lane's money.
 */
const mcRows = (label: string, bands: PercentileBand[]): PdfKeyValue[] => {
  const last = bands.at(-1);
  if (!last) return [];
  return [
    { label: `(${label}) Median Outcome`, value: formatCurrency(last.p50) },
    // A percentile is the boundary of a decile, not the outcome of it:
    // "Worst 10%: $X" reads as "the bad case is $X" when in fact one path in
    // ten ends below X. The gloss goes in the value column, which has room.
    {
      label: `(${label}) 90th Percentile`,
      value: `${formatCurrency(last.p90)} (1 in 10 end above)`,
    },
    {
      label: `(${label}) 10th Percentile`,
      // A P10 of exactly $0 is the one case where "1 in 10 end below" is not
      // just imprecise but backwards: nothing ends below zero, so the gloss
      // reads as "one in ten do badly" for a plan where far more than one in
      // ten ended with nothing at all. It understated the share by over four
      // times on the plan this was found on - 42.8% ending broke, printed
      // beside a figure that implied 10%. Where the decile boundary has hit
      // the floor, the honest statement is the measured share itself - of
      // THIS pool, at the horizon (emptyPct). The depletion figure is not that:
      // it counts either account having ever run dry, and printed "66% end
      // with nothing" for a pair whose 25th percentile was $36,000.
      value:
        last.p10 <= 0
          ? `${formatCurrency(0)} (${formatRisk(last.emptyPct)} end with nothing)`
          : `${formatCurrency(last.p10)} (1 in 10 end below)`,
    },
  ];
};

/**
 * The depletion rows, which describe ACCOUNTS and say which ones.
 *
 * Four rules, each of them the answer to a way the old single row misled:
 *
 * 1. Every row names the pool it measures. A per-account figure carrying the
 *    portfolio's label is the defect this whole block exists to close.
 * 2. A row is printed only for an account that actually withdraws. One that
 *    never spends cannot run dry, and "0%" there is an answer to a question
 *    nobody asked - the rule the percentile block has always followed.
 * 3. The roll-up is printed only when BOTH accounts spend. When one of them
 *    does, any-account ruin IS that account's ruin, and printing "(A) 21%",
 *    "(B) 0%", "(A or B) 21%" is three rows for one fact.
 * 4. A ROLLOVER is reported differently, because after the roll there are no
 *    longer two accounts to break down: lane B has become the whole portfolio
 *    and a "(B)" row would sit under "(Portfolio)" percentiles describing the
 *    same money by a different name - while latching a failure its own $20,000
 *    side pot had eighteen years before the roll refunded it. So a rollover
 *    prints the union under the portfolio's own name, plus the one
 *    decomposition that stays meaningful: whether the bridge account ran dry
 *    before it could roll.
 *
 * "(A or B)" against "(A+B)" is a two-character difference, so the roll-up
 * sits directly beneath its two components rather than beside the summed
 * percentiles, and its value column spells the distinction out in words.
 */
interface RuinLane {
  id: string;
  withdrawing: boolean;
}

const ruinRows = (
  bands: PercentileBand[],
  lanes: RuinLane[],
  rollover?: { today: Date; month: number },
): PdfKeyValue[] => {
  const last = bands.at(-1);
  if (!last) return [];
  const [a, b] = lanes;
  const legs = last.legDepletion;
  // A single-lane band set has no accounts to break down: the portfolio and
  // the account are the same thing, so the plain figure is already correct.
  //
  // Where a breakdown IS present but only one lane was named, the account's
  // own leg is read rather than the union. Belt and braces: the caller is
  // meant to hand over every lane a portfolio band set was built from, and a
  // mis-sized list is exactly how the union came to be printed under one
  // account's name before. It cannot happen twice for the same reason.
  if (!legs || !b) {
    return a?.withdrawing
      ? [
          {
            label: `(${a.id}) Chance of Running Out`,
            value: formatRisk(legs ? legs.a : last.depletedPct),
          },
        ]
      : [];
  }
  if (rollover) {
    return [
      ...(a.withdrawing
        ? [
            {
              label: `(${a.id}) Runs Dry Before Rollover`,
              value: `${formatRisk(legs.a)} (by ${dateAfterMonths(rollover.today, rollover.month)})`,
            },
          ]
        : []),
      ...(a.withdrawing || b.withdrawing
        ? [
            {
              label: "(Portfolio) Chance of Running Out",
              value: `${formatRisk(last.depletedPct)} (either account, not the total)`,
            },
          ]
        : []),
    ];
  }
  const perLeg = [[a, legs.a] as const, [b, legs.b] as const].flatMap(
    ([lane, leg]) =>
      lane.withdrawing
        ? [
            {
              label: `(${lane.id}) Chance of Running Out`,
              value: formatRisk(leg),
            },
          ]
        : [],
  );
  return [
    ...perLeg,
    ...(a.withdrawing && b.withdrawing
      ? [
          {
            label: `(${a.id} or ${b.id}) Chance of Running Out`,
            value: `${formatRisk(last.depletedPct)} (either account, not the total)`,
          },
        ]
      : []),
  ];
};

/* ---------------- Types ---------------- */

interface InvestmentCalculatorModernProps {
  sliders: SliderValues;
  setSliders: Dispatch<SetStateAction<SliderValues>>;
  inputs: InputValues;
  setInputs: Dispatch<SetStateAction<InputValues>>;
  toggles: TogglesState;
  setToggles: Dispatch<SetStateAction<TogglesState>>;
  stockApiUrl: string;
  stockHoldings: PortfolioHolding[];
  setStockHoldings: Dispatch<SetStateAction<PortfolioHolding[]>>;
  budgetItems: BudgetItem[];
  setBudgetItems: Dispatch<SetStateAction<BudgetItem[]>>;
  cashflows: Cashflow[];
  setCashflows: Dispatch<SetStateAction<Cashflow[]>>;
  scenarios: ScenarioSnapshot[];
  setScenarios: Dispatch<SetStateAction<ScenarioSnapshot[]>>;
  /**
   * The plan a scenario snapshot is taken of, and the load that applies one.
   *
   * Both come from App, which is the one owner of the state SHAPE. This
   * component used to assemble its own copy of the snapshot and its own copy
   * of the load path, each a subset of App's, and each free to fall behind it
   * whenever a field was added: two components deciding what a plan consists
   * of is the seam that lets them disagree about it.
   */
  currentState: TH4State;
  onLoadScenario: (state: TH4State) => void;
}

/* ---------------- Main Component ---------------- */
export default function InvestmentCalculatorModern({
  sliders,
  setSliders,
  inputs,
  setInputs,
  toggles,
  setToggles,
  stockApiUrl,
  stockHoldings,
  setStockHoldings,
  budgetItems,
  setBudgetItems,
  cashflows,
  setCashflows,
  scenarios,
  setScenarios,
  currentState,
  onLoadScenario,
}: InvestmentCalculatorModernProps) {
  // Every write goes through the same range the import gate applies, so a
  // panel cannot store a value that a later reload would quietly replace:
  // Budget's "Set Withdrawal" and its FIRE feed both push raw totals in here.
  //
  // These all keep one identity for the life of the component: each reads
  // only its own setter, and every one of them is handed to a panel as a
  // prop, so rebuilding them on each render would defeat any memo below.
  const updateSlider = useCallback(
    (key: SliderKey, val: number) =>
      setSliders((prev) => ({ ...prev, [key]: clampSlider(key, val) })),
    [setSliders],
  );
  // Only for a slider whose ABSENCE is a setting: an unset contribution-stop
  // year follows the Years slider, and no number can say that
  const clearSlider = useCallback(
    (key: OptionalSliderKey) =>
      setSliders((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      }),
    [setSliders],
  );
  const updateInput = useCallback(
    (key: InputKey, val: string) =>
      setInputs((prev) => ({ ...prev, [key]: val })),
    [setInputs],
  );
  const updateToggle = useCallback(
    <K extends keyof TogglesState>(key: K, val: TogglesState[K]) =>
      setToggles((prev) => ({ ...prev, [key]: val })),
    [setToggles],
  );
  /* ---------------- Lanes ---------------- */

  // THE clock this whole screen is planned against, read once when the
  // calculator mounts. Both lanes' engines and every date the info panel
  // prints are handed this one value, so a render cannot straddle midnight
  // and describe two different todays; and because it is local midnight, the
  // same plan stamps the same dates all day.
  //
  // Deliberately not a hook that ticks: re-anchoring mid-session would move
  // rows under a reader who changed nothing, in a tool that is reloaded
  // anyway. Mount-scoped is the correct lifetime.
  const today = useMemo(() => planAnchor(), []);

  // Memoized on the state objects themselves rather than on the ~30 slider and
  // input values they hold: App replaces each of them immutably, so their
  // identities already stand still across an unrelated render, and a list of
  // primitives would be silently wrong the day a slider key is added.
  const {
    A: laneA,
    B: laneB,
    rolloverApplied,
  } = useMemo(
    () => buildLanes({ sliders, inputs, toggles, cashflows }, today),
    [sliders, inputs, toggles, cashflows, today],
  );
  const lanes = useMemo(
    () => (toggles.advanced ? [laneA, laneB] : [laneA]),
    [toggles.advanced, laneA, laneB],
  );

  /* ---------------- Monte Carlo Simulation ---------------- */

  const mcMode = resolveMcMode(toggles);

  // The seed is a constant, so the bands are a pure function of the inputs:
  // the same plan draws the same cone on every load and in every export.
  //
  // With the tool off there is no input at all. The parameters used to be
  // stringified and parsed on every render either way, and runMonteCarlo
  // answered with a fresh pair of empty arrays, which broke the identity of
  // every prop downstream of it.
  const mcLanes = {
    a: toMcParams(laneA, {
      volatility: sliders.volatilityA ?? DEFAULT_VOLATILITY,
      seed: MONTE_CARLO_SEED,
      returnModel: toggles.returnModel,
    }),
    b: toMcParams(laneB, {
      volatility: sliders.volatilityB ?? DEFAULT_VOLATILITY,
      seed: MONTE_CARLO_SEED,
      returnModel: toggles.returnModel,
    }),
  };
  const mcInput = useJsonMemo<McInput | null>(
    mcMode === "off"
      ? null
      : {
          ...mcLanes,
          mode: mcMode,
          // The Inflated toggle, named. It rides on the INPUT rather than
          // inside the params so the memo re-runs when it flips, and so the
          // engine still never sees a display flag.
          track: laneA.track,
        },
  );
  const {
    bands: { mcBandsA, mcBandsB },
    pending: simulating,
  } = useMonteCarlo(mcInput);

  /* ---------------- Spending Guide ---------------- */

  const guideTarget = sliders.guideTarget ?? DEFAULT_GUIDE_TARGET;
  const guideCut = sliders.guideCut ?? DEFAULT_GUIDE_CUT;
  const guideRaise = sliders.guideRaise ?? DEFAULT_GUIDE_RAISE;
  const chances = { target: guideTarget, cut: guideCut, raise: guideRaise };
  const { latest: guide, pending: guiding } = useSpendingGuide(
    useJsonMemo(guideInput({ A: laneA, B: laneB }, mcLanes, toggles, chances)),
  );

  /* ---------------- Target Value Handlers ---------------- */

  /**
   * Commits the lane's goal along with the fixed withdrawal that reaches it,
   * where the mode offers one, atomically. The decision itself is
   * solveLaneTarget's, in lane-model; this is the state write it produces.
   * No other slider is ever part of it.
   */
  const solveTarget = useCallback(
    (lane: Lane, target: number) => {
      const solved = solveLaneTarget(lane, target, toggles);
      // Through the same range the import gate applies, like every other
      // write here: a goal typed past the sanity limit must not come back
      // from a reload as a different number
      setSliders((prev) => ({
        ...prev,
        ...Object.fromEntries(
          Object.entries(solved).map(([key, value]) => [
            key,
            clampSlider(key as SliderKey, value),
          ]),
        ),
      }));
    },
    [toggles, setSliders],
  );

  // One handler per lane instead of a closure built during render, so a panel
  // is handed the same function until its own lane changes.
  const handleTargetA = useCallback(
    (target: number) => solveTarget(laneA, target),
    [solveTarget, laneA],
  );
  const handleTargetB = useCallback(
    (target: number) => solveTarget(laneB, target),
    [solveTarget, laneB],
  );

  /* ---------------- Plan Checks ---------------- */

  const currentAge = sliders.fireCurrentAge ?? DEFAULT_FIRE_CURRENT_AGE;
  const seppRate = sliders.seppRate ?? DEFAULT_SEPP_RATE;
  const sepp = useMemo(
    () =>
      seppChecks(
        lanes,
        toggles,
        { currentAge, ratePct: seppRate },
        rolloverApplied ? laneA.plan.yearsOfGrowth : undefined,
      ),
    [lanes, toggles, currentAge, seppRate, rolloverApplied, laneA],
  );
  const caveats = useMemo(
    () => planCaveats(lanes, toggles, today, sepp),
    [lanes, toggles, today, sepp],
  );

  /* ---------------- Info Panel ---------------- */

  // Every row the panel prints, all of which the PDF takes as its metrics.
  // Rebuilt only when a lane, a toggle or a fresh set of bands actually
  // changes it.
  const infoItems = useMemo<PdfKeyValue[]>(() => {
    const laneRows = (l: Lane): PdfKeyValue[] => {
      const { id, plan: p } = l;
      const stop = p.contributionStopYear;
      const withdrawing = l.withdrawals.length > 0;
      // The contribution twin of `withdrawing`: what the plan actually pays
      // in, not what its stop year says it would pay in if it paid anything
      const contributing = p.monthlyContribution > 0;
      const depletedAt = l.calc.getDepletedAtMonth();
      // Re-derived from the plan on every render (see Lane.targetCapped), so
      // it is never a stale memory of an earlier solve: the withdrawal sits
      // at the bound that would help and the plan still misses the goal
      const capped = l.targetCapped ? " (capped)" : "";
      return [
        ...(toggles.advanced
          ? [
              {
                label: `(${id}) Withdrawal Start`,
                // When the account first pays, which dated income can put off
                value: withdrawing
                  ? dateAfterMonths(today, l.firstDrawMonth)
                  : "N/A",
              },
              {
                // A stop year of 0 is a real instruction ("stop now"), so only
                // an unset one is N/A - and a lane paying in nothing has no
                // contribution window to close, whatever its stop year says.
                // Without that second gate this row printed a horizon-end date
                // beside "Monthly Contribution: $0", which is the DEFAULT the
                // moment Advanced is switched on, and it sat between
                // "Withdrawal Start: N/A" and "Runs Out: N/A" as the only one
                // of the three declining to say the same thing.
                label: `(${id}) Contributions End`,
                value:
                  !contributing || stop === undefined
                    ? "N/A"
                    : dateAfterYears(today, stop),
              },
              {
                // A plan with no withdrawals cannot run out; one that does and
                // survives says so rather than going quiet.
                //
                // "the plan line" is not decoration. This is the single
                // deterministic path, and in an exported PDF it lands in one
                // flat list of Key Metrics with a simulated "Chance of Running
                // Out" a few rows below it - two correct answers to different
                // questions, reading as one contradiction, with the
                // deterministic one first and therefore authoritative. Naming
                // the engine in the value is what the row can do about that
                // from here; the percentage names its own.
                label: `(${id}) Runs Out`,
                value:
                  depletedAt !== undefined
                    ? `${dateAfterMonths(today, depletedAt)} (plan line)`
                    : l.draws
                      ? "Not within horizon (plan line)"
                      : "N/A",
              },
              ...earlyAccessRows(l, today),
              ...cashflowRow(l),
              ...seppRow(l, sepp[id]),
              // Printed whenever what LEAVES the portfolio differs from what
              // the user typed - a policy re-reads it from the balance, a tax
              // grosses it up, or both. It used to be gated on the policy
              // alone, which left the commonest taxed case with nothing on
              // screen: a $3,000 slider at a 25% rate draws $4,000 a month and
              // no row, no label and no control said so. Indexed spending is
              // the same case - the payment rises every year and the slider
              // goes on showing the first one. Dated income is the same case
              // again: the slider holds what is spent, and the account sells
              // only the part a pension does not pay for.
              ...(p.dynamicWithdrawal ||
              p.withdrawalTaxPct ||
              p.spendingKeepsPace ||
              p.cashflows
                ? [
                    {
                      label: `(${id}) Withdrawal`,
                      value: !withdrawing
                        ? "N/A"
                        : p.dynamicWithdrawal
                          ? dynamicWithdrawalRange(l, p.dynamicWithdrawal)
                          : fixedWithdrawalRange(l),
                    },
                  ]
                : []),
            ]
          : []),
        {
          label: `(${id}) Target Reached`,
          value: l.targetReached
            ? `${l.targetReached.x.getFullYear()} (yr ${yearsFromToday(today, l.targetReached.x)})${capped}`
            : l.displayTarget > 0
              ? `> ${p.yearsOfGrowth} yrs${capped}`
              : "N/A",
        },
        ...(toggles.advanced
          ? [
              {
                // Named for what it measures: the first year the plan's gross
                // growth reaches the first year's draw. That is not a safe
                // withdrawal rate - it ignores fees, inflation and the order
                // returns arrive in - so it no longer claims to be one.
                label: `(${id}) Growth covers draw from`,
                value: l.growthCoversDraw
                  ? `${l.growthCoversDraw.year} (${formatCurrency(l.growthCoversDraw.monthlyGross)}/mo gross, nominal)`
                  : withdrawing
                    ? "Not within horizon"
                    : "N/A",
              },
            ]
          : []),
        ...(isTool(toggles, "fees")
          ? [
              {
                label: `(${id}) Fees Paid`,
                value: formatCurrency(l.calc.getCumulativeFees()),
              },
            ]
          : []),
      ];
    };

    // Derived from the simulation that ACTUALLY RAN, never from the toggles
    // that requested it. Two different things used to be read off the switches
    // instead: `isRollover(toggles)` is true even when the roll falls past B's
    // horizon and never fires, and the mode switch still reads "individual"
    // while a rollover overrides it. Between them, a rollover-on-but-cannot-
    // land plan in individual mode labelled the summed A+B portfolio "(A)" and
    // printed the any-account risk as lane A's own - the exact defect this
    // block exists to close, in the one combination nobody had looked at.
    //
    // resolveMcMode already knows which entry point runs, and
    // `rolloverApplied` is the engine's own "does the roll fire" test.
    // Together they name the pool.
    const portfolioBands = mcMode === "combined" || mcMode === "rollover";
    const mcLabel = rolloverApplied
      ? "Portfolio"
      : portfolioBands
        ? "A+B"
        : "A";
    // Which accounts that band set is built from, and which of them spend
    const mcLanes = (portfolioBands ? lanes : [laneA]).map((l) => ({
      id: l.id,
      withdrawing: l.draws,
    }));

    return [
      ...lanes.flatMap(laneRows),
      // "Not applied" rather than a date and an amount that never arrive: the
      // roll is switched on but lands after B's horizon, so it does not happen
      {
        label: "Rollover Date",
        value: rolloverApplied
          ? dateAfterYears(today, laneA.plan.yearsOfGrowth)
          : isRollover(toggles)
            ? "Not applied"
            : "N/A",
      },
      {
        label: "Rollover Amount",
        // On the DISPLAY track, like the chart and the totals - but the sum
        // the engine injects into B is nominal, so with Inflated on the two
        // differ by this plan's whole deflator: a $1,925,549 injection prints
        // as $1,050,488 over a 20.5-year lane at 3%. Every other money figure
        // in this block is nominal, so a reader reconciling the rollover
        // against B's balance found a 1.83x gap with nothing explaining it.
        // The figure is not wrong for the track it is on; it never said which
        // track that was.
        value: rolloverApplied
          ? `${formatCurrency(laneA.total)}${laneA.track === "real" ? " (today's dollars)" : ""}`
          : isRollover(toggles)
            ? "Not applied"
            : "N/A",
      },
      {
        label: "Inflation Rate",
        value: `${laneA.plan.inflationPct}%`,
      },
      ...mcRows(mcLabel, mcBandsA),
      ...ruinRows(
        mcBandsA,
        mcLanes,
        rolloverApplied
          ? { today, month: toMonths(laneA.plan.yearsOfGrowth) }
          : undefined,
      ),
      ...mcRows("B", mcBandsB),
      ...ruinRows(mcBandsB, [{ id: "B", withdrawing: laneB.draws }]),
    ];
  }, [
    lanes,
    laneA,
    laneB,
    today,
    toggles,
    mcMode,
    rolloverApplied,
    mcBandsA,
    mcBandsB,
    sepp,
  ]);

  /* ---------------- Chart ---------------- */

  const chart = useMemo(
    () => ({
      growthMatrixA: laneA.matrix,
      growthMatrixB: toggles.advanced ? laneB.matrix : undefined,
      today,
      track: laneA.track,
      advanced: toggles.advanced,
      rollover: laneB.calc.getRollover(),
      targetValueA: laneA.displayTarget || undefined,
      targetValueB: laneB.displayTarget || undefined,
      mcBandsA: mcBandsA.length > 0 ? mcBandsA : undefined,
      mcBandsB: mcBandsB.length > 0 ? mcBandsB : undefined,
      initialAmountA: laneA.initialAmount,
      initialAmountB: toggles.advanced ? laneB.initialAmount : undefined,
    }),
    [laneA, laneB, toggles.advanced, today, mcBandsA, mcBandsB],
  );
  // The slider and the figures answer first and the chart follows when there
  // is time, skipping straight to the newest plan if it has fallen behind. It
  // used to be drawn in full on every step of a drag, which on a phone held
  // the thumb still for a tenth of a second at a time.
  const drawnChart = useDeferredValue(chart);

  /* ---------------- PDF Report ---------------- */

  // Per LANE, exactly like the metric rows and the chart: the report used to
  // draw two lines and print "(B)" metrics under a set of assumptions that
  // named only Investment A, so a reader attributed A's amount, rate and
  // horizon to the whole plan. Inflation is the plan's, not a lane's, so it
  // closes the list once.
  const assumptions = useMemo<PdfKeyValue[]>(
    () =>
      planAssumptions(
        lanes.map((l) => ({
          ...l,
          balanceAtFirstWithdrawal: l.balanceAtStart,
          // What the engine actually paid out first, not what the slider says:
          // a tax grosses it up and indexed spending escalates it to the
          // withdrawal date, and only this figure is in the same units as the
          // balance it is divided by
          firstWithdrawal: l.withdrawals[0],
        })),
        toggles,
        sliders,
      ),
    [lanes, toggles, sliders],
  );

  // The panel's rows, and what the guide says in sentences of its own on screen
  const metrics = useMemo<PdfKeyValue[]>(
    () => [...infoItems, ...guideMetrics(lanes, guide)],
    [infoItems, lanes, guide],
  );

  /* ---------------- FIRE ---------------- */

  // The plans themselves, not figures boiled down from them: FIRE runs the
  // same engine the lanes do, so its date cannot drift from the line above it
  const fireAccounts = useMemo(() => lanes.map((l) => l.plan), [lanes]);

  /* ---------------- Portfolio ---------------- */

  const portfolioLanes = useMemo(
    () => ({
      A: portfolioLane(laneA),
      B: toggles.advanced ? portfolioLane(laneB) : undefined,
    }),
    [laneA, laneB, toggles.advanced],
  );

  return (
    <Container>
      <PageHeading>Investment Growth Calculator</PageHeading>
      <Grid>
        {lanes.map((lane) => (
          <LanePanel
            key={lane.id}
            lane={lane}
            sliders={sliders}
            inputs={inputs}
            toggles={toggles}
            updateSlider={updateSlider}
            clearSlider={clearSlider}
            updateInput={updateInput}
            onTarget={lane.id === "A" ? handleTargetA : handleTargetB}
          />
        ))}

        {/* Info / Global Settings Panel */}
        <PanelContainer surface="column">
          <ToolSwitches
            toggles={toggles}
            rolloverApplied={rolloverApplied}
            rolloverAtEnd={
              rolloverApplied &&
              toMonths(laneA.plan.yearsOfGrowth) ===
                toMonths(laneB.plan.yearsOfGrowth)
            }
            updateToggle={updateToggle}
          />
          {(isTool(toggles, "monteCarlo") || guideSimulates(toggles)) && (
            <MonteCarloSettings
              cone={isTool(toggles, "monteCarlo")}
              volatilityA={sliders.volatilityA ?? DEFAULT_VOLATILITY}
              volatilityB={sliders.volatilityB ?? DEFAULT_VOLATILITY}
              returnModel={toggles.returnModel}
              mode={toggles.monteCarloMode}
              updateSlider={updateSlider}
              updateToggle={updateToggle}
            />
          )}
          {isTool(toggles, "spendingGuide") && (
            <ToggleSection>
              <SpendingGuidePanel
                lanes={lanes}
                dynamic={isDynamic(toggles)}
                latest={guide}
                sliders={sliders}
                updateSlider={updateSlider}
                updateToggle={updateToggle}
              />
            </ToggleSection>
          )}
          {isTool(toggles, "sepp") && (
            <ToggleSection>
              <SeppPanel
                lanes={lanes}
                checks={sepp}
                sliders={sliders}
                updateSlider={updateSlider}
              />
            </ToggleSection>
          )}
          <InvestmentSlider
            label="Inflation (%)"
            value={sliders.yearlyInflation ?? DEFAULT_INFLATION_RATE}
            min={MIN_VALUE}
            max={MAX_INFLATION_RATE}
            step={0.1}
            inputAlign="left"
            inputGroupSize="narrow"
            onChange={(v) => updateSlider("yearlyInflation", v)}
          />

          <InfoRows items={infoItems} />
        </PanelContainer>
      </Grid>

      {/* Totals */}
      <AmountsGrid>
        {lanes.map((lane) => (
          <Popover.Root key={lane.id}>
            <AmountBox>
              {formatCurrency(lane.total)}
              <AmountCaption>
                Investment {lane.id} after {lane.plan.yearsOfGrowth} years
                {lane.track === "real" && ", in today's dollars"}
              </AmountCaption>
            </AmountBox>
            <PopoverContent side="bottom">
              <DateAmountTable
                investmentCalc={lane.calc}
                initialAmount={lane.initialAmount}
              />
            </PopoverContent>
          </Popover.Root>
        ))}
      </AmountsGrid>

      {/* What the line below leaves out, where it is about to be read */}
      {caveats.length > 0 && (
        <Caveats role="note" aria-label="What this projection leaves out">
          {caveats.map((text) => (
            <CautionNote key={text}>{text}</CautionNote>
          ))}
        </Caveats>
      )}

      {/* Chart */}
      <InvestmentLineChart {...drawnChart} />

      {/* PDF Export */}
      <PdfExportButton
        chartSelector=".recharts-wrapper"
        assumptions={assumptions}
        metrics={metrics}
        waiting={simulating || guiding || drawnChart !== chart}
      />

      {/* First of the panels: what is entered here changes the chart above */}
      {isTool(toggles, "cashflows") && (
        <CashflowPanel
          items={cashflows}
          setItems={setCashflows}
          years={{
            A: laneA.plan.yearsOfGrowth,
            B: laneB.plan.yearsOfGrowth,
          }}
          dynamic={isDynamic(toggles)}
        />
      )}

      {/* Portfolio Capital Preservation Panel */}
      {isTool(toggles, "portfolio") && (
        <PortfolioPanel
          holdings={stockHoldings}
          setHoldings={setStockHoldings}
          stockApiUrl={stockApiUrl}
          lanes={portfolioLanes}
        />
      )}

      {/* FIRE Calculator Panel */}
      {isTool(toggles, "fire") && (
        <FirePanel
          accounts={fireAccounts}
          inflationPct={laneA.plan.inflationPct}
          annualExpenses={
            sliders.fireAnnualExpenses ?? DEFAULT_FIRE_ANNUAL_EXPENSES
          }
          safeWithdrawalRate={sliders.fireSWR ?? DEFAULT_FIRE_SWR}
          currentAge={currentAge}
          targetRetirementAge={
            sliders.fireRetirementAge ?? DEFAULT_FIRE_RETIREMENT_AGE
          }
          onAnnualExpensesChange={(v) => updateSlider("fireAnnualExpenses", v)}
          onSafeWithdrawalRateChange={(v) => updateSlider("fireSWR", v)}
          onCurrentAgeChange={(v) => updateSlider("fireCurrentAge", v)}
          onTargetRetirementAgeChange={(v) =>
            updateSlider("fireRetirementAge", v)
          }
        />
      )}

      {/* Scenario Snapshots Panel */}
      {isTool(toggles, "scenarios") && (
        <ScenarioPanel
          currentState={currentState}
          onLoadScenario={onLoadScenario}
          scenarios={scenarios}
          setScenarios={setScenarios}
        />
      )}

      {/* Budget Panel */}
      {isTool(toggles, "budget") && (
        <BudgetPanel
          items={budgetItems}
          setItems={setBudgetItems}
          // Fed whether or not the FIRE panel is open: a budget built first
          // used to be ignored until the next time it was edited
          onAnnualTotalChange={(annual) =>
            updateSlider("fireAnnualExpenses", annual)
          }
          onSetMonthlyWithdrawal={
            isDynamic(toggles)
              ? undefined
              : (monthly) => updateSlider("monthlyWithdrawalA", monthly)
          }
        />
      )}
    </Container>
  );
}
