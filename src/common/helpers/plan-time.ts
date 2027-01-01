/* ==================================================
 * Plan Time
 *
 * The conversions every engine steps by: years into whole
 * months, months into what prices have done, one month
 * into what a balance left alone does, and money to spend
 * into what has to be sold for it and back.
 * They sit below the engines so that a rule both engines
 * share (see early-access.ts, plan-flows.ts) can use them
 * without importing either one.
 * ================================================== */

import {
  MAX_WITHDRAWAL_TAX,
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
} from "../constants/app-constants";
import type { PlanInputs } from "../types/types";

/** Converts a (possibly fractional) year offset into whole months, e.g. 10.5 -> 126 */
export function toMonths(years: number): number {
  return Math.round(years * MONTHS_PER_YEAR);
}

/**
 * Whether an investment that ends after `years` can roll into one that runs for
 * `intoYears`. In whole MONTHS, the unit both engines step in. Compared as
 * years, a typed 10.04 beside a 10 declined a roll the simulation then carried
 * out, since both are 120 months: the panel said "Not applied" over a cone that
 * had applied it.
 */
export const rollFits = (years: number, intoYears: number): boolean =>
  Math.max(0, toMonths(years)) <= Math.max(0, toMonths(intoYears));

/**
 * What one month multiplies a balance by when nothing is paid in or out: the
 * month's growth, then the month's fee on the result, in the order
 * InvestmentCalculator charges them.
 *
 * @param projectedGain - PlanInputs.projectedGain, as a percentage
 * @param annualFeePct  - PlanInputs.annualFeePct, as a percentage
 */
export function monthlyGrowth(projectedGain: number, annualFeePct = 0): number {
  const monthly = (pct: number) => pct / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;
  return (1 + monthly(projectedGain)) * (1 - monthly(annualFeePct));
}

/**
 * Inflation index for an amount entered in today's dollars: (1 + i)^t, the
 * reciprocal of the deflator this engine applies to every checkpoint. A floor
 * or ceiling multiplied by it keeps a constant purchasing power for the whole
 * plan instead of shrinking in real terms every year.
 *
 * @param inflationPct   - Annual inflation as a percentage (PlanInputs.inflationPct)
 * @param monthsElapsed  - Whole months from today
 * @returns The multiplier to apply to the amount at that month (1 at month 0)
 */
export function priceIndex(
  inflationPct: number,
  monthsElapsed: number,
): number {
  if (!inflationPct) return 1;
  return Math.pow(
    1 + inflationPct / PERCENTAGE_DIVISOR,
    monthsElapsed / MONTHS_PER_YEAR,
  );
}

/**
 * What a nominal dollar `months` from today buys in today's dollars: the Fisher
 * deflator (1 + i)^-t, which the FIRE panel's realReturn divides by for the same
 * inflation slider. Note it is not (1 - i)^t, which understates purchasing power
 * (at 10% over 30 years by 26%), nor written as 1 / priceIndex, which can differ
 * from it in the last bit.
 */
export const purchasingPower = (inflationPct: number, months: number): number =>
  Math.pow(1 + inflationPct / PERCENTAGE_DIVISOR, -months / MONTHS_PER_YEAR);

/**
 * What an amount of spending has risen to by a month of the plan: with prices
 * where the plan's spending keeps pace with them, and not at all where it is a
 * flat nominal instruction.
 */
export const spendingIndex = (
  {
    inflationPct,
    spendingKeepsPace,
  }: Pick<PlanInputs, "inflationPct" | "spendingKeepsPace">,
  months: number,
): number => (spendingKeepsPace ? priceIndex(inflationPct, months) : 1);

/**
 * A withdrawal tax as a fraction of what is drawn.
 *
 * The rate is clamped here as well as in SLIDER_LIMITS because a plan can be
 * built by spreading or by hand (a test, a hand-edited import) and never pass
 * through the state gate. 1 / (1 - t) has a pole at 100%: unclamped, one bad
 * import turns the whole balance into NaN and the screen into "$NaN", which is
 * the failure buildLane's own parsing comment already records fighting.
 */
export const taxRate = (taxPct = 0): number =>
  Math.min(Math.max(taxPct, 0), MAX_WITHDRAWAL_TAX) / PERCENTAGE_DIVISOR;

/**
 * What the portfolio must give up so that `spendable` dollars reach the user:
 * spendable / (1 - t). At a zero rate it is the spendable figure itself, by an
 * early return rather than by arithmetic, so a plan with no tax is untouched
 * to the last bit and every figure recorded before tax existed still holds.
 *
 * @param spendable - The money the user gets to spend, in that month's dollars
 * @param taxPct    - Effective tax on the withdrawal, as a percentage
 * @returns The amount actually drawn from the portfolio
 */
export function grossWithdrawal(spendable: number, taxPct = 0): number {
  return taxPct ? spendable / (1 - taxRate(taxPct)) : spendable;
}

/** The other way round: what is left to spend of `drawn` dollars taken out */
export const netWithdrawal = (drawn: number, taxPct = 0): number =>
  drawn * (1 - taxRate(taxPct));
