/* ==================================================
 * Spending Guide Contract
 *
 * What the guide says has to be what the simulation does.
 * So nothing here is checked against the guide's own
 * search: each answer is set on the plan, and the plan is
 * simulated the way the page simulates it, through the
 * same entry points the cone and its rows come from.
 *
 *  1. The chance it quotes is what the risk rows count.
 *  2. The withdrawal it suggests has the chance asked for,
 *     and a dollar more does not.
 *  3. The same goes for the balances it names.
 *  4. With no volatility it is the plan line's own answer.
 *  5. A share-of-balance rule does at its first review
 *     what the guide says it will.
 *
 * Plans are drawn from a seeded generator, so a failure
 * names the plan and reproduces.
 * ================================================== */

import { describe, expect, it } from "vitest";
import type { PlanInputs, TogglesState } from "../../types/types";
import {
  MAX_AMOUNT,
  MAX_MONTHLY_WITHDRAWAL_LIMIT,
} from "../../constants/app-constants";
import { InvestmentCalculator } from "../investment-growth-calculator";
import { buildLanes } from "../lane-model";
import { runMonteCarlo, toMcParams } from "../lane-monte-carlo";
import { makeRandom, simulateAll, type MonteCarloParams } from "../monte-carlo";
import {
  describeLasting,
  describeMost,
  furthest,
  guideInput,
  ruleGuide,
  spendingGuide,
  usedChances,
  type GuideInput,
} from "../spending-guide";
import { SHARE_OF_BALANCE, laneContext } from "./fixtures/lane-context";

const TODAY = new Date(2026, 0, 15);
const RUNS = 200;

const lane = (o: Partial<MonteCarloParams> = {}): MonteCarloParams => ({
  initialAmount: 1_000_000,
  projectedGain: 7,
  yearsOfGrowth: 30,
  monthlyContribution: 0,
  monthlyWithdrawal: 3_000,
  withdrawalStartYear: 0,
  inflationPct: 2.5,
  spendingKeepsPace: true,
  volatility: 18,
  simCount: RUNS,
  seed: 11,
  returnModel: "clustered",
  ...o,
});

const ask = (o: Partial<GuideInput> = {}): GuideInput => ({
  a: lane(),
  b: lane({ initialAmount: 400_000, monthlyWithdrawal: 1_200 }),
  mode: "combined",
  chances: { target: 90, cut: 80, raise: 95 },
  goals: { A: 0, B: 0 },
  ...o,
});

/** Chance of lasting per lane, read off the very bands the risk rows print */
const chances = ({ a, b, mode }: GuideInput) => {
  const { mcBandsA, mcBandsB } = runMonteCarlo({
    a,
    b,
    mode,
    track: "nominal",
  });
  const last = mcBandsA.at(-1)!;
  if (mode === "individual") {
    return { A: 1 - last.depletedPct, B: 1 - mcBandsB.at(-1)!.depletedPct };
  }
  const legs = last.legDepletion!;
  // Once A rolls into B, A's withdrawal lasts only if both accounts do
  const rolls = mode === "rollover" && a.yearsOfGrowth <= b.yearsOfGrowth;
  return { A: 1 - (rolls ? last.depletedPct : legs.a), B: 1 - legs.b };
};

/** The question with one number of one lane changed */
const change = (
  input: GuideInput,
  id: "A" | "B",
  o: Partial<MonteCarloParams>,
): GuideInput =>
  id === "A"
    ? { ...input, a: { ...input.a, ...o } }
    : { ...input, b: { ...input.b, ...o } };

/* ---------- The search ---------- */

describe("furthest", () => {
  const rand = makeRandom(5);

  it("finds the breaking point a full count would, from any first guess", () => {
    for (let trial = 0; trial < 200; trial++) {
      const breaks = Array.from({ length: 50 }, () =>
        Math.floor(rand() ** 3 * 100_000),
      );
      const needed = 1 + Math.floor(rand() * 50);
      // The largest value at least `needed` runs bear is the needed-th largest
      const expected = [...breaks].sort((x, y) => y - x)[needed - 1];
      const search = {
        runs: 50,
        needed,
        guess: Math.floor(rand() * 200_000),
      };
      const why = `trial ${trial}: needed ${needed}, guess ${search.guess}`;
      expect(
        furthest({
          ...search,
          lasts: (value) => (run) => value <= breaks[run],
          safe: 0,
          beyond: 1_000_001,
        }),
        why,
      ).toBe(expected);
      // The same, looking down: the smallest balance enough runs survive on
      const up = [...breaks].sort((x, y) => x - y)[needed - 1];
      expect(
        furthest({
          ...search,
          lasts: (value) => (run) => value >= breaks[run],
          safe: 1_000_000,
          beyond: -1,
        }),
        why,
      ).toBe(up);
    }
  });

  it("answers with an end of the range, or that there is no answer", () => {
    const search = { runs: 10, needed: 9, safe: 0, beyond: 101, guess: 7 };
    expect(furthest({ ...search, lasts: () => () => true })).toBe(100);
    expect(furthest({ ...search, lasts: (v) => () => v === 0 })).toBe(0);
    expect(furthest({ ...search, lasts: () => () => false })).toBeUndefined();
  });

  it("asks a run again only while the answer could depend on it", () => {
    let asked = 0;
    furthest({
      runs: 2_000,
      needed: 1_800,
      lasts: (value) => (run) => {
        asked++;
        return value <= 1_000 + run * 7;
      },
      safe: 0,
      beyond: MAX_MONTHLY_WITHDRAWAL_LIMIT + 1,
      guess: 3_000,
    });
    // Twenty-odd values tried on every run would be more than 40,000
    expect(asked).toBeLessThan(12_000);
  });
});

/* ---------- Against the simulation ---------- */

const MODES = ["combined", "individual", "rollover"] as const;

/** Two lanes across what the sliders offer, withdrawing inside their horizon */
const randomQuestion = (
  rand: () => number,
  mode: (typeof MODES)[number],
): GuideInput => {
  const pick = <T>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];
  const step = (max: number, by = 1) => Math.round((rand() * max) / by) * by;
  const seed = step(1e6);
  const returnModel = pick(["clustered", "normal"] as const);
  const one = (years: number): MonteCarloParams => {
    const start = pick([0, 0, step(years - 1, 0.5)]);
    return lane({
      seed,
      returnModel,
      initialAmount: 50_000 + step(1_500_000),
      projectedGain: 3 + step(8, 0.1),
      volatility: 5 + step(20),
      yearsOfGrowth: years,
      withdrawalStartYear: start,
      monthlyWithdrawal: 200 + step(6_000),
      monthlyContribution: pick([0, step(2_000)]),
      contributionStopYear: start,
      annualFeePct: pick([0, 0.5]),
      withdrawalTaxPct: pick([0, 25]),
      spendingKeepsPace: pick([true, false]),
      cashflows: pick([
        undefined,
        [
          {
            kind: "income",
            amount: 1_000,
            startYear: step(years, 0.5),
            indexed: true,
          },
          {
            kind: "expense",
            amount: 20_000,
            startYear: step(years, 0.5),
            once: true,
          },
        ],
      ]),
    });
  };
  const years = 8 + step(20, 0.5);
  return ask({
    mode,
    a: one(mode === "rollover" ? Math.max(3, step(years, 0.5)) : years),
    b: one(years),
    chances: { target: 50 + step(49), cut: 60, raise: 95 },
  });
};

for (const mode of MODES) {
  describe(`the guide against the simulation: ${mode}`, () => {
    const rand = makeRandom(0x6715 + mode.length);
    const cases = Array.from({ length: 12 }, (_, i) => {
      const drawn = randomQuestion(rand, mode);
      const input = { ...drawn, chances: usedChances(drawn.chances) };
      return { i, input, guide: spendingGuide(input) };
    });
    const at = (percent: number) => percent / 100 - 1e-9;

    it("1. quotes the chance the risk rows count", () => {
      for (const { i, input, guide } of cases) {
        const counted = chances(input);
        for (const id of ["A", "B"] as const) {
          expect(guide[id]!.chance, `plan #${i}, ${id}`).toBeCloseTo(
            counted[id],
            9,
          );
        }
      }
    });

    it("2. suggests a withdrawal with that chance, to the dollar", () => {
      let suggested = 0;
      for (const { i, input, guide } of cases) {
        for (const id of ["A", "B"] as const) {
          const { withdrawal } = guide[id]!;
          const chanceOf = (monthlyWithdrawal: number) =>
            chances(change(input, id, { monthlyWithdrawal }))[id];
          const why = `plan #${i}, ${id}: suggested ${withdrawal} for ${input.chances.target}%`;
          if (withdrawal === undefined) {
            expect(chanceOf(0), why).toBeLessThan(at(input.chances.target));
            continue;
          }
          suggested++;
          expect(chanceOf(withdrawal), why).toBeGreaterThanOrEqual(
            at(input.chances.target),
          );
          expect(chanceOf(withdrawal + 1), why).toBeLessThan(
            at(input.chances.target),
          );
        }
      }
      expect(suggested).toBeGreaterThan(12);
    });

    it("3. names balances with those chances, to the dollar", () => {
      const seen = { cut: 0, raise: 0 };
      for (const { i, input, guide } of cases) {
        for (const id of ["A", "B"] as const) {
          for (const side of ["cut", "raise"] as const) {
            const rail = guide[id]![side];
            const wanted = input.chances[side];
            const why = `plan #${i}, ${id}: ${side} at ${rail?.balance}`;
            if (!rail) {
              if (side === "cut" && guide[id]!.chance >= at(wanted)) {
                // Only when an empty account today would still not reach it
                const empty = change(input, id, { initialAmount: 1 });
                expect(chances(empty)[id], why).toBeGreaterThanOrEqual(
                  at(wanted),
                );
              }
              continue;
            }
            seen[side]++;
            const moved = (initialAmount: number) =>
              change(input, id, { initialAmount });
            expect(
              chances(moved(rail.balance))[id],
              why,
            ).toBeGreaterThanOrEqual(at(wanted));
            expect(chances(moved(rail.balance - 1))[id], why).toBeLessThan(
              at(wanted),
            );
            // And the withdrawal beside it is what the guide would suggest there
            expect(rail.withdrawal, why).toBe(
              spendingGuide(moved(rail.balance))[id]!.withdrawal ?? 0,
            );
          }
        }
      }
      expect(Math.min(seen.cut, seen.raise)).toBeGreaterThan(2);
    });
  });
}

/* ---------- What lasting means ---------- */

describe("what counts as lasting", () => {
  it("includes leaving the goal, measured on the runs' own endings", () => {
    const goal = 500_000;
    const input = ask({ goals: { A: goal, B: 0 } });
    const guide = spendingGuide(input).A!;
    // With nothing ever paid in, a run that ends on the goal never ran dry, so
    // the endings alone are an independent count
    const share = (monthlyWithdrawal: number) =>
      simulateAll({ ...input.a, monthlyWithdrawal }).filter(
        (run) => run.at(-1)! >= goal,
      ).length / RUNS;
    expect(guide.chance).toBe(share(input.a.monthlyWithdrawal));
    expect(share(guide.withdrawal!)).toBeGreaterThanOrEqual(0.9);
    expect(share(guide.withdrawal! + 1)).toBeLessThan(0.9);
    expect(guide.withdrawal).toBeLessThan(
      spendingGuide(ask()).A!.withdrawal! - 200,
    );
  });

  it("asks more of a withdrawal the more certain it has to be", () => {
    const suggested = [50, 70, 90, 99].map(
      (target) =>
        spendingGuide(ask({ chances: { target, cut: 50, raise: 99 } })).A!
          .withdrawal!,
    );
    expect(suggested).toEqual([...suggested].sort((x, y) => y - x));
    expect(suggested[0]).toBeGreaterThan(suggested[3] * 1.5);
  });

  it("is the plan line's own answer when the return never varies", () => {
    for (const goal of [0, 300_000]) {
      const flat = { volatility: 0, simCount: 3 };
      const a = lane({ ...flat, annualFeePct: 0.5, withdrawalTaxPct: 20 });
      const withdrawal = spendingGuide(
        ask({ a, b: lane(flat), goals: { A: goal, B: 0 } }),
      ).A!.withdrawal!;
      const lasts = (monthlyWithdrawal: number) => {
        const plan: PlanInputs = { ...a, monthlyWithdrawal };
        const calc = new InvestmentCalculator(plan, TODAY);
        const { nominal } = calc.calculateGrowth();
        return calc.getDepletedAtMonth() === undefined && nominal >= goal;
      };
      expect(lasts(withdrawal)).toBe(true);
      expect(lasts(withdrawal + 1)).toBe(false);
    }
  });
});

/* ---------- The ends of the range ---------- */

describe("plans at the edge of an answer", () => {
  it("says a plan that stands on a line is not under it, however it is typed", () => {
    // $2,800 lasts in 427 runs of 500, which is 85.4%, and 85.4 / 100 is a hair
    // more than 427 / 500: compared as fractions, a plan on its cut line was
    // told to cut. $3,700, at 69.4%, is another
    const chanceAt = (monthlyWithdrawal: number, line?: number) =>
      spendingGuide(
        ask({
          a: lane({ monthlyWithdrawal, simCount: 500 }),
          b: lane({ simCount: 500, yearsOfGrowth: 1 }),
          chances: { target: 50, cut: line ?? 0, raise: line ?? 99 },
        }),
      ).A!;
    for (const withdrawal of [2_800, 3_000, 3_700]) {
      const typed = Number((chanceAt(withdrawal).chance * 100).toFixed(1));
      const { under, over } = chanceAt(withdrawal, typed);
      expect({ typed, under, over }).toEqual({
        typed,
        under: false,
        over: true,
      });
    }
  });

  it("does not call an account that never held a dollar a success", () => {
    // By the engines' rule it has not run out: it had nothing to run out of.
    // Read as lasting, it could have paid a million a month
    const empty = lane({ initialAmount: 0 });
    const guide = spendingGuide(ask({ a: empty })).A!;
    expect(guide.chance).toBe(0);
    expect(guide.withdrawal).toBe(0);
    expect(guide.cut).toBeUndefined();
    // There is still a balance at which this withdrawal would be safe
    expect(guide.raise!.balance).toBeGreaterThan(1_000_000);
  });

  it("says when not even $0 would do", () => {
    const bills = lane({
      monthlyWithdrawal: 0,
      initialAmount: 50_000,
      cashflows: [{ kind: "expense", amount: 5_000, startYear: 0 }],
    });
    expect(spendingGuide(ask({ a: bills })).A!.withdrawal).toBeUndefined();
  });

  it("stops at what a withdrawal box can hold", () => {
    const rich = lane({ initialAmount: MAX_AMOUNT });
    const { withdrawal } = spendingGuide(ask({ a: rich })).A!;
    expect(withdrawal).toBe(MAX_MONTHLY_WITHDRAWAL_LIMIT);
    // And says that it is the box, not the plan, that stopped it
    expect(describeMost(withdrawal!)).toBe("$1,000,000 or more");
    expect(describeMost(2_401)).toBe("$2,401");
  });

  it("has no lines to draw for a plan that takes nothing out", () => {
    const saver = spendingGuide(ask({ a: lane({ monthlyWithdrawal: 0 }) })).A!;
    expect(saver.chance).toBe(1);
    expect(saver.withdrawal).toBeGreaterThan(1_000);
    expect([saver.cut, saver.raise]).toEqual([undefined, undefined]);
  });

  it("leaves out a lane whose withdrawals would begin as it ends", () => {
    const late = lane({ yearsOfGrowth: 10, withdrawalStartYear: 10 });
    expect(Object.keys(spendingGuide(ask({ a: late })))).toEqual(["B"]);
  });

  it("holds A to B's end once A's money is B's", () => {
    // Alone, A only has to last ten years and could pay far more; but what it
    // pays is missing from B, which then has twenty to go
    const a = lane({ yearsOfGrowth: 10, monthlyWithdrawal: 2_000 });
    const b = lane({
      initialAmount: 50_000,
      withdrawalStartYear: 10,
      monthlyWithdrawal: 3_000,
    });
    const alone = spendingGuide(ask({ a, b })).A!.withdrawal!;
    const rolled = spendingGuide(ask({ a, b, mode: "rollover" })).A!;
    expect(rolled.withdrawal ?? 0).toBeLessThan(alone / 2);
    // A roll that lands after B has ended is no roll, and changes nothing
    const outlives = { ...a, yearsOfGrowth: 31 };
    expect(spendingGuide(ask({ a: outlives, b, mode: "rollover" })).A).toEqual(
      spendingGuide(ask({ a: outlives, b })).A,
    );
  });
});

/* ---------- The question the page asks ---------- */

/** What the page asks about a plan, and the lanes it asks it of */
const page = (
  plan: Parameters<typeof laneContext>[0],
  chances: GuideInput["chances"] = { target: 90, cut: 80, raise: 95 },
) => {
  const context = laneContext(plan);
  const lanes = buildLanes(context, TODAY);
  const mc = { volatility: 18, seed: 11, returnModel: "normal" } as const;
  const input = guideInput(
    lanes,
    { a: toMcParams(lanes.A, mc), b: toMcParams(lanes.B, mc) },
    context.toggles,
    chances,
  );
  return { lanes, input };
};

describe("guideInput", () => {
  const question = (toggles: Partial<TogglesState>, sliders = {}) =>
    page(
      { sliders, toggles: { advanced: true, ...toggles } },
      { target: 85, cut: 90, raise: 80 },
    ).input;

  it("asks nothing while the tool is off, or a rule sets the withdrawal", () => {
    expect(question({})).toBeNull();
    expect(question({ spendingGuide: true, advanced: false })).toBeNull();
    expect(question(SHARE_OF_BALANCE)).toBeNull();
  });

  it("pairs the lanes as the cone does, whether or not there is one", () => {
    const guide = { spendingGuide: true };
    expect(question(guide)?.mode).toBe("combined");
    expect(question({ ...guide, monteCarloMode: "individual" })?.mode).toBe(
      "individual",
    );
    expect(question({ ...guide, rollover: true })?.mode).toBe("rollover");
  });

  it("keeps its lines either side of the target, and the goal nominal", () => {
    const input = question(
      { spendingGuide: true, showInflation: true },
      {
        targetValueB: 250_000,
      },
    )!;
    expect(input.chances).toEqual({ target: 85, cut: 85, raise: 85 });
    expect(input.goals).toEqual({ A: 0, B: 250_000 });
  });
});

/* ---------- In words ---------- */

describe("what an answer says it is about", () => {
  const plan = (targetValueA: number, toggles: Partial<TogglesState> = {}) => {
    const { lanes, input } = page({
      sliders: { yearsOfGrowthA: 20, targetValueA },
      inputs: { currentAmountA: "500000" },
      toggles: { advanced: true, spendingGuide: true, ...toggles },
    });
    return { A: lanes.A, question: input! };
  };

  it("names the goal it was worked out for, whatever the control says by now", () => {
    // The answer on screen while the next is being worked out. Read off the
    // lane, the new goal stood beside the old one's chance
    const { question } = plan(300_000);
    for (const now of [300_000, 900_000, 0]) {
      expect(describeLasting(plan(now).A, question)).toBe(
        "lasts to the end of its 20 years and leaves $300,000",
      );
    }
    expect(describeLasting(plan(900_000).A, plan(0).question)).toBe(
      "lasts to the end of its 20 years",
    );
  });

  it("names it in the dollars on screen, as the control does", () => {
    const { A } = plan(300_000, { showInflation: true });
    expect(describeLasting(A, plan(300_000).question)).toBe(
      `lasts to the end of its 20 years and leaves $${A.displayTarget.toLocaleString("en-US")} in today's dollars`,
    );
    expect(A.displayTarget).toBe(Math.round(300_000 / 1.025 ** 20));
  });
});

/* ---------- Share of balance ---------- */

describe("what a share-of-balance rule says of itself", () => {
  /** No growth, so the balance at the review is the opening one less a year */
  const built = (
    rule: Record<string, number>,
    toggles: Partial<TogglesState> = {},
    moved = 0,
  ) =>
    buildLanes(
      laneContext({
        sliders: {
          projectedGainA: 0,
          yearlyInflation: 3,
          yearsOfGrowthA: 20,
          withdrawalRateA: 6,
          withdrawalCeilingA: 100_000,
          withdrawalTaxA: 20,
          ...rule,
        },
        inputs: { currentAmountA: "1000000" },
        toggles: {
          advanced: true,
          ...SHARE_OF_BALANCE,
          cashflows: true,
          ...toggles,
        },
        // A windfall or a bill in the month before the review, to put the
        // balance where a test wants it
        cashflows:
          moved === 0
            ? []
            : [
                {
                  id: "x",
                  name: "x",
                  lane: "A",
                  kind: "expense",
                  amount: moved,
                  startYear: 11 / 12,
                  once: true,
                },
              ],
      }),
      TODAY,
    ).A;
  /** Paid a month from the first review on */
  const reviewed = (...args: Parameters<typeof built>) =>
    built(...args).calc.getWithdrawalSchedule()[12];

  it("cuts where it says and to what, and not a dollar before", () => {
    for (const toggles of [
      {},
      { spendingKeepsPace: true },
      { taxes: true, spendingKeepsPace: true },
    ]) {
      const rule = { guardrailWidthA: 20 };
      const lane = built(rule, toggles);
      const tax = toggles.taxes ? 0.2 : 0;
      const guide = ruleGuide(lane)!;
      const paid = lane.calc.getWithdrawalSchedule()[0];
      expect(guide.first).toBeCloseTo(paid * (1 - tax), 6);
      // 6% of a million a year
      expect(paid).toBe(5_000);
      const held = paid * (toggles.spendingKeepsPace ? 1.03 : 1);
      const balance = 1_000_000 - 12 * paid;
      const { cut } = guide;
      // A bill is grossed up for tax like any other spending
      const bill = (short: number) =>
        (balance - cut!.balance + short) * (1 - tax);
      expect(reviewed(rule, toggles, bill(-2))).toBeCloseTo(held, 6);
      const after = reviewed(rule, toggles, bill(2));
      expect(after).toBeLessThan(held);
      expect(after * (1 - tax)).toBeCloseTo(cut!.withdrawal, 1);
    }
  });

  it("raises a fifth under the rate, at a width of a fifth", () => {
    const { raise } = ruleGuide(built({ guardrailWidthA: 20 }))!;
    // Drawn at $5,000; a fifth under 6% of the balance is where it gives way
    expect(raise!.balance).toBeCloseTo((5_000 / 0.8) * 200, 6);
    expect(raise!.withdrawal).toBeCloseTo(6_250, 1);
  });

  it("names no line the floor or the ceiling has already closed", () => {
    const held = ruleGuide(
      built({
        guardrailWidthA: 20,
        withdrawalFloorA: 5_000,
        withdrawalCeilingA: 5_000,
        yearlyInflation: 0,
      }),
    )!;
    expect(held).toEqual({ first: 5_000, cut: undefined, raise: undefined });
  });

  it("with no width, says where the floor and the ceiling take over", () => {
    const guide = ruleGuide(
      built({
        withdrawalFloorA: 2_000,
        withdrawalCeilingA: 9_000,
        yearlyInflation: 0,
      }),
    )!;
    // $2,000 a month is 6% a year of $400,000
    expect(guide.floorBelow).toBeCloseTo(400_000, 6);
    expect(guide.ceilingAbove).toBeCloseTo(1_800_000, 6);
    expect(guide.cut).toBeUndefined();
    expect(ruleGuide(built({}))!.floorBelow).toBeUndefined();
  });

  it("has nothing to say of a lane without the rule, or too short to review", () => {
    expect(ruleGuide(built({}, { dynamicWithdrawal: false }))).toBeUndefined();
    expect(
      ruleGuide(built({ yearsOfGrowthA: 5, withdrawalStartYearA: 5 })),
    ).toBeUndefined();
    expect(ruleGuide(built({ yearsOfGrowthA: 1 }))).toEqual({ first: 5_000 });
  });
});
