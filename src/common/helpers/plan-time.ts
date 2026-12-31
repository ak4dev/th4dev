/* ==================================================
 * Plan Time
 *
 * The conversions every engine steps by: years into whole
 * months, months into what prices have done, one month
 * into what a balance left alone does, and money to spend
 * into what has to be sold for it.
 * They sit below the engines so that a rule both engines
 * share (see early-access.ts, plan-flows.ts) can use them
 * without importing either one.
 * ================================================== */

import {
  MAX_WITHDRAWAL_TAX,
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
} from "../constants/app-constants";

/** Converts a (possibly fractional) year offset into whole months, e.g. 10.5 -> 126 */
export function toMonths(years: number): number {
  return Math.round(years * MONTHS_PER_YEAR);
}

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
 * Inflation index for a guardrail entered in today's dollars: (1 + i)^t, the
 * reciprocal of the deflator this engine applies to every checkpoint. A floor
 * or ceiling multiplied by it keeps a constant purchasing power for the whole
 * plan instead of shrinking in real terms every year.
 *
 * @param inflationPct   - Annual inflation as a percentage (PlanInputs.inflationPct)
 * @param monthsElapsed  - Whole months from today
 * @returns The multiplier to apply to a guardrail at that month (1 at month 0)
 */
export function guardrailIndex(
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
 * What the portfolio must give up so that `spendable` dollars reach the user:
 * spendable / (1 - t). At a zero rate it is the spendable figure itself, by an
 * early return rather than by arithmetic, so a plan with no tax is untouched
 * to the last bit and every figure recorded before tax existed still holds.
 *
 * The rate is clamped here as well as in SLIDER_LIMITS because a plan can be
 * built by spreading or by hand (a test, a hand-edited
 * import) and never pass through the state gate. 1 / (1 - t) has a pole at
 * 100%: unclamped, one bad import turns the whole balance into NaN and the
 * screen into "$NaN", which is the failure buildLane's own parsing comment
 * already records fighting.
 *
 * @param spendable - The money the user gets to spend, in that month's dollars
 * @param taxPct    - Effective tax on the withdrawal, as a percentage
 * @returns The amount actually drawn from the portfolio
 */
export function grossWithdrawal(spendable: number, taxPct = 0): number {
  if (!taxPct) return spendable;
  const rate = Math.min(Math.max(taxPct, 0), MAX_WITHDRAWAL_TAX);
  return spendable / (1 - rate / PERCENTAGE_DIVISOR);
}
