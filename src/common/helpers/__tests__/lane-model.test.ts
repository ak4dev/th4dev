import { describe, it, expect } from "vitest";
import {
  buildLane,
  buildLanes,
  isDynamic,
  isRollover,
  isTool,
  noWithdrawalBalance,
  storedGoal,
  type LaneContext,
} from "../lane-model";
import type { Cashflow } from "../cashflow-manager";
import { toMcParams } from "../lane-monte-carlo";
import { runRolloverSimulation } from "../monte-carlo";
import {
  DEFAULT_INPUTS,
  DEFAULT_SLIDERS,
  DEFAULT_TOGGLES,
} from "../state-manager";
import {
  MAX_MONTHLY_WITHDRAWAL,
  MAX_MONTHLY_WITHDRAWAL_LIMIT,
} from "../../constants/app-constants";
import type {
  InputValues,
  SliderValues,
  TogglesState,
} from "../../types/types";

/**
 * The lane model is a pure function of the stored state and one clock, so
 * every test here states a plan and reads the answer. `today` is fixed rather
 * than read from the machine: the engine steps in whole months from it, and a
 * suite that anchors on "now" describes a different plan every day.
 */
const TODAY = new Date(2020, 0, 1);

/** The spending rule is a setting of the guide, so it takes both switches */
const SHARE_OF_BALANCE = { spendingGuide: true, dynamicWithdrawal: true };

const context = ({
  sliders = {},
  inputs = {},
  toggles = {},
}: {
  sliders?: Partial<SliderValues>;
  inputs?: Partial<InputValues>;
  toggles?: Partial<TogglesState>;
} = {}): LaneContext => ({
  sliders: { ...DEFAULT_SLIDERS, ...sliders },
  inputs: { ...DEFAULT_INPUTS, ...inputs },
  toggles: { ...DEFAULT_TOGGLES, ...toggles },
});

/** Lane A of a plan that stores every advanced input, in the given mode */
const laneA = (advanced: boolean, extra: Partial<SliderValues> = {}) =>
  buildLane(
    "A",
    context({
      inputs: { currentAmountA: "100000" },
      sliders: {
        projectedGainA: 8,
        yearsOfGrowthA: 20,
        monthlyContributionA: 1000,
        contributionStopYearA: 10,
        monthlyWithdrawalA: 500,
        withdrawalStartYearA: 5,
        annualFeeA: 1,
        ...extra,
      },
      toggles: { advanced, fees: true },
    }),
    TODAY,
  );

describe("isTool", () => {
  it("is off for every tool while the plan is in basic mode", () => {
    const t: TogglesState = {
      ...DEFAULT_TOGGLES,
      advanced: false,
      fees: true,
      rollover: true,
      ...SHARE_OF_BALANCE,
    };
    expect(isTool(t, "fees")).toBe(false);
    expect(isRollover(t)).toBe(false);
    expect(isDynamic(t)).toBe(false);
  });

  it("is the switch's own value once Advanced is on", () => {
    const t: TogglesState = {
      ...DEFAULT_TOGGLES,
      advanced: true,
      fees: true,
      rollover: true,
    };
    expect(isTool(t, "fees")).toBe(true);
    expect(isRollover(t)).toBe(true);
    // Still off: advanced mode enables the switch, it does not turn it on
    expect(isDynamic(t)).toBe(false);
  });

  it("runs the spending rule only while the guide it belongs to is on", () => {
    const t = { ...DEFAULT_TOGGLES, advanced: true, ...SHARE_OF_BALANCE };
    expect(isDynamic(t)).toBe(true);
    expect(isDynamic({ ...t, spendingGuide: false })).toBe(false);
    expect(isDynamic({ ...t, advanced: false })).toBe(false);
  });
});

describe("buildLane", () => {
  it("runs none of the advanced cash flows in basic mode", () => {
    const { plan } = laneA(false);
    // Every one of these is STORED; basic mode shows none of their controls,
    // so the plan carries none of them
    expect(plan.monthlyContribution).toBe(0);
    expect(plan.monthlyWithdrawal).toBe(0);
    expect(plan.contributionStopYear).toBeUndefined();
    expect(plan.annualFeePct).toBe(0);
    // Not gated: with nothing being withdrawn the start year says nothing,
    // and it is the withdrawal itself that basic mode resolves away
    expect(plan.withdrawalStartYear).toBe(5);
  });

  it("runs all of them once Advanced is on", () => {
    const { plan } = laneA(true);
    expect(plan.monthlyContribution).toBe(1000);
    expect(plan.monthlyWithdrawal).toBe(500);
    expect(plan.contributionStopYear).toBe(10);
    expect(plan.annualFeePct).toBe(1);
  });

  it("charges no fee while the Fees tool is off", () => {
    const lane = buildLane(
      "A",
      context({
        sliders: { annualFeeA: 1 },
        toggles: { advanced: true, fees: false },
      }),
      TODAY,
    );
    expect(lane.plan.annualFeePct).toBe(0);
  });

  it("clamps the stop year and the withdrawal start to the horizon", () => {
    // Both sliders are bounded by MAX_YEARS_OF_GROWTH rather than by this
    // lane, so dragging Years down strands them past the end of the plan
    const { plan } = laneA(true, {
      yearsOfGrowthA: 10,
      contributionStopYearA: 30,
      withdrawalStartYearA: 25,
    });
    expect(plan.yearsOfGrowth).toBe(10);
    expect(plan.contributionStopYear).toBe(10);
    expect(plan.withdrawalStartYear).toBe(10);
  });

  it("reads an unset stop year as the lane's current horizon", () => {
    // contributionStopYear is deliberately absent from DEFAULT_SLIDERS: unset
    // means "contribute for the whole horizon", so it follows the Years slider
    expect(DEFAULT_SLIDERS).not.toHaveProperty("contributionStopYearA");
    const lane = buildLane(
      "A",
      context({
        sliders: { yearsOfGrowthA: 12 },
        toggles: { advanced: true },
      }),
      TODAY,
    );
    expect(lane.plan.contributionStopYear).toBe(12);
  });

  it("parses the amount box exactly once, the way the box itself reads it", () => {
    const amount = (currentAmountA: string) =>
      buildLane("A", context({ inputs: { currentAmountA } }), TODAY)
        .initialAmount;
    // A pasted, formatted quarter of a million is a quarter of a million
    expect(amount("250,000.00")).toBe(250000);
    // A cleared box is an empty pot, not the app's opening default
    expect(amount("")).toBe(0);
    // An entry that reads as no number at all means what a cleared box means,
    // rather than reaching the engine as NaN
    expect(amount("not a number")).toBe(0);
    // A negative one keeps its sign and is refused downstream
    expect(amount("-5000")).toBe(-5000);
  });

  it("grows the withdrawal span with the plan, within one hard limit", () => {
    // The default span, for a pot too small to draw more than it
    expect(laneA(true).withdrawalMax).toBe(MAX_MONTHLY_WITHDRAWAL);
    // The most the rate slider could draw from a larger opening balance
    const rich = buildLane(
      "A",
      context({ inputs: { currentAmountA: "3000000" } }),
      TODAY,
    );
    expect(rich.withdrawalMax).toBe(50000);
    // Never below a floor or a ceiling the plan already stores
    const stored = buildLane(
      "A",
      context({ sliders: { withdrawalCeilingA: 25000 } }),
      TODAY,
    );
    expect(stored.withdrawalMax).toBe(25000);
    // And never past the hard limit
    const absurd = buildLane(
      "A",
      context({ inputs: { currentAmountA: "1000000000000" } }),
      TODAY,
    );
    expect(absurd.withdrawalMax).toBe(MAX_MONTHLY_WITHDRAWAL_LIMIT);
  });

  it("re-spans the track around a withdrawal typed past it, then relaxes", () => {
    // The three withdrawal BOXES accept up to MAX_MONTHLY_WITHDRAWAL_LIMIT
    // while their track stays this span (LanePanel's withdrawalSlider), so the
    // span has to close over whatever was typed: it is the only thing keeping
    // the thumb on its own track, and a thumb past the end of its track
    // announces an aria-valuenow outside the range it reports. On a lane whose
    // own balance could never draw $10,000:
    const span = (stored: Partial<SliderValues>) =>
      buildLane("A", context({ sliders: stored }), TODAY).withdrawalMax;

    expect(span({ monthlyWithdrawalA: 5000 })).toBe(MAX_MONTHLY_WITHDRAWAL);
    // Typed past the track, the track follows - so the value is always on it
    expect(span({ monthlyWithdrawalA: 25000 })).toBe(25000);
    // The floor widens it the same way, so all three controls share one track
    // wide enough for the largest figure any of them holds
    expect(span({ withdrawalFloorA: 25000 })).toBe(25000);
    // And it is not a ratchet the plan keeps: drag back down and the track
    // returns to the span this lane can actually justify
    expect(span({ monthlyWithdrawalA: 5000 })).toBe(MAX_MONTHLY_WITHDRAWAL);
  });

  it("names the track it is displayed on and totals on that track", () => {
    const sliders = { yearlyInflation: 3 };
    const nominal = buildLane(
      "A",
      context({ sliders, toggles: { showInflation: false } }),
      TODAY,
    );
    const real = buildLane(
      "A",
      context({ sliders, toggles: { showInflation: true } }),
      TODAY,
    );
    expect(nominal.track).toBe("nominal");
    expect(real.track).toBe("real");
    // One simulation, two tracks: the plans are identical and only the
    // figure being read off them differs
    expect(real.plan).toEqual(nominal.plan);
    expect(nominal.total).toBe(nominal.ending);
    expect(real.total).toBeLessThan(nominal.total);
  });

  it("converts a stored nominal target into the units on screen", () => {
    const sliders = { yearlyInflation: 3, targetValueA: 100000 };
    const nominal = buildLane("A", context({ sliders }), TODAY);
    const real = buildLane(
      "A",
      context({ sliders, toggles: { showInflation: true } }),
      TODAY,
    );
    expect(nominal.displayTarget).toBe(100000);
    // Today's dollars: the same goal, deflated by this lane's own horizon
    // with the Fisher factor the engine itself applies
    const deflator = Math.pow(1.03, -nominal.plan.yearsOfGrowth);
    expect(real.displayTarget).toBe(Math.round(100000 * deflator));
    expect(real.deflator).toBeCloseTo(deflator, 12);
    expect(nominal.deflator).toBe(1);
  });

  it("spans the plan's own no-withdrawal balance and shows the goal as stored", () => {
    const lane = buildLane(
      "A",
      context({
        inputs: { currentAmountA: "25000" },
        sliders: {
          targetValueA: 100_000_000,
          yearsOfGrowthA: 20,
          monthlyWithdrawalA: 1000,
          withdrawalStartYearA: 10,
        },
        toggles: { advanced: true },
      }),
      TODAY,
    );
    expect(lane.maxTarget).toBe(noWithdrawalBalance(lane.plan, lane.track));
    expect(lane.maxTarget).toBeGreaterThan(lane.total);
    // Never the balance some other plan would reach: this pot at 10% for 20
    // years is nowhere near a million, let alone the $86,000,000 the old
    // ceiling reported for a 30% return and a $5,000 contribution
    expect(lane.maxTarget).toBeLessThan(1_000_000);
    // The goal is the goal, however far above the span it sits
    expect(lane.displayTarget).toBe(100_000_000);
  });

  it("spans the projection itself where there is no fixed withdrawal", () => {
    for (const toggles of [{}, { advanced: true, ...SHARE_OF_BALANCE }]) {
      const lane = buildLane(
        "A",
        context({
          inputs: { currentAmountA: "25000" },
          sliders: { yearsOfGrowthA: 20, monthlyWithdrawalA: 1000 },
          toggles,
        }),
        TODAY,
      );
      expect(lane.maxTarget).toBe(Math.max(lane.total, 1));
    }
  });
});

describe("buildLanes", () => {
  const rolling = (yearsOfGrowthA: number, yearsOfGrowthB: number) =>
    buildLanes(
      context({
        inputs: { currentAmountA: "150000", currentAmountB: "60000" },
        sliders: { yearsOfGrowthA, yearsOfGrowthB },
        toggles: { advanced: true, rollover: true },
      }),
      TODAY,
    );

  it("rolls A into B at A's finish year when it fits", () => {
    const { A, B, rolloverApplied } = rolling(10, 30);
    expect(rolloverApplied).toBe(true);
    expect(B.plan.rollOver).toBe(true);
    expect(B.plan.investmentToRoll).toBe(A.ending);
    expect(B.plan.yearOfRollover).toBe(10);
  });

  it("declines the roll when A outlives B, rather than extending B", () => {
    const { B, rolloverApplied } = rolling(30, 10);
    expect(rolloverApplied).toBe(false);
    expect(B.plan.rollOver).toBe(false);
    expect(B.plan.investmentToRoll).toBe(0);
    expect(B.plan.yearOfRollover).toBeUndefined();
    // B's horizon is still the one its own Years slider describes
    expect(B.plan.yearsOfGrowth).toBe(10);
  });

  it("decides in whole months, the unit both engines step in", () => {
    // 10.04 years and 10 years are both 120 months. Compared as years the
    // screen said "Not applied" while the simulation, which compares months,
    // rolled A into B and drew the cone for it.
    const { A, B, rolloverApplied } = rolling(10.04, 10);
    expect(rolloverApplied).toBe(true);
    const settings = { volatility: 0, seed: 1, returnModel: "normal" } as const;
    expect(
      runRolloverSimulation(
        toMcParams(A, settings),
        toMcParams(B, settings),
      ).at(-1)!.p50,
    ).toBe(B.total);
    // One month more really does outlive B
    expect(rolling(10.1, 10).rolloverApplied).toBe(false);
  });

  it("leaves B exactly where rollover-off leaves it when the roll is declined", () => {
    const declined = rolling(30, 10);
    const off = buildLanes(
      context({
        inputs: { currentAmountA: "150000", currentAmountB: "60000" },
        sliders: { yearsOfGrowthA: 30, yearsOfGrowthB: 10 },
        toggles: { advanced: true },
      }),
      TODAY,
    );
    expect(declined.B.total).toBe(off.B.total);
  });

  it("rolls nothing while the tool is off, however well it would fit", () => {
    const { B, rolloverApplied } = buildLanes(
      context({
        sliders: { yearsOfGrowthA: 10, yearsOfGrowthB: 30 },
        toggles: { advanced: true, rollover: false },
      }),
      TODAY,
    );
    expect(rolloverApplied).toBe(false);
    expect(B.plan.rollOver).toBe(false);
  });
});

describe("a goal", () => {
  const PLAN = {
    projectedGainA: 7,
    yearsOfGrowthA: 20,
    monthlyContributionA: 200,
    monthlyWithdrawalA: 1000,
    withdrawalStartYearA: 10,
  };

  /** A $25,000 pot carrying every input a goal could be tempted by */
  const laneIn = (
    over: Partial<TogglesState> = {},
    sliders: Partial<SliderValues> = {},
  ) =>
    buildLane(
      "A",
      context({
        inputs: { currentAmountA: "25000" },
        sliders: { ...PLAN, ...sliders },
        toggles: { advanced: true, ...over },
      }),
      TODAY,
    );

  /** The same lane once `goal` has been set on it */
  const withGoal = (
    goal: number,
    over: Partial<TogglesState> = {},
    sliders: Partial<SliderValues> = {},
  ) =>
    laneIn(over, {
      ...sliders,
      targetValueA: storedGoal(laneIn(over, sliders), goal),
    });

  it("is stored as asked and moves nothing, in any mode", () => {
    for (const over of [{ advanced: false }, {}, SHARE_OF_BALANCE]) {
      for (const goal of [1, 10_000, 100_000_000]) {
        const after = withGoal(goal, over);
        expect(after.goal).toBe(goal);
        expect(after.plan).toEqual(laneIn(over).plan);
      }
    }
  });

  it("set on the inflated track is stored as its nominal equivalent", () => {
    const inflated = { showInflation: true };
    const goal = 50_000;
    const after = withGoal(goal, inflated);
    expect(after.goal).toBe(Math.round(goal / laneIn(inflated).deflator));
    expect(after.goal).toBeGreaterThan(goal);
    // Shown again in today's dollars, it is exactly the goal that was set
    expect(after.displayTarget).toBe(goal);
  });

  it("too large to store is capped in the units the control shows", () => {
    // A goal is held nominal, so one set in today's dollars on a long,
    // inflationary plan is stored as a much larger figure. The cap is applied
    // in DISPLAY units, so the box shows what was stored rather than an
    // unrecognisable number the state clamp handed back.
    const extreme = { yearsOfGrowthA: 100, yearlyInflation: 10 };
    const inflated = { showInflation: true };
    const typed = 999_999_999_999;
    const after = withGoal(typed, inflated, extreme);
    expect(after.goal).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
    expect(after.goal).toBeGreaterThan(0);
    // What the control shows next is what is stored, to the dollar, and it
    // is the largest goal this plan can express rather than what was typed
    expect(after.displayTarget).toBeLessThan(typed);
    expect(
      Math.abs(
        after.displayTarget -
          Math.floor(Number.MAX_SAFE_INTEGER * after.deflator),
      ),
    ).toBeLessThanOrEqual(1);
    // And it is stable: setting the goal the box now shows stores the same
    expect(storedGoal(after, after.displayTarget)).toBe(after.goal);
  });

  it("is cleared by anything that is not one", () => {
    for (const cleared of [0, -5000, NaN, Infinity]) {
      expect(storedGoal(laneIn(), cleared)).toBe(0);
    }
  });

  it("does not read as reached a goal well above the balance, at any horizon", () => {
    // 10% inflation over 100 years makes one real dollar worth $13,781
    // nominal at the horizon: a goal $1,000 above a $25,000 pot is still a
    // miss on any track
    const long = {
      yearsOfGrowthA: 100,
      yearlyInflation: 10,
      projectedGainA: 0,
      monthlyContributionA: 0,
      monthlyWithdrawalA: 0,
    };
    const missed = laneIn({}, { ...long, targetValueA: 26_000 });
    expect(missed.total).toBe(25_000);
    expect(missed.targetReached).toBeUndefined();
    // And with no inflation at all the two tracks are one: a goal one
    // dollar above the balance is a miss, not noise
    const flat = { ...long, yearlyInflation: 0 };
    expect(
      laneIn({}, { ...flat, targetValueA: 25_001 }).targetReached,
    ).toBeUndefined();
    expect(
      laneIn({}, { ...flat, targetValueA: 25_000 }).targetReached,
    ).toBeDefined();
  });

  it("the plan holds today is reached on a horizon of zero", () => {
    const lane = laneIn({}, { yearsOfGrowthA: 0, targetValueA: 25_000 });
    expect(lane.matrix).toEqual([]);
    expect(lane.total).toBe(25_000);
    expect(lane.targetReached?.x).toEqual(TODAY);
  });
});

/* ---------- Tools that change what a withdrawal means ---------- */

describe("tax and indexed spending are resolved at the lane boundary", () => {
  const built = (toggles: Partial<TogglesState>) =>
    buildLane(
      "A",
      context({
        inputs: { currentAmountA: "400000" },
        sliders: {
          monthlyWithdrawalA: 2000,
          withdrawalStartYearA: 0,
          withdrawalTaxA: 25,
          yearlyInflation: 3,
        },
        toggles,
      }),
      TODAY,
    );

  it("simulates no tax while the tool is off, whatever is stored", () => {
    // Same rule as fees and the dynamic policy: the slider keeps its value so
    // flipping the tool back on restores it, while `plan` describes exactly
    // what is being simulated
    expect(built({ advanced: true }).plan.withdrawalTaxPct).toBe(0);
    expect(built({ advanced: true, taxes: true }).plan.withdrawalTaxPct).toBe(
      25,
    );
  });

  it("runs neither tool in basic mode", () => {
    const basic = built({ taxes: true, spendingKeepsPace: true });
    expect(basic.plan.withdrawalTaxPct).toBe(0);
    expect(basic.plan.spendingKeepsPace).toBe(false);
  });

  it("sells more than it spends once the tool is on", () => {
    const untaxed = built({ advanced: true });
    const taxed = built({ advanced: true, taxes: true });
    expect(taxed.withdrawals[0]).toBeCloseTo(2000 / 0.75, 6);
    expect(taxed.total).toBeLessThan(untaxed.total);
  });

  it("raises the payment every year once spending keeps pace", () => {
    const indexed = built({ advanced: true, spendingKeepsPace: true });
    expect(indexed.plan.spendingKeepsPace).toBe(true);
    expect(indexed.withdrawals[12]).toBeGreaterThan(indexed.withdrawals[0]);
  });
});

describe("a share-of-balance rule held at its ceiling says so", () => {
  const policy = (initial: string, ceiling: number) =>
    buildLane(
      "A",
      context({
        inputs: { currentAmountA: initial },
        sliders: {
          withdrawalRateA: 4,
          withdrawalFloorA: 0,
          withdrawalCeilingA: ceiling,
          withdrawalStartYearA: 0,
          yearlyInflation: 0,
        },
        toggles: { advanced: true, ...SHARE_OF_BALANCE },
      }),
      TODAY,
    );

  it("is quiet while the rate is what sets the withdrawal", () => {
    // $1,000,000 at 4% asks for $3,333/mo, well inside a $10,000 ceiling
    expect(policy("1000000", 10000).ceilingBinds).toBe(false);
  });

  it("reads the balance the policy is evaluated on, not the opening one", () => {
    // withdrawalStartYear 0 indexes the monthly matrix at -1 and falls through
    // to the opening amount, so the array lookup itself only runs on a later
    // start - the off-by-one-prone half, since matrix[k] is the balance at the
    // END of month k+1 while the policy is evaluated BEFORE month k+1.
    // $1,000,000 at 7% is $1,417,625 after five years; 4% of that is $4,725/mo.
    const later = (ceiling: number) =>
      buildLane(
        "A",
        context({
          inputs: { currentAmountA: "1000000" },
          sliders: {
            projectedGainA: 7,
            yearsOfGrowthA: 30,
            monthlyContributionA: 0,
            withdrawalRateA: 4,
            withdrawalFloorA: 0,
            withdrawalCeilingA: ceiling,
            withdrawalStartYearA: 5,
            yearlyInflation: 0,
          },
          toggles: { advanced: true, ...SHARE_OF_BALANCE },
        }),
        TODAY,
      );
    expect(later(10000).withdrawals[0]).toBeCloseTo(4725.42, 1);
    expect(later(10000).ceilingBinds).toBe(false);
    expect(later(4000).ceilingBinds).toBe(true);
  });

  it("is false for a lane with no policy to cap", () => {
    const fixed = buildLane(
      "A",
      context({
        inputs: { currentAmountA: "5000000" },
        sliders: { monthlyWithdrawalA: 10000, withdrawalStartYearA: 0 },
        toggles: { advanced: true },
      }),
      TODAY,
    );
    expect(fixed.ceilingBinds).toBe(false);
  });

  it("reports a ceiling that has turned the policy into a flat payment", () => {
    // $5,000,000 at 4% asks for $16,667/mo and gets $10,000 - and $10,000 is
    // the DEFAULT ceiling, which is the slider span rather than a figure
    // anybody chose, so this binds on plans nobody has touched it on
    const big = policy("5000000", 10000);
    expect(big.ceilingBinds).toBe(true);
    expect(big.withdrawals[0]).toBe(10000);
    expect(policy("5000000", 1_000_000).ceilingBinds).toBe(false);
  });
});

describe("early access", () => {
  const early = (
    sliders: Record<string, number>,
    toggles: Partial<LaneContext["toggles"]> = {},
  ) =>
    buildLane(
      "A",
      {
        sliders: {
          ...DEFAULT_SLIDERS,
          yearsOfGrowthA: 20,
          withdrawalStartYearA: 10,
          earlyDrawA: 500,
          rothBasisA: 40_000,
          ...sliders,
        },
        inputs: { ...DEFAULT_INPUTS, currentAmountA: "100000" },
        toggles: {
          ...DEFAULT_TOGGLES,
          advanced: true,
          earlyAccess: true,
          ...toggles,
        },
      },
      TODAY,
    );

  it("reaches the plan only while its tool is on", () => {
    expect(early({}).plan.earlyAccess).toEqual({
      monthlyDraw: 500,
      startYear: 0,
      rothBasis: 40_000,
      annualConversion: 0,
    });
    expect(early({}).draws).toBe(true);
    expect(early({}, { earlyAccess: false }).plan.earlyAccess).toBeUndefined();
    expect(early({}, { advanced: false }).plan.earlyAccess).toBeUndefined();
  });

  it("is absent when there is nothing to draw, or no year to draw it in", () => {
    expect(early({ earlyDrawA: 0 }).plan.earlyAccess).toBeUndefined();
    expect(early({ withdrawalStartYearA: 0 }).plan.earlyAccess).toBeUndefined();
    // Stranded past the withdrawal date by a later change to it: a report
    // would otherwise print "from year 12 to year 10"
    expect(early({ earlyDrawStartYearA: 12 }).plan.earlyAccess).toBeUndefined();
  });

  it("claims no more contributions than the account holds", () => {
    expect(early({ rothBasisA: 900_000 }).plan.earlyAccess?.rothBasis).toBe(
      100_000,
    );
  });
});

describe("dated income and expenses", () => {
  const pension: Cashflow = {
    id: "p",
    name: "Pension",
    kind: "income",
    lane: "A",
    amount: 3_000,
    startYear: 0,
    endYear: 5,
  };
  const dated = (
    toggles: Partial<TogglesState> = {},
    cashflows: Cashflow[] = [pension],
  ) =>
    buildLane(
      "A",
      {
        ...context({
          inputs: { currentAmountA: "400000" },
          sliders: {
            projectedGainA: 6,
            yearsOfGrowthA: 20,
            monthlyWithdrawalA: 3_000,
          },
          toggles: { advanced: true, cashflows: true, ...toggles },
        }),
        cashflows,
      },
      TODAY,
    );

  it("reach the plan only while the tool is on, and only their own lane", () => {
    expect(dated().plan.cashflows).toHaveLength(1);
    expect(dated({ cashflows: false }).plan.cashflows).toBeUndefined();
    expect(dated({ advanced: false }).plan.cashflows).toBeUndefined();
    expect(
      dated({}, [{ ...pension, lane: "B" }]).plan.cashflows,
    ).toBeUndefined();
  });

  it("measures the opening draw in the month it is first asked for", () => {
    // The pension covers the withdrawal for five years, so the first one is
    // taken from what the account has grown to by then, not from $400,000
    const lane = dated();
    expect(lane.firstDrawMonth).toBe(60);
    expect(lane.balanceAtStart).toBe(lane.monthlyMatrix[59].nominal);
    expect(lane.balanceAtStart).toBeGreaterThan(530_000);
    // With nothing dated it is the month withdrawals begin, as it always was
    const plain = dated({ cashflows: false });
    expect(plain.firstDrawMonth).toBe(0);
    expect(plain.balanceAtStart).toBe(400_000);
  });

  it("count as taking money out when an expense is all there is", () => {
    const fees: Cashflow = { ...pension, kind: "expense", startYear: 2 };
    const lane = buildLane(
      "A",
      {
        ...context({ toggles: { advanced: true, cashflows: true } }),
        cashflows: [fees],
      },
      TODAY,
    );
    expect(lane.withdrawals).toEqual([]);
    expect(lane.draws).toBe(true);
  });
});
