import { describe, it, expect } from "vitest";
import { addMonths } from "date-fns/addMonths";
import {
  buildScheduleRows,
  dailyRows,
  withdrawalRowIndex,
  type ScheduleRow,
} from "../preservation-schedule";
import { InvestmentCalculator } from "../investment-growth-calculator";
import { monthlyGrowth } from "../plan-time";
import type { InvestmentCalculatorProps } from "../../types/types";

const today = new Date(2026, 0, 15);

const props = (
  overrides: Partial<InvestmentCalculatorProps> = {},
): InvestmentCalculatorProps => ({
  initialAmount: 100000,
  projectedGain: 7,
  yearsOfGrowth: 10,
  monthlyContribution: 0,
  monthlyWithdrawal: 0,
  withdrawalStartYear: 0,
  inflationPct: 0,
  ...overrides,
});

/** Both views of one simulated plan's schedule */
const schedule = (overrides: Partial<InvestmentCalculatorProps> = {}) => {
  const plan = props(overrides);
  const calc = new InvestmentCalculator(plan, today);
  calc.calculateGrowth();
  const rows = (granularity: "yearly" | "monthly") =>
    buildScheduleRows({
      yearly: calc.getGrowthMatrix(),
      monthly: calc.getMonthlyMatrix(),
      initialValue: plan.initialAmount,
      monthlyGrowth: monthlyGrowth(plan.projectedGain, plan.annualFeePct),
      granularity,
      today,
    });
  return { calc, yearly: rows("yearly"), monthly: rows("monthly") };
};

describe("buildScheduleRows", () => {
  it("opens on today, so that row index == years (or months) from today", () => {
    const { yearly, monthly } = schedule();
    expect(yearly[0]).toEqual({ x: today, balance: 100000, growth: 1 });
    expect(monthly[0]).toEqual(yearly[0]);
    expect(yearly).toHaveLength(11);
    expect(monthly).toHaveLength(121);
    monthly.forEach((row, i) => expect(row.x).toEqual(addMonths(today, i)));
  });

  it("grows a price at the plan's return, which a lone balance follows", () => {
    // Nothing is paid in or out, so the plan's own balance IS the check
    const { yearly, monthly } = schedule({ annualFeePct: 1 });
    for (const row of [...yearly, ...monthly]) {
      expect(row.growth).toBeCloseTo(row.balance / 100000, 4);
    }
  });

  it("does not read money paid in as a rise in the share price", () => {
    // $10,000 and $1,000 a month at 7%. The balance is nineteen times itself
    // after ten years; a share that did that for the plan would have to
    // return 34% a year.
    const { yearly } = schedule({
      initialAmount: 10000,
      monthlyContribution: 1000,
    });
    expect(yearly[10].balance / 10000).toBeGreaterThan(19);
    expect(yearly[10].growth).toBeCloseTo((1 + 0.07 / 12) ** 120, 10);
  });

  it("does not read money taken out as a fall in it", () => {
    const spending = { monthlyWithdrawal: 1000 };
    const { yearly } = schedule(spending);
    expect(yearly[10].balance).toBeLessThan(100000);
    expect(yearly[10].growth).toBe(schedule().yearly[10].growth);
  });

  it("prints the balances the engine recorded, step and all", () => {
    // Withdrawals of $2,000 start at half a year: the months before are flat
    // and the drop falls on the month it happens
    const { calc, monthly } = schedule({
      projectedGain: 0,
      yearsOfGrowth: 1,
      monthlyWithdrawal: 2000,
      withdrawalStartYear: 0.5,
    });
    expect(monthly.slice(1).map((row) => row.balance)).toEqual(
      calc.getMonthlyMatrix().map((entry) => entry.nominal),
    );
    expect(monthly.map((row) => row.balance)).toEqual([
      ...Array<number>(7).fill(100000),
      98000,
      96000,
      94000,
      92000,
      90000,
      88000,
    ]);
  });

  it("dates growth by the calendar on a horizon that ends mid-year", () => {
    const { yearly } = schedule({ yearsOfGrowth: 2.5 });
    expect(yearly).toHaveLength(4);
    expect(yearly[3].growth).toBeCloseTo((1 + 0.07 / 12) ** 30, 10);
  });

  it("stays in the dollars of the day whatever the inflation", () => {
    expect(schedule({ inflationPct: 5 }).yearly).toEqual(schedule().yearly);
  });
});

describe("dailyRows", () => {
  const row = (x: Date, balance: number, growth: number): ScheduleRow => ({
    x,
    balance,
    growth,
  });

  it("gives one row per calendar day, from the first up to the next", () => {
    const rows = dailyRows(
      row(new Date(2026, 0, 1), 0, 1),
      row(new Date(2026, 1, 1), 310, 2),
    );
    expect(rows).toHaveLength(31);
    rows.forEach((day, d) => {
      expect(day.x).toEqual(new Date(2026, 0, 1 + d));
      expect(day.balance).toBe(10 * d);
      expect(day.growth).toBeCloseTo(1 + d / 31, 10);
    });
  });

  it("spans the real days between rows anchored late in a month", () => {
    // Rows anchored on the 31st clamp to Feb 28 and back out to Mar 31
    const jan31 = new Date(2026, 0, 31);
    const feb28 = new Date(2026, 1, 28);
    const mar31 = new Date(2026, 2, 31);
    expect(dailyRows(row(jan31, 0, 1), row(feb28, 1, 1))).toHaveLength(28);
    expect(dailyRows(row(feb28, 0, 1), row(mar31, 1, 1))).toHaveLength(31);
    // and a leap February has a day more
    expect(
      dailyRows(
        row(new Date(2028, 1, 1), 0, 1),
        row(new Date(2028, 2, 1), 1, 1),
      ),
    ).toHaveLength(29);
  });

  it("falls as well as rises", () => {
    const rows = dailyRows(
      row(new Date(2026, 2, 1), 1000, 1.5),
      row(new Date(2026, 3, 1), 700, 1.2),
    );
    for (let i = 1; i < rows.length; i++) {
      expect(rows[i].balance).toBeLessThanOrEqual(rows[i - 1].balance);
      expect(rows[i].growth).toBeLessThan(rows[i - 1].growth);
    }
  });

  it("emits a single row when both fall on the same day", () => {
    const day = new Date(2026, 3, 1);
    expect(dailyRows(row(day, 100, 1), row(day, 200, 2))).toEqual([
      row(day, 100, 1),
    ]);
  });
});

describe("withdrawalRowIndex", () => {
  it("maps a start year to the matching yearly or monthly row", () => {
    expect(withdrawalRowIndex(5, "yearly", 11)).toBe(5);
    expect(withdrawalRowIndex(5, "monthly", 121)).toBe(60);
    expect(withdrawalRowIndex(10.5, "monthly", 127)).toBe(126);
    expect(withdrawalRowIndex(10.5, "yearly", 12)).toBe(11);
  });

  it("returns -1 when withdrawals never start", () => {
    expect(withdrawalRowIndex(0, "yearly", 11)).toBe(-1);
    expect(withdrawalRowIndex(undefined, "monthly", 121)).toBe(-1);
  });

  it("clamps to the last row", () => {
    expect(withdrawalRowIndex(50, "yearly", 11)).toBe(10);
  });
});
