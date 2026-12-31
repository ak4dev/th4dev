/* ==================================================
 * Target Value Contract
 *
 * The rules the Target Value control must keep, checked
 * over generated plans in every mode rather than a
 * handful of hand-picked ones. Each was broken once, by a
 * change that passed the suite of its day.
 *
 *  1. A target moves NO input, in any mode. (A solver once
 *     raised Return % to whatever closed the gap: one
 *     slider drag turned a $198,000 plan into a $5,000,000
 *     one. A later one moved the withdrawal alone, on the
 *     plan line's steady return; what a plan can pay is now
 *     the Spending Guide's to say, and the user's to set.)
 *  2. The goal is stored exactly as asked. (It was once
 *     replaced by the balance the plan reached, so it
 *     could not be lowered past the withdrawal's reach.)
 *  3. The slider spans THIS plan's reachable range, never
 *     a balance some other plan could reach. (It once ran
 *     to the balance at a 30% return, about $72,000,000 on
 *     the default plan, so the projection sat at 0.3% of
 *     the track.)
 *  4. A goal set to the projection on one track still
 *     reads as reached on the other after Inflated flips.
 *
 * Plans are drawn from a seeded generator, one seed per
 * mode, so a failure names the plan that produced it and
 * reproduces on every run. Change the seeds only to widen
 * the net, never to make a red run green.
 * ================================================== */

import { describe, it, expect } from "vitest";
import {
  buildLane,
  storedGoal,
  type Lane,
  type LaneContext,
} from "../lane-model";
import { InvestmentCalculator } from "../investment-growth-calculator";
import {
  DEFAULT_INPUTS,
  DEFAULT_SLIDERS,
  DEFAULT_TOGGLES,
} from "../state-manager";
import type { SliderValues, TogglesState } from "../../types/types";

const TODAY = new Date(2026, 0, 1);

const SHARE_OF_BALANCE = { spendingGuide: true, dynamicWithdrawal: true };

/** mulberry32: a tiny seeded generator, so every run draws the same plans */
const mulberry32 = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const MODES: { name: string; toggles: Partial<TogglesState> }[] = [
  { name: "basic", toggles: {} },
  { name: "basic, inflated", toggles: { showInflation: true } },
  { name: "advanced, fixed withdrawal", toggles: { advanced: true } },
  {
    name: "advanced, fixed withdrawal, inflated, fees",
    toggles: { advanced: true, showInflation: true, fees: true },
  },
  {
    name: "advanced, spending guide",
    toggles: { advanced: true, spendingGuide: true },
  },
  {
    name: "advanced, share of balance",
    toggles: { advanced: true, ...SHARE_OF_BALANCE },
  },
  {
    name: "advanced, share of balance, inflated",
    toggles: { advanced: true, ...SHARE_OF_BALANCE, showInflation: true },
  },
];

/**
 * A plan drawn across the whole range every slider offers. Most plans
 * withdraw inside their horizon so the withdrawal has something to do; a
 * few deliberately start withdrawing at the horizon, where no setting of it
 * can move the balance, and a few store a withdrawal above the default span
 * so the widened control is exercised.
 */
const randomPlan = (
  rand: () => number,
  toggles: Partial<TogglesState>,
): LaneContext => {
  const years = Math.max(1, Math.round(rand() * 80) / 2); // 1..40, half years
  const step = (max: number, granularity = 1) =>
    Math.round((rand() * max) / granularity) * granularity;
  const withdrawalStart =
    rand() < 0.15 ? years : Math.min(years - 0.5, step(40, 0.5));
  const withdrawal = rand() < 0.15 ? 10_000 + step(20_000) : step(5000);
  const sliders: Partial<SliderValues> = {
    projectedGainA: step(15, 0.01),
    yearsOfGrowthA: years,
    monthlyContributionA: step(3000),
    contributionStopYearA: Math.min(years, step(40, 0.5)),
    monthlyWithdrawalA: withdrawal,
    withdrawalStartYearA: Math.max(0, withdrawalStart),
    withdrawalRateA: 2 + step(6, 0.1),
    withdrawalFloorA: step(1000),
    withdrawalCeilingA: 1000 + step(9000),
    annualFeeA: step(1, 0.01),
    yearlyInflation: step(6, 0.1),
    targetValueA: 0,
  };
  return {
    sliders: { ...DEFAULT_SLIDERS, ...sliders },
    inputs: {
      ...DEFAULT_INPUTS,
      currentAmountA: String(1000 + step(2_000_000)),
    },
    toggles: { ...DEFAULT_TOGGLES, ...toggles },
  };
};

/** Goals to ask of a lane: far below, around, and far above its projection */
const goalsFor = (lane: Lane): number[] => [
  ...new Set(
    [
      1,
      Math.floor(lane.total * 0.25),
      Math.floor(lane.total * 0.75),
      lane.total,
      Math.ceil(lane.total * 1.5),
      Math.ceil(lane.maxTarget * 3),
      123_456_789,
    ].filter((goal) => goal > 0),
  ),
];

/** The plan once `goal` has been set on its control */
const withGoal = (ctx: LaneContext, lane: Lane, goal: number): LaneContext => ({
  ...ctx,
  sliders: { ...ctx.sliders, targetValueA: storedGoal(lane, goal) },
});

/** The plan's ending balance on the lane's track with the withdrawal set to `w` */
const withWithdrawal = (lane: Lane, w: number): number =>
  new InvestmentCalculator(
    { ...lane.plan, monthlyWithdrawal: w },
    TODAY,
  ).calculateGrowth()[lane.track];

const PLANS_PER_MODE = 40;

MODES.forEach((mode, modeIndex) => {
  describe(`Target Value contract: ${mode.name}`, () => {
    const rand = mulberry32(0x7448_0001 + modeIndex);
    const cases = Array.from({ length: PLANS_PER_MODE }, (_, i) => ({
      i,
      ctx: randomPlan(rand, mode.toggles),
    }));
    const toggles: TogglesState = { ...DEFAULT_TOGGLES, ...mode.toggles };

    it("1. moves no input, and nothing the plan reaches", () => {
      for (const { i, ctx } of cases) {
        const lane = buildLane("A", ctx, TODAY);
        for (const goal of goalsFor(lane)) {
          const after = buildLane("A", withGoal(ctx, lane, goal), TODAY);
          const why = `plan #${i} in ${mode.name}, goal ${goal}`;
          expect(after.plan, why).toEqual(lane.plan);
          expect(after.total, why).toBe(lane.total);
          expect(after.maxTarget, why).toBe(lane.maxTarget);
        }
      }
    });

    it("2. stores the goal as asked, exactly, in any direction and at any distance", () => {
      for (const { i, ctx } of cases) {
        const lane = buildLane("A", ctx, TODAY);
        for (const goal of goalsFor(lane)) {
          const after = buildLane("A", withGoal(ctx, lane, goal), TODAY);
          const why = `plan #${i} in ${mode.name}: asked ${goal}, control shows ${after.displayTarget}`;
          // Exactly: a goal on the inflated track is stored nominal and shown
          // deflated again, and for a deflator of at most 1 that round trip
          // is exact
          expect(after.displayTarget, why).toBe(goal);
          expect(after.goal, why).toBe(Math.round(goal / lane.deflator));
        }
      }
    });

    it("3. spans this plan's own reachable range and nothing beyond it", () => {
      const fixed = toggles.advanced && !toggles.dynamicWithdrawal;
      for (const { i, ctx } of cases) {
        const lane = buildLane("A", ctx, TODAY);
        const why = `plan #${i} in ${mode.name}`;
        // Stated independently of the lane: the plan's own balance with no
        // fixed withdrawal, simulated here
        const noWithdrawal = withWithdrawal(lane, 0);
        if (fixed) {
          expect(lane.maxTarget, why).toBe(Math.max(noWithdrawal, 1));
          expect(lane.maxTarget, why).toBeGreaterThanOrEqual(lane.total);
        } else {
          expect(lane.maxTarget, why).toBe(Math.max(lane.total, 1));
        }
        // Never the balance some other plan would reach
        expect(lane.maxTarget, why).toBeLessThanOrEqual(
          Math.max(noWithdrawal, 1),
        );
      }
    });

    it("4. reads a goal set to the projection as reached on both tracks", () => {
      for (const { i, ctx } of cases) {
        const lane = buildLane("A", ctx, TODAY);
        if (lane.total <= 0) continue;
        const set = withGoal(ctx, lane, lane.total);
        for (const showInflation of [false, true]) {
          const flipped = buildLane(
            "A",
            { ...set, toggles: { ...ctx.toggles, showInflation } },
            TODAY,
          );
          const why = `plan #${i} in ${mode.name}, viewed ${showInflation ? "inflated" : "nominal"}: goal ${flipped.displayTarget}, ending ${flipped.total}`;
          // The goal may sit at most a dollar ABOVE the balance either way
          expect(
            flipped.displayTarget - flipped.total,
            why,
          ).toBeLessThanOrEqual(1);
          expect(flipped.targetReached, why).toBeDefined();
        }
      }
    });
  });
});

describe("Target Value contract: the default plan", () => {
  const ctx: LaneContext = {
    sliders: { ...DEFAULT_SLIDERS },
    inputs: { ...DEFAULT_INPUTS },
    toggles: { ...DEFAULT_TOGGLES },
  };

  it("ends where $10,000 at 10% for 30 years ends, and the slider spans exactly that", () => {
    const lane = buildLane("A", ctx, TODAY);
    expect(lane.total).toBe(198_373);
    expect(lane.maxTarget).toBe(198_373);
  });

  it("keeps the return at 10% and the balance at $198,373 for a goal of $5,000,000", () => {
    // The interaction behind the complaint: this drag used to raise the
    // return to 20.9% and the ending balance to $5,007,087
    const lane = buildLane("A", ctx, TODAY);
    const after = buildLane("A", withGoal(ctx, lane, 5_000_000), TODAY);
    expect(after.total).toBe(198_373);
    expect(after.plan.projectedGain).toBe(10);
    expect(after.displayTarget).toBe(5_000_000);
    expect(after.targetReached).toBeUndefined();
  });

  it("stores a goal of $9,000 as $9,000 and keeps the return at 10%", () => {
    // The exact interaction that used to floor the return at 0% and snap the
    // goal back to the $10,000 opening balance
    const lane = buildLane("A", ctx, TODAY);
    const after = buildLane("A", withGoal(ctx, lane, 9000), TODAY);
    expect(after.total).toBe(198_373);
    expect(after.plan.projectedGain).toBe(10);
    expect(after.displayTarget).toBe(9000);
    // Reached in the first year: $10,000 at 10% is past $9,000 from day one
    expect(after.targetReached).toBe(after.matrix[0]);
  });
});
