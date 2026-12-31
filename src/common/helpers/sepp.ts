/* ==================================================
 * SEPP Limit
 *
 * The most a series of substantially equal periodic
 * payments (IRC 72(t)(2)(A)(iv)) lets an account pay out
 * before age 59 1/2 without the 10% additional tax, as
 * an ESTIMATE, and what in a plan would break one.
 *
 * Source: IRS Notice 2022-6, whose worked example (age
 * 50, $400,000, 4%) the test suite reproduces to the
 * dollar: $11,050, $21,102 and $22,030 a year.
 *
 * Nothing here touches the network, a clock or storage.
 * ================================================== */

import {
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
} from "../constants/app-constants";
import {
  MORTALITY_RATE,
  SINGLE_LIFE_EXPECTANCY,
} from "../constants/sepp-tables";

/** The age at which withdrawals stop needing an exception at all */
const PENALTY_FREE_AGE = 59.5;

/** A series runs for at least this long, however close to 59 1/2 it starts */
export const MIN_SERIES_YEARS = 5;

/* ---------- Methods ---------- */

/** The row an age reads: whole years, the last one covering everyone older */
const tableAge = (age: number): number =>
  Math.min(Math.max(0, Math.floor(age)), MORTALITY_RATE.length - 1);

/** Present value of $1 a year, paid at each year's end, for `years` years */
function amortizationFactor(years: number, rate: number): number {
  return rate === 0 ? years : (1 - Math.pow(1 + rate, -years)) / rate;
}

/** Present value of $1 a year, paid at each year's end, for life from `age` */
function annuityFactor(age: number, rate: number): number {
  let alive = 1;
  let factor = 0;
  for (
    let year = 1, at = tableAge(age);
    at < MORTALITY_RATE.length;
    year++, at++
  ) {
    alive *= 1 - MORTALITY_RATE[at];
    factor += alive * Math.pow(1 + rate, -year);
  }
  return factor;
}

/** The first year's payment under each method the notice sets out */
export interface SeppPayments {
  /** Required minimum distribution: recalculated every year */
  rmd: number;
  /** Fixed amortization over the single life expectancy */
  amortization: number;
  /** Fixed annuitization on the notice's mortality rates */
  annuitization: number;
}

/**
 * First-year payments, in dollars a year.
 *
 * @param balance - The account's balance when the series starts
 * @param age     - The account holder's age when it starts
 * @param ratePct - Interest rate, as a percentage. The notice allows up to 5%,
 *   or 120% of the federal mid-term rate when that is higher; the caller types
 *   it, because looking it up would be a network request
 */
export function seppPayments(
  balance: number,
  age: number,
  ratePct: number,
): SeppPayments {
  const rate = ratePct / PERCENTAGE_DIVISOR;
  const expectancy = SINGLE_LIFE_EXPECTANCY[tableAge(age)];
  return {
    rmd: balance / expectancy,
    amortization: balance / amortizationFactor(expectancy, rate),
    annuitization: balance / annuityFactor(age, rate),
  };
}

/* ---------- Checking a plan ---------- */

/** What the check needs to know of one account */
export interface SeppAccount {
  /** Balance held when the first withdrawal is taken, in nominal dollars */
  balance: number;
  /** What the first withdrawal takes OUT of the account, tax included */
  monthlyDraw: number;
  /** Years from today at which withdrawals begin */
  startYear: number;
  /** Whether a dynamic policy re-reads the withdrawal from the balance */
  dynamic: boolean;
  /** Whether the fixed withdrawal rises with inflation */
  indexed: boolean;
  /** Years from today after which nothing more is paid in; 0 when nothing is */
  contributionsEndYear: number;
  /** Year a rollover moves money out of or into this account, if one does */
  rolloverYear?: number;
  /** Years from today at which dated cashflows change what it pays out */
  cashflowYears?: readonly number[];
}

export interface SeppCheck {
  /** Most the account could pay a month: the highest of the three methods */
  monthlyLimit: number;
  /** True when the plan draws more than that */
  over: boolean;
  /** Balance the account would need for the plan's withdrawal to fit */
  balanceNeeded: number;
  /** Years the payments have to run unchanged: to 59 1/2, and at least five */
  seriesYears: number;
  /** What in the plan would end the series early, one sentence each */
  breaks: string[];
}

/**
 * Checks one account's withdrawals against the SEPP rules.
 *
 * The limit is the HIGHEST of the three methods, because the question is
 * whether any of them would allow the withdrawal. The amortization figure
 * alone falls 3 to 6% short of it between ages 40 and 59, at a 5% rate.
 *
 * The age is floored to a whole year. The notice reads the age reached by the
 * end of the first payment year, which is that or one more, and the limit
 * rises with age, so this errs towards the smaller payment.
 *
 * @returns The verdict, or undefined when no SEPP is needed: nothing is drawn,
 *   or the first withdrawal comes at 59 1/2 or later
 */
export function checkSepp(
  account: SeppAccount,
  currentAge: number,
  ratePct: number,
): SeppCheck | undefined {
  const { balance, monthlyDraw, startYear } = account;
  const startAge = currentAge + startYear;
  if (!(monthlyDraw > 0) || !(balance > 0) || startAge >= PENALTY_FREE_AGE) {
    return undefined;
  }
  const { rmd, amortization, annuitization } = seppPayments(
    balance,
    startAge,
    ratePct,
  );
  const annualLimit = Math.max(rmd, amortization, annuitization);
  const annualDraw = monthlyDraw * MONTHS_PER_YEAR;
  const seriesYears = Math.max(MIN_SERIES_YEARS, PENALTY_FREE_AGE - startAge);
  const seriesEnd = startYear + seriesYears;

  const breaks: string[] = [];
  if (account.dynamic) {
    breaks.push("Dynamic Withdrawal changes the payment each year.");
  } else if (account.indexed) {
    breaks.push("Indexed Spending raises the payment each year.");
  }
  if (account.contributionsEndYear > startYear) {
    breaks.push("Contributions continue after withdrawals begin.");
  }
  if (
    account.rolloverYear !== undefined &&
    account.rolloverYear > startYear &&
    account.rolloverYear < seriesEnd
  ) {
    breaks.push("Rollover moves money before the payments may stop.");
  }
  if (account.cashflowYears?.some((y) => y > startYear && y < seriesEnd)) {
    breaks.push("Cashflows change the payment along the way.");
  }

  return {
    monthlyLimit: annualLimit / MONTHS_PER_YEAR,
    // Half a dollar a month of slack: the box takes whole dollars, and the
    // limit printed beside it is rounded to one
    over: monthlyDraw > annualLimit / MONTHS_PER_YEAR + 0.5,
    balanceNeeded: balance * (annualDraw / annualLimit),
    seriesYears,
    breaks,
  };
}
