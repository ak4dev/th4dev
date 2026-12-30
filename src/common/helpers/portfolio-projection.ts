/* ==================================================
 * Portfolio Capital Preservation Projection
 * ================================================== */

import { addYears } from "date-fns/addYears";
import type {
  PortfolioHolding,
  PortfolioProjection,
  RequiredPricePoint,
} from "../types/portfolio-types";
import { MONTHS_PER_YEAR } from "../constants/app-constants";

/* ==================================================
 * Parameters
 * ================================================== */

/**
 * What this projection needs, in the plan's vocabulary where it shares one.
 *
 * `monthlyWithdrawal` IS PlanInputs.monthlyWithdrawal - the same quantity, in
 * the same units (USD per month, nominal), under the same name, so a reader
 * moving between this file and the engines does not have to check.
 *
 * The other three deliberately keep their own names because they are not plan
 * fields: `totalPortfolioValue` is the value of the whole holdings basket
 * rather than one lane's opening balance, `yearsForward` is how far this chart
 * is drawn rather than a horizon anything is simulated over, and `holdings` has
 * no counterpart at all. Forcing them into the shared shape would say they are
 * interchangeable with plan inputs, and they are not.
 */
export interface ProjectionParams {
  /** Holdings that have a currentPrice set */
  holdings: PortfolioHolding[];
  /** Total portfolio value in USD today */
  totalPortfolioValue: number;
  /** Total monthly withdrawal across the whole portfolio in USD (PlanInputs.monthlyWithdrawal) */
  monthlyWithdrawal: number;
  /**
   * Years from today at which withdrawals begin (PlanInputs.withdrawalStartYear).
   *
   * Required rather than optional, and deliberately so: the panel already held
   * this figure and simply did not pass it, so the chart billed every plan for
   * withdrawals from day one and demanded roughly twice the share price a
   * deferred-withdrawal plan actually needs. A caller that forgets it now
   * fails to compile instead of drawing a wrong line.
   */
  withdrawalStartYear: number;
  /**
   * What early access took out of the account in each month from today, before
   * those withdrawals begin (InvestmentCalculator.getEarlyOutflowSchedule).
   * Absent means none.
   */
  earlyOutflow?: readonly number[];
  /** Number of years forward to project */
  yearsForward: number;
}

/** Total taken out early in the first `years` years; whole months only */
export const drawnEarly = (
  earlyOutflow: readonly number[],
  years: number,
): number =>
  earlyOutflow
    .slice(0, Math.floor(years * MONTHS_PER_YEAR))
    .reduce((sum, amount) => sum + amount, 0);

/* ==================================================
 * Projection Calculator
 * ================================================== */

/**
 * For each holding with a known price, computes the required share price at each
 * future year-end such that the holding's value exactly equals its initial allocation
 * value plus all withdrawals drawn from it to that date.
 *
 * Formula (year y), where `drawn` is the years actually spent withdrawing:
 *   allocationValue  = totalPortfolioValue × (allocationPct / 100)
 *   shares           = allocationValue / currentPrice
 *   withdrawalShare  = monthlyWithdrawal × (allocationPct / 100)
 *   drawn(y)         = max(0, y - withdrawalStartYear)
 *   early(y)         = early access's outflow to year y × (allocationPct / 100)
 *   requiredPrice(y) = (allocationValue + early + drawn × 12 × withdrawalShare) / shares
 *                    = currentPrice × (1 + (early + drawn × 12 × withdrawalShare) / allocationValue)
 *
 * Before withdrawals begin nothing has been drawn, so the required price is
 * simply today's price: a plan that starts spending in twenty years does not
 * need its holdings to have grown by next year. Fractional start years are
 * carried as they are, which matches the month the engine actually starts
 * paying (the slider steps in half years).
 *
 * Holdings without a currentPrice are skipped.
 */
export function computePortfolioProjection(
  params: ProjectionParams,
): PortfolioProjection {
  const {
    holdings,
    totalPortfolioValue,
    monthlyWithdrawal,
    withdrawalStartYear,
    earlyOutflow = [],
    yearsForward,
  } = params;
  const today = new Date();
  const result: PortfolioProjection = {};

  for (const holding of holdings) {
    if (
      holding.currentPrice == null ||
      holding.currentPrice <= 0 ||
      holding.allocationPct <= 0
    ) {
      continue;
    }

    const allocationValue = totalPortfolioValue * (holding.allocationPct / 100);
    if (allocationValue <= 0) continue;
    const shares = allocationValue / holding.currentPrice;
    const monthlyWithdrawalShare =
      monthlyWithdrawal * (holding.allocationPct / 100);

    const points: RequiredPricePoint[] = [];

    for (let year = 0; year <= yearsForward; year++) {
      const yearsDrawing = Math.max(0, year - withdrawalStartYear);
      const cumulativeWithdrawals =
        yearsDrawing * MONTHS_PER_YEAR * monthlyWithdrawalShare +
        drawnEarly(earlyOutflow, year) * (holding.allocationPct / 100);
      const requiredPrice = (allocationValue + cumulativeWithdrawals) / shares;

      points.push({
        date: addYears(today, year),
        year,
        requiredPrice: Math.max(0, requiredPrice),
      });
    }

    result[holding.symbol] = points;
  }

  return result;
}
