import {
  describe,
  it,
  expect,
  afterEach,
  beforeAll,
  afterAll,
  vi,
} from "vitest";
import { addMonths } from "date-fns/addMonths";
import {
  InvestmentCalculator,
  dynamicMonthlyWithdrawal,
  grossWithdrawal,
  planAnchor,
  toMonths,
} from "../investment-growth-calculator";
import type { InvestmentCalculatorProps, PlanInputs } from "../../types/types";
import {
  MAX_PROJECTED_GAIN,
  MAX_WITHDRAWAL_TAX,
} from "../../constants/app-constants";

// ── helpers ──────────────────────────────────────────────────────────────────

const makeProps = (
  overrides: Partial<InvestmentCalculatorProps> = {},
): InvestmentCalculatorProps => ({
  initialAmount: 10000,
  projectedGain: 10,
  yearsOfGrowth: 1,
  monthlyContribution: 0,
  monthlyWithdrawal: 0,
  withdrawalStartYear: 0,
  inflationPct: 0,
  ...overrides,
});

const repeat = (value: number, n: number) => Array<number>(n).fill(value);

/**
 * The ending balance on one of the two tracks the engine always returns.
 * `real` is the same balance in today's dollars; nothing about the engine
 * changes when a caller asks for it.
 */
const numeric = (
  overrides: Partial<InvestmentCalculatorProps>,
  showInflation = false,
) =>
  new InvestmentCalculator(makeProps(overrides)).calculateGrowth()[
    showInflation ? "real" : "nominal"
  ];

// Freeze time to 1 Jan 2026 (month=0) so year-0 always processes all 12 months.
// Without this, exact results vary depending on when the test runs.
beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 0, 15)); // Jan 15 local time → month = 0
});

afterAll(() => {
  vi.useRealTimers();
});

// ── invalid input ─────────────────────────────────────────────────────────────

describe("getDepletedAtMonth - a plan that starts with nothing", () => {
  const plan = {
    initialAmount: 0,
    projectedGain: 7,
    yearsOfGrowth: 30,
    monthlyContribution: 2000,
    monthlyWithdrawal: 500,
    withdrawalStartYear: 0,
    inflationPct: 2.5,
  };

  it("has not run out on the day it is opened", () => {
    // An empty pot being funded has nothing to run out of. The engine used to
    // record month 0 anyway and the panel printed "Runs Out: today" for a
    // plan that finishes with hundreds of thousands in it - while Monte
    // Carlo, which applies exactly this rule, reported a 0% chance of it.
    const calc = new InvestmentCalculator(plan, new Date(2026, 0, 1));
    const { nominal } = calc.calculateGrowth();
    expect(nominal).toBeGreaterThan(0);
    expect(calc.getDepletedAtMonth()).toBeUndefined();
  });

  it("still reports the month a funded plan drains", () => {
    const calc = new InvestmentCalculator(
      {
        ...plan,
        initialAmount: 12000,
        projectedGain: 0,
        monthlyContribution: 0,
        monthlyWithdrawal: 1000,
        yearsOfGrowth: 3,
      },
      new Date(2026, 0, 1),
    );
    calc.calculateGrowth();
    // The twelfth withdrawal empties it, and months are counted from 0
    expect(calc.getDepletedAtMonth()).toBe(11);
  });
});

describe("invalid input", () => {
  // initialAmount is a NUMBER the caller has already read out of whatever
  // text box or file it came from, so the cases that used to be spelled
  // "", " " and "abc" are now the one case an unreadable amount produces.
  it("returns 0 on both tracks for an unreadable initial amount", () => {
    for (const amount of [NaN, Infinity, -Infinity]) {
      const c = new InvestmentCalculator(makeProps({ initialAmount: amount }));
      expect(c.calculateGrowth()).toEqual({ nominal: 0, real: 0 });
      expect(c.getGrowthMatrix()).toHaveLength(0);
    }
  });

  it("returns 0 for a negative initial amount rather than simulating a debt", () => {
    const c = new InvestmentCalculator(makeProps({ initialAmount: -500 }));
    expect(c.calculateGrowth()).toEqual({ nominal: 0, real: 0 });
    expect(c.getGrowthMatrix()).toHaveLength(0);
  });

  it("accepts an initial amount of exactly 0", () => {
    expect(numeric({ initialAmount: 0, projectedGain: 0 })).toBe(0);
    expect(
      numeric({ initialAmount: 0, projectedGain: 0, monthlyContribution: 100 }),
    ).toBe(1200);
  });

  it("returns 0 when projectedGain exceeds MAX", () => {
    expect(numeric({ projectedGain: MAX_PROJECTED_GAIN + 1 })).toBe(0);
  });
});

// ── basic growth ──────────────────────────────────────────────────────────────

describe("basic growth", () => {
  it("0% gain preserves the initial amount", () => {
    expect(numeric({ projectedGain: 0, yearsOfGrowth: 1 })).toBe(10000);
  });

  it("positive gain grows above initial amount", () => {
    expect(numeric({ projectedGain: 10, yearsOfGrowth: 1 })).toBeGreaterThan(
      10000,
    );
  });

  // Exact check: $10 000, 12 % annual (1 % / month) → (1.01)^12 months
  // = 10 000 × 1.12682… → floor = 11 268
  it("exact compound result: 10000 × (1.01)^12 at 12% for 1 year", () => {
    expect(numeric({ projectedGain: 12, yearsOfGrowth: 1 })).toBe(11268);
  });

  it("more years produce a higher value", () => {
    const calc = (y: number) =>
      numeric({ projectedGain: 12, yearsOfGrowth: y });
    expect(calc(1)).toBeLessThan(calc(2));
    expect(calc(2)).toBeLessThan(calc(5));
  });

  it("returns both tracks from one call, taking no display flag", () => {
    // The signature is the assertion: calculateGrowth() has no argument to
    // pass a toggle to, and it never formats - the view does that.
    const c = new InvestmentCalculator(
      makeProps({ yearsOfGrowth: 10, inflationPct: 3 }),
    );
    const result = c.calculateGrowth();
    expect(c.calculateGrowth.bind(c)).toHaveLength(0);
    expect(Object.keys(result).sort()).toEqual(["nominal", "real"]);
    expect(result.nominal).toBeGreaterThan(10000);
    expect(result.real).toBeGreaterThan(0);
    expect(result.real).toBeLessThan(result.nominal);
  });

  it("populates both tracks even when there is no inflation to apply", () => {
    const { nominal, real } = new InvestmentCalculator(
      makeProps({ yearsOfGrowth: 10, inflationPct: 0 }),
    ).calculateGrowth();
    expect(real).toBe(nominal);
  });
});

// ── growth matrix ─────────────────────────────────────────────────────────────

describe("getGrowthMatrix", () => {
  it("has yearsOfGrowth entries after calculateGrowth (one per full year)", () => {
    for (const y of [0, 1, 5, 10]) {
      const c = new InvestmentCalculator(
        makeProps({ yearsOfGrowth: y, projectedGain: 0 }),
      );
      c.calculateGrowth();
      expect(c.getGrowthMatrix()).toHaveLength(y);
    }
  });

  it("year-0 entry matches the initial amount when gain is 0%", () => {
    // With 0% gain the balance never changes across the first full year.
    const c = new InvestmentCalculator(
      makeProps({ projectedGain: 0, yearsOfGrowth: 1 }),
    );
    c.calculateGrowth();
    expect(c.getGrowthMatrix()[0].nominal).toBe(10000);
  });

  it("entries are dated whole years after today", () => {
    const c = new InvestmentCalculator(makeProps({ yearsOfGrowth: 3 }));
    c.calculateGrowth();
    expect(c.getGrowthMatrix().map((e) => e.x)).toEqual([
      new Date(2027, 0, 15),
      new Date(2028, 0, 15),
      new Date(2029, 0, 15),
    ]);
  });

  it("matrix values are monotonically increasing with positive gain", () => {
    const c = new InvestmentCalculator(
      makeProps({ projectedGain: 10, yearsOfGrowth: 5 }),
    );
    c.calculateGrowth();
    const balances = c.getGrowthMatrix().map((e) => e.nominal);
    for (let i = 1; i < balances.length; i++) {
      expect(balances[i]).toBeGreaterThan(balances[i - 1]);
    }
  });

  it("is empty before calculateGrowth is called", () => {
    const c = new InvestmentCalculator(makeProps());
    expect(c.getGrowthMatrix()).toHaveLength(0);
  });

  it("is reset on each calculateGrowth call", () => {
    const c = new InvestmentCalculator(makeProps({ yearsOfGrowth: 2 }));
    c.calculateGrowth();
    c.calculateGrowth();
    expect(c.getGrowthMatrix()).toHaveLength(2); // not 4
  });
});

// ── monthly contributions ─────────────────────────────────────────────────────

describe("monthly contributions", () => {
  // With 0% gain contributions are additive: 10000 + 12*100 = 11200
  it("exact: $100/month at 0% gain for 1 year → 11200", () => {
    expect(
      numeric({ projectedGain: 0, monthlyContribution: 100, yearsOfGrowth: 1 }),
    ).toBe(11200);
  });

  it("contributions earn growth in the month they are made", () => {
    // 12% gain (1%/month), one $100 contribution per month over 1 year:
    // annuity-due FV = 100 × 1.01 × ((1.01^12 − 1) / 0.01) = 1281.0
    const expected = Math.floor(
      10000 * Math.pow(1.01, 12) +
        100 * 1.01 * ((Math.pow(1.01, 12) - 1) / 0.01),
    );
    expect(
      numeric({
        projectedGain: 12,
        monthlyContribution: 100,
        yearsOfGrowth: 1,
      }),
    ).toBe(expected);
  });

  it("contributions stop when contributionStopYear is reached (advanced)", () => {
    // Stop at year 1 → only year 0 contributes → 10000 + 12*100 = 11200
    expect(
      numeric({
        projectedGain: 0,
        monthlyContribution: 100,
        yearsOfGrowth: 2,
        contributionStopYear: 1,
      }),
    ).toBe(11200);
  });

  // Basic mode is resolved by the hub, which passes no contribution and no
  // stop year at all; the engine honours whatever it is handed
  it("applies neither contribution nor stop year for a basic-mode plan", () => {
    expect(
      numeric({
        projectedGain: 0,
        monthlyContribution: 0,
        yearsOfGrowth: 2,
        contributionStopYear: undefined,
      }),
    ).toBe(10000);
  });

  it("honours a stop year whatever mode the plan came from", () => {
    // Basic and advanced mode are a UI concern resolved before the props are
    // built; there is no mode flag on them for the engine to read. Stop at
    // year 1 over a 2-year horizon contributes 12 x 100.
    expect(
      numeric({
        projectedGain: 0,
        monthlyContribution: 100,
        yearsOfGrowth: 2,
        contributionStopYear: 1,
      }),
    ).toBe(11200);
  });

  it("an unset stop year never stops; a stop year of 0 stops immediately", () => {
    const contributing = {
      projectedGain: 0,
      monthlyContribution: 500,
      yearsOfGrowth: 2,
    };
    expect(numeric(contributing)).toBe(22000);
    expect(numeric({ ...contributing, contributionStopYear: undefined })).toBe(
      22000,
    );
    expect(numeric({ ...contributing, contributionStopYear: 0 })).toBe(10000);
    // 0 is continuous with the rest of the range rather than a hole in it
    expect(numeric({ ...contributing, contributionStopYear: 0.5 })).toBe(13000);
  });
});

// ── withdrawals ───────────────────────────────────────────────────────────────

describe("withdrawals", () => {
  it("withdrawals reduce the final balance", () => {
    const base = numeric({ monthlyWithdrawal: 0 });
    const withDraw = numeric({ monthlyWithdrawal: 200 });
    expect(withDraw).toBeLessThan(base);
  });

  it("withdrawal before start year has no effect", () => {
    // withdrawalStartYear=5 with yearsOfGrowth=1 → no withdrawals applied
    const noWithdraw = numeric({ withdrawalStartYear: 5 });
    const deferred = numeric({
      monthlyWithdrawal: 500,
      withdrawalStartYear: 5,
    });
    expect(deferred).toBe(noWithdraw);
  });

  it("applies exactly the withdrawal it is handed", () => {
    // Basic mode suppresses withdrawals at the boundary (the hub passes 0),
    // never in here. There is no longer a mode flag on the props to consult:
    // 12 x 500 comes out of 10 000 because that is what was asked for.
    expect(numeric({ projectedGain: 0, monthlyWithdrawal: 500 })).toBe(4000);
    expect(numeric({ projectedGain: 0, monthlyWithdrawal: 0 })).toBe(10000);
  });

  it("getWithdrawalSchedule has one entry per simulated month", () => {
    const c = new InvestmentCalculator(
      makeProps({
        monthlyWithdrawal: 100,
        withdrawalStartYear: 0.5,
        yearsOfGrowth: 1.5,
      }),
    );
    c.calculateGrowth();
    expect(c.getWithdrawalSchedule()).toEqual([
      ...repeat(0, 6),
      ...repeat(100, 12),
    ]);
  });
});

// ── depletion ─────────────────────────────────────────────────────────────────

describe("depletion (the balance floors at zero)", () => {
  /** $1 000 drawn down at $300/month with no growth: dry in month 3 */
  const drained = (overrides: Partial<InvestmentCalculatorProps> = {}) =>
    new InvestmentCalculator(
      makeProps({
        initialAmount: 1000,
        projectedGain: 0,
        monthlyWithdrawal: 300,
        yearsOfGrowth: 1,
        ...overrides,
      }),
    );

  it("caps the last withdrawal at the balance and stops withdrawing after it", () => {
    const c = drained();
    expect(c.calculateGrowth().nominal).toBe(0);
    // Month 3 could only fund 100 of the 300 asked for; months 4-11 fund none
    expect(c.getWithdrawalSchedule()).toEqual([
      300,
      300,
      300,
      100,
      ...repeat(0, 8),
    ]);
  });

  it("reports the first month the plan could not fund its withdrawal", () => {
    const c = drained();
    c.calculateGrowth();
    expect(c.getDepletedAtMonth()).toBe(3);
  });

  it("has no depletion month before calculateGrowth, or for a funded plan", () => {
    const untouched = drained();
    expect(untouched.getDepletedAtMonth()).toBeUndefined();
    const funded = drained({ initialAmount: 100000 });
    funded.calculateGrowth();
    expect(funded.getDepletedAtMonth()).toBeUndefined();
  });

  it("does not call a plan that never withdraws depleted, even at zero", () => {
    const c = new InvestmentCalculator(
      makeProps({ initialAmount: 0, projectedGain: 0, yearsOfGrowth: 1 }),
    );
    expect(c.calculateGrowth().nominal).toBe(0);
    expect(c.getDepletedAtMonth()).toBeUndefined();
  });

  it("never compounds a negative balance, however long the horizon", () => {
    // The regression this pins: a dynamic floor kept paying out past zero and
    // the debt compounded at the growth rate (year 30 reached -$9.4m)
    const c = new InvestmentCalculator(
      makeProps({
        initialAmount: 100000,
        projectedGain: 10,
        yearsOfGrowth: 30,
        dynamicWithdrawal: { ratePct: 4, floor: 5000, ceiling: 10000 },
      }),
    );
    expect(c.calculateGrowth().nominal).toBe(0);
    for (const entry of c.getGrowthMatrix()) {
      expect(entry.nominal).toBeGreaterThanOrEqual(0);
      expect(entry.real).toBeGreaterThanOrEqual(0);
    }
    for (const withdrawal of c.getWithdrawalSchedule()) {
      expect(withdrawal).toBeGreaterThanOrEqual(0);
    }
    expect(c.getWithdrawalSchedule().at(-1)).toBe(0);
    expect(c.getDepletedAtMonth()).toBeLessThan(360);
  });

  it("recovers when contributions keep funding a drained plan", () => {
    // Contributions are NOT gated on a positive balance: $300 out and $200 in
    // each month empties the plan in month 7 and then refills it every month
    const c = drained({ monthlyContribution: 200 });
    expect(c.calculateGrowth().nominal).toBe(200);
    expect(c.getDepletedAtMonth()).toBe(7);
    expect(c.getWithdrawalSchedule()).toEqual([
      ...repeat(300, 8),
      ...repeat(200, 4),
    ]);
  });
});

// ── dynamic withdrawals ───────────────────────────────────────────────────────

describe("dynamic withdrawals (percentage of balance)", () => {
  const dynamic = (
    overrides: Partial<InvestmentCalculatorProps> = {},
    policy = { ratePct: 4, floor: 0, ceiling: 10000 },
  ) =>
    makeProps({
      initialAmount: 120000,
      projectedGain: 0,
      dynamicWithdrawal: policy,
      ...overrides,
    });

  it("withdraws ratePct of the balance per year, spread over 12 months", () => {
    // 4% of 120 000 = 4 800 / year = 400 / month
    const c = new InvestmentCalculator(dynamic());
    expect(c.calculateGrowth().nominal).toBe(115200);
    expect(c.getWithdrawalSchedule()).toEqual(repeat(400, 12));
  });

  it("re-evaluates the amount from the balance every 12 withdrawal months", () => {
    // Year 2 starts at 115 200 → 4% / 12 = 384 per month
    const c = new InvestmentCalculator(dynamic({ yearsOfGrowth: 2 }));
    expect(c.calculateGrowth().nominal).toBe(110592);
    const schedule = c.getWithdrawalSchedule();
    expect(schedule[11]).toBe(400);
    expect(schedule[12]).toBe(384);
    expect(schedule[23]).toBe(384);
  });

  it("starts at withdrawalStartYear like fixed withdrawals", () => {
    const c = new InvestmentCalculator(dynamic({ withdrawalStartYear: 0.5 }));
    expect(c.calculateGrowth().nominal).toBe(117600);
    expect(c.getWithdrawalSchedule()).toEqual([
      ...repeat(0, 6),
      ...repeat(400, 6),
    ]);
  });

  it("replaces monthlyWithdrawal entirely", () => {
    expect(
      new InvestmentCalculator(
        dynamic({ monthlyWithdrawal: 999 }),
      ).calculateGrowth().nominal,
    ).toBe(115200);
  });

  it("ratePct 0 with a floor withdraws the floor; with no floor withdraws nothing", () => {
    const withFloor = dynamic({}, { ratePct: 0, floor: 500, ceiling: 10000 });
    expect(new InvestmentCalculator(withFloor).calculateGrowth().nominal).toBe(
      114000,
    );
    const noFloor = dynamic({}, { ratePct: 0, floor: 0, ceiling: 10000 });
    expect(new InvestmentCalculator(noFloor).calculateGrowth().nominal).toBe(
      120000,
    );
  });

  it("clamps to the ceiling, and the floor wins when it exceeds the ceiling", () => {
    // 20% of 1 000 000 = 16 667 / month → capped at 10 000
    const capped = dynamic(
      { initialAmount: 1000000 },
      { ratePct: 20, floor: 0, ceiling: 10000 },
    );
    expect(new InvestmentCalculator(capped).calculateGrowth().nominal).toBe(
      880000,
    );
    const crossed = dynamic({}, { ratePct: 4, floor: 600, ceiling: 100 });
    expect(new InvestmentCalculator(crossed).calculateGrowth().nominal).toBe(
      112800,
    );
  });

  it("runs exactly the policy it is handed", () => {
    // A dynamic policy only reaches the engine when the hub decides the plan
    // has one; the engine simply runs what arrives.
    const c = new InvestmentCalculator(dynamic({}));
    expect(c.calculateGrowth().nominal).toBe(115200);
    expect(c.getWithdrawalSchedule()).toEqual(repeat(400, 12));
    const none = new InvestmentCalculator(
      makeProps({ initialAmount: 120000, projectedGain: 0 }),
    );
    expect(none.calculateGrowth().nominal).toBe(120000);
    expect(none.getWithdrawalSchedule()).toEqual(repeat(0, 12));
  });

  it("indexes the floor and the ceiling to inflation so they hold today's dollars", () => {
    // 3% inflation, 0% gain, a floor and ceiling pinned together at 1000: the
    // nominal draw must rise by 3% a year to stay worth 1000 today
    const c = new InvestmentCalculator(
      dynamic(
        { yearsOfGrowth: 3, inflationPct: 3 },
        { ratePct: 0, floor: 1000, ceiling: 1000 },
      ),
    );
    c.calculateGrowth();
    const schedule = c.getWithdrawalSchedule();
    for (const year of [0, 1, 2]) {
      const nominal = schedule[year * 12];
      expect(nominal).toBeCloseTo(1000 * Math.pow(1.03, year), 6);
      // Deflated back to today, every year's floor is the same 1000
      expect(nominal * Math.pow(1.03, -year)).toBeCloseTo(1000, 6);
    }
  });

  it("leaves the floor and the ceiling alone when there is no inflation", () => {
    const c = new InvestmentCalculator(
      dynamic({ yearsOfGrowth: 3 }, { ratePct: 0, floor: 1000, ceiling: 1000 }),
    );
    c.calculateGrowth();
    expect(c.getWithdrawalSchedule()).toEqual(repeat(1000, 36));
  });

  it("deflates the nominal balance the withdrawals were taken from", () => {
    // 10% inflation: (120 000 − 4 800) ÷ 1.1 = 104 727
    const c = new InvestmentCalculator(dynamic({ inflationPct: 10 }));
    expect(c.calculateGrowth().real).toBe(104727);
  });
});

// ── inflation ─────────────────────────────────────────────────────────────────

describe("inflation adjustment", () => {
  // With 10% inflation and 0% gain over 1 year:
  // inflAdj → 10000 / 1.1 = 9090.90… → 9090
  it("exact: 10% inflation, 0% gain, 1 year → inflation-adjusted = 9090", () => {
    expect(
      numeric({ projectedGain: 0, inflationPct: 10, yearsOfGrowth: 1 }, true),
    ).toBe(9090);
  });

  it("deflates by (1 + i)^-t, not (1 - i)^t", () => {
    // 10 000 at 0% gain over 30 years with 10% inflation is
    // 10 000 / 1.1^30 = 573, not the 423 that 10 000 × 0.9^30 gives
    expect(
      numeric({ projectedGain: 0, inflationPct: 10, yearsOfGrowth: 30 }, true),
    ).toBe(Math.floor(10000 * Math.pow(1.1, -30)));
  });

  it("inflation-adjusted value is less than nominal", () => {
    const c = new InvestmentCalculator(
      makeProps({ inflationPct: 5, yearsOfGrowth: 5 }),
    );
    const nominal = c.calculateGrowth().nominal;
    const adjusted = c.calculateGrowth().real;
    expect(adjusted).toBeLessThan(nominal);
  });

  /**
   * A plan whose cash flows all land mid-chunk: a 20 000 rollover and the
   * first withdrawal at 1.5 years, contributions stopping at 2.5 years, over
   * a 3.5-year horizon. The old parallel accumulator charged each of those
   * flows a different, plan-dependent deflator; pure deflation cannot.
   */
  const mixedPlan = (inflationPct: number) =>
    makeProps({
      initialAmount: 50000,
      projectedGain: 7,
      yearsOfGrowth: 3.5,
      monthlyContribution: 500,
      contributionStopYear: 2.5,
      monthlyWithdrawal: 200,
      withdrawalStartYear: 1.5,
      annualFeePct: 0.5,
      inflationPct,
      rollOver: true,
      investmentToRoll: 20000,
      yearOfRollover: 1.5,
    });

  /** Months from today at each of mixedPlan's four checkpoints */
  const checkpointMonths = [12, 24, 36, 42];

  /**
   * Both tracks are floored integers, so the closed form can only ever be off
   * by the flooring itself: |floor(N x f) - floor(N) x f| <= 1 for f <= 1.
   */
  const expectDeflated = (real: number, nominal: number, months: number) =>
    expect(
      Math.abs(real - nominal * Math.pow(1.03, -months / 12)),
    ).toBeLessThanOrEqual(1);

  it("the real track is exactly the nominal track deflated", () => {
    const c = new InvestmentCalculator(mixedPlan(3));
    c.calculateGrowth();
    const matrix = c.getGrowthMatrix();
    expect(matrix).toHaveLength(checkpointMonths.length);
    matrix.forEach((entry, i) =>
      expectDeflated(entry.real, entry.nominal, checkpointMonths[i]),
    );
  });

  it("ends on the same pair the last checkpoint carries", () => {
    // There is no toggle left to swap the slots: the returned pair and the
    // final row are the same two numbers under the same two names.
    const c = new InvestmentCalculator(mixedPlan(3));
    const result = c.calculateGrowth();
    const last = c.getGrowthMatrix().at(-1)!;
    expect(result).toEqual({ nominal: last.nominal, real: last.real });
  });

  it("leaves both tracks identical when the inflation rate is 0", () => {
    const c = new InvestmentCalculator(mixedPlan(0));
    expect(c.calculateGrowth().real).toBe(
      new InvestmentCalculator(mixedPlan(0)).calculateGrowth().nominal,
    );
    const matrix = c.getGrowthMatrix();
    expect(matrix).toHaveLength(checkpointMonths.length);
    for (const entry of matrix) expect(entry.real).toBe(entry.nominal);
  });
});

// ── the plan's anchor ─────────────────────────────────────────────────────────

describe("planAnchor", () => {
  it("is today at local midnight", () => {
    const anchor = planAnchor();
    expect(anchor).toEqual(new Date(2026, 0, 15));
    expect([
      anchor.getHours(),
      anchor.getMinutes(),
      anchor.getSeconds(),
    ]).toEqual([0, 0, 0]);
  });

  it("is what the constructor falls back to", () => {
    const withDefault = new InvestmentCalculator(
      makeProps({ yearsOfGrowth: 2 }),
    );
    const explicit = new InvestmentCalculator(
      makeProps({ yearsOfGrowth: 2 }),
      planAnchor(),
    );
    withDefault.calculateGrowth();
    explicit.calculateGrowth();
    expect(withDefault.getGrowthMatrix()).toEqual(explicit.getGrowthMatrix());
  });
});

describe("injected anchor", () => {
  // These move the clock, so every case puts it back where beforeAll left it
  afterEach(() => vi.setSystemTime(new Date(2026, 0, 15)));

  const beforeMidnight = new Date(2026, 0, 31, 23, 59, 59, 900);
  const afterMidnight = new Date(2026, 1, 1, 0, 0, 0, 100);

  /** One year of flat growth, so only the DATES can differ */
  const dates = (calc: InvestmentCalculator) => {
    calc.calculateGrowth();
    return calc.getGrowthMatrix().map((e) => e.x);
  };

  it("dates two calculators built either side of midnight identically", () => {
    vi.setSystemTime(beforeMidnight);
    const anchor = planAnchor();
    const a = new InvestmentCalculator(makeProps({ yearsOfGrowth: 3 }), anchor);
    const beforeDates = dates(a);

    vi.setSystemTime(afterMidnight);
    const b = new InvestmentCalculator(makeProps({ yearsOfGrowth: 3 }), anchor);

    expect(dates(b)).toEqual(beforeDates);
    expect(beforeDates[0]).toEqual(new Date(2027, 0, 31));
  });

  it("is the skew a per-calculator clock produces", () => {
    // The same two constructions WITHOUT a shared anchor: the second reads a
    // clock that has rolled over into February, and addMonths carries that
    // difference into every row. This is the failure the injection removes.
    vi.setSystemTime(beforeMidnight);
    const beforeDates = dates(
      new InvestmentCalculator(makeProps({ yearsOfGrowth: 3 })),
    );
    vi.setSystemTime(afterMidnight);
    const afterDates = dates(
      new InvestmentCalculator(makeProps({ yearsOfGrowth: 3 })),
    );
    expect(afterDates).not.toEqual(beforeDates);
  });

  it("dates every checkpoint as the anchor plus whole months", () => {
    const anchor = new Date(2030, 5, 10);
    const c = new InvestmentCalculator(
      makeProps({ yearsOfGrowth: 1.5 }),
      anchor,
    );
    c.calculateGrowth();
    expect(c.getGrowthMatrix().map((e) => e.x)).toEqual([
      new Date(2031, 5, 10),
      new Date(2031, 11, 10),
    ]);
    expect(c.getMonthlyMatrix().at(-1)!.x).toEqual(new Date(2031, 11, 10));
  });
});

// ── monthly matrix ────────────────────────────────────────────────────────────

describe("getMonthlyMatrix", () => {
  const anchor = new Date(2026, 0, 15);

  const run = (overrides: Partial<InvestmentCalculatorProps> = {}) => {
    const c = new InvestmentCalculator(makeProps(overrides), anchor);
    c.calculateGrowth();
    return c;
  };

  it("has one row per simulated month", () => {
    for (const years of [0, 1, 5, 10.5]) {
      expect(run({ yearsOfGrowth: years }).getMonthlyMatrix()).toHaveLength(
        toMonths(years),
      );
    }
  });

  it("dates row k at the anchor plus k+1 months (no today row)", () => {
    const monthly = run({ yearsOfGrowth: 1 }).getMonthlyMatrix();
    expect(monthly[0].x).toEqual(addMonths(anchor, 1));
    expect(monthly[11].x).toEqual(addMonths(anchor, 12));
  });

  it("is empty before calculateGrowth and reset on each call", () => {
    const c = new InvestmentCalculator(makeProps({ yearsOfGrowth: 2 }), anchor);
    expect(c.getMonthlyMatrix()).toHaveLength(0);
    c.calculateGrowth();
    c.calculateGrowth();
    expect(c.getMonthlyMatrix()).toHaveLength(24); // not 48
  });

  it("row 12k - 1 is the very same checkpoint as year row k - 1", () => {
    // A plan with cash flows on both sides, so the two matrices agree on
    // something harder than plain compounding
    const c = run({
      yearsOfGrowth: 3,
      projectedGain: 7,
      inflationPct: 3,
      monthlyContribution: 500,
      monthlyWithdrawal: 200,
      withdrawalStartYear: 1.5,
      annualFeePct: 0.5,
    });
    const monthly = c.getMonthlyMatrix();
    c.getGrowthMatrix().forEach((yearRow, k) =>
      expect(monthly[12 * (k + 1) - 1]).toEqual(yearRow),
    );
  });

  it("every row's real track is its own nominal deflated by its own months", () => {
    const monthly = run({
      yearsOfGrowth: 3,
      projectedGain: 7,
      inflationPct: 3,
      monthlyContribution: 500,
    }).getMonthlyMatrix();
    monthly.forEach((row, k) => {
      const months = k + 1;
      // Both tracks are floored integers, so the closed form can only ever be
      // off by the flooring itself
      expect(
        Math.abs(row.real - row.nominal * Math.pow(1.03, -months / 12)),
      ).toBeLessThanOrEqual(1);
    });
  });

  it("records a mid-year rollover in the month it lands", () => {
    // Interpolating year ends would spread this 5000 over twelve rows; the
    // recorded matrix shows it arriving in month 6 and nowhere else
    const monthly = run({
      projectedGain: 0,
      yearsOfGrowth: 1,
      rollOver: true,
      investmentToRoll: 5000,
      yearOfRollover: 0.5,
    }).getMonthlyMatrix();
    expect(monthly[4].nominal).toBe(10000);
    expect(monthly[5].nominal).toBe(15000);
    expect(monthly.at(-1)!.nominal).toBe(15000);
  });

  it("records the month a withdrawal starts as a step, not a slope", () => {
    const monthly = run({
      projectedGain: 0,
      yearsOfGrowth: 1,
      monthlyWithdrawal: 1000,
      withdrawalStartYear: 0.5,
    }).getMonthlyMatrix();
    const balances = monthly.map((row) => row.nominal);
    expect(balances.slice(0, 6)).toEqual(Array<number>(6).fill(10000));
    expect(balances.slice(6)).toEqual([9000, 8000, 7000, 6000, 5000, 4000]);
  });
});

// ── rollover ──────────────────────────────────────────────────────────────────

describe("rollover", () => {
  const rollover = (overrides: Partial<InvestmentCalculatorProps> = {}) =>
    numeric({
      projectedGain: 0,
      yearsOfGrowth: 1,
      rollOver: true,
      investmentToRoll: 5000,
      yearOfRollover: 1,
      ...overrides,
    });

  // With 0% gain: year 0 = 10000, at end of year 1 + 5000 rollover = 15000
  it("exact: rollover of 5000 at year 1 → 15000 with 0% gain", () => {
    expect(rollover()).toBe(15000);
  });

  it("rollover beyond the horizon is not applied", () => {
    // yearOfRollover=2 with yearsOfGrowth=1 → rollover never fires
    expect(rollover({ yearOfRollover: 2 })).toBe(10000);
  });

  it("rollover at year 0 lands before the first month", () => {
    expect(rollover({ yearOfRollover: 0 })).toBe(15000);
    expect(rollover({ yearOfRollover: 0, yearsOfGrowth: 0 })).toBe(15000);
  });

  it("fires mid-chunk for a fractional rollover year", () => {
    expect(rollover({ yearsOfGrowth: 1.5, yearOfRollover: 1.5 })).toBe(15000);
    expect(rollover({ yearsOfGrowth: 2, yearOfRollover: 1.5 })).toBe(15000);
  });

  it("records the balance either side of it, and on which day", () => {
    const at = (yearOfRollover: number, yearsOfGrowth = 3) => {
      const calc = new InvestmentCalculator(
        makeProps({
          initialAmount: 10_000,
          projectedGain: 0,
          yearsOfGrowth,
          inflationPct: 10,
          rollOver: true,
          investmentToRoll: 5_000,
          yearOfRollover,
        }),
        new Date(2026, 0, 1),
      );
      calc.calculateGrowth();
      return calc.getRollover();
    };
    expect(at(1)).toEqual({
      before: { x: new Date(2027, 0, 1), nominal: 10_000, real: 9_090 },
      after: { x: new Date(2027, 0, 1), nominal: 15_000, real: 13_636 },
    });
    // On no year-end, on the first day and on the last
    expect(at(1.5)?.after.x).toEqual(new Date(2027, 6, 1));
    expect(at(0)?.before.nominal).toBe(10_000);
    expect(at(3)?.after.nominal).toBe(15_000);
    // And none is recorded where none lands
    expect(at(4)).toBeUndefined();
  });

  it("a rollover is deflated by its own elapsed time, once", () => {
    // B starts at 0 with 10% inflation; the 5000 arriving at the end of
    // year 1 is one year old, so it is worth 5000 / 1.1 = 4545 today
    expect(
      numeric(
        {
          initialAmount: 0,
          projectedGain: 0,
          yearsOfGrowth: 1,
          inflationPct: 10,
          rollOver: true,
          investmentToRoll: 5000,
          yearOfRollover: 1,
        },
        true,
      ),
    ).toBe(4545);
  });

  it("deflates a rolled-in balance once, for its own elapsed time", () => {
    // A: 10 000 at 0% for 10 years with 10% inflation
    // → 10 000 / 1.1^10 = 3855 inflation-adjusted
    const a = new InvestmentCalculator(
      makeProps({ projectedGain: 0, yearsOfGrowth: 10, inflationPct: 10 }),
    );
    const nominal = a.calculateGrowth().nominal;
    const inflationAdjusted = a.calculateGrowth().real;
    expect(inflationAdjusted).toBe(3855);

    const b = new InvestmentCalculator(
      makeProps({
        initialAmount: 0,
        projectedGain: 0,
        yearsOfGrowth: 10,
        inflationPct: 10,
        rollOver: true,
        investmentToRoll: nominal,
        yearOfRollover: 10,
      }),
    );
    expect(b.calculateGrowth().real).toBe(inflationAdjusted);
    expect(b.calculateGrowth().nominal).toBe(nominal);
    const lastPoint = b.getGrowthMatrix()[9];
    expect(lastPoint.nominal).toBe(nominal);
    expect(lastPoint.real).toBe(inflationAdjusted);
  });
});

// ── additional edge cases ─────────────────────────────────────────────────────

describe("edge cases – zero years, large amounts, mixed cashflows", () => {
  it("zero years of growth returns the initial amount with 0% gain", () => {
    const c = new InvestmentCalculator(
      makeProps({ projectedGain: 0, yearsOfGrowth: 0 }),
    );
    expect(c.calculateGrowth().nominal).toBe(10000);
    // No months are simulated for a 0-year horizon, so no data points.
    expect(c.getGrowthMatrix()).toHaveLength(0);
    expect(c.getWithdrawalSchedule()).toHaveLength(0);
  });

  it("very large initial amount (1 billion) does not overflow", () => {
    const result = numeric({
      initialAmount: 1000000000,
      projectedGain: 5,
      yearsOfGrowth: 1,
    });
    expect(result).toBeGreaterThan(1_000_000_000);
    expect(Number.isFinite(result)).toBe(true);
  });

  it("contributions and withdrawals applied simultaneously", () => {
    // 0% gain: each month +200 contribution and -100 withdrawal → net +100/month
    // 1 year → 12 months → 10000 + 12*200 - 12*100 = 11200
    expect(
      numeric({
        projectedGain: 0,
        monthlyContribution: 200,
        monthlyWithdrawal: 100,
        yearsOfGrowth: 1,
      }),
    ).toBe(11200);
  });

  it("contributionStopYear of 0 stops immediately, unlike an unset one", () => {
    const withStop0 = numeric({
      projectedGain: 0,
      monthlyContribution: 500,
      yearsOfGrowth: 2,
      contributionStopYear: 0,
    });
    const withoutStop = numeric({
      projectedGain: 0,
      monthlyContribution: 500,
      yearsOfGrowth: 2,
    });
    expect(withStop0).toBe(10000);
    expect(withoutStop).toBe(22000);
  });
});

/* ====================================================================
 * Partial (Fractional) Year Tests
 * ==================================================================== */

describe("partial years", () => {
  it("0% gain with 0.5 years preserves the initial amount", () => {
    expect(numeric({ projectedGain: 0, yearsOfGrowth: 0.5 })).toBe(10000);
  });

  it("fractional years produce a value between the floor and ceil years", () => {
    const calc = (y: number) =>
      numeric({ projectedGain: 12, yearsOfGrowth: y });
    expect(calc(1.5)).toBeGreaterThan(calc(1));
    expect(calc(1.5)).toBeLessThan(calc(2));
  });

  it("exact: 12% gain for 1.5 years compounds 18 months", () => {
    // 1 full year = 12 months, partial = 6 months → (1.01)^18
    expect(numeric({ projectedGain: 12, yearsOfGrowth: 1.5 })).toBe(
      Math.floor(10000 * Math.pow(1.01, 18)),
    );
  });

  it("growth matrix gains one extra point for the partial year", () => {
    const c = new InvestmentCalculator(
      makeProps({ projectedGain: 0, yearsOfGrowth: 2.5 }),
    );
    c.calculateGrowth();
    // Full years 1, 2 plus the trailing 6-month partial point
    expect(c.getGrowthMatrix()).toHaveLength(3);
  });

  it("final matrix point lands 6 months after the last full year", () => {
    const c = new InvestmentCalculator(
      makeProps({ projectedGain: 0, yearsOfGrowth: 1.5 }),
    );
    c.calculateGrowth();
    const matrix = c.getGrowthMatrix();
    expect(matrix[0].x).toEqual(new Date(2027, 0, 15));
    expect(matrix[1].x).toEqual(new Date(2027, 6, 15));
  });

  it("fractional contribution stop year stops after the right month count", () => {
    // Stop at 0.5 years → 6 contributions of $100 at 0% gain
    expect(
      numeric({
        projectedGain: 0,
        monthlyContribution: 100,
        yearsOfGrowth: 1,
        contributionStopYear: 0.5,
      }),
    ).toBe(10600);
  });

  it("fractional withdrawal start year begins after the right month count", () => {
    // Start at 0.5 years within a 1-year (12-month) horizon →
    // withdrawals for months 6..11 = 6 × $100
    expect(
      numeric({
        projectedGain: 0,
        monthlyWithdrawal: 100,
        withdrawalStartYear: 0.5,
        yearsOfGrowth: 1,
      }),
    ).toBe(9400);
  });

  it("partial-year inflation adjustment is pro-rated", () => {
    // 10% inflation, 0% gain, 0.5 years → the single 6-month checkpoint is
    // deflated by ÷ 1.1^0.5 (no full-year chunk is processed)
    expect(
      numeric({ projectedGain: 0, inflationPct: 10, yearsOfGrowth: 0.5 }, true),
    ).toBe(Math.floor(10000 * Math.pow(1.1, -0.5)));
  });
});

/* ====================================================================
 * Annual Fee (Expense Ratio) Tests
 * ==================================================================== */

describe("Annual fee (expense ratio)", () => {
  it("0% fee produces identical results to no fee", () => {
    expect(numeric({ yearsOfGrowth: 10, annualFeePct: 0 })).toBe(
      numeric({ yearsOfGrowth: 10 }),
    );
  });

  it("fee reduces the final value compared to no fee", () => {
    expect(numeric({ yearsOfGrowth: 30, annualFeePct: 1 })).toBeLessThan(
      numeric({ yearsOfGrowth: 30 }),
    );
  });

  it("higher fee results in lower final value", () => {
    expect(numeric({ yearsOfGrowth: 20, annualFeePct: 1.5 })).toBeLessThan(
      numeric({ yearsOfGrowth: 20, annualFeePct: 0.5 }),
    );
  });

  it("tracks cumulative fees paid", () => {
    const calc = new InvestmentCalculator(
      makeProps({ yearsOfGrowth: 10, annualFeePct: 1 }),
    );
    calc.calculateGrowth();
    expect(calc.getCumulativeFees()).toBeGreaterThan(0);
  });

  it("cumulative fees are 0 when annualFeePct is 0", () => {
    const calc = new InvestmentCalculator(
      makeProps({ yearsOfGrowth: 10, annualFeePct: 0 }),
    );
    calc.calculateGrowth();
    expect(calc.getCumulativeFees()).toBe(0);
  });

  it("fee is mathematically correct for 1 year at 1%", () => {
    // $10k at 10% return with 1% fee over 1 year is very close to 9% with
    // no fee (not exact due to compounding differences)
    const withFee = numeric({
      yearsOfGrowth: 1,
      projectedGain: 10,
      annualFeePct: 1,
    });
    const atNinePercent = numeric({ yearsOfGrowth: 1, projectedGain: 9 });
    expect(Math.abs(withFee - atNinePercent)).toBeLessThan(10);
  });
});

/* ==================================================
 * Withdrawal tax
 * ================================================== */

describe("a taxed withdrawal", () => {
  /** $120,000 drawn at $1,000/mo from day one, at 0% growth and 0% inflation */
  const drawnDown = (o: Partial<PlanInputs> = {}) => {
    const calc = new InvestmentCalculator({
      initialAmount: 120_000,
      projectedGain: 0,
      yearsOfGrowth: 10,
      monthlyContribution: 0,
      monthlyWithdrawal: 1000,
      withdrawalStartYear: 0,
      inflationPct: 0,
      ...o,
    });
    calc.calculateGrowth();
    return {
      years: calc.getGrowthMatrix().map((e) => e.nominal),
      dryAt: calc.getDepletedAtMonth(),
      paid: calc.getWithdrawalSchedule(),
    };
  };

  it("costs the portfolio nothing extra at a zero rate", () => {
    // Round numbers on purpose: $12,000 a year out of $120,000 lasts exactly
    // ten years, so anything the tax code touches shows up immediately
    const { years, dryAt } = drawnDown();
    expect(years).toEqual([
      108_000, 96_000, 84_000, 72_000, 60_000, 48_000, 36_000, 24_000, 12_000,
      0,
    ]);
    expect(dryAt).toBe(119);
  });

  it("sells more than the user spends, and runs out sooner for it", () => {
    // $1,000 of spending at a 25% rate costs the portfolio $1,333.33, so
    // $16,000 leaves it each year rather than $12,000 and the same pot funds
    // seven and a half years instead of ten. This is the whole feature in one
    // assertion: the slider is what reaches the user, not what is sold.
    const { years, dryAt } = drawnDown({ withdrawalTaxPct: 25 });
    expect(years).toEqual([
      104_000, 88_000, 72_000, 56_000, 40_000, 24_000, 8_000, 0, 0, 0,
    ]);
    expect(dryAt).toBe(90);
  });

  it("records what LEFT the portfolio, not what reached the user", () => {
    // The schedule has to sum to the drawdown - `nominal -= withdrawal` is
    // the engine's own arithmetic - and every consumer of it is asking a
    // portfolio question: the capital-preservation schedule wants to know
    // what must be sold, and "growth covers draw" must compare gross growth
    // against the gross draw or it declares a plan self-sustaining while the
    // tax takes another third.
    const { paid } = drawnDown({ withdrawalTaxPct: 25 });
    expect(paid[0]).toBeCloseTo(1000 / 0.75, 6);
  });

  it("pays what it can afford in the month it runs dry, tax and all", () => {
    // The cap applies to the GROSS figure, so the last payment is the
    // balance itself. Capping the net and grossing afterwards would drive the
    // balance negative and compound a debt for the rest of the horizon.
    const { paid } = drawnDown({ withdrawalTaxPct: 25, initialAmount: 1000 });
    expect(paid[0]).toBe(1000);
    expect(paid[1]).toBe(0);
  });

  it("is bounded, so no plan can divide by zero", () => {
    // 1 / (1 - t) has a pole at 100%. A hand-edited import or a plan built by
    // spreading never passes through SLIDER_LIMITS, so the helper holds the
    // bound itself rather than trusting the state gate.
    expect(grossWithdrawal(1000, 0)).toBe(1000);
    expect(grossWithdrawal(1000, 100)).toBe(
      1000 / (1 - MAX_WITHDRAWAL_TAX / 100),
    );
    expect(grossWithdrawal(1000, -5)).toBe(1000);
    expect(Number.isFinite(grossWithdrawal(1000, 1e9))).toBe(true);
  });

  describe("the guardrail width", () => {
    const rule = { ratePct: 6, floor: 0, ceiling: 100_000 };
    const wide = { ...rule, widthPct: 20 };
    /** The next year's draw at `balance`, with $5,000 a month in force */
    const next = (balance: number, inForce = 5_000, r = wide) =>
      dynamicMonthlyWithdrawal(balance, r, { inForce });

    it("leaves the draw alone while it is within that much of the share", () => {
      // $5,000 is 6% of a million. A fifth over the share is where the
      // balance is $833,333, and a fifth under it where it is $1,250,000
      expect(next(1_000_000)).toBe(5_000);
      expect(next(833_334)).toBe(5_000);
      expect(next(1_249_999)).toBe(5_000);
    });

    it("resets it to the share, not to the edge, once it is not", () => {
      expect(next(833_333)).toBeCloseTo(833_333 * 0.005, 6);
      expect(next(1_250_001)).toBeCloseTo(1_250_001 * 0.005, 6);
      expect(next(500_000)).toBe(2_500);
    });

    it("is the yearly reset it always was at a width of 0", () => {
      for (const balance of [0, 123_456.78, 1_000_000, 7_654_321]) {
        const plain = dynamicMonthlyWithdrawal(balance, rule);
        expect(next(balance, 5_000, { ...rule, widthPct: 0 })).toBe(plain);
        // And a first review has nothing in force to leave alone
        expect(dynamicMonthlyWithdrawal(balance, wide)).toBe(plain);
      }
    });

    it("still answers to the floor and the ceiling", () => {
      const held = { ...wide, floor: 5_200, ceiling: 5_400 };
      expect(next(1_000_000, 5_000, held)).toBe(5_200);
      expect(next(1_000_000, 5_900, held)).toBe(5_400);
    });

    it("compares what the spending has risen to, where spending rises", () => {
      // No growth, and a rate that a year's draws do not move by a fifth. At
      // 10% inflation the draw reaches a fifth over its share in the second
      // review, and is left at what prices made of it until then
      const paid = (spendingKeepsPace: boolean) => {
        const calc = new InvestmentCalculator({
          initialAmount: 1_000_000,
          projectedGain: 0,
          yearsOfGrowth: 4,
          monthlyContribution: 0,
          monthlyWithdrawal: 0,
          withdrawalStartYear: 0,
          inflationPct: 10,
          spendingKeepsPace,
          dynamicWithdrawal: { ...wide, ratePct: 3 },
        });
        calc.calculateGrowth();
        const months = calc.getWithdrawalSchedule();
        return [0, 12, 24, 36].map((m) => months[m]);
      };
      const [first, second, third] = paid(true);
      expect(first).toBe(2_500);
      expect(second).toBeCloseTo(2_750, 6);
      // $3,025 against a share of $2,342.50: more than a fifth over
      expect(third).toBeCloseTo(((1_000_000 - 30_000 - 33_000) * 0.03) / 12, 6);
      // Held flat it only drifts as far as the balance does, and never resets
      expect(paid(false)).toEqual([2_500, 2_500, 2_500, 2_500]);
    });
  });

  it("grosses a dynamic policy's floor and ceiling and leaves its rate alone", () => {
    // "4% of the balance" has a settled meaning outside this app. A floor is
    // a statement about groceries, so it is spendable and grosses up.
    const policy = { ratePct: 4, floor: 0, ceiling: 1_000_000 };
    expect(dynamicMonthlyWithdrawal(300_000, policy, { taxPct: 25 })).toBe(
      (300_000 * 4) / 100 / 12,
    );
    const floored = { ratePct: 0, floor: 2000, ceiling: 1_000_000 };
    expect(
      dynamicMonthlyWithdrawal(300_000, floored, { taxPct: 25 }),
    ).toBeCloseTo(2000 / 0.75, 6);
  });

  it("keeps the floor-beats-ceiling tie-break under tax", () => {
    // Both limits are grossed by the same positive factor, so their
    // ordering survives; grossing one and not the other would invert it
    const inverted = { ratePct: 10, floor: 3000, ceiling: 1000 };
    expect(dynamicMonthlyWithdrawal(100_000, inverted, { taxPct: 40 })).toBe(
      dynamicMonthlyWithdrawal(100_000, inverted) / 0.6,
    );
  });
});

/* ==================================================
 * Indexed spending
 * ================================================== */

describe("spending that keeps pace with prices", () => {
  const plan = (o: Partial<PlanInputs> = {}): PlanInputs => ({
    initialAmount: 120_000,
    projectedGain: 0,
    yearsOfGrowth: 10,
    monthlyContribution: 0,
    monthlyWithdrawal: 1000,
    withdrawalStartYear: 0,
    inflationPct: 10,
    ...o,
  });
  const run = (p: PlanInputs) => {
    const calc = new InvestmentCalculator(p);
    calc.calculateGrowth();
    return { calc, years: calc.getGrowthMatrix().map((e) => e.nominal) };
  };

  it("leaves a plan that does not ask for it exactly as it was", () => {
    expect(run(plan()).years).toEqual(
      run(plan({ spendingKeepsPace: false })).years,
    );
  });

  it("pays what the same shopping basket costs on the day", () => {
    // The plan is told prices rise 10% a year; a $1,000 basket therefore
    // costs $1,000 today and about $2,590 in year ten. Held flat it would be
    // a 61% real spending cut the plan never announces - which is why the
    // same pot that lasted ten years now lasts seven.
    const { calc, years } = run(plan({ spendingKeepsPace: true }));
    expect(years).toEqual([
      107_459, 93_664, 78_490, 61_799, 43_438, 23_242, 1_025, 0, 0, 0,
    ]);
    expect(calc.getDepletedAtMonth()).toBe(84);
    const paid = calc.getWithdrawalSchedule();
    expect(paid[0]).toBe(1000);
    expect(paid[12]).toBeCloseTo(1100, 6);
  });

  it("leaves a dynamic policy alone: its limits are already indexed", () => {
    const policy = {
      dynamicWithdrawal: { ratePct: 4, floor: 500, ceiling: 5000 },
      monthlyWithdrawal: 0,
    };
    expect(run(plan({ ...policy, spendingKeepsPace: true })).years).toEqual(
      run(plan(policy)).years,
    );
  });
});
