import { describe, expect, it } from "vitest";
import type { EarlyAccess, PlanInputs } from "../../types/types";
import { EarlyAccessLedger } from "../early-access";
import { InvestmentCalculator } from "../investment-growth-calculator";
import { runMonteCarloSimulation, runRolloverSimulation } from "../monte-carlo";

const plan = (
  early: Partial<EarlyAccess> = {},
  o: Partial<PlanInputs> = {},
): PlanInputs => ({
  initialAmount: 300_000,
  projectedGain: 6,
  yearsOfGrowth: 30,
  monthlyContribution: 0,
  monthlyWithdrawal: 1_000,
  withdrawalStartYear: 15,
  inflationPct: 0,
  earlyAccess: {
    monthlyDraw: 1_000,
    startYear: 0,
    rothBasis: 0,
    annualConversion: 0,
    ...early,
  },
  ...o,
});

const run = (p: PlanInputs) => {
  const calc = new InvestmentCalculator(p, new Date(2026, 0, 15));
  const end = calc.calculateGrowth();
  return { calc, end, paid: calc.getEarlyDrawSchedule() };
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("Roth contributions", () => {
  it("are reachable at once and run out exactly when they are spent", () => {
    const { calc, paid } = run(plan({ rothBasis: 24_000 }));
    expect(paid.slice(0, 24)).toEqual(Array(24).fill(1_000));
    expect(sum(paid)).toBe(24_000);
    expect(calc.getEarlyShortAtMonth()).toBe(24);
    // The account is full; the money in it is just not reachable yet
    expect(calc.getDepletedAtMonth()).toBeUndefined();
  });

  it("cannot exceed what the account holds", () => {
    const { paid } = run(
      plan({ rothBasis: 1e9 }, { initialAmount: 5_000, projectedGain: 0 }),
    );
    expect(sum(paid)).toBe(5_000);
  });
});

describe("the conversion ladder", () => {
  it("opens each conversion five years after it was made, not before", () => {
    const { calc, paid } = run(plan({ annualConversion: 12_000 }));
    expect(sum(paid.slice(0, 60))).toBe(0);
    expect(calc.getEarlyShortAtMonth()).toBe(0);
    // One year of conversion then covers one year of draws, to the end
    expect(paid.slice(60, 180)).toEqual(Array(120).fill(1_000));
  });

  it("is never short when contributions cover the first five years", () => {
    const { calc } = run(plan({ rothBasis: 60_000, annualConversion: 12_000 }));
    expect(calc.getEarlyShortAtMonth()).toBeUndefined();
  });

  it("is never short when the draws wait for the first conversion", () => {
    const { calc } = run(plan({ startYear: 5, annualConversion: 12_000 }));
    expect(calc.getEarlyShortAtMonth()).toBeUndefined();
  });

  it("stops converting once it could no longer open anything early", () => {
    const p = plan({ annualConversion: 10_000 }, { withdrawalTaxPct: 20 });
    // Withdrawals begin at year 15: conversions at years 0 to 9 open before
    // it, and one at year 10 would open on the day it stopped mattering
    expect(run(p).calc.getConversionTax()).toBe(10 * 2_000);
  });

  it("takes each conversion's tax out of the account, and none on the draw", () => {
    const early = { rothBasis: 60_000, annualConversion: 12_000 };
    const flat = { projectedGain: 0, monthlyWithdrawal: 0 };
    const untaxed = run(plan(early, flat));
    const taxed = run(plan(early, { ...flat, withdrawalTaxPct: 25 }));
    expect(sum(taxed.paid)).toBe(sum(untaxed.paid));
    expect(untaxed.end.nominal - taxed.end.nominal).toBe(
      taxed.calc.getConversionTax(),
    );
  });

  it("converts only what is not already on the Roth side", () => {
    const ledger = new EarlyAccessLedger(
      plan({ monthlyDraw: 1, rothBasis: 90_000, annualConversion: 50_000 }),
    );
    // $100,000 held, $90,000 of it contributions: $10,000 left to convert,
    // then nothing until the balance grows
    ledger.step(0, 100_000);
    for (let month = 1; month <= 60; month++) ledger.step(month, 100_000);
    const reachable = (): number => {
      let total = 0;
      for (let month = 61; month < 180; month++) {
        total += ledger.step(month, 100_000).paid;
      }
      return total;
    };
    // The draw is $1 a month, so this only pins that nothing goes negative
    expect(reachable()).toBe(119);
  });
});

describe("the hand-over to ordinary withdrawals", () => {
  it("never pays both in one month, or neither", () => {
    const { calc, paid } = run(plan({ rothBasis: 180_000 }));
    const ordinary = calc.getWithdrawalSchedule();
    for (let month = 0; month < 360; month++) {
      expect(paid[month] > 0, `month ${month}`).toBe(month < 180);
      expect(ordinary[month] > 0, `month ${month}`).toBe(month >= 180);
    }
  });

  it("does nothing when withdrawals begin today", () => {
    const p = plan({ rothBasis: 100_000 }, { withdrawalStartYear: 0 });
    expect(sum(run(p).paid)).toBe(0);
    expect(run(p).end).toEqual(run({ ...p, earlyAccess: undefined }).end);
  });

  it("raises the draws with prices when spending is indexed", () => {
    const { paid } = run(
      plan(
        { rothBasis: 300_000 },
        { inflationPct: 3, spendingKeepsPace: true },
      ),
    );
    expect(paid[0]).toBe(1_000);
    expect(paid[120]).toBeCloseTo(1_000 * Math.pow(1.03, 10), 6);
  });
});

describe("both engines step the same ledger", () => {
  const cases: [string, PlanInputs][] = [
    ["contributions alone", plan({ rothBasis: 100_000 })],
    [
      "a taxed, indexed ladder with fees",
      plan(
        { startYear: 2.5, rothBasis: 30_000, annualConversion: 15_000 },
        {
          inflationPct: 3,
          spendingKeepsPace: true,
          withdrawalTaxPct: 22,
          annualFeePct: 0.5,
          withdrawalStartYear: 14.5,
        },
      ),
    ],
    [
      "an account its early draws empty",
      plan(
        { monthlyDraw: 4_000, rothBasis: 100_000 },
        // No growth and a fee, so less is left than was contributed
        {
          initialAmount: 100_000,
          projectedGain: 0,
          annualFeePct: 1,
          monthlyWithdrawal: 0,
        },
      ),
    ],
  ];
  for (const [name, p] of cases) {
    it(name, () => {
      const { calc } = run(p);
      const bands = runMonteCarloSimulation({
        ...p,
        volatility: 0,
        simCount: 5,
        seed: 1,
      });
      expect(bands.slice(1).map((b) => b.p50)).toEqual(
        calc.getGrowthMatrix().map((e) => e.nominal),
      );
      const failed = calc.getDepletedAtMonth() ?? Infinity;
      expect(bands.map((b) => b.depletedPct)).toEqual(
        bands.map((b) => (b.months > failed ? 1 : 0)),
      );
    });
  }

  it("a rollover that lands while the ladder is running", () => {
    // B is simulated in one pass with A's balance arriving part-way, so its
    // ledger must carry on across the roll rather than start again
    const a = plan(
      { monthlyDraw: 400, rothBasis: 15_000 },
      { initialAmount: 150_000, yearsOfGrowth: 8, withdrawalStartYear: 6 },
    );
    const b = plan({ rothBasis: 20_000, annualConversion: 9_000 });
    const rolled = run(a).end.nominal;
    const withRoll = run({
      ...b,
      rollOver: true,
      investmentToRoll: rolled,
      yearOfRollover: 8,
    });
    const quiet = { volatility: 0, simCount: 3, seed: 1 };
    const bands = runRolloverSimulation({ ...a, ...quiet }, { ...b, ...quiet });
    expect(rolled).toBeGreaterThan(100_000);
    expect(bands[bands.length - 1].p50).toBe(withRoll.end.nominal);
    expect(withRoll.end.nominal).toBeGreaterThan(run(b).end.nominal);
  });

  it("counts an account emptied by early draws as run out", () => {
    expect(run(cases[2][1]).calc.getDepletedAtMonth()).toBeDefined();
  });
});
