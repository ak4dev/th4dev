import { describe, expect, it } from "vitest";
import type { PlanCashflow, PlanInputs } from "../../types/types";
import { InvestmentCalculator } from "../investment-growth-calculator";
import {
  runMonteCarloSimulation,
  runRolloverSimulation,
  type MonteCarloParams,
} from "../monte-carlo";
import { activeMonths, datedTotals, planFlows } from "../plan-flows";

/** Ten years at no growth, so every balance is arithmetic a reader can redo */
const plan = (
  cashflows: PlanCashflow[],
  o: Partial<PlanInputs> = {},
): PlanInputs => ({
  initialAmount: 500_000,
  projectedGain: 0,
  yearsOfGrowth: 10,
  monthlyContribution: 0,
  monthlyWithdrawal: 4_000,
  withdrawalStartYear: 0,
  inflationPct: 0,
  cashflows,
  ...o,
});

const income = (o: Partial<PlanCashflow> = {}): PlanCashflow => ({
  kind: "income",
  amount: 1_500,
  startYear: 0,
  ...o,
});
const expense = (o: Partial<PlanCashflow> = {}): PlanCashflow => ({
  ...income(o),
  kind: "expense",
});

const run = (p: PlanInputs) => {
  const calc = new InvestmentCalculator(p, new Date(2026, 0, 15));
  return { calc, end: calc.calculateGrowth().nominal };
};

describe("when an item is paid", () => {
  it("runs from its first year up to its last, in whole months", () => {
    expect(activeMonths(income({ startYear: 2, endYear: 5 }), 120)).toEqual([
      24, 60,
    ]);
    expect(activeMonths(income({ startYear: 2.5 }), 120)).toEqual([30, 120]);
    // An end past the plan is the end of the plan
    expect(activeMonths(income({ endYear: 40 }), 120)).toEqual([0, 120]);
  });

  it("is paid a single time when it is a one-off, whatever end it stores", () => {
    const roof = expense({ startYear: 4, endYear: 9, once: true });
    expect(activeMonths(roof, 120)).toEqual([48, 49]);
  });

  it("is never paid outside the plan, or when it ends before it starts", () => {
    for (const never of [
      income({ startYear: 10 }),
      income({ startYear: 6, endYear: 3 }),
      income({ startYear: 6, endYear: 6 }),
    ]) {
      const { surplus, income: left } = planFlows(plan([never]));
      expect(left.every((m) => m === 0)).toBe(true);
      expect(surplus.every((m) => m === 0)).toBe(true);
    }
  });
});

describe("income", () => {
  it("pays for the withdrawal, so the account sells only the rest", () => {
    // Seven years at $4,000, then three at $2,500 once the pension starts
    const { calc, end } = run(plan([income({ startYear: 7 })]));
    expect(calc.getWithdrawalSchedule()[83]).toBe(4_000);
    expect(calc.getWithdrawalSchedule()[84]).toBe(2_500);
    expect(end).toBe(500_000 - 84 * 4_000 - 36 * 2_500);
  });

  it("is set against the withdrawal before tax is added, not after", () => {
    // $2,500 left to find at a 25% rate is $3,333 sold. Grossed up first it
    // would be $5,333 less $1,500, which taxes the pension a second time
    const { withdrawal } = planFlows(
      plan([income()], { withdrawalTaxPct: 25 }),
    );
    expect(withdrawal[0]).toBeCloseTo(2_500 / 0.75, 9);
  });

  it("goes into the account when the month has no use for it", () => {
    // $1,000 of it is spent and $500 saved, 120 times over
    const { calc, end } = run(plan([income()], { monthlyWithdrawal: 1_000 }));
    expect(calc.getWithdrawalSchedule().every((m) => m === 0)).toBe(true);
    expect(end).toBe(500_000 + 120 * 500);
  });

  it("is saved until withdrawals begin, untaxed", () => {
    const { end } = run(
      plan([income()], { withdrawalStartYear: 5, withdrawalTaxPct: 25 }),
    );
    // 60 months of $1,500 in, then 60 of $2,500 to find at a 25% rate
    expect(end).toBe(Math.floor(500_000 + 60 * 1_500 - (60 * 2_500) / 0.75));
  });

  it("earns the month's growth when it is saved, as a contribution does", () => {
    const saved = plan([income()], { monthlyWithdrawal: 0, projectedGain: 8 });
    const contributed = plan([], {
      monthlyWithdrawal: 0,
      projectedGain: 8,
      monthlyContribution: 1_500,
    });
    expect(run(saved).end).toBe(run(contributed).end);
  });
});

describe("expenses", () => {
  it("come out of the account on their own date, before withdrawals too", () => {
    const { calc, end } = run(
      plan(
        [
          expense({ amount: 2_000, startYear: 1, endYear: 3 }),
          expense({ amount: 30_000, startYear: 4, once: true }),
        ],
        { withdrawalStartYear: 8 },
      ),
    );
    expect(end).toBe(500_000 - 24 * 2_000 - 30_000 - 24 * 4_000);
    // Kept apart from the ordinary withdrawal: the opening draw rate and the
    // SEPP check are read off its first entry
    expect(calc.getWithdrawalSchedule().findIndex((m) => m > 0)).toBe(96);
    expect(calc.getFirstDrawMonth()).toBe(96);
    expect(calc.getExpenseSchedule()[48]).toBe(30_000);
    // What the plan needs paid out counts both
    expect(calc.getOutflowSchedule()[12]).toBe(2_000);
    expect(calc.getOutflowSchedule()[96]).toBe(4_000);
  });

  it("are the first thing income pays for", () => {
    const { withdrawal, expense: drawn } = planFlows(
      plan([income(), expense({ amount: 900 })], { withdrawalTaxPct: 20 }),
    );
    // $600 of the pension is left for the $4,000 withdrawal
    expect(drawn[0]).toBe(0);
    expect(withdrawal[0]).toBeCloseTo(3_400 / 0.8, 9);
  });

  it("wait behind the withdrawal when there is not enough for both", () => {
    const { calc } = run(
      plan([expense({ amount: 2_000 })], { initialAmount: 5_000 }),
    );
    expect(calc.getWithdrawalSchedule()[0]).toBe(4_000);
    expect(calc.getExpenseSchedule()[0]).toBe(1_000);
    expect(calc.getDepletedAtMonth()).toBe(0);
  });

  it("run an account dry on their own", () => {
    const { calc } = run(
      plan([expense({ amount: 600_000, startYear: 3, once: true })], {
        monthlyWithdrawal: 0,
      }),
    );
    expect(calc.getDepletedAtMonth()).toBe(36);
  });
});

describe("inflation", () => {
  const prices = { inflationPct: 3, monthlyWithdrawal: 0 };

  it("raises an item only where the item says so", () => {
    const at = (indexed: boolean) =>
      planFlows(plan([income({ startYear: 5, indexed })], prices)).surplus;
    // Today's dollars: worth $1,500 x 1.03^5 by the time it is first paid
    expect(at(true)[60]).toBeCloseTo(1_500 * 1.03 ** 5, 9);
    expect(at(true)[119]).toBeGreaterThan(at(true)[60]);
    expect(at(false)[60]).toBe(1_500);
    expect(at(false)[119]).toBe(1_500);
  });

  it("totals what was instructed, in the dollars it is paid in", () => {
    const { income: paidIn, expense: paidOut } = datedTotals(
      plan(
        [
          income({ startYear: 8 }),
          expense({ amount: 10_000, startYear: 2, once: true, indexed: true }),
        ],
        prices,
      ),
    );
    expect(paidIn).toBe(24 * 1_500);
    expect(paidOut).toBeCloseTo(10_000 * 1.03 ** 2, 6);
  });
});

describe("under a share-of-balance rule", () => {
  const rule = (o: Partial<PlanInputs["dynamicWithdrawal"]> = {}) => ({
    dynamicWithdrawal: { ratePct: 6, floor: 0, ceiling: 100_000, ...o },
  });
  /** What the rule draws in its first month; 6% of $500,000 is $2,500 */
  const first = (p: PlanInputs) => run(p).calc.getWithdrawalSchedule()[0];

  it("comes on top of the share, and is not saved", () => {
    expect(first(plan([income()], rule()))).toBe(2_500);
    expect(planFlows(plan([income()], rule())).surplus[0]).toBe(0);
    // Until withdrawals begin there is nothing to spend it on
    expect(
      planFlows(plan([income()], { ...rule(), withdrawalStartYear: 1 }))
        .surplus[11],
    ).toBe(1_500);
  });

  it("covers its part of the floor and brings the ceiling closer", () => {
    // $4,000 to live on: $1,500 arrives, so the account owes $2,500 and not
    // $4,000 - and at a floor of $5,000 it owes $3,500
    expect(first(plan([income()], rule({ floor: 4_000 })))).toBe(2_500);
    expect(first(plan([income()], rule({ floor: 5_000 })))).toBe(3_500);
    expect(first(plan([income()], rule({ ceiling: 3_000 })))).toBe(1_500);
    // More income than the ceiling leaves the account alone
    expect(
      first(plan([income({ amount: 9_000 })], rule({ ceiling: 3_000 }))),
    ).toBe(0);
  });

  it("still draws a dated expense, on top of the share", () => {
    const { calc } = run(plan([expense({ amount: 700 })], rule()));
    expect(calc.getWithdrawalSchedule()[0]).toBe(2_500);
    expect(calc.getExpenseSchedule()[0]).toBe(700);
  });
});

describe("both engines step the same flows", () => {
  const items = [
    income({ startYear: 6.5, indexed: true }),
    income({ amount: 7_000, startYear: 1, endYear: 2 }),
    expense({ amount: 1_100, startYear: 2, endYear: 7, indexed: true }),
    expense({ amount: 40_000, startYear: 5.5, once: true, indexed: true }),
  ];
  const real = {
    yearsOfGrowth: 24.5,
    projectedGain: 7,
    inflationPct: 3,
    annualFeePct: 0.5,
    withdrawalTaxPct: 22,
  };
  const cases: [string, PlanInputs][] = [
    ["a flat withdrawal from today", plan(items, real)],
    [
      "an indexed one that starts later, with contributions until then",
      plan(items, {
        ...real,
        spendingKeepsPace: true,
        withdrawalStartYear: 8,
        monthlyContribution: 800,
        contributionStopYear: 8,
      }),
    ],
    [
      "a share of the balance",
      plan(items, {
        ...real,
        withdrawalStartYear: 3,
        dynamicWithdrawal: { ratePct: 5, floor: 2_500, ceiling: 6_000 },
      }),
    ],
    [
      "early draws from a Roth ladder",
      plan(items, {
        ...real,
        withdrawalStartYear: 9,
        earlyAccess: {
          monthlyDraw: 1_200,
          startYear: 1,
          rothBasis: 60_000,
          annualConversion: 12_000,
        },
      }),
    ],
    [
      "an account they empty, and income then refills",
      plan([...items, income({ amount: 9_000, startYear: 15, endYear: 18 })], {
        ...real,
        initialAmount: 90_000,
      }),
    ],
  ];
  const quiet = { volatility: 0, simCount: 3, seed: 1 };

  for (const [name, p] of cases) {
    it(name, () => {
      const { calc } = run(p);
      const bands = runMonteCarloSimulation({ ...p, ...quiet });
      expect(bands.slice(1).map((b) => b.p50)).toEqual(
        calc.getGrowthMatrix().map((e) => e.nominal),
      );
      const failed = calc.getDepletedAtMonth() ?? Infinity;
      expect(bands.map((b) => b.depletedPct)).toEqual(
        bands.map((b) => (b.months > failed ? 1 : 0)),
      );
    });
  }

  it("empties and refills the account in the case that says so", () => {
    // The last case above is only worth having while it does both
    const { calc } = run(cases[4][1]);
    const balances = calc.getMonthlyMatrix().map((e) => e.nominal);
    const dry = balances.indexOf(0);
    expect(dry).toBeGreaterThan(-1);
    expect(balances.slice(dry).some((b) => b > 0)).toBe(true);
  });

  it("a rollover that lands while items are running", () => {
    const a = plan([income()], { ...real, yearsOfGrowth: 8 });
    const b = plan(items, real);
    const rolled = run({
      ...b,
      rollOver: true,
      investmentToRoll: run(a).end,
      yearOfRollover: 8,
    });
    const bands = runRolloverSimulation({ ...a, ...quiet }, { ...b, ...quiet });
    expect(bands.at(-1)?.p50).toBe(rolled.end);
  });
});

describe("what income is worth to a plan that might run dry", () => {
  it("lowers the risk, and an expense raises it", () => {
    const risk = (cashflows: PlanCashflow[]) => {
      const params: MonteCarloParams = {
        ...plan(cashflows, {
          projectedGain: 7,
          yearsOfGrowth: 30,
          monthlyWithdrawal: 2_000,
          spendingKeepsPace: true,
          inflationPct: 2.5,
        }),
        volatility: 18,
        simCount: 500,
        seed: 7,
        returnModel: "clustered",
      };
      return runMonteCarloSimulation(params).at(-1)!.depletedPct;
    };
    const alone = risk([]);
    const pension = risk([income({ startYear: 10, indexed: true })]);
    const school = risk([expense({ startYear: 2, endYear: 8 })]);
    // A plan with room to move either way, or neither line below says much
    expect(alone).toBeGreaterThan(0.2);
    expect(alone).toBeLessThan(0.6);
    expect(pension).toBeLessThan(alone - 0.1);
    expect(school).toBeGreaterThan(alone + 0.1);
  });
});
