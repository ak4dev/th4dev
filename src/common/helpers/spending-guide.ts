/* ==================================================
 * Spending Guide
 *
 * How large a fixed withdrawal can be for a chosen chance
 * that it lasts, and how far today's balance may move
 * before that is worth changing.
 *
 * It asks the simulation and nothing else. Every figure is
 * found by putting the plan through the SAME markets the
 * panel's own figures come from, with one number changed.
 * So the chance quoted here and the chance of running out
 * printed beside it count the same runs, and a withdrawal
 * suggested for a chance has that chance once it is set.
 *
 * "Lasts" means every withdrawal and dated expense is paid
 * in full to the end of the plan, and what is left is at
 * least the Target Value where there is one. Under a
 * rollover A's money becomes B's, so a withdrawal from A
 * lasts only if B does.
 *
 * Nothing here moves an input. It answers; the user decides.
 * ================================================== */

import {
  DEFAULT_GUIDE_CUT,
  DEFAULT_GUIDE_RAISE,
  DEFAULT_GUIDE_TARGET,
  LANE_IDS,
  MAX_AMOUNT,
  MAX_MONTHLY_WITHDRAWAL_LIMIT,
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
  type LaneId,
} from "../constants/app-constants";
import type { SliderValues, TogglesState } from "../types/types";
import { formatCurrency } from "./format";
import { ruleWithdrawal } from "./investment-growth-calculator";
import { isDynamic, isTool, shownGoal, type Lane } from "./lane-model";
import { pairing, type McInput } from "./lane-monte-carlo";
import {
  drawMarkets,
  runThrough,
  type Markets,
  type MonteCarloParams,
} from "./monte-carlo";
import { planFlows } from "./plan-flows";
import { netWithdrawal, rollFits, spendingIndex, toMonths } from "./plan-time";

/* ---------- Types ---------- */

/** The three chances the guide is asked about, as percentages */
export interface GuideChances {
  /** The chance a withdrawal should have of lasting */
  target: number;
  /** Below this the withdrawal is worth cutting */
  cut: number;
  /** Above this there is room to raise it */
  raise: number;
}

/**
 * One question: both lanes as they are simulated, and what to ask of them. The
 * track is left out, because whether a plan lasts does not depend on the
 * dollars it is shown in.
 */
export interface GuideInput extends Omit<McInput, "track" | "mode"> {
  mode: Exclude<McInput["mode"], "off">;
  chances: GuideChances;
  /** What each lane has to end with, in the dollars of that day; 0 for nothing */
  goals: Record<LaneId, number>;
}

/** A balance at which the withdrawal is worth changing, and to what */
export interface Guardrail {
  /** Today's balance, in whole dollars */
  balance: number;
  /** The monthly withdrawal with the target chance at that balance */
  withdrawal: number;
}

/** Where spending is worth changing; a side is absent when it has no such line */
export interface Guardrails {
  cut?: Guardrail;
  raise?: Guardrail;
}

export interface LaneGuide extends Guardrails {
  /** Share of runs (0-1) in which the plan lasts as it stands */
  chance: number;
  /** Whether the plan's own withdrawal already has less than the cut chance */
  under: boolean;
  /** Whether it already has the raise chance */
  over: boolean;
  /**
   * The largest monthly withdrawal with the target chance, in the units of the
   * Monthly Withdrawal slider. Undefined when not even $0 has it: the dated
   * expenses or the goal are already more than the account can bear.
   */
  withdrawal?: number;
  /**
   * Where today's balance would leave the plan's own withdrawal with only the
   * cut chance. Undefined when it is `under` already, when nothing is withdrawn,
   * or when no fall in this account alone would bring it there.
   */
  cut?: Guardrail;
  /** The same on the way up, for the raise chance */
  raise?: Guardrail;
}

/** A lane is absent when it can take no withdrawal at all */
export type Guide = Partial<Record<LaneId, LaneGuide>>;

/* ---------- Question ---------- */

/** Whether the guide has anything to simulate: a rule answers for itself */
export const guideSimulates = (toggles: TogglesState): boolean =>
  isTool(toggles, "spendingGuide") && !isDynamic(toggles);

/** Whether either tool puts the plan through simulated markets, cone or no cone */
export const simulates = (toggles: TogglesState): boolean =>
  isTool(toggles, "monteCarlo") || guideSimulates(toggles);

/**
 * The three chances as they are used. The lines sit either side of the target
 * whatever was stored: a cut line above it would ask for a cut the moment the
 * suggested withdrawal was set.
 */
export const usedChances = ({
  target,
  cut,
  raise,
}: GuideChances): GuideChances => ({
  target,
  cut: Math.min(cut, target),
  raise: Math.max(raise, target),
});

/** The three chances as the sliders hold them, ready to use */
export const guideChances = (sliders: SliderValues): GuideChances =>
  usedChances({
    target: sliders.guideTarget ?? DEFAULT_GUIDE_TARGET,
    cut: sliders.guideCut ?? DEFAULT_GUIDE_CUT,
    raise: sliders.guideRaise ?? DEFAULT_GUIDE_RAISE,
  });

/**
 * The plan a question asks about for one lane. What is said about an answer is
 * read off this and never off the lane, which is already the next plan while
 * its own answer is being worked out: read off the lane, a new goal stood
 * beside the last one's chance, "leaves $900,000 in 90%" where it was 82.
 */
export const askedPlan = (input: GuideInput, lane: LaneId): MonteCarloParams =>
  lane === "A" ? input.a : input.b;

/** Whether A's money goes on into B */
const rollsOver = ({ a, b, mode }: GuideInput): boolean =>
  mode === "rollover" && rollFits(a.yearsOfGrowth, b.yearsOfGrowth);

/** What to ask, or null while the tool is off or a rule sets the withdrawal */
export const guideInput = (
  { A, B }: Record<LaneId, Lane>,
  { a, b }: Record<"a" | "b", MonteCarloParams>,
  toggles: TogglesState,
  chances: GuideChances,
): GuideInput | null =>
  guideSimulates(toggles)
    ? {
        a,
        b,
        mode: pairing(toggles),
        chances: usedChances(chances),
        goals: { A: A.goal, B: B.goal },
      }
    : null;

/* ---------- In words ---------- */

/**
 * "lasts to the end of its 30 years", with everything else the chance is a
 * chance of. The screen and the report both say it this way: a chance of
 * lasting that quietly includes leaving a goal does not add up with the chance
 * of running out beside it. And not "lasts 30 years", because a withdrawal that
 * starts in year 10 has twenty to go.
 *
 * @param s - The verb's ending, empty for "does not last"
 */
export function describeLasting(
  lane: Lane,
  input: GuideInput,
  s: "s" | "" = "s",
): string {
  const { id, track } = lane;
  const asked = askedPlan(input, id);
  const goal =
    input.goals[id] > 0
      ? ` and leave${s} ${formatCurrency(shownGoal(input.goals[id], asked, track))}${track === "real" ? " in today's dollars" : ""}`
      : "";
  return id === "A" && rollsOver(input)
    ? `last${s} until it rolls into B${goal}, with B lasting after it,`
    : `last${s} to the end of its ${asked.yearsOfGrowth} years${goal}`;
}

/** A suggested withdrawal in words: past what a box can hold it is a minimum */
export const describeMost = (withdrawal: number): string =>
  `${formatCurrency(withdrawal)}${withdrawal >= MAX_MONTHLY_WITHDRAWAL_LIMIT ? " or more" : ""}`;

/* ---------- Search ---------- */

interface Search {
  runs: number;
  /** How many runs have to last */
  needed: number;
  /** Whether each run lasts at `value`, worked out once per value */
  lasts: (value: number) => (run: number) => boolean;
  /** The end of the range where most runs last. Tried only if nothing short of it will do */
  safe: number;
  /** One past the other end of the range, and so never tried */
  beyond: number;
  /** Where to look first */
  guess: number;
}

/**
 * The figure furthest from `safe`, in whole dollars, at which enough runs still
 * last, or undefined when not even `safe` is enough.
 *
 * Every run has ONE breaking point: a market that can bear a withdrawal can
 * bear any smaller one, and one that a balance survives, any larger balance
 * survives too. So a run that has answered on both sides of what is left of the
 * range is settled, and only the rest are asked again. Simulating every run at
 * every step takes six to eight times the work for the same answer.
 */
export function furthest({
  runs,
  needed,
  lasts,
  safe,
  beyond,
  guess,
}: Search): number | undefined {
  let open = Array.from({ length: runs }, (_, run) => run);
  /** Runs known to last everywhere still in question */
  let settled = 0;
  let safeTried = false;
  let beyondTried = false;

  const enoughAt = (value: number): boolean => {
    const lastsHere = lasts(value);
    const yes: number[] = [];
    const no: number[] = [];
    for (const run of open) (lastsHere(run) ? yes : no).push(run);
    if (settled + yes.length >= needed) {
      open = yes;
      return true;
    }
    settled += yes.length;
    open = no;
    return false;
  };

  // The ends are a billionfold apart and the answer is near the plan as it is,
  // so the first steps double away from the guess, and halving starts once
  // there is a figure tried on each side
  const rising = beyond > safe;
  const inside = (value: number) =>
    Math.min(
      Math.max(safe, beyond) - 1,
      Math.max(Math.min(safe, beyond) + 1, Math.round(value)),
    );
  let next = inside(guess);
  while (Math.abs(beyond - safe) > 1) {
    if (enoughAt(next)) {
      safe = next;
      safeTried = true;
    } else {
      beyond = next;
      beyondTried = true;
    }
    if (safeTried && beyondTried) next = (safe + beyond) / 2;
    else next = next * (rising === safeTried ? 2 : 0.5);
    next = inside(next);
  }
  return safeTried || enoughAt(safe) ? safe : undefined;
}

/* ---------- Guide ---------- */

/** The two numbers the guide may change about a lane, and nothing else */
interface Change {
  monthlyWithdrawal?: number;
  initialAmount?: number;
}

/** Whether a lane lasts, with `change` made to it, through each of its markets */
function laneLasts(
  input: GuideInput,
  markets: Markets,
  lane: LaneId,
): (change: Change) => (run: number) => boolean {
  const { a, b, goals } = input;
  const month = toMonths(a.yearsOfGrowth);
  const rolls = rollsOver(input);
  const through = (
    params: MonteCarloParams,
    draws: number[][],
    goal: number,
  ) => {
    const flows = planFlows(params);
    return (run: number, amount?: number) => {
      const { paid, ending } = runThrough(params, {
        draws: draws[run],
        flows,
        injection: amount === undefined ? undefined : { month, amount },
        untilDry: true,
      });
      return { lasts: paid && ending >= goal, ending };
    };
  };

  if (lane === "A") {
    const onward = through(b, markets.b, goals.B);
    return (change) => {
      const own = through({ ...a, ...change }, markets.a, goals.A);
      return (run) => {
        const { lasts, ending } = own(run);
        return lasts && (!rolls || onward(run, ending).lasts);
      };
    };
  }
  // What A rolls into B stays put while B is asked about, and it rolls whatever
  // it holds, whether or not it had run dry on the way
  const flowsA = planFlows(a);
  const rolled = rolls
    ? markets.a.map((draws) => runThrough(a, { draws, flows: flowsA }).ending)
    : undefined;
  return (change) => {
    const own = through({ ...b, ...change }, markets.b, goals.B);
    return (run) => own(run, rolled?.[run]).lasts;
  };
}

function laneGuide(
  input: GuideInput,
  markets: Markets,
  lane: LaneId,
): LaneGuide {
  const params = askedPlan(input, lane);
  const { monthlyWithdrawal, initialAmount } = params;
  const lasts = laneLasts(input, markets, lane);
  const runs = markets.a.length;
  const needed = (chance: number) =>
    Math.max(1, Math.ceil((chance / PERCENTAGE_DIVISOR) * runs - 1e-9));

  let lasting = 0;
  const asItStands = lasts({});
  for (let run = 0; run < runs; run++) if (asItStands(run)) lasting++;

  const withdrawalAt = (balance: number, guess: number) =>
    furthest({
      runs,
      needed: needed(input.chances.target),
      lasts: (value) =>
        lasts({ monthlyWithdrawal: value, initialAmount: balance }),
      safe: 0,
      beyond: MAX_MONTHLY_WITHDRAWAL_LIMIT + 1,
      guess,
    });
  /** The smallest balance that gives the plan's own withdrawal `chance` */
  const guardrail = (chance: number): Guardrail | undefined => {
    const balance = furthest({
      runs,
      needed: needed(chance),
      lasts: (value) => lasts({ initialAmount: value }),
      safe: MAX_AMOUNT,
      beyond: -1,
      guess: initialAmount,
    });
    // Nothing at all still being enough is not a balance to watch for
    if (!balance) return undefined;
    // At a balance this low not even $0 may do, and $0 is then the best there is
    return {
      balance,
      withdrawal: withdrawalAt(balance, monthlyWithdrawal) ?? 0,
    };
  };

  // About 4% a year of what is there, for a plan with no withdrawal to go by
  const usual = (initialAmount * 0.04) / MONTHS_PER_YEAR;
  const withdrawing = monthlyWithdrawal > 0;
  const under = withdrawing && lasting < needed(input.chances.cut);
  const over = withdrawing && lasting >= needed(input.chances.raise);
  return {
    chance: lasting / runs,
    under,
    over,
    withdrawal: withdrawalAt(initialAmount, monthlyWithdrawal || usual),
    cut: withdrawing && !under ? guardrail(input.chances.cut) : undefined,
    raise: withdrawing && !over ? guardrail(input.chances.raise) : undefined,
  };
}

/** Whether a lane has a month in which a withdrawal could be taken */
const canWithdraw = (params: MonteCarloParams): boolean =>
  toMonths(params.withdrawalStartYear) < toMonths(params.yearsOfGrowth);

export function spendingGuide(input: GuideInput): Guide {
  const markets = drawMarkets(input.a, input.b, input.mode !== "individual");
  return Object.fromEntries(
    LANE_IDS.filter((lane) => canWithdraw(askedPlan(input, lane))).map(
      (lane) => [lane, laneGuide(input, markets, lane)],
    ),
  );
}

/* ---------- Share of balance ---------- */

/**
 * What a share-of-balance rule will do at its first review, a year after
 * withdrawals begin. Amounts are what there is to spend, after tax, and
 * balances are in the dollars of that day.
 */
export interface RuleGuide extends Guardrails {
  /** The first month's withdrawal on the plan line */
  first: number;
  /** Where the review would cut it, and to what; needs a width to be a line at all */
  cut?: Guardrail;
  raise?: Guardrail;
  /** Below this balance the floor sets the amount rather than the share */
  floorBelow?: number;
  /** Above this one the ceiling does */
  ceilingAbove?: number;
}

/**
 * Read off the plan line and the rule itself, so there is nothing to simulate:
 * the rule says when it changes. Undefined for a lane with no such rule, or one
 * that never gets to draw.
 */
export function ruleGuide({ plan, calc }: Lane): RuleGuide | undefined {
  const rule = plan.dynamicWithdrawal;
  const start = toMonths(plan.withdrawalStartYear);
  const months = toMonths(plan.yearsOfGrowth);
  if (!rule || start >= months) return undefined;

  const toSpend = (drawn: number) =>
    netWithdrawal(drawn, plan.withdrawalTaxPct);
  const drawn = calc.getWithdrawalSchedule()[start];
  const first = toSpend(drawn);
  const review = start + MONTHS_PER_YEAR;
  if (review >= months || !(rule.ratePct > 0)) return { first };

  const flows = planFlows(plan);
  /** What the review would leave in force, from the function that will decide it */
  const reviewed = (balance: number) =>
    ruleWithdrawal(rule, plan, flows, review, balance, drawn);
  const inForce = drawn * spendingIndex(plan, MONTHS_PER_YEAR);
  /** The balance whose share is `amount` a month */
  const balanceFor = (amount: number) =>
    (amount * MONTHS_PER_YEAR * PERCENTAGE_DIVISOR) / rule.ratePct;

  const width = (rule.widthPct ?? 0) / PERCENTAGE_DIVISOR;
  if (width > 0) {
    // A dollar past each edge
    const at = (edge: number, past: number): Guardrail | undefined => {
      const amount = reviewed(edge + past);
      // The floor or the ceiling may already hold it where it is
      return (amount - inForce) * past > 0.5
        ? { balance: edge, withdrawal: toSpend(amount) }
        : undefined;
    };
    return {
      first,
      cut: at(balanceFor(inForce / (1 + width)), -1),
      raise: at(balanceFor(inForce / (1 - width)), 1),
    };
  }
  // With the balance out of the way, what is left is the floor and the ceiling
  const floor = reviewed(0);
  const ceiling = reviewed(Infinity);
  return {
    first,
    floorBelow: floor > 0 ? balanceFor(floor) : undefined,
    ceilingAbove: balanceFor(ceiling),
  };
}
