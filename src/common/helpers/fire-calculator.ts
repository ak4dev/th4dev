/* ==================================================
 * FIRE (Financial Independence, Retire Early) Calculator
 *
 * Pure calculation functions for FIRE planning metrics.
 * All functions are stateless and side-effect free.
 *
 * Dollar convention: the FIRE Number is expressed in
 * today's dollars (annualExpenses / SWR), so every
 * growth-based metric in calculateFire compounds at the
 * REAL return (see realReturn) and monthlySavings is
 * treated as constant in today's dollars.
 * The standalone helpers below are rate-agnostic: they
 * compound at whatever rate they are given.
 *
 * Timing convention: contributions are credited at the
 * START of the month and therefore earn that month's
 * growth (an annuity-DUE, factor ((1 + r)^n - 1) / r *
 * (1 + r)).  InvestmentCalculator (investment-growth-calculator.ts)
 * is the authority on this: it adds monthlyContribution *
 * (1 + monthlyGrowthRate) each month, and FirePanel is fed
 * the same monthlyContribution sliders, so the two engines
 * must agree month for month.  Change one and change the other.
 *
 * Vocabulary: FireInputs names three quantities the plan
 * already names, and they are the same numbers, fed from
 * the same sliders - annualReturn is PlanInputs.projectedGain,
 * inflationRate is PlanInputs.inflationPct, and monthlySavings
 * is the sum of both lanes' PlanInputs.monthlyContribution
 * (currentSavings is likewise the sum of their initialAmount).
 * They keep the retirement-planning names here because
 * FirePanel's props are those names and this panel is a
 * consumer of the plan, not one of its engines; the mapping
 * is stated per field below so nobody has to rediscover it.
 * ================================================== */

import {
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
} from "../constants/app-constants";

/* ---------- Types ---------- */

export interface FireInputs {
  /** Current total savings / investments; the lanes' PlanInputs.initialAmount, summed */
  currentSavings: number;
  /**
   * Monthly savings (contributions), constant in today's dollars: the lanes'
   * PlanInputs.monthlyContribution, summed.
   */
  monthlySavings: number;
  /**
   * Nominal annual expected return as a percentage (e.g. 10 = 10%):
   * PlanInputs.projectedGain, less the plan's fee (see returnAfterFees)
   */
  annualReturn: number;
  /**
   * Annual inflation rate as a percentage; converts annualReturn to a real
   * return. The same quantity as PlanInputs.inflationPct, off the same slider.
   */
  inflationRate: number;
  /** Annual expenses in retirement, in today's dollars */
  annualExpenses: number;
  /** Safe withdrawal rate as a percentage (e.g. 4 = 4%) */
  safeWithdrawalRate: number;
  /** Current age of the user */
  currentAge: number;
  /** Target retirement age for Coast FIRE */
  targetRetirementAge: number;
}

export interface FireResult {
  /** The nest egg needed: annualExpenses / (SWR / 100) */
  fireNumber: number;
  /** Progress toward FIRE Number (0–100); 100 only once the FIRE Number is reached */
  progressPct: number;
  /** Years until portfolio reaches FIRE Number (null if unreachable) */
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
   * Monthly savings needed to hit FIRE Number within
   * (targetRetirementAge - currentAge) years.  null if already reached.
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

/** One month's growth factor under an annual rate applied as rate / 12 */
const monthlyFactor = (annualPct: number): number =>
  1 + annualPct / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;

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
 * other, so this panel sat behind the chart above it: at 7% and 2.5% it dated
 * a goal a year later than the plan reached it, and its Coast FIRE Number
 * overshot the goal it is defined to land on by 5%.
 *
 * Its two arguments are PlanInputs.projectedGain (after fees) and
 * PlanInputs.inflationPct. Every helper below it is rate-agnostic and is
 * handed THIS result, not the plan's own gain, which is why they keep the
 * neutral `annualReturn` name.
 */
export function realReturn(
  annualReturn: number,
  inflationRate: number,
): number {
  if (!inflationRate) return annualReturn;
  return annualRate(
    monthlyFactor(annualReturn) /
      Math.pow(1 + inflationRate / PERCENTAGE_DIVISOR, 1 / MONTHS_PER_YEAR),
  );
}

/**
 * The return a plan keeps after its annual fee, both as percentages, charged
 * the way InvestmentCalculator charges it: monthly, on the grown balance.
 *
 * Without this the FIRE panel compounded the gross return whatever the Fees
 * tool was set to, so switching on a 1% fee moved the chart and left the
 * retirement date beside it where it was.
 */
export function returnAfterFees(
  annualReturn: number,
  annualFeePct = 0,
): number {
  if (!annualFeePct) return annualReturn;
  return annualRate(monthlyFactor(annualReturn) * monthlyFactor(-annualFeePct));
}

/**
 * Iteratively calculates how many years until the portfolio, with
 * monthly compounding and contributions, reaches the target.
 * Returns null if it takes longer than 100 years.
 */
export function yearsToFire(
  currentSavings: number,
  monthlySavings: number,
  annualReturn: number,
  targetAmount: number,
): number | null {
  if (currentSavings >= targetAmount) return 0;
  if (targetAmount <= 0) return 0;

  const monthlyRate = annualReturn / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;
  let balance = currentSavings;
  const maxMonths = 100 * MONTHS_PER_YEAR;

  for (let month = 1; month <= maxMonths; month++) {
    balance += balance * monthlyRate;
    // Contributions earn growth in the month they are made, exactly as
    // InvestmentCalculator credits them (see the module header)
    balance += monthlySavings * (1 + monthlyRate);
    if (balance >= targetAmount) {
      return Math.ceil(month / MONTHS_PER_YEAR);
    }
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
 * Uses the future-value-of-annuity-DUE formula solved for PMT, so it is
 * the closed form of the yearsToFire loop above:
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
 * Computes all FIRE metrics from a single set of inputs.
 *
 * The FIRE Number is in today's dollars, so yearsToFire, coastFireNumber
 * and monthlySavingsNeeded all compound at the real return derived from
 * annualReturn and inflationRate (see the module header).
 */
export function calculateFire(inputs: FireInputs): FireResult {
  const {
    currentSavings,
    monthlySavings,
    annualReturn,
    inflationRate,
    annualExpenses,
    safeWithdrawalRate,
    currentAge,
    targetRetirementAge,
  } = inputs;

  const rate = realReturn(annualReturn, inflationRate);
  const fireNum = calculateFireNumber(annualExpenses, safeWithdrawalRate);
  const reached = currentSavings >= fireNum;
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
      ? Math.min(
          100,
          Math.floor((currentSavings / fireNum) * PERCENTAGE_DIVISOR),
        )
      : 100;

  const yrsToFire = yearsToFire(currentSavings, monthlySavings, rate, fireNum);
  const yearsUntilRetirement = Math.max(0, targetRetirementAge - currentAge);
  const coastNum = coastFireNumber(fireNum, rate, yearsUntilRetirement);
  const needed = monthlySavingsNeeded(
    currentSavings,
    rate,
    fireNum,
    yearsUntilRetirement,
  );

  return {
    fireNumber: fireNum,
    progressPct,
    yearsToFire: yrsToFire,
    fireAge: yrsToFire !== null ? currentAge + yrsToFire : null,
    coastFireNumber: coastNum,
    isCoastFire: currentSavings >= coastNum,
    monthlySavingsNeeded: needed,
    isShortfall: yearsUntilRetirement <= 0 && !reached && fireNum > 0,
  };
}
