/* ==================================================
 * Lane Model
 *
 * Everything the calculator derives from one lane's
 * stored sliders, inputs and toggles - the advanced-mode
 * boundary, the horizon clamps, the rollover fit test
 * and the target span - in one pure module.
 *
 * It lived inside the calculator page, where the only way
 * to reach it was to render the page and read the markup
 * back. Nothing here touches React, a DOM or a clock:
 * `today` is an argument, so a test states the plan and
 * reads the answer.
 * ================================================== */

import { InvestmentCalculator, toMonths } from "./investment-growth-calculator";
import { displayTrack, endingBalance } from "./growth-rows";
import { laneCashflows, type Cashflow } from "./cashflow-manager";
import { parseAmountInput } from "./format";
import {
  DEFAULT_PROJECTED_GAIN,
  DEFAULT_YEARS_OF_GROWTH,
  DEFAULT_INFLATION_RATE,
  DEFAULT_WITHDRAWAL_RATE,
  DEFAULT_WITHDRAWAL_FLOOR,
  DEFAULT_WITHDRAWAL_CEILING,
  MAX_MONTHLY_WITHDRAWAL,
  MAX_MONTHLY_WITHDRAWAL_LIMIT,
  MAX_WITHDRAWAL_RATE,
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
  MIN_VALUE,
  SLIDER_LIMITS,
  laneKey,
} from "../constants/app-constants";
import type { LaneId, SliderBaseKey } from "../constants/app-constants";
import type {
  DisplayTrack,
  FeatureToggles,
  InputValues,
  LineGraphEntry,
  PlanInputs,
  SliderValues,
  TogglesState,
} from "../types/types";

/** Everything a lane is built from: the whole of the plan's stored state */
export interface LaneContext {
  sliders: SliderValues;
  inputs: InputValues;
  toggles: TogglesState;
  /** Dated income and expenses of both lanes; absent means there are none */
  cashflows?: readonly Cashflow[];
}

/** Everything derived from one investment lane's inputs */
export interface Lane {
  id: LaneId;
  /** The one plan this lane is simulated from, in the shared vocabulary */
  plan: PlanInputs;
  initialAmount: number;
  calc: InvestmentCalculator;
  /** The matrix track this lane is being SHOWN on; the Inflated toggle, named */
  track: DisplayTrack;
  /** Ending balance on `track` */
  total: number;
  /** Every checkpoint, on both tracks; `track` says which one is on screen */
  matrix: LineGraphEntry[];
  /** Every month the engine recorded, for schedules that step by month */
  monthlyMatrix: LineGraphEntry[];
  /** Ending balance in nominal dollars, for rolling into the other lane */
  ending: number;
  /** Positive monthly withdrawals actually applied, in simulation order */
  withdrawals: number[];
  /** Positive early draws actually paid, before `withdrawals` begin */
  earlyDraws: number[];
  /** Whether the plan takes money out at all: early, ordinarily or on a date */
  draws: boolean;
  /**
   * Span of the Target Value slider, in display units: the ending balance
   * with no withdrawal where the plan has a fixed one, which is the most the
   * Spending Guide could be asked to leave, and the lane's own projection
   * everywhere else. Never a balance some OTHER plan could reach.
   */
  maxTarget: number;
  /** Span of this lane's withdrawal, floor and ceiling controls */
  withdrawalMax: number;
  /**
   * Whole months from today at which the plan first asks this lane for a
   * withdrawal. It is the month withdrawals begin, unless dated income covers
   * them at first.
   */
  firstDrawMonth: number;
  /**
   * Nominal balance this lane is holding when its first withdrawal is taken,
   * measured BEFORE that withdrawal is applied. It is the denominator an
   * opening draw rate needs; the report prints the rate because a dollar
   * withdrawal carries no scale.
   */
  balanceAtStart: number;
  /** The Target Value as it is stored: what to end with, in nominal dollars; 0 for none */
  goal: number;
  /**
   * Stored (nominal) target converted to display units, exactly as stored:
   * a goal above the slider's span is still the goal, and the box shows it
   * even though the thumb sits at the end of the track.
   */
  displayTarget: number;
  /** Display units per nominal dollar at the horizon: 1 on the nominal track */
  deflator: number;
  targetStep: number;
  targetReached?: LineGraphEntry;
  /**
   * First year the plan's gross growth reaches the first year's draw, with
   * that growth as a monthly figure.
   *
   * Both sides are NOMINAL. The old test read the balance off the DISPLAY
   * track and compared it against a withdrawal the schedule records nominally,
   * so the answer moved whenever the Inflated toggle did. And gross means
   * gross - before fees, before inflation, blind to the order returns arrive
   * in - so this is not, and is no longer labelled as, a safe withdrawal rate.
   */
  growthCoversDraw?: { year: number; monthlyGross: number };
  /**
   * True when a dynamic policy's CEILING is what set the withdrawal, rather
   * than the rate the user asked for.
   *
   * A ceiling that binds turns a percentage-of-balance policy back into a
   * fixed withdrawal without saying so, and the default ceiling is the slider
   * span rather than a figure anyone chose (see DEFAULT_WITHDRAWAL_CEILING),
   * so it binds on every plan above about $3,000,000 that nobody has touched
   * it on. Measured on the FIRST withdrawal the policy makes: that is the one
   * the user can check against "rate% of my balance divided by twelve", and a
   * later balance may legitimately grow into the ceiling.
   */
  ceilingBinds: boolean;
}

/** A rollover landing in a lane: what arrives, and when */
interface RolloverInto {
  /** Nominal dollars */
  amount: number;
  year: number;
}

/**
 * A tool is on only in advanced mode, where lane B and withdrawals exist.
 *
 * This is the single gate for every tool — its switch, its panel, and the work
 * behind it. Gating the switches alone left a panel that could not be closed
 * once Advanced went off; gating the panels alone left Monte Carlo running
 * thousands of simulations for a cone with no visible off switch.
 */
export const isTool = (t: TogglesState, key: keyof FeatureToggles): boolean =>
  t.advanced && t[key];
/** The spending rule is a setting of the guide, so it runs only while that does */
export const isDynamic = (t: TogglesState) =>
  isTool(t, "spendingGuide") && t.dynamicWithdrawal;
export const isRollover = (t: TogglesState) => isTool(t, "rollover");

/** What the plan would end with on `track` if it never made its withdrawal */
export const noWithdrawalBalance = (
  plan: PlanInputs,
  track: DisplayTrack,
): number =>
  new InvestmentCalculator({
    ...plan,
    monthlyWithdrawal: 0,
  }).calculateGrowth()[track];

export function buildLane(
  id: LaneId,
  { sliders: s, inputs, toggles: t, cashflows }: LaneContext,
  today: Date,
  roll?: RolloverInto,
): Lane {
  // The one place this lane's slider keys are assembled. The return type is
  // the exact key, so `key("projectdGain")` is a compile error at the call
  // rather than an `undefined` that the `??` below reads as a default.
  const key = <B extends SliderBaseKey>(base: B) => laneKey(base, id);
  const track = displayTrack(t.showInflation);
  // THE parse of this lane's principal, and the only one: parseAmountInput is
  // the app's definition of what a money string means, and it is what the
  // amount box itself reads, so the plan starts at the figure on screen. The
  // hub used to parse the same box a second time with parseInt, which read a
  // stored "250,000.00" as $250 while the engine read it as $250,000.
  //
  // No second defaulting layer: normalizeState guarantees the key exists, so
  // the `|| "0"` only speaks for a box the user cleared, and a cleared box
  // means an empty pot - not the $10,000 the app happened to start with.
  // Showing nothing while modelling $10,000 was the plan disagreeing with the
  // screen.
  //
  // An entry that reads as no number at all can only arrive from a
  // hand-edited import, and the box already shows it blank. It means what a
  // cleared box means, an empty pot, and is resolved to that HERE rather than
  // left as a NaN to surface as a "$NaN" total, a NaN slider bound and a NaN
  // first chart row. A negative one is left as it is and refused downstream:
  // the engine will not simulate it, so the lane renders empty instead of
  // quietly turning a debt into a plan.
  const parsedAmount = parseAmountInput(
    inputs[laneKey("currentAmount", id)] || "0",
  );
  const initialAmount = Number.isFinite(parsedAmount) ? parsedAmount : 0;
  const years = s[key("yearsOfGrowth")] ?? DEFAULT_YEARS_OF_GROWTH;
  const dynamic = isDynamic(t);
  // Span of this lane's withdrawal family. MAX_MONTHLY_WITHDRAWAL is the
  // default span, not a bound on what anyone may spend: a $3M portfolio at
  // 4% needs more than $10,000/mo, and a control that cannot show a stored
  // floor or ceiling rewrites it the moment it is touched. So the span grows with
  // the plan - the most the rate slider could ever draw from the opening
  // balance - and never sits below a figure already stored.
  //
  // That last term is now load-bearing rather than a courtesy to imported
  // plans. The three withdrawal boxes accept up to
  // MAX_MONTHLY_WITHDRAWAL_LIMIT while their TRACK stays this span (see
  // LanePanel's withdrawalSlider), and it is the Math.max over the three
  // stored figures below that re-spans the track around whatever was typed -
  // in the same commit as the store write, so no render ever hands Radix a
  // thumb outside its own range. Drop any of those three terms and a typed
  // withdrawal becomes a thumb pinned off the end of its track.
  //
  // With Taxes on, these controls hold SPENDABLE dollars while the term below
  // is a portfolio draw, so the span is generous rather than exact. That is
  // the right way round: narrowing it by (1 - t) would shrink the track under
  // the user's thumb the moment the tool was switched on, which is the very
  // failure the paragraph above exists to prevent. A span that is too wide
  // costs nothing.
  const withdrawalMax = Math.min(
    MAX_MONTHLY_WITHDRAWAL_LIMIT,
    Math.max(
      MAX_MONTHLY_WITHDRAWAL,
      Math.ceil(
        (initialAmount * MAX_WITHDRAWAL_RATE) /
          PERCENTAGE_DIVISOR /
          MONTHS_PER_YEAR,
      ),
      s[key("monthlyWithdrawal")] ?? 0,
      s[key("withdrawalFloor")] ?? 0,
      s[key("withdrawalCeiling")] ?? 0,
    ),
  );
  // The lane's own Years slider IS its horizon. A rollover used to extend the
  // receiving lane past it, so the chart, the totals and the Portfolio panel
  // all ran to a year the Years control never showed; buildLanes now declines
  // a roll that would not fit instead, and nothing here outlives the control.
  const withdrawalStartYear = Math.min(
    s[key("withdrawalStartYear")] ?? MIN_VALUE,
    years,
  );
  const earlyDraw = s[key("earlyDraw")] ?? MIN_VALUE;
  const earlyDrawStartYear = s[key("earlyDrawStartYear")] ?? MIN_VALUE;
  const plan: PlanInputs = {
    initialAmount,
    projectedGain: s[key("projectedGain")] ?? DEFAULT_PROJECTED_GAIN,
    yearsOfGrowth: years,
    // Basic mode is resolved here, once, rather than inside the engines: the
    // sliders keep their stored values (so flipping Advanced back on restores
    // them) while `plan` describes exactly what is being simulated
    monthlyContribution: t.advanced
      ? (s[key("monthlyContribution")] ?? MIN_VALUE)
      : 0,
    monthlyWithdrawal: t.advanced
      ? (s[key("monthlyWithdrawal")] ?? MIN_VALUE)
      : 0,
    // Both dates are clamped to the horizon. SLIDER_LIMITS bounds them by
    // MAX_YEARS_OF_GROWTH rather than by this lane, so dragging Years down
    // strands them past the end of the plan - and an instruction the plan
    // cannot carry out must not be printed as a date the user will read.
    //
    // The `?? years` is the live meaning of an UNSET stop year, not a dead
    // default: contributionStopYear is deliberately absent from
    // DEFAULT_SLIDERS, so an untouched lane contributes to its CURRENT
    // horizon and follows the Years slider. Giving it a default would freeze
    // it at DEFAULT_YEARS_OF_GROWTH. SliderValues types it optional to keep
    // this fallback compulsory.
    contributionStopYear: t.advanced
      ? Math.min(s[key("contributionStopYear")] ?? years, years)
      : undefined,
    withdrawalStartYear,
    inflationPct: s.yearlyInflation ?? DEFAULT_INFLATION_RATE,
    annualFeePct: isTool(t, "fees") ? s[key("annualFee")] || 0 : 0,
    rollOver: roll !== undefined,
    investmentToRoll: roll?.amount ?? 0,
    yearOfRollover: roll?.year,
    dynamicWithdrawal: dynamic
      ? {
          ratePct: s[key("withdrawalRate")] ?? DEFAULT_WITHDRAWAL_RATE,
          floor: s[key("withdrawalFloor")] ?? DEFAULT_WITHDRAWAL_FLOOR,
          ceiling: s[key("withdrawalCeiling")] ?? DEFAULT_WITHDRAWAL_CEILING,
          widthPct: s[key("guardrailWidth")] || 0,
        }
      : undefined,
    // Both resolved at this boundary like every other tool, so the sliders
    // keep their stored values while `plan` describes exactly what is being
    // simulated. A `|| 0` rather than `?? 0`: a stored NaN from a
    // hand-edited import is not a rate, and a rate of nothing is no tax.
    withdrawalTaxPct: isTool(t, "taxes") ? s[key("withdrawalTax")] || 0 : 0,
    spendingKeepsPace: isTool(t, "spendingKeepsPace"),
    // Absent unless there is a draw and a year to take it in: a conversion on
    // its own would only pay tax early for money the plan never reaches for,
    // and early draws that would start once withdrawals have are never taken
    earlyAccess:
      isTool(t, "earlyAccess") &&
      earlyDraw > 0 &&
      earlyDrawStartYear < withdrawalStartYear
        ? {
            monthlyDraw: earlyDraw,
            startYear: earlyDrawStartYear,
            rothBasis: Math.min(
              s[key("rothBasis")] ?? MIN_VALUE,
              initialAmount,
            ),
            annualConversion: s[key("annualConversion")] ?? MIN_VALUE,
          }
        : undefined,
    cashflows: isTool(t, "cashflows")
      ? laneCashflows(cashflows ?? [], id, years)
      : undefined,
  };
  // The plan's one clock, handed down rather than read here: both lanes and
  // every date this panel prints have to agree on which day "today" is.
  const calc = new InvestmentCalculator(plan, today);
  const ends = calc.calculateGrowth();
  const total = ends[track];
  const matrix = calc.getGrowthMatrix();
  const monthlyMatrix = calc.getMonthlyMatrix();
  const ending = endingBalance(matrix, initialAmount);
  const withdrawals = calc.getWithdrawalSchedule().filter((m) => m > 0);
  const earlyDraws = calc.getEarlyDrawSchedule().filter((m) => m > 0);

  // Targets are stored nominal. The deflator that converts one into display
  // units is this lane's own Fisher factor at its horizon,
  // (1 + yearlyInflation / 100) ^ -yearsOfGrowth, computed exactly as the
  // engine deflates its final checkpoint. It used to be read off the ratio of
  // the two floored ending balances, which drifted by a few parts in ten
  // million with every solve and so moved a stored goal by a dollar or two
  // each time it was converted; a drained plan gave it nothing to read at all.
  const deflator = Math.pow(
    1 + plan.inflationPct / PERCENTAGE_DIVISOR,
    -toMonths(years) / MONTHS_PER_YEAR,
  );
  const toDisplay = (nominal: number) =>
    track === "real" ? Math.round(nominal * deflator) : nominal;

  // The target slider spans THIS plan: up to its no-withdrawal balance where a
  // fixed withdrawal could leave more by being smaller, and its own projection
  // otherwise. It used to span the balance with every lever at its most
  // favourable bound (a 30% return, a $5,000 contribution), about $72,000,000
  // for the default plan, which put the user's actual projection at 0.3% of the
  // track and made every touch of the thumb a demand for a different plan. A
  // goal above the span can still be typed; the thumb just sits at the end.
  const maxTarget = Math.max(
    t.advanced && !dynamic ? noWithdrawalBalance(plan, track) : total,
    total,
    1,
  );
  // As stored, not clamped: the control shows the goal the user set even
  // when the plan does not reach it, and the info row says that it does not
  const goal = s[key("targetValue")] || 0;
  const displayTarget = toDisplay(goal);
  const annualWithdrawal = (withdrawals[0] ?? 0) * 12;
  // The unclamped rate leg, against what the policy actually paid first. Both
  // in nominal dollars at the withdrawal's own month, which is where the
  // engine evaluates the policy.
  const firstDrawMonth =
    calc.getFirstDrawMonth() ?? toMonths(plan.withdrawalStartYear);
  const balanceAtStart =
    monthlyMatrix[firstDrawMonth - 1]?.nominal ?? initialAmount;
  const rateLeg = plan.dynamicWithdrawal
    ? (balanceAtStart * plan.dynamicWithdrawal.ratePct) /
      PERCENTAGE_DIVISOR /
      MONTHS_PER_YEAR
    : 0;
  const ceilingBinds =
    plan.dynamicWithdrawal !== undefined &&
    withdrawals.length > 0 &&
    rateLeg > withdrawals[0] + 1;
  // Both sides NOMINAL, whatever is on screen: the schedule records what the
  // plan actually pays out, which is a nominal figure.
  const covers =
    annualWithdrawal > 0
      ? matrix.find(
          (e) => (e.nominal * plan.projectedGain) / 100 >= annualWithdrawal,
        )
      : undefined;

  // The DISPLAY track, deliberately: displayTarget is the stored nominal goal
  // already converted into the units the Target Value control shows, so the
  // two sides of this comparison must be in the same units. Reading the
  // nominal track here would answer a different year whenever Inflated is on,
  // for a goal the user set on the deflated scale.
  //
  // Conversion noise, not a miss. The engine floors each track's balance
  // separately and a goal is converted between tracks by rounding, so a goal
  // set to the ending balance on one track can sit a dollar above it on the
  // other. That must still read as reached; anything further above the balance
  // is a real miss, whatever the horizon, and with no inflation the two tracks
  // are one and nothing is tolerated.
  const slack = deflator === 1 ? 0 : 1;
  const reaches = (balance: number) => balance + slack >= displayTarget;
  // A plan too short to record a year (the Years slider at 0) still holds
  // its opening balance today, which reaches a goal at or below it now
  const targetReached =
    displayTarget > 0
      ? (matrix.find((e) => reaches(e[track])) ??
        (matrix.length === 0 && reaches(total)
          ? { x: today, nominal: ends.nominal, real: ends.real }
          : undefined))
      : undefined;

  return {
    id,
    plan,
    initialAmount,
    calc,
    track,
    total,
    matrix,
    monthlyMatrix,
    ending,
    withdrawals,
    earlyDraws,
    draws:
      withdrawals.length > 0 ||
      earlyDraws.length > 0 ||
      calc.getExpenseSchedule().some((m) => m > 0),
    maxTarget,
    withdrawalMax,
    firstDrawMonth,
    balanceAtStart,
    goal,
    displayTarget,
    deflator: track === "real" ? deflator : 1,
    // One order of magnitude below the balance so the slider stays usable at any scale
    targetStep:
      10 ** Math.max(2, Math.floor(Math.log10(Math.max(total, 1000))) - 1),
    targetReached,
    ceilingBinds,
    growthCoversDraw:
      covers === undefined
        ? undefined
        : {
            year: covers.x.getFullYear(),
            monthlyGross: Math.floor(
              (covers.nominal * plan.projectedGain) / 100 / 12,
            ),
          },
  };
}

/**
 * A's ending balance rolls into B at the end of A's horizon - but only when
 * that date falls inside B's own horizon.
 *
 * Stretching B to receive a late rollover made B's Years slider describe a
 * plan nobody was running. Declining the roll keeps every control honest, and
 * it is what the Monte Carlo engine already does: runRolloverSimulation
 * computes the same test before it injects anything.
 */
export function buildLanes(
  ctx: LaneContext,
  today: Date,
): {
  A: Lane;
  B: Lane;
  /** True when rollover is on AND A finishes within B's horizon */
  rolloverApplied: boolean;
} {
  const A = buildLane("A", ctx, today);
  const bYears = ctx.sliders.yearsOfGrowthB ?? DEFAULT_YEARS_OF_GROWTH;
  // In whole MONTHS, which is the unit both engines step in and the one
  // runRolloverSimulation tests. Compared as years, a typed 10.04 beside a 10
  // declined a roll the simulation then carried out, since both are 120
  // months: the panel said "Not applied" over a cone that had applied it.
  const rolloverApplied =
    isRollover(ctx.toggles) &&
    toMonths(A.plan.yearsOfGrowth) <= toMonths(bYears);
  const roll = rolloverApplied
    ? { amount: A.ending, year: A.plan.yearsOfGrowth }
    : undefined;
  return { A, B: buildLane("B", ctx, today, roll), rolloverApplied };
}

/* ---------------- Target Value ---------------- */

/**
 * A goal given in display units, as it is stored: nominal, converted by this
 * lane's own deflator. 0, a cleared box, a negative or a non-finite entry is
 * no goal.
 *
 * A goal moves NO input, in any mode. It is where the dashed line is drawn and
 * what the Spending Guide leaves behind, and it is held exactly as asked, even
 * when the plan does not reach it. Solvers that moved inputs for it are how a
 * slider drag once became a 20% return assumption and a $5,000/mo contribution
 * the user had not chosen, and how a goal once snapped back to whatever the
 * plan could reach.
 */
export function storedGoal(lane: Lane, target: number): number {
  if (!(target > 0) || !Number.isFinite(target)) return 0;
  // A goal is held nominal, so one set in today's dollars is stored as the
  // larger figure it is worth at the horizon - far larger on a long, highly
  // inflationary plan. Past the sanity limit every slider is read back
  // through it could not be stored at all, so the goal is capped HERE, in the
  // units the control is showing, and what the box displays is what was
  // stored. Clamping it on the way into state instead left the box showing an
  // unrecognisable figure: at 10% over 100 years a $999,999,999,999 goal
  // converts to 1.4e16, which comes back as $653,613,862,188.
  const { max } = SLIDER_LIMITS[laneKey("targetValue", lane.id)];
  const largest = Math.floor(max * lane.deflator);
  return Math.round(Math.min(target, largest) / lane.deflator);
}
