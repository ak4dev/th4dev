/* ==================================================
 * Portfolio Lane
 *
 * The shape the Portfolio panel reads one investment
 * lane through, and the mapping from a built Lane onto
 * it.
 *
 * Its own module rather than an export of the panel: the
 * calculator page used to import the panel's internals to
 * build one, so a page reached inside a panel to learn
 * what that panel wanted. Both sides now depend on this
 * boundary instead of on each other.
 * ================================================== */

import type { Lane } from "../../common/helpers/lane-model";
import { monthlyGrowth } from "../../common/helpers/plan-time";
import type { LineGraphEntry } from "../../common/types/types";

/**
 * Inputs the panel needs from one investment lane. The hub builds one for
 * Investment A and, while advanced mode is on, one for Investment B.
 *
 * Every dollar figure is NOMINAL. The panel measures the plan against live
 * share prices, which are never in today's dollars, so it takes no display
 * track and the Inflated toggle does not reach it.
 */
export interface PortfolioLane {
  /**
   * Portfolio value today — the calculator's starting amount. Every required
   * price is derived from it, so the projection chart, the target prices and
   * the preservation schedule all share one base.
   */
  portfolioValue: number;
  /** The first withdrawal the plan makes, a month; what the panel's header states */
  monthlyWithdrawal: number;
  /** Early draw in USD a month, 0 when early access takes nothing */
  earlyDraw: number;
  /** What the plan needs paid out, by month from today */
  outflow: readonly number[];
  /** What one month multiplies an untouched balance by, after fees */
  monthlyGrowth: number;
  /** Year offset at which withdrawals begin */
  withdrawalStartYear: number;
  /** Number of years to project forward */
  years: number;
  /** InvestmentCalculator.getGrowthMatrix() — entry 0 is today + 1 year */
  growthMatrix: LineGraphEntry[];
  /** InvestmentCalculator.getMonthlyMatrix() — entry 0 is today + 1 month */
  monthlyMatrix: LineGraphEntry[];
}

/** One built lane, as the Portfolio panel reads it */
export const portfolioLane = (l: Lane): PortfolioLane => ({
  portfolioValue: l.initialAmount,
  monthlyWithdrawal: l.withdrawals[0] ?? 0,
  earlyDraw: l.earlyDraws[0] ?? 0,
  outflow: l.calc.getOutflowSchedule(),
  monthlyGrowth: monthlyGrowth(l.plan.projectedGain, l.plan.annualFeePct),
  withdrawalStartYear: l.plan.withdrawalStartYear,
  years: l.plan.yearsOfGrowth,
  growthMatrix: l.matrix,
  monthlyMatrix: l.monthlyMatrix,
});
