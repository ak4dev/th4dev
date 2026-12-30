import { describe, it, expect } from "vitest";
import {
  computePortfolioProjection,
  targetPriceNow,
} from "../portfolio-projection";
import { InvestmentCalculator } from "../investment-growth-calculator";
import type { PortfolioHolding } from "../../types/portfolio-types";
import type { PlanInputs } from "../../types/types";

const holding = (
  overrides: Partial<PortfolioHolding> = {},
): PortfolioHolding => ({
  symbol: "AAPL",
  allocationPct: 100,
  currentPrice: 100,
  ...overrides,
});

/** `months` months of `amount`, starting after `wait` months of nothing */
const paying = (amount: number, months: number, wait = 0): number[] => [
  ...Array<number>(wait).fill(0),
  ...Array<number>(months).fill(amount),
];

/** Year-by-year required prices of one holding of everything */
const prices = (
  outflow: number[],
  yearsForward: number,
  h: Partial<PortfolioHolding> = {},
  totalPortfolioValue = 10000,
) =>
  computePortfolioProjection({
    holdings: [holding(h)],
    totalPortfolioValue,
    outflow,
    yearsForward,
  }).AAPL?.map((point) => point.requiredPrice);

/** To the cent and well past it, but not to the last bit */
const expectPrices = (actual: number[], expected: number[]) => {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((price, i) => expect(price).toBeCloseTo(expected[i], 10));
};

/** What a real plan asks its account to pay out, by month */
const outflowOf = (plan: Partial<PlanInputs>): number[] => {
  const calc = new InvestmentCalculator({
    initialAmount: 500000,
    projectedGain: 7,
    yearsOfGrowth: 30,
    monthlyContribution: 0,
    monthlyWithdrawal: 0,
    withdrawalStartYear: 0,
    inflationPct: 0,
    ...plan,
  });
  calc.calculateGrowth();
  return calc.getOutflowSchedule();
};

describe("computePortfolioProjection", () => {
  it("asks for the initial value plus everything paid out", () => {
    // $100 a month out of $10,000 is 12% of it a year
    expectPrices(prices(paying(100, 24), 2), [100, 112, 124]);
  });

  it("requires nothing extra of a holding before money comes out", () => {
    // $4,000 a month from $500,000, but not for twenty years. The chart used
    // to bill every year from today
    const at = prices(
      outflowOf({ monthlyWithdrawal: 4000, withdrawalStartYear: 20 }),
      30,
      { currentPrice: 500 },
      500000,
    );
    expect([at[0], at[1], at[19], at[20]]).toEqual([500, 500, 500, 500]);
    // Ten years of $48,000 over 1,000 shares
    expect(at[30]).toBe(980);
  });

  it("carries a start in the middle of a year", () => {
    const at = prices(paying(1000, 18, 126), 12, { currentPrice: 500 }, 5e5);
    expect(at[10]).toBe(500);
    // Half a year of $1,000 over 1,000 shares
    expect(at[11]).toBeCloseTo(506, 6);
    expect(at[12]).toBeCloseTo(518, 6);
  });

  it("follows a withdrawal that rises with prices", () => {
    // Held flat, as it used to be, an indexed $2,000 a month asked $244 of the
    // share at year 30. The plan needs $331.
    const plan = { monthlyWithdrawal: 2000, inflationPct: 3 };
    const year30 = (more: Partial<PlanInputs>) =>
      prices(outflowOf({ ...plan, ...more }), 30, {}, 500000)[30];
    expect(year30({})).toBeCloseTo(244, 6);
    expect(year30({ spendingKeepsPace: true })).toBeCloseTo(331.49, 2);
  });

  it("goes on asking after the account has run dry", () => {
    // The plan still needs the money. Read off what was PAID, the required
    // price would have levelled out at the moment the plan failed
    const at = prices(
      outflowOf({ initialAmount: 100000, monthlyWithdrawal: 2000 }),
      30,
      {},
      100000,
    );
    expect(at[30]).toBeCloseTo(100 * (1 + (2000 * 360) / 100000), 6);
  });

  it("counts early draws, and the tax on converting, before withdrawals begin", () => {
    const outflow = outflowOf({
      withdrawalStartYear: 10,
      withdrawalTaxPct: 20,
      earlyAccess: {
        monthlyDraw: 500,
        startYear: 0,
        rothBasis: 60000,
        annualConversion: 10000,
      },
    });
    // The first month pays the draw and 20% of the first conversion
    expect(outflow[0]).toBe(500 + 2000);
    expect(outflow[1]).toBe(500);
    // An early draw out of reach sells nothing, so it asks nothing: once the
    // Roth money is gone, only the ladder's own rungs are paid
    expect(outflow.slice(0, 120).every((month) => month <= 2500)).toBe(true);
  });

  it("splits the same rise across every holding", () => {
    const result = computePortfolioProjection({
      holdings: [
        holding({ symbol: "AAPL", allocationPct: 60, currentPrice: 100 }),
        holding({ symbol: "GOOG", allocationPct: 40, currentPrice: 200 }),
      ],
      totalPortfolioValue: 10000,
      outflow: paying(100, 36),
      yearsForward: 3,
    });
    expectPrices(
      result.AAPL.map((p) => p.requiredPrice),
      [100, 112, 124, 136],
    );
    expectPrices(
      result.GOOG.map((p) => p.requiredPrice),
      [200, 224, 248, 272],
    );
  });

  it("asks nothing more of a plan that pays nothing out", () => {
    expect(prices([], 3)).toEqual([100, 100, 100, 100]);
  });

  it("gives one point a year, today included", () => {
    expect(prices([], 5)).toHaveLength(6);
    expect(prices([], 5.5)).toHaveLength(6);
  });

  it("skips a holding with no usable price or allocation", () => {
    for (const bad of [
      { currentPrice: undefined },
      { currentPrice: 0 },
      { currentPrice: -5 },
      { allocationPct: 0 },
      { allocationPct: -50 },
    ]) {
      expect(prices(paying(100, 12), 2, bad)).toBeUndefined();
    }
  });

  it("answers nothing for a portfolio worth nothing", () => {
    expect(prices(paying(100, 12), 2, {}, 0)).toBeUndefined();
  });
});

describe("targetPriceNow", () => {
  const pinned = "2026-01-01T00:00:00.000Z";
  const now = Date.parse("2028-01-02T00:00:00.000Z");
  const held = holding({ startPrice: 80, projectionStartDate: pinned });

  it("adds what the plan has paid out since the price was pinned", () => {
    // Two years of $100 a month out of $10,000 is 24% on top of $80
    expect(targetPriceNow(held, 10000, paying(100, 60), now)).toBeCloseTo(
      99.2,
      10,
    );
  });

  it("is the start price until the plan starts paying", () => {
    expect(targetPriceNow(held, 10000, paying(100, 60, 60), now)).toBe(80);
  });

  it("falls back to what is known of the holding", () => {
    expect(targetPriceNow(holding(), 10000, [], now)).toBe(100);
    expect(targetPriceNow(holding({ startPrice: 80 }), 10000, [], now)).toBe(
      80,
    );
    expect(targetPriceNow(held, 0, paying(100, 60), now)).toBe(80);
    expect(
      targetPriceNow(holding({ currentPrice: undefined }), 10000, [], now),
    ).toBeUndefined();
  });

  it("does not run backwards for a clock set before the pinning", () => {
    expect(
      targetPriceNow(held, 10000, paying(100, 60), Date.parse("2025-06-01")),
    ).toBe(80);
  });
});
