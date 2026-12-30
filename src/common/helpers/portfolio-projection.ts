/* ==================================================
 * Portfolio Capital Preservation Projection
 * ================================================== */

import { addYears } from "date-fns/addYears";
import type {
  PortfolioHolding,
  PortfolioProjection,
} from "../types/portfolio-types";
import { MONTHS_PER_YEAR } from "../constants/app-constants";

/* ==================================================
 * Parameters
 * ================================================== */

/**
 * What this projection needs of the holdings and the plan.
 *
 * `totalPortfolioValue` is the value of the whole holdings basket and
 * `yearsForward` how far this chart is drawn, so neither borrows a plan
 * field's name. `outflow` is the engine's own record: rebuilding it here from
 * a monthly figure and a start year is what used to hold an indexed withdrawal
 * flat, and asked $244 of a share the plan needed at $331.
 */
interface ProjectionParams {
  /** Holdings that have a currentPrice set */
  holdings: PortfolioHolding[];
  /** Total portfolio value in USD today */
  totalPortfolioValue: number;
  /**
   * What the plan needs paid out in each month from today, in nominal dollars
   * (InvestmentCalculator.getOutflowSchedule)
   */
  outflow: readonly number[];
  /** Number of years forward to project */
  yearsForward: number;
}

/** Total paid out over the first `years` years; whole months only */
const paidOutBy = (outflow: readonly number[], years: number): number =>
  outflow
    .slice(0, Math.floor(years * MONTHS_PER_YEAR))
    .reduce((sum, amount) => sum + amount, 0);

/**
 * What a share has to be worth, as a multiple of what it was worth at the
 * start, for the holding still to be worth its initial value plus everything
 * paid out of it since. Every holding pays its allocated share of each
 * withdrawal, so the multiple is the same for all of them.
 */
const requiredMultiple = (
  outflow: readonly number[],
  years: number,
  totalPortfolioValue: number,
): number => 1 + paidOutBy(outflow, years) / totalPortfolioValue;

/* ==================================================
 * Projection Calculator
 * ================================================== */

/**
 * For each holding with a known price, the share price required at each future
 * year-end so that the holding is worth its initial value plus everything the
 * plan has paid out of it to that date:
 *
 *   requiredPrice(y) = currentPrice x (1 + paid out by year y / portfolio value)
 *
 * Until money starts coming out the required price is simply today's: a plan
 * that starts spending in twenty years does not need its holdings to have
 * grown by next year.
 *
 * Holdings without a usable price or allocation are skipped.
 */
export function computePortfolioProjection({
  holdings,
  totalPortfolioValue,
  outflow,
  yearsForward,
}: ProjectionParams): PortfolioProjection {
  const result: PortfolioProjection = {};
  if (!(totalPortfolioValue > 0)) return result;
  const today = new Date();
  const years = Array.from(
    { length: Math.floor(yearsForward) + 1 },
    (_, year) => ({
      date: addYears(today, year),
      multiple: requiredMultiple(outflow, year, totalPortfolioValue),
    }),
  );

  for (const { symbol, currentPrice, allocationPct } of holdings) {
    if (currentPrice === undefined || currentPrice <= 0 || allocationPct <= 0) {
      continue;
    }
    result[symbol] = years.map(({ date, multiple }) => ({
      date,
      requiredPrice: currentPrice * multiple,
    }));
  }
  return result;
}

/* ==================================================
 * Target price today
 * ================================================== */

const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;

/**
 * The price a holding should have reached by now: the same rule, measured from
 * the day its start price was pinned.
 *
 * The outflow is counted forward from today while the elapsed time counts
 * forward from the pinning, so the plan's coming months stand in for the ones
 * already gone. A plan whose spending has not begun has paid nothing out, and
 * its target is simply the price it started at.
 *
 * @returns The target, or undefined when the holding has no price at all
 */
export function targetPriceNow(
  { startPrice, projectionStartDate, currentPrice }: PortfolioHolding,
  totalPortfolioValue: number,
  outflow: readonly number[],
  now: number = Date.now(),
): number | undefined {
  if (startPrice === undefined) return currentPrice;
  if (projectionStartDate === undefined || !(totalPortfolioValue > 0)) {
    return startPrice;
  }
  const elapsedYears = Math.max(
    0,
    (now - new Date(projectionStartDate).getTime()) / MS_PER_YEAR,
  );
  return (
    startPrice * requiredMultiple(outflow, elapsedYears, totalPortfolioValue)
  );
}
