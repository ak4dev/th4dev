/* ==================================================
 * FIRE (Financial Independence, Retire Early) Calculator
 *
 * Pure calculation functions for FIRE planning metrics.
 * All functions are stateless and side-effect free.
 *
 * Dollar convention: the FIRE Number is expressed in
 * today's dollars (annualExpenses / SWR), so what the
 * plan holds is deflated before it is compared with it.
 *
 * The savings are the PLAN's. Years to FIRE is read off
 * InvestmentCalculator, the engine that draws the chart,
 * run on each account and summed, so the date under the
 * chart cannot disagree with the line on it. This file
 * used to keep a loop of its own, which let contributions
 * rise with inflation and never stop: a plan that paid in
 * for ten years was dated nine years early.
 *
 * What it leaves out of the plan is spending: FIRE asks
 * when the savings could carry a retirement, so the
 * plan's own withdrawals, early or ordinary, are not
 * taken out of them first.
 * ================================================== */

import {
  MAX_YEARS_OF_GROWTH,
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
} from "../constants/app-constants";
import type { PlanInputs } from "../types/types";
import { InvestmentCalculator } from "./investment-growth-calculator";
import { monthlyGrowth, toMonths } from "./plan-time";

/* ---------- Types ---------- */

/** The parts of a plan that build its savings, which is all FIRE reads */
export type FireAccount = Pick<
  PlanInputs,
  | "initialAmount"
  | "projectedGain"
  | "annualFeePct"
  | "monthlyContribution"
  | "contributionStopYear"
  | "yearsOfGrowth"
>;

export interface FireInputs {
  /** Every account whose savings count, as the plan describes it */
  accounts: readonly FireAccount[];
  /** Annual inflation as a percentage: PlanInputs.inflationPct */
  inflationPct: number;
  /** Annual expenses in retirement, in today's dollars */
  annualExpenses: number;
  /** Safe withdrawal rate as a percentage (e.g. 4 = 4%) */
  safeWithdrawalRate: number;
  /** Current age of the user */
  currentAge: number;
  /** Target retirement age for Coast FIRE */
  targetRetirementAge: number;
}

interface FireResult {
  /** The nest egg needed: annualExpenses / (SWR / 100) */
  fireNumber: number;
  /** Progress toward FIRE Number (0–100); 100 only once the FIRE Number is reached */
  progressPct: number;
  /** Years until the savings reach the FIRE Number (null if they never do) */
  yearsToFire: number | null;
  /** Age at FIRE (null if unreachable) */
  fireAge: number | null;
  /**
   * Coast FIRE Number — the amount needed *today* such that growth
   * alone (no further contributions) reaches the FIRE Number by
   * targetRetirementAge.
   */
  coastFireNumber: number;
  /** Whether current savings already exceed Coast FIRE Number */
  isCoastFire: boolean;
  /**
   * Level contribution a month, paid from now until targetRetirementAge, that
   * reaches the FIRE Number on time. Null once it is already reached, or when
   * there is no time left to save in.
   */
  monthlySavingsNeeded: number | null;
  /**
   * True when the user's target retirement is immediate (currentAge >= targetRetirementAge)
   * but savings have not reached the FIRE Number.
   */
  isShortfall: boolean;
}

/* ---------- Core calculations ---------- */

/**
 * FIRE Number = annual expenses ÷ (safe withdrawal rate / 100).
 * e.g. $40k / 0.04 = $1,000,000.
 */
export function calculateFireNumber(
  annualExpenses: number,
  safeWithdrawalRate: number,
): number {
  if (safeWithdrawalRate <= 0) return Infinity;
  return Math.round(annualExpenses / (safeWithdrawalRate / PERCENTAGE_DIVISOR));
}

/** The annual rate, in percent, whose rate / 12 is this monthly factor */
const annualRate = (factor: number): number =>
  (factor - 1) * MONTHS_PER_YEAR * PERCENTAGE_DIVISOR;

/**
 * Converts a nominal annual return into a real (inflation-adjusted) one, both
 * as percentages, and both in the unit every helper below compounds in: an
 * annual rate applied as twelve months of rate / 12.
 *
 * Inflation is NOT in that unit. InvestmentCalculator deflates by (1 + i)^-t,
 * so a year at 2.5% costs exactly 2.5%, while a year at 8% earns 8.30%. The
 * division therefore has to happen on one month of each. Dividing the two
 * annual figures instead, (1 + r) / (1 + i) - 1, and compounding the answer
 * monthly read 8% as earning 8.00% on one side of the sum and monthly on the
 * other, and the Coast FIRE Number overshot the goal it is defined to land on
 * by 5%.
 */
export function realReturn(
  annualReturn: number,
  inflationRate: number,
): number {
  if (!inflationRate) return annualReturn;
  return annualRate(
    monthlyGrowth(annualReturn) /
      Math.pow(1 + inflationRate / PERCENTAGE_DIVISOR, 1 / MONTHS_PER_YEAR),
  );
}

/**
 * The one annual rate that compounds a pot made of several accounts, after
 * each one's fee, as a percentage.
 *
 * Coast FIRE and the monthly saving are both answers about a single pot, so
 * they need a single rate: each account's own, weighted by the balance it
 * opens with. Lane A's rate alone kept lane B's money while discarding lane
 * B's return. A pot of nothing has no blend to take, so the first account's
 * rate stands in.
 */
function blendedReturn(accounts: readonly FireAccount[]): number {
  const pot = savings(accounts);
  const kept = (a: FireAccount) =>
    annualRate(monthlyGrowth(a.projectedGain, a.annualFeePct));
  if (pot > 0) {
    return (
      accounts.reduce((sum, a) => sum + a.initialAmount * kept(a), 0) / pot
    );
  }
  return accounts.length > 0 ? kept(accounts[0]) : 0;
}

/** What the accounts hold today, together */
const savings = (accounts: readonly FireAccount[]): number =>
  accounts.reduce((sum, a) => sum + a.initialAmount, 0);

/**
 * An account's contributions, followed past the end of its plan. A stop year
 * at the horizon is only where the plan ends, not an instruction to stop, so
 * the saving carries on; one before it is, and it ends there.
 */
const savingUntil = (a: FireAccount): number | undefined =>
  a.contributionStopYear !== undefined &&
  toMonths(a.contributionStopYear) < toMonths(a.yearsOfGrowth)
    ? a.contributionStopYear
    : undefined;

/**
 * Whole years until the accounts together are worth `target` in today's
 * dollars, or null if they are not within a century.
 *
 * Each account runs through the plan's own engine, at its own return and fee,
 * paying in what the plan pays in and stopping when the plan stops.
 *
 * Field by field, never a spread: what arrives here is a whole plan, whatever
 * FireAccount says it is, and everything else in it would come along. A
 * spending rule drained the savings from the first month, so the answer was
 * "never", and a rollover put A's balance into B while A went on holding it.
 */
export function yearsToFire(
  accounts: readonly FireAccount[],
  inflationPct: number,
  target: number,
): number | null {
  if (target <= 0 || savings(accounts) >= target) return 0;
  const lines = accounts.map((account) => {
    const calc = new InvestmentCalculator({
      initialAmount: account.initialAmount,
      projectedGain: account.projectedGain,
      annualFeePct: account.annualFeePct,
      monthlyContribution: account.monthlyContribution,
      inflationPct,
      yearsOfGrowth: MAX_YEARS_OF_GROWTH,
      contributionStopYear: savingUntil(account),
      monthlyWithdrawal: 0,
      withdrawalStartYear: 0,
    });
    calc.calculateGrowth();
    return calc.getMonthlyMatrix();
  });
  for (let month = 0; month < MAX_YEARS_OF_GROWTH * MONTHS_PER_YEAR; month++) {
    const worth = lines.reduce((sum, l) => sum + (l[month]?.real ?? 0), 0);
    if (worth >= target) return Math.ceil((month + 1) / MONTHS_PER_YEAR);
  }
  return null;
}

/**
 * Coast FIRE Number — the amount needed today such that compound
 * growth alone (no contributions) reaches the FIRE Number by
 * the target retirement age.
 *
 * Formula:  coastFIRE = fireNumber / (1 + r/12)^(months)
 */
export function coastFireNumber(
  fireNumber: number,
  annualReturn: number,
  yearsUntilRetirement: number,
): number {
  if (yearsUntilRetirement <= 0) return fireNumber;
  const monthlyRate = annualReturn / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;
  const months = yearsUntilRetirement * MONTHS_PER_YEAR;
  return Math.round(fireNumber / Math.pow(1 + monthlyRate, months));
}

/**
 * Calculates the monthly savings required to reach a target balance
 * within a given number of years, given current savings and return rate.
 *
 * Contributions are credited at the START of the month, as
 * InvestmentCalculator credits them, so this is the
 * future-value-of-annuity-DUE formula solved for PMT:
 *   PMT = (target - PV(1 + r)^n) / (((1 + r)^n - 1) / r * (1 + r))
 */
export function monthlySavingsNeeded(
  currentSavings: number,
  annualReturn: number,
  targetAmount: number,
  years: number,
): number | null {
  if (!isFinite(targetAmount)) return null;
  if (currentSavings >= targetAmount) return null;
  if (years <= 0) return null;

  const r = annualReturn / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;
  const n = years * MONTHS_PER_YEAR;

  if (r === 0) {
    // No growth — pure savings
    return Math.ceil((targetAmount - currentSavings) / n);
  }

  // Future value of current savings
  const fvCurrent = currentSavings * Math.pow(1 + r, n);
  const remaining = targetAmount - fvCurrent;

  if (remaining <= 0) return 0;

  // Future value of an annuity-DUE: contributions are made at the start of
  // each month, so every one of them earns that month's growth
  const fvAnnuity = ((Math.pow(1 + r, n) - 1) / r) * (1 + r);
  return Math.ceil(remaining / fvAnnuity);
}

/* ---------- Combined result ---------- */

/**
 * Computes all FIRE metrics from the plan's accounts and four retirement
 * figures.
 */
export function calculateFire({
  accounts,
  inflationPct,
  annualExpenses,
  safeWithdrawalRate,
  currentAge,
  targetRetirementAge,
}: FireInputs): FireResult {
  const pot = savings(accounts);
  const rate = blendedReturn(accounts);
  const fireNum = calculateFireNumber(annualExpenses, safeWithdrawalRate);
  const reached = pot >= fireNum;
  // Floor so that 100 is reported only once the FIRE Number is actually
  // reached. A target of 0 - which is what clearing Annual Expenses means -
  // has been met by any balance, and every other figure in this result already
  // says so (yearsToFire returns 0, fireAge is the current age, nothing more
  // is needed to save), so reporting 0% there made the panel contradict
  // itself. Only an unreachable target (a 0% withdrawal rate, whose FIRE
  // Number is infinite and renders "N/A") has no progress worth reporting.
  const progressPct = !Number.isFinite(fireNum)
    ? 0
    : fireNum > 0
      ? Math.min(100, Math.floor((pot / fireNum) * PERCENTAGE_DIVISOR))
      : 100;

  const yrsToFire = yearsToFire(accounts, inflationPct, fireNum);
  const yearsUntilRetirement = Math.max(0, targetRetirementAge - currentAge);
  const coastNum = coastFireNumber(
    fireNum,
    realReturn(rate, inflationPct),
    yearsUntilRetirement,
  );
  // A contribution is a level nominal amount everywhere in the app, so the one
  // asked for here is too: it has to reach what the FIRE Number will cost by
  // then, at the rate the money really grows
  const costByThen =
    fireNum *
    Math.pow(1 + inflationPct / PERCENTAGE_DIVISOR, yearsUntilRetirement);

  return {
    fireNumber: fireNum,
    progressPct,
    yearsToFire: yrsToFire,
    fireAge: yrsToFire !== null ? currentAge + yrsToFire : null,
    coastFireNumber: coastNum,
    isCoastFire: pot >= coastNum,
    monthlySavingsNeeded: reached
      ? null
      : monthlySavingsNeeded(pot, rate, costByThen, yearsUntilRetirement),
    isShortfall: yearsUntilRetirement <= 0 && !reached && fireNum > 0,
  };
}
