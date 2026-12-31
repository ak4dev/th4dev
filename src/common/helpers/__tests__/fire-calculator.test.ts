import { describe, it, expect } from "vitest";
import {
  calculateFireNumber,
  realReturn,
  yearsToFire,
  coastFireNumber,
  monthlySavingsNeeded,
  calculateFire,
  type FireAccount,
  type FireInputs,
} from "../fire-calculator";
import { InvestmentCalculator } from "../investment-growth-calculator";
import type { InvestmentCalculatorProps, PlanInputs } from "../../types/types";

/** One account that never stops paying in, unless a test says otherwise */
const account = (
  initialAmount: number,
  monthlyContribution: number,
  projectedGain: number,
  more: Partial<FireAccount> = {},
): FireAccount => ({
  initialAmount,
  monthlyContribution,
  projectedGain,
  yearsOfGrowth: 30,
  ...more,
});

/** Years to FIRE of one account, with no inflation unless a test says so */
const toFire = (
  initial: number,
  monthly: number,
  gain: number,
  target: number,
  inflationPct = 0,
) => yearsToFire([account(initial, monthly, gain)], inflationPct, target);

/**
 * Closed form of what yearsToFire steps through. Contributions are credited at the START
 * of the month (annuity-due), so after n months the balance is
 *   PV(1 + r)^n + C(1 + r)((1 + r)^n - 1) / r
 * and the (fractional) month at which it first reaches FV is
 *   n = ln((FV + k) / (PV + k)) / ln(1 + r),  k = C(1 + r) / r
 * The tests below assert the implementation against this rather than against
 * re-baselined magic numbers.
 */
const monthsToTarget = (
  pv: number,
  monthly: number,
  annualPct: number,
  fv: number,
): number => {
  const r = annualPct / 100 / 12;
  const k = (monthly * (1 + r)) / r;
  return Math.log((fv + k) / (pv + k)) / Math.log(1 + r);
};

/** Same closed form solved for PMT: an annuity-DUE payment. */
const pmtForTarget = (
  pv: number,
  annualPct: number,
  fv: number,
  years: number,
): number => {
  const r = annualPct / 100 / 12;
  const n = years * 12;
  return (
    (fv - pv * Math.pow(1 + r, n)) / (((Math.pow(1 + r, n) - 1) / r) * (1 + r))
  );
};

describe("calculateFire - a target of zero", () => {
  const inputs = {
    accounts: [account(250000, 1000, 7)],
    inflationPct: 2.5,
    safeWithdrawalRate: 4,
    currentAge: 30,
    targetRetirementAge: 65,
  };

  it("reports the goal as met when annual expenses are cleared", () => {
    // Clearing the Annual Expenses box is one gesture, and every other figure
    // already said the goal was met: years to FIRE 0, FIRE age today, nothing
    // more to save. Only the progress bar dissented, reading 0% and badging
    // the panel "Coast FIRE".
    const result = calculateFire({ ...inputs, annualExpenses: 0 });
    expect(result.fireNumber).toBe(0);
    expect(result.yearsToFire).toBe(0);
    expect(result.progressPct).toBe(100);
  });

  it("still reports no progress toward a target nothing can reach", () => {
    // A 0% withdrawal rate makes the FIRE Number infinite, which the panel
    // renders "N/A"; there is no progress to report toward it
    const result = calculateFire({
      ...inputs,
      annualExpenses: 40000,
      safeWithdrawalRate: 0,
    });
    expect(Number.isFinite(result.fireNumber)).toBe(false);
    expect(result.progressPct).toBe(0);
  });

  it("is unchanged for an ordinary target", () => {
    const result = calculateFire({ ...inputs, annualExpenses: 40000 });
    expect(result.fireNumber).toBe(1000000);
    expect(result.progressPct).toBe(25);
  });
});

describe("calculateFireNumber", () => {
  it("$40k expenses at 4% SWR = $1,000,000", () => {
    expect(calculateFireNumber(40000, 4)).toBe(1000000);
  });

  it("$60k expenses at 3% SWR = $2,000,000", () => {
    expect(calculateFireNumber(60000, 3)).toBe(2000000);
  });

  it("$0 expenses = $0 FIRE number", () => {
    expect(calculateFireNumber(0, 4)).toBe(0);
  });

  it("0% SWR returns Infinity", () => {
    expect(calculateFireNumber(40000, 0)).toBe(Infinity);
  });

  it("negative SWR returns Infinity", () => {
    expect(calculateFireNumber(40000, -5)).toBe(Infinity);
  });

  it("negative expenses returns negative FIRE number", () => {
    expect(calculateFireNumber(-40000, 4)).toBe(-1000000);
  });
});

describe("realReturn", () => {
  it("equals the nominal return when inflation is 0", () => {
    expect(realReturn(8, 0)).toBeCloseTo(8, 10);
  });

  it("divides one month of growth by one month of inflation", () => {
    // 8% is applied as 0.6667% a month and 2.5% inflation is 0.2060% a month,
    // so a real month is 1.006667 / 1.002060, or 5.517% as twelve of them
    expect(realReturn(8, 2.5)).toBeCloseTo(5.517, 3);
    // Compounded, that is the year the engine lives: 8.30% earned, 2.5% lost
    expect(Math.pow(1 + realReturn(8, 2.5) / 1200, 12)).toBeCloseTo(
      Math.pow(1 + 8 / 1200, 12) / 1.025,
      12,
    );
  });

  it("is negative when inflation exceeds the return", () => {
    expect(realReturn(2, 5)).toBeLessThan(0);
  });
});

describe("yearsToFire", () => {
  it("already at target returns 0", () => {
    expect(toFire(1000000, 500, 10, 1000000)).toBe(0);
  });

  it("above target returns 0", () => {
    expect(toFire(2000000, 0, 10, 1000000)).toBe(0);
  });

  it("$100k + $2k/mo at 10% to $1M takes exactly 13 years", () => {
    // Annuity-due closed form: 155.404 months -> month 156 -> ceil(156/12) = 13
    expect(monthsToTarget(100000, 2000, 10, 1000000)).toBeCloseTo(155.404, 3);
    expect(toFire(100000, 2000, 10, 1000000)).toBe(13);
  });

  it("$0 savings + $500/mo at 10% to $1M takes exactly 29 years", () => {
    // Annuity-due with PV = 0: n = ln(1 + FV*r / (C(1 + r))) / ln(1 + r)
    // = 345.092 months -> month 346 -> ceil(346/12) = 29
    expect(monthsToTarget(0, 500, 10, 1000000)).toBeCloseTo(345.092, 3);
    expect(toFire(0, 500, 10, 1000000)).toBe(29);
  });

  it("credits contributions at the start of the month, not the end", () => {
    // $100/mo at 12% for 12 months: 1280.93 start-of-month (annuity-due) vs
    // 1268.25 end-of-month. A target between the two separates the conventions.
    expect(toFire(0, 100, 12, 1280)).toBe(1);
    expect(toFire(0, 100, 12, 1281)).toBe(2);
  });

  it("returns null for unreachable target with no contributions/growth", () => {
    expect(toFire(100, 0, 0, 1000000)).toBeNull();
  });

  it("stops paying in when the plan does", () => {
    // $100,000 and $2,000 a month at 7%, for $1,000,000 of today's money. The
    // panel used to answer 20 whatever the stop year said.
    const until = (contributionStopYear?: number) =>
      yearsToFire(
        [account(100000, 2000, 7, { contributionStopYear, yearsOfGrowth: 60 })],
        2.5,
        1000000,
      );
    expect(until()).toBe(23);
    expect(until(10)).toBe(29);
    expect(until(5)).toBe(36);
    expect(until(0)).toBe(52);
  });

  it("reads a stop year at the end of the plan as no stop at all", () => {
    // The plan ends there; the saving does not have to
    const plan = { yearsOfGrowth: 10 };
    const open = yearsToFire([account(0, 1000, 7, plan)], 0, 1e6);
    for (const contributionStopYear of [10, 12]) {
      expect(
        yearsToFire(
          [account(0, 1000, 7, { ...plan, contributionStopYear })],
          0,
          1e6,
        ),
      ).toBe(open);
    }
    expect(open).toBeGreaterThan(10);
  });

  it("grows each account at its own return and fee, then adds them up", () => {
    const pair = [
      account(200000, 0, 4),
      account(200000, 500, 9, { annualFeePct: 1 }),
    ];
    const lines = pair.map((a) => {
      const calc = new InvestmentCalculator({
        ...a,
        yearsOfGrowth: 60,
        monthlyWithdrawal: 0,
        withdrawalStartYear: 0,
        inflationPct: 3,
      });
      calc.calculateGrowth();
      return calc.getGrowthMatrix();
    });
    const reached = lines[0].findIndex(
      (entry, i) => entry.real + lines[1][i].real >= 1e6,
    );
    expect(reached).toBeGreaterThan(0);
    expect(yearsToFire(pair, 3, 1e6)).toBe(reached + 1);
  });

  it("reads a plan's savings and nothing else in it", () => {
    // The page hands over whole plans. A spending rule that came along emptied
    // the pot from the first month, so FIRE was "never", and a rollover was
    // counted twice: in the account it reached and in the one it had left
    const saver = account(200_000, 1_000, 7);
    const plan: PlanInputs = {
      ...saver,
      inflationPct: 2.5,
      monthlyWithdrawal: 900,
      withdrawalStartYear: 3,
      withdrawalTaxPct: 25,
      spendingKeepsPace: true,
      dynamicWithdrawal: { ratePct: 4, floor: 2_000, ceiling: 10_000 },
      earlyAccess: {
        monthlyDraw: 500,
        startYear: 0,
        rothBasis: 50_000,
        annualConversion: 0,
      },
      rollOver: true,
      investmentToRoll: 500_000,
      yearOfRollover: 5,
    };
    // By the closed form above: $3,303,260 after 32 years, against a goal
    // that has risen to $3,305,700, and past it within the 33rd
    expect(yearsToFire([saver], 2.5, 1_500_000)).toBe(33);
    expect(yearsToFire([plan], 2.5, 1_500_000)).toBe(33);
  });
});

describe("coastFireNumber", () => {
  it("0 years until retirement = full FIRE number", () => {
    expect(coastFireNumber(1000000, 10, 0)).toBe(1000000);
  });

  it("35 years at 7% discounts $1M to exactly $86,910", () => {
    expect(coastFireNumber(1000000, 7, 35)).toBe(86910);
  });

  it("compounds back up to the FIRE number it was discounted from", () => {
    // The inverse check, rather than a restatement of the formula: leaving the
    // coast number alone for 35 years at 7% must land on $1M.
    const coast = coastFireNumber(1000000, 7, 35);
    const compounded = coast * Math.pow(1 + 0.07 / 12, 420);
    expect(compounded).toBeCloseTo(1000000, -1);
  });

  it("higher return = lower coast number", () => {
    const low = coastFireNumber(1000000, 5, 30);
    const high = coastFireNumber(1000000, 10, 30);
    expect(high).toBeLessThan(low);
  });
});

describe("monthlySavingsNeeded", () => {
  it("returns null when already at target", () => {
    expect(monthlySavingsNeeded(1000000, 10, 1000000, 30)).toBeNull();
  });

  it("returns null when years is 0", () => {
    expect(monthlySavingsNeeded(0, 10, 1000000, 0)).toBeNull();
  });

  it("$50k at 8% to $1M in 25 years needs exactly $662/mo", () => {
    // PMT = (FV - PV(1 + r)^n) / (((1 + r)^n - 1)/r * (1 + r)), r = 0.08/12,
    // n = 300 -> 661.18 -> ceil = 662 (annuity-DUE, contributions grow in month)
    expect(pmtForTarget(50000, 8, 1000000, 25)).toBeCloseTo(661.18, 2);
    expect(monthlySavingsNeeded(50000, 8, 1000000, 25)).toBe(662);
  });

  it("is the exact inverse of yearsToFire at the same rate", () => {
    // $662/mo lands inside year 25; one dollar less slips into year 26
    expect(toFire(50000, 662, 8, 1000000)).toBe(25);
    expect(toFire(50000, 661, 8, 1000000)).toBe(26);
  });

  it("needs more than pure saving when the real return is negative", () => {
    const rate = realReturn(2, 5); // -2.877%
    const pureSavings = Math.ceil((1000000 - 100000) / (35 * 12));
    const needed = monthlySavingsNeeded(100000, rate, 1000000, 35);
    expect(needed).toBe(3647);
    expect(needed!).toBeGreaterThan(pureSavings);
  });

  it("handles 0% return correctly", () => {
    // Pure saving: ($1M - $100k) / (10 * 12) = $7500/mo
    const needed = monthlySavingsNeeded(100000, 0, 1000000, 10);
    expect(needed).toBe(7500);
  });

  it("returns 0 when growth alone covers the gap", () => {
    // $500k at 10% over 30 years grows well past $1M
    const needed = monthlySavingsNeeded(500000, 10, 1000000, 30);
    expect(needed).toBe(0);
  });

  it("returns null when target is Infinity", () => {
    expect(monthlySavingsNeeded(100000, 8, Infinity, 30)).toBeNull();
  });
});

describe("calculateFire (combined)", () => {
  /** $2,000 a month at 8%, from a pot of the size each test gives it */
  const holding = (initial: number, gain = 8) => ({
    accounts: [account(initial, 2000, gain)],
  });
  const baseInputs: FireInputs = {
    ...holding(250000),
    inflationPct: 2.5,
    annualExpenses: 40000,
    safeWithdrawalRate: 4,
    currentAge: 30,
    targetRetirementAge: 65,
  };

  it("computes all fields without error", () => {
    const result = calculateFire(baseInputs);
    expect(result.fireNumber).toBe(1000000);
    expect(result.progressPct).toBe(25);
    expect(result.yearsToFire).not.toBeNull();
    expect(result.fireAge).not.toBeNull();
    expect(result.coastFireNumber).toBeGreaterThan(0);
    expect(typeof result.isCoastFire).toBe("boolean");
  });

  it("already at FIRE shows 100% progress and 0 years", () => {
    const result = calculateFire({
      ...baseInputs,
      ...holding(1500000),
    });
    expect(result.progressPct).toBe(100);
    expect(result.yearsToFire).toBe(0);
    expect(result.fireAge).toBe(30);
    expect(result.monthlySavingsNeeded).toBeNull();
  });

  it("exactly at the FIRE number reports 100%", () => {
    const result = calculateFire({ ...baseInputs, ...holding(1000000) });
    expect(result.progressPct).toBe(100);
    expect(result.yearsToFire).toBe(0);
  });

  it("just below the FIRE number does not round up to 100%", () => {
    // 99.6% of the target: still one year away, still needs contributions
    const result = calculateFire({
      ...baseInputs,
      ...holding(996000),
      currentAge: 55,
      targetRetirementAge: 55,
    });
    expect(result.progressPct).toBe(99);
    expect(result.yearsToFire).toBe(1);
    expect(result.isShortfall).toBe(true);
  });

  it("just below the FIRE number keeps monthlySavingsNeeded non-null", () => {
    const result = calculateFire({ ...baseInputs, ...holding(996000) });
    expect(result.progressPct).toBe(99);
    expect(result.monthlySavingsNeeded).not.toBeNull();
  });

  it("coast FIRE flag is set correctly", () => {
    // $250k at age 30, retire at 65, 8% return
    // Coast number should be well below $250k
    const result = calculateFire(baseInputs);
    expect(result.isCoastFire).toBe(true);
    expect(result.coastFireNumber).toBeLessThan(250000);
  });

  it("isShortfall when retireAge equals currentAge and underfunded", () => {
    const result = calculateFire({
      ...baseInputs,
      ...holding(200000),
      currentAge: 55,
      targetRetirementAge: 55,
    });
    expect(result.isShortfall).toBe(true);
    expect(result.progressPct).toBeLessThan(100);
  });

  it("isShortfall is false when at FIRE even if retiring now", () => {
    const result = calculateFire({
      ...baseInputs,
      ...holding(1500000),
      currentAge: 55,
      targetRetirementAge: 55,
    });
    expect(result.isShortfall).toBe(false);
    expect(result.progressPct).toBe(100);
  });

  it("isShortfall is false when retirement is in the future", () => {
    const result = calculateFire(baseInputs);
    expect(result.isShortfall).toBe(false);
  });

  it("handles Infinity fireNumber when SWR is 0", () => {
    const result = calculateFire({
      ...baseInputs,
      safeWithdrawalRate: 0,
    });
    expect(result.fireNumber).toBe(Infinity);
    expect(result.progressPct).toBe(0);
    expect(result.monthlySavingsNeeded).toBeNull();
  });

  describe("inflation (today's-dollar FIRE number, real-return growth)", () => {
    const inputs: FireInputs = { ...baseInputs, ...holding(100000) };

    it("with 0% inflation the metrics compound at the nominal return", () => {
      const result = calculateFire({ ...inputs, inflationPct: 0 });
      expect(result.coastFireNumber).toBe(coastFireNumber(1000000, 8, 35));
      expect(result.coastFireNumber).toBe(61378);
      expect(result.isCoastFire).toBe(true);
    });

    it("higher inflation raises the coast number and can clear the coast flag", () => {
      const nominal = calculateFire({ ...inputs, inflationPct: 0 });
      const real = calculateFire({ ...inputs, inflationPct: 2.5 });
      expect(real.coastFireNumber).toBe(145662);
      expect(real.coastFireNumber).toBeGreaterThan(nominal.coastFireNumber);
      expect(real.isCoastFire).toBe(false);
    });

    it("higher inflation lengthens years to FIRE and raises monthly savings needed", () => {
      const nominal = calculateFire({ ...inputs, inflationPct: 0 });
      const real = calculateFire({ ...inputs, inflationPct: 2.5 });
      expect(real.yearsToFire!).toBeGreaterThan(nominal.yearsToFire!);
      expect(real.monthlySavingsNeeded!).toBeGreaterThan(
        nominal.monthlySavingsNeeded!,
      );
    });

    it("inflation does not change the FIRE number or progress", () => {
      const nominal = calculateFire({ ...inputs, inflationPct: 0 });
      const real = calculateFire({ ...inputs, inflationPct: 2.5 });
      expect(real.fireNumber).toBe(nominal.fireNumber);
      expect(real.progressPct).toBe(nominal.progressPct);
    });

    it("a negative real return pushes coast above the FIRE number", () => {
      // 2% nominal against 5% inflation: realReturn = -2.877%, so growth alone
      // shrinks the pot and the coast number has to exceed the target
      const result = calculateFire({
        ...inputs,
        ...holding(100000, 2),
        inflationPct: 5,
      });
      expect(result.coastFireNumber).toBe(2740769);
      expect(result.coastFireNumber).toBeGreaterThan(result.fireNumber);
      expect(result.isCoastFire).toBe(false);
    });

    it("a negative real return can make FIRE unreachable", () => {
      // A level $2k/mo is worth less every year, and $1M of today's money is
      // out of its reach
      const result = calculateFire({
        ...inputs,
        ...holding(100000, 2),
        inflationPct: 5,
      });
      expect(result.yearsToFire).toBeNull();
      expect(result.fireAge).toBeNull();
      // Closed form: a level payment for 35 years at 2% that ends on $1M
      // grown by 5% a year
      const cost = 1000000 * Math.pow(1.05, 35);
      expect(result.monthlySavingsNeeded).toBe(
        Math.ceil(pmtForTarget(100000, 2, cost, 35)),
      );
    });
  });

  it("asks for a level contribution, the kind the plan pays", () => {
    // What it asks for, paid into the plan's own engine until retirement, has
    // to reach the FIRE Number in today's dollars, and a dollar less must not
    const inputs = { ...baseInputs, ...holding(50000) };
    const needed = calculateFire(inputs).monthlySavingsNeeded!;
    const endsOn = (monthlyContribution: number) =>
      new InvestmentCalculator({
        initialAmount: 50000,
        projectedGain: 8,
        yearsOfGrowth: 35,
        monthlyContribution,
        monthlyWithdrawal: 0,
        withdrawalStartYear: 0,
        inflationPct: 2.5,
      }).calculateGrowth().real;
    expect(endsOn(needed)).toBeGreaterThanOrEqual(1000000);
    expect(endsOn(needed - 1)).toBeLessThan(1000000);
  });

  it("blends the returns of a pot held in two accounts, after fees", () => {
    const one = calculateFire({
      ...baseInputs,
      accounts: [account(300000, 0, 6)],
    });
    const two = calculateFire({
      ...baseInputs,
      accounts: [account(150000, 0, 4), account(150000, 0, 8)],
    });
    expect(two.coastFireNumber).toBe(one.coastFireNumber);
    const charged = calculateFire({
      ...baseInputs,
      accounts: [account(300000, 0, 6, { annualFeePct: 1 })],
    });
    expect(charged.coastFireNumber).toBeGreaterThan(one.coastFireNumber);
  });
});

/* ==================================================
 * Cross-engine parity
 *
 * Years to FIRE is read off InvestmentCalculator, so it has to land on the year
 * the plan's own line does, whatever the inflation. The two used to be separate
 * loops, and these cases are what the second one kept getting wrong.
 * ================================================== */

describe("parity with InvestmentCalculator", () => {
  const engineProps = (
    overrides: Partial<InvestmentCalculatorProps>,
  ): InvestmentCalculatorProps => ({
    initialAmount: 10000,
    projectedGain: 7,
    yearsOfGrowth: 10,
    monthlyContribution: 500,
    monthlyWithdrawal: 0,
    withdrawalStartYear: 0,
    inflationPct: 0,
    ...overrides,
  });

  /** Nominal end-of-year balances, index 0 = end of year 1 (no "today" row). */
  const nominalYearEnds = (
    overrides: Partial<InvestmentCalculatorProps>,
  ): number[] => {
    const calc = new InvestmentCalculator(engineProps(overrides));
    calc.calculateGrowth();
    return calc.getGrowthMatrix().map((entry) => entry.nominal);
  };

  const cases: {
    label: string;
    initial: number;
    monthly: number;
    gain: number;
    years: number;
  }[] = [
    {
      label: "$10k + $500/mo at 7%",
      initial: 10000,
      monthly: 500,
      gain: 7,
      years: 10,
    },
    {
      label: "$0 + $1k/mo at 6%",
      initial: 0,
      monthly: 1000,
      gain: 6,
      years: 15,
    },
    {
      label: "$100k + $2k/mo at 10%",
      initial: 100000,
      monthly: 2000,
      gain: 10,
      years: 13,
    },
  ];

  cases.forEach(({ label, initial, monthly, gain, years }) => {
    it(`${label}: yearsToFire hits each engine year-end in that same year`, () => {
      const yearEnds = nominalYearEnds({
        initialAmount: initial,
        projectedGain: gain,
        yearsOfGrowth: years,
        monthlyContribution: monthly,
      });
      expect(yearEnds).toHaveLength(years);
      // Targeting the engine's balance at the end of year k must resolve to
      // exactly k years; an off-by-one-month convention shifts every row.
      expect(
        yearEnds.map((target) => toFire(initial, monthly, gain, target)),
      ).toEqual(yearEnds.map((_, index) => index + 1));
    });
  });

  it("dates a today's-dollars goal in the year the engine reaches it", () => {
    // The figure under a chart has to agree with the chart
    for (const [gain, inflation] of [
      [7, 2.5],
      [10, 2.5],
      [10, 4],
    ]) {
      const calc = new InvestmentCalculator(
        engineProps({
          initialAmount: 200000,
          projectedGain: gain,
          yearsOfGrowth: 60,
          monthlyContribution: 0,
          inflationPct: inflation,
        }),
      );
      calc.calculateGrowth();
      const reached = calc.getGrowthMatrix().findIndex((e) => e.real >= 1e6);
      expect(
        toFire(200000, 0, gain, 1e6, inflation),
        `${gain}% against ${inflation}%`,
      ).toBe(reached + 1);
    }
  });

  it("a Coast FIRE Number, left alone, grows to the FIRE Number", () => {
    // Its definition. It overshot by $45,878 on this plan.
    const coast = coastFireNumber(1e6, realReturn(7, 2.5), 35);
    const end = new InvestmentCalculator(
      engineProps({
        initialAmount: coast,
        projectedGain: 7,
        yearsOfGrowth: 35,
        monthlyContribution: 0,
        inflationPct: 2.5,
      }),
    ).calculateGrowth();
    expect(Math.abs(end.real - 1e6)).toBeLessThan(10);
  });

  it("monthlySavingsNeeded funds the engine to the target", () => {
    const needed = monthlySavingsNeeded(50000, 8, 1000000, 25)!;
    const [finalYear] = nominalYearEnds({
      initialAmount: 50000,
      projectedGain: 8,
      yearsOfGrowth: 25,
      monthlyContribution: needed,
    }).slice(-1);
    expect(finalYear).toBeGreaterThanOrEqual(1000000);
    // and one dollar per month less would not have got there
    const [shortYear] = nominalYearEnds({
      initialAmount: 50000,
      projectedGain: 8,
      yearsOfGrowth: 25,
      monthlyContribution: needed - 1,
    }).slice(-1);
    expect(shortYear).toBeLessThan(1000000);
  });
});
