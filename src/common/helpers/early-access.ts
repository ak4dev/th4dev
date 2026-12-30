/* ==================================================
 * Early Access
 *
 * Money a retirement account can pay out before its
 * ordinary withdrawals begin, without the 10% additional
 * tax: Roth contributions already made, and conversions
 * that have aged five years (a "conversion ladder").
 *
 * One ledger, stepped by BOTH engines. It decides how
 * much of the balance is reachable each month; the
 * engines own the balance itself.
 *
 * Source: IRS Publication 590-B, "Ordering Rules for
 * Distributions" and "Additional Tax on Early
 * Distributions". Contributions come out first, then
 * conversions, oldest first; each conversion has its own
 * five-year period. That period starts on January 1 of
 * the year converted, and this ledger waits a full 60
 * months from the conversion instead: the engines count
 * months from today and hold no calendar, and 60 months
 * can only ever be later than the rule, never earlier.
 *
 * Not modelled. Said on screen: earnings and future
 * contributions, which are never reachable here, and the
 * 10% tax on paying a conversion's tax bill out of the
 * account itself. Not said there, because the flat
 * Withdrawal Tax already is: the account is not split
 * into traditional and Roth money, so what was converted
 * and not drawn early is taxed again when it is.
 * ================================================== */

import {
  MAX_WITHDRAWAL_TAX,
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
} from "../constants/app-constants";
import type { PlanInputs } from "../types/types";
import { guardrailIndex, toMonths } from "./plan-time";

/** Months a conversion waits before it can be drawn */
export const CONVERSION_WAIT_MONTHS = 60;

/** The parts of a plan the ledger reads */
export type EarlyAccessPlan = Pick<
  PlanInputs,
  | "initialAmount"
  | "withdrawalStartYear"
  | "inflationPct"
  | "spendingKeepsPace"
  | "withdrawalTaxPct"
  | "earlyAccess"
>;

/** What one month of early access asks of the balance */
export interface EarlyMonth {
  /** The draw the plan asked for */
  requested: number;
  /** The part of it that was reachable, and leaves the account */
  paid: number;
  /** Tax on this month's conversion, which also leaves the account */
  tax: number;
}

/** A month in which early access does nothing; shared, so never mutated */
const IDLE: EarlyMonth = Object.freeze({ requested: 0, paid: 0, tax: 0 });

/**
 * Tracks what is reachable in one account over one run of a plan. Build one
 * per run and step it once a month, in order, from month 0.
 */
export class EarlyAccessLedger {
  /** Reachable today: contributions, plus conversions past their wait */
  private open: number;
  /** Converted and still waiting, by the year it was converted in */
  private readonly waiting: number[] = [];
  private waitingTotal = 0;
  /** The month ordinary withdrawals take over */
  private readonly endMonth: number;
  private readonly startMonth: number;
  private readonly taxRate: number;

  private readonly plan: EarlyAccessPlan;

  constructor(plan: EarlyAccessPlan) {
    this.plan = plan;
    const early = plan.earlyAccess;
    this.endMonth = early ? toMonths(plan.withdrawalStartYear) : 0;
    this.startMonth = toMonths(early?.startYear ?? 0);
    // More cannot have been contributed than the account holds, for this
    // purpose: the rest was lost to the market and is not there to draw
    this.open = Math.min(early?.rothBasis ?? 0, plan.initialAmount);
    this.taxRate =
      Math.min(Math.max(plan.withdrawalTaxPct ?? 0, 0), MAX_WITHDRAWAL_TAX) /
      PERCENTAGE_DIVISOR;
  }

  /**
   * One month, taken at its start like every other withdrawal.
   *
   * @param month   - Whole months from today
   * @param balance - What the account holds before anything leaves it
   */
  step(month: number, balance: number): EarlyMonth {
    const early = this.plan.earlyAccess;
    if (!early || month >= this.endMonth) return IDLE;
    // Both figures are today's dollars when spending is indexed, exactly as
    // the ordinary withdrawal is
    const index = this.plan.spendingKeepsPace
      ? guardrailIndex(this.plan.inflationPct, month)
      : 1;

    let tax = 0;
    if (month % MONTHS_PER_YEAR === 0) {
      const year = month / MONTHS_PER_YEAR;
      const aged =
        this.waiting[year - CONVERSION_WAIT_MONTHS / MONTHS_PER_YEAR] ?? 0;
      this.open += aged;
      this.waitingTotal -= aged;
      // A conversion that would still be waiting when ordinary withdrawals
      // begin opens nothing early, and would only bring its tax forward
      if (month + CONVERSION_WAIT_MONTHS < this.endMonth) {
        const unconverted = Math.max(
          0,
          balance - this.open - this.waitingTotal,
        );
        const converted = Math.min(
          early.annualConversion * index,
          unconverted / (1 + this.taxRate),
        );
        this.waiting[year] = converted;
        this.waitingTotal += converted;
        tax = converted * this.taxRate;
      }
    }

    const requested = month >= this.startMonth ? early.monthlyDraw * index : 0;
    const paid = Math.min(requested, this.open, Math.max(0, balance - tax));
    this.open -= paid;
    return { requested, paid, tax };
  }
}
