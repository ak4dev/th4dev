/* ==================================================
 * Capital Preservation Schedule Rows
 * ================================================== */

import { addDays } from "date-fns/addDays";
import { differenceInCalendarDays } from "date-fns/differenceInCalendarDays";
import { differenceInCalendarMonths } from "date-fns/differenceInCalendarMonths";
import type { LineGraphEntry } from "../types/types";
import { MONTHS_PER_YEAR } from "../constants/app-constants";

export type ScheduleGranularity = "yearly" | "monthly";

/**
 * One row of the schedule. Both figures are NOMINAL whatever the Inflated
 * toggle says: a required price is read against a live quote, and a quote is
 * never in today's dollars.
 */
export interface ScheduleRow {
  x: Date;
  /** What the plan holds on that date */
  balance: number;
  /**
   * What a dollar left alone since today has become, at the plan's own return
   * after fees. It is what a share price has to do for the plan to hold.
   *
   * Not `balance / today's balance`, which is what the schedule used to scale
   * prices by. That ratio also moves when money is paid in or taken out, so a
   * plan adding $1,000 a month to $10,000 told its shares to rise nineteenfold
   * in ten years, for a return of 7%.
   */
  growth: number;
}

export interface ScheduleInputs {
  /** Year-end checkpoints, `InvestmentCalculator.getGrowthMatrix()` */
  yearly: LineGraphEntry[];
  /** Every simulated month, `InvestmentCalculator.getMonthlyMatrix()` */
  monthly: LineGraphEntry[];
  /** The lane's balance today, which becomes the prepended row-0 value */
  initialValue: number;
  /** What one month multiplies an untouched balance by (monthlyGrowth) */
  monthlyGrowth: number;
  granularity: ScheduleGranularity;
  /** The anchor the matrices were simulated against */
  today: Date;
}

/**
 * Builds the schedule so that row index == years (or months) from today.
 * Neither matrix has a today entry - `[k]` is the end of period k+1 - so one
 * holding the lane's starting balance is prepended.
 */
export function buildScheduleRows({
  yearly,
  monthly,
  initialValue,
  monthlyGrowth,
  granularity,
  today,
}: ScheduleInputs): ScheduleRow[] {
  return [
    { x: today, balance: initialValue, growth: 1 },
    ...(granularity === "yearly" ? yearly : monthly).map(({ x, nominal }) => ({
      x,
      balance: nominal,
      // Counted off the date, not the index: a horizon of 10.5 years ends its
      // yearly rows half a year after the one before
      growth: monthlyGrowth ** differenceInCalendarMonths(x, today),
    })),
  ];
}

/**
 * One row per calendar day from `from` up to (not including) `to`, on a
 * straight line between them. The span is the real number of days between the
 * two rows, so rows anchored late in a month (e.g. Jan 31 -> Feb 28) neither
 * overshoot nor fall short of the next row.
 */
export function dailyRows(from: ScheduleRow, to: ScheduleRow): ScheduleRow[] {
  const days = Math.max(1, differenceInCalendarDays(to.x, from.x));
  return Array.from({ length: days }, (_, d) => ({
    x: addDays(from.x, d),
    balance: Math.floor(
      from.balance + ((to.balance - from.balance) * d) / days,
    ),
    growth: from.growth + ((to.growth - from.growth) * d) / days,
  }));
}

/**
 * Row of a schedule at which withdrawals start (rounded so fractional years
 * map to a real row and clamped to the last row), or -1 when they never start.
 */
export function withdrawalRowIndex(
  startYear: number | undefined,
  granularity: ScheduleGranularity,
  rowCount: number,
): number {
  if (startYear == null || startYear <= 0) return -1;
  const stepsPerYear = granularity === "monthly" ? MONTHS_PER_YEAR : 1;
  return Math.min(Math.round(startYear * stepsPerYear), rowCount - 1);
}
