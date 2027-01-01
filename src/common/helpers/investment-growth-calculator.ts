/* ==================================================
 * Investment Growth Calculator
 * ================================================== */

import { addMonths } from "date-fns/addMonths";
import { startOfDay } from "date-fns/startOfDay";
import type {
  DynamicWithdrawal,
  InvestmentCalculatorProps,
  LineGraphEntry,
  RolloverLanding,
} from "../types/types";
import {
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
  MAX_PROJECTED_GAIN,
  MAX_YEARS_OF_GROWTH,
} from "../constants/app-constants";
import { EarlyAccessLedger } from "./early-access";
import { planFlows, type FlowPlan, type PlanFlows } from "./plan-flows";
import { grossWithdrawal, priceIndex, toMonths } from "./plan-time";

export { grossWithdrawal, priceIndex, toMonths } from "./plan-time";

/**
 * The plan's clock: today at local midnight.
 *
 * Every date the plan displays is `today` plus a whole number of months, so
 * the whole pipeline needs exactly ONE of these — decided once per plan and
 * injected — rather than one per helper per render. Two clocks read a
 * fraction of a second apart used to be able to straddle midnight and skew
 * the rows of a single render against each other.
 *
 * Truncating to midnight is not cosmetic: it makes the anchor reproducible
 * for a whole day, so the same plan re-rendered at 09:00 and at 17:00 stamps
 * byte-identical dates, and it keeps `addMonths` arithmetic clear of the
 * time-of-day component.
 */
export const planAnchor = (): Date => startOfDay(new Date());

/** What a review of a share-of-balance rule takes into account besides the balance */
export interface ReviewContext {
  /** Prices since today, for the floor and the ceiling (see priceIndex) */
  index?: number;
  /** Effective tax on the withdrawal, as a percentage */
  taxPct?: number;
  /** Dated income there is to live on besides, that month */
  income?: number;
  /** What was drawn a month until now; absent at the first review */
  inForce?: number;
}

/**
 * Monthly amount for one year of a share-of-balance rule: ratePct% of the
 * balance, spread over 12 months and held between the floor and the ceiling
 * (the floor wins when it exceeds the ceiling). The figure returned is what
 * leaves the PORTFOLIO.
 *
 * With a `widthPct` the amount already in force is left alone while it stands
 * within that much of the share, and reset to the share once it does not.
 * Those two edges are the rule's guardrails. At a width of 0 there is nothing
 * within it but the share itself, so the amount is reset every year.
 *
 * The floor and the ceiling are entered in today's dollars, so `index` scales
 * them to the month being reviewed.
 *
 * `taxPct` grosses up the floor and the ceiling and deliberately not the rate.
 * A floor is a statement about groceries - "I must be able to spend $2,000 a
 * month" - so it is a spendable quantity, and it already carries the same
 * treatment for inflation. The rate is not: "4% of the balance" is a portfolio
 * draw with a fixed meaning outside this app, and silently turning a 4% policy
 * into a 5.3% one at a 25% tax rate would falsify the very row the PDF prints
 * ("Withdrawal Rate (A): 4% of balance"). Grossing both by the same factor is
 * also what preserves the floor-beats-ceiling tie-break below, which a
 * one-sided gross-up would invert.
 *
 * `income` counts towards both, so a pension takes over the part of the floor
 * it covers and brings the ceiling closer; the share is the account's own and
 * ignores it.
 */
export function dynamicMonthlyWithdrawal(
  balance: number,
  { ratePct, floor, ceiling, widthPct = 0 }: DynamicWithdrawal,
  { index = 1, taxPct = 0, income = 0, inForce }: ReviewContext = {},
): number {
  const share = (balance * ratePct) / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;
  const monthly =
    inForce !== undefined &&
    Math.abs(inForce - share) <= (share * widthPct) / PERCENTAGE_DIVISOR
      ? inForce
      : share;
  const drawn = (limit: number) =>
    grossWithdrawal(Math.max(0, limit * index - income), taxPct);
  const indexedFloor = drawn(floor);
  const indexedCeiling = drawn(ceiling);
  return Math.min(
    Math.max(monthly, indexedFloor),
    Math.max(indexedCeiling, indexedFloor),
  );
}

/**
 * Whether a share-of-balance rule is read afresh this month: in the first
 * month of withdrawals and every 12 months after. It stands in between.
 */
export const isReviewMonth = (month: number, startMonth: number): boolean =>
  month >= startMonth && (month - startMonth) % MONTHS_PER_YEAR === 0;

/**
 * What a share-of-balance rule takes out of the account each month from a
 * review on, the one place both engines ask.
 *
 * The amount in force has risen with prices since the last review where the
 * plan's spending does. It is only changed by a review, though, so what is
 * compared here is what it would be if it were left alone.
 *
 * @param balance - What the account holds before the month's withdrawal
 * @param inForce - What the rule took a month until now
 */
export function ruleWithdrawal(
  rule: DynamicWithdrawal,
  plan: FlowPlan,
  flows: PlanFlows,
  month: number,
  balance: number,
  inForce: number,
): number {
  const { inflationPct, withdrawalTaxPct, spendingKeepsPace } = plan;
  const risen = spendingKeepsPace
    ? priceIndex(inflationPct, MONTHS_PER_YEAR)
    : 1;
  return dynamicMonthlyWithdrawal(balance, rule, {
    index: priceIndex(inflationPct, month),
    taxPct: withdrawalTaxPct,
    income: flows.income[month],
    inForce:
      month === toMonths(plan.withdrawalStartYear)
        ? undefined
        : inForce * risen,
  });
}

/**
 * Investment Growth Calculator
 *
 * Handles complex investment growth calculations including:
 * - Monthly compound growth
 * - Regular contributions and fixed or percentage-of-balance withdrawals
 * - Fractional (partial) years for horizon, contribution stop, and withdrawal start
 * - Investment rollovers
 * - Data generation for charting
 *
 * A single nominal balance is simulated. The inflation-adjusted ("real",
 * today's-dollars) figure is never accumulated in parallel: it is derived at
 * each checkpoint by deflating that one nominal balance, so both displayed
 * tracks always describe the same plan.
 *
 * The balance is floored at zero: a withdrawal is capped at what the plan
 * holds, and the month it first falls short is reported by
 * getDepletedAtMonth().
 *
 * All year-valued inputs (yearsOfGrowth, contributionStopYear,
 * withdrawalStartYear, yearOfRollover) accept fractional values, which are
 * resolved to whole months from today (e.g. 10.5 years -> 126 months).
 * Monte Carlo (monte-carlo.ts) applies the same cash flows in the same order.
 */
export class InvestmentCalculator {
  private readonly props: InvestmentCalculatorProps;
  private readonly today: Date;
  private readonly growthMatrix: LineGraphEntry[] = [];
  private readonly monthlyMatrix: LineGraphEntry[] = [];
  private readonly withdrawalSchedule: number[] = [];
  private readonly expenseSchedule: number[] = [];
  private readonly earlyDrawSchedule: number[] = [];
  private readonly outflowSchedule: number[] = [];
  private earlyAccess: EarlyAccessLedger | undefined;
  private earlyShortAtMonth: number | undefined;
  private firstDrawMonth: number | undefined;
  private rollover: RolloverLanding | undefined;
  private conversionTax = 0;
  private cumulativeFees = 0;
  /** Absolute months elapsed since today while simulating */
  private monthsElapsed = 0;
  /** Monthly amount in force for the current year of a share-of-balance rule */
  private dynamicMonthly = 0;
  private nominal = 0;
  /**
   * Whether the plan has ever held money. A plan that starts empty and is
   * being funded has nothing to run out of yet, which is the rule this
   * engine's own comment states and the rule Monte Carlo's `funded` gate
   * applies; without the flag the two engines contradicted each other, one
   * reporting depletion in month 0 while the other reported a 0% chance of it.
   */
  private hasHeldBalance = false;
  /** Months from today at which the balance first ran dry, if it ever did */
  private depletedAtMonth: number | undefined;

  /**
   * @param props - The plan to simulate
   * @param today - The plan's anchor, every emitted date being this plus a
   *   whole number of months. A caller that renders more than one lane, or
   *   that also prints a date of its own, MUST pass the same anchor to all of
   *   them: the default reads the clock afresh, and two reads either side of
   *   midnight describe two different plans. See planAnchor().
   */
  constructor(props: InvestmentCalculatorProps, today: Date = planAnchor()) {
    this.props = props;
    this.today = today;
  }

  /* ==================================================
   * Public Methods
   * ================================================== */

  /**
   * Runs the plan and returns its ending balance on BOTH tracks.
   *
   * It takes no display flag and never did any formatting: which track is on
   * screen, and how a number is punctuated, are decisions for the view. An
   * invalid plan ends at zero on both tracks and leaves an empty matrix.
   *
   * @returns The ending balance, nominal and in today's dollars
   */
  public calculateGrowth(): { nominal: number; real: number } {
    if (!this.isValidInput()) {
      return { nominal: 0, real: 0 };
    }

    this.growthMatrix.length = 0;
    this.monthlyMatrix.length = 0;
    this.withdrawalSchedule.length = 0;
    this.expenseSchedule.length = 0;
    this.earlyDrawSchedule.length = 0;
    this.outflowSchedule.length = 0;
    this.earlyAccess = this.props.earlyAccess
      ? new EarlyAccessLedger(this.props)
      : undefined;
    this.earlyShortAtMonth = undefined;
    this.firstDrawMonth = undefined;
    this.rollover = undefined;
    this.conversionTax = 0;
    this.cumulativeFees = 0;
    this.monthsElapsed = 0;
    this.dynamicMonthly = 0;
    this.hasHeldBalance = false;
    this.depletedAtMonth = undefined;
    this.nominal = this.props.initialAmount;
    // A rollover due at month 0 lands before the first month is simulated
    this.applyRolloverIfDue();

    const monthlyGrowthRate =
      this.props.projectedGain / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;
    const totalMonths = toMonths(this.props.yearsOfGrowth);
    const flows = planFlows(this.props);

    // Year-long chunks rolling from today (months 0-11, 12-23, ...); a
    // trailing partial year is simply a shorter final chunk
    for (let start = 0; start < totalMonths; start += MONTHS_PER_YEAR) {
      const months = Math.min(MONTHS_PER_YEAR, totalMonths - start);
      this.simulateChunk(months, monthlyGrowthRate, flows);
      this.growthMatrix.push(this.checkpoint(start + months));
    }

    return {
      nominal: Math.floor(this.nominal),
      real: Math.floor(this.deflate(this.nominal, totalMonths)),
    };
  }

  /**
   * Returns the growth matrix data for charting: entry k is the balance at
   * the end of simulated year k+1 (there is no "today" row), plus one final
   * entry for a trailing partial year.
   */
  public getGrowthMatrix(): LineGraphEntry[] {
    return this.growthMatrix;
  }

  /**
   * Every simulated month, in the same shape and by the same rule as the
   * yearly matrix: entry k is the balance at the END of month k+1, and there
   * is no "today" row. `getMonthlyMatrix()[12 * k - 1]` is therefore the very
   * same checkpoint as `getGrowthMatrix()[k - 1]`.
   *
   * These are RECORDED, not reconstructed. A monthly schedule built by
   * interpolating between year ends smears a mid-year step change - a
   * withdrawal that starts at 0.5 years, a rollover that lands there - across
   * the whole year and reads a balance the plan never held. Only meaningful
   * after calculateGrowth() has been called.
   */
  public getMonthlyMatrix(): LineGraphEntry[] {
    return this.monthlyMatrix;
  }

  /**
   * Returns the withdrawal actually applied in each simulated month (0 where
   * none was taken). Only meaningful after calculateGrowth() has been called.
   *
   * Early draws are not in it (see getEarlyDrawSchedule), nor what a dated
   * expense took (see getExpenseSchedule). They come at other times and under
   * other rules, and everything read off the first entry here - the opening
   * draw rate, the SEPP check, "Growth covers draw from" - is about the
   * ordinary withdrawal.
   */
  public getWithdrawalSchedule(): number[] {
    return this.withdrawalSchedule;
  }

  /**
   * Months from today at which the plan first asked for an ordinary
   * withdrawal, or undefined when it never did. Dated income can put it off
   * past the date withdrawals begin. Asked for, not paid: an account with
   * nothing in it yet has still been asked.
   */
  public getFirstDrawMonth(): number | undefined {
    return this.firstDrawMonth;
  }

  /**
   * The balance just before and just after a rollover landed, or undefined when
   * none did. Recorded, like the months around it: a checkpoint is taken after
   * the roll, so the matrices hold only the second of the two, and a line drawn
   * up to it from the year before climbs through balances the plan never held.
   * Only meaningful after calculateGrowth() has been called.
   */
  public getRollover(): RolloverLanding | undefined {
    return this.rollover;
  }

  /**
   * What dated expenses took out of the account in each simulated month, once
   * income had paid its part; 0 where nothing was. When there is not enough for
   * both, the ordinary withdrawal is paid first. Only meaningful after
   * calculateGrowth() has been called.
   */
  public getExpenseSchedule(): number[] {
    return this.expenseSchedule;
  }

  /**
   * The early draw actually paid in each simulated month, 0 where none was.
   * Only meaningful after calculateGrowth() has been called.
   */
  public getEarlyDrawSchedule(): number[] {
    return this.earlyDrawSchedule;
  }

  /**
   * What the plan needs this account to pay out in each simulated month: the
   * ordinary withdrawal and the dated expenses as ASKED FOR, and whatever early
   * access took, tax on its conversions included.
   *
   * Asked for, not paid: an account that has run dry pays nothing, but the
   * plan still needs the money, and a price that has to fund the plan cannot
   * be read off the months it failed. An early draw is the exception, because
   * one that is out of reach leaves nothing to sell.
   */
  public getOutflowSchedule(): number[] {
    return this.outflowSchedule;
  }

  /**
   * Months from today at which an early draw first asked for more than was
   * reachable, or undefined when it never did. The account may be full at the
   * time: the money is there and still waiting out its five years, which is
   * why this is not the same question as getDepletedAtMonth.
   */
  public getEarlyShortAtMonth(): number | undefined {
    return this.earlyShortAtMonth;
  }

  /** Tax paid out of this account on conversions, over the whole plan */
  public getConversionTax(): number {
    return Math.floor(this.conversionTax);
  }

  /**
   * Returns the cumulative fees paid over the full investment horizon.
   * Only meaningful after calculateGrowth() has been called.
   */
  public getCumulativeFees(): number {
    return Math.floor(this.cumulativeFees);
  }

  /**
   * Months from today at which the plan first could not fund the withdrawal it
   * asked for, or undefined when it never ran dry. Contributions can refill a
   * drained plan, so this is the FIRST such month, not necessarily the state
   * at the horizon. Only meaningful after calculateGrowth() has been called.
   */
  public getDepletedAtMonth(): number | undefined {
    return this.depletedAtMonth;
  }

  /* ==================================================
   * Private Calculation Methods
   * ================================================== */

  /**
   * Validates that required inputs are present and within acceptable bounds
   * @returns True if inputs are valid, false otherwise
   */
  private isValidInput(): boolean {
    const { initialAmount, projectedGain, yearsOfGrowth } = this.props;
    // A plain range check on a number, like the two below it. Reading the
    // principal out of a string, and deciding what an unreadable one means,
    // now happens once at the boundary that owns the text box.
    return (
      Number.isFinite(initialAmount) &&
      initialAmount >= 0 &&
      projectedGain >= 0 &&
      projectedGain <= MAX_PROJECTED_GAIN &&
      yearsOfGrowth >= 0 &&
      yearsOfGrowth <= MAX_YEARS_OF_GROWTH
    );
  }

  /**
   * The balance as of `months` from today, on both tracks. The one place a
   * checkpoint is minted, so the monthly and yearly matrices cannot drift
   * apart in their dating, their flooring or their deflator.
   */
  private checkpoint(months: number): LineGraphEntry {
    return {
      x: addMonths(this.today, months),
      nominal: Math.floor(this.nominal),
      real: Math.floor(this.deflate(this.nominal, months)),
    };
  }

  /**
   * Purchasing power of `nominal` dollars `months` from today: the Fisher
   * deflator (1 + i)^-t, which the FIRE panel's realReturn divides by for
   * the same inflation slider. Note it is not (1 - i)^t, which understates
   * purchasing power (at 10% over 30 years by 26%).
   */
  private deflate(nominal: number, months: number): number {
    return (
      nominal *
      Math.pow(
        1 + this.props.inflationPct / PERCENTAGE_DIVISOR,
        -months / MONTHS_PER_YEAR,
      )
    );
  }

  /**
   * Simulates `months` consecutive months of the nominal balance, applying
   * any rollover due along the way.
   * @param months - Months in this chunk (12 for full years)
   * @param monthlyGrowthRate - Monthly growth rate as decimal
   * @param flows - The plan's fixed and dated cash flows, by month from today
   */
  private simulateChunk(
    months: number,
    monthlyGrowthRate: number,
    flows: PlanFlows,
  ): void {
    for (let month = 0; month < months; month++) {
      // A plan can only spend what it holds. Capping the draw floors the
      // balance at zero, so an exhausted portfolio stops paying out instead of
      // compounding a negative balance at the growth rate.
      if (this.nominal > 0) this.hasHeldBalance = true;
      const early = this.takeEarlyDraw();
      const withdrawal = this.currentWithdrawal(flows);
      if (withdrawal > 0) this.firstDrawMonth ??= this.monthsElapsed;
      const requested = withdrawal + flows.expense[this.monthsElapsed];
      this.outflowSchedule.push(requested + early.taken);
      const paid = Math.min(requested, Math.max(0, this.nominal));
      this.withdrawalSchedule.push(Math.min(withdrawal, paid));
      this.expenseSchedule.push(Math.max(0, paid - withdrawal));
      this.nominal -= paid;
      if (this.nominal <= 0) {
        this.nominal = 0;
        // Only a plan that asked for money it did not have has run dry; one
        // that merely starts empty and is being funded has not - so it must
        // also have held something to lose
        if (requested + early.requested > 0 && this.hasHeldBalance) {
          this.depletedAtMonth ??= this.monthsElapsed;
        }
      }

      // Growth, fees and contributions all still run on the floored balance:
      // the first two are no-ops at zero, and the third must keep applying so
      // a drained plan that is still being funded recovers
      this.nominal += this.nominal * monthlyGrowthRate;

      if (this.props.annualFeePct) {
        const monthlyFeeRate =
          this.props.annualFeePct / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR;
        const fee = this.nominal * monthlyFeeRate;
        this.nominal -= fee;
        this.cumulativeFees += fee;
      }

      // Contributions earn growth in the month they are made
      if (this.shouldApplyContribution()) {
        this.nominal +=
          this.props.monthlyContribution * (1 + monthlyGrowthRate);
      }
      // Income the month had no use for is paid in the same way
      if (flows.surplus[this.monthsElapsed] > 0) {
        this.nominal +=
          flows.surplus[this.monthsElapsed] * (1 + monthlyGrowthRate);
      }

      this.monthsElapsed++;
      this.applyRolloverIfDue();
      // Recorded AFTER the rollover, exactly as the year-end row is: a roll
      // due at this month is part of the balance the month closes on
      this.monthlyMatrix.push(this.checkpoint(this.monthsElapsed));
    }
  }

  /* ==================================================
   * Private Cash-Flow Methods
   * ================================================== */

  /**
   * Withdrawal the plan asks for in the month about to be simulated, before
   * the balance is checked. Whether the plan has withdrawals at all is decided
   * by the caller, not here: basic mode passes 0 and no policy.
   *
   * A dynamic policy replaces the fixed amount, and what it asks for is kept
   * ALREADY GROSSED for tax: the balance caps what leaves the portfolio, so a
   * net figure would be compared against a gross balance every month.
   */
  private currentWithdrawal(flows: PlanFlows): number {
    const { dynamicWithdrawal, withdrawalStartYear } = this.props;
    if (!dynamicWithdrawal) return flows.withdrawal[this.monthsElapsed];
    if (isReviewMonth(this.monthsElapsed, toMonths(withdrawalStartYear))) {
      this.dynamicMonthly = ruleWithdrawal(
        dynamicWithdrawal,
        this.props,
        flows,
        this.monthsElapsed,
        this.nominal,
        this.dynamicMonthly,
      );
    }
    return this.dynamicMonthly;
  }

  /**
   * Takes this month's early draw and any conversion tax out of the balance,
   * and says what was asked for and what went. It ends the month ordinary
   * withdrawals begin, so the two are never both taken.
   */
  private takeEarlyDraw(): { requested: number; taken: number } {
    if (!this.earlyAccess) return { requested: 0, taken: 0 };
    const { requested, paid, tax } = this.earlyAccess.step(
      this.monthsElapsed,
      this.nominal,
    );
    this.nominal -= paid + tax;
    this.conversionTax += tax;
    this.earlyDrawSchedule.push(paid);
    // Under a cent is arithmetic, not a shortfall
    if (requested - paid > 0.005) this.earlyShortAtMonth ??= this.monthsElapsed;
    return { requested, taken: paid + tax };
  }

  /**
   * Contributions stop contributionStopYear years from today. An unset stop
   * year is the only "never stop" sentinel: 0 stops them immediately, exactly
   * as 0.5 stops them after six months.
   */
  private shouldApplyContribution(): boolean {
    const { contributionStopYear } = this.props;
    return (
      contributionStopYear === undefined ||
      this.monthsElapsed < toMonths(contributionStopYear)
    );
  }

  /**
   * Adds the rolled-over balance once exactly yearOfRollover years from today
   * have been simulated. Because monthsElapsed is absolute from today,
   * deflating the balance at a later checkpoint charges the rollover exactly
   * its own elapsed time.
   */
  private applyRolloverIfDue(): void {
    const { rollOver, investmentToRoll, yearOfRollover } = this.props;
    if (
      !rollOver ||
      !investmentToRoll ||
      yearOfRollover === undefined ||
      this.monthsElapsed !== toMonths(yearOfRollover)
    ) {
      return;
    }
    const before = this.checkpoint(this.monthsElapsed);
    this.nominal += investmentToRoll;
    this.rollover = { before, after: this.checkpoint(this.monthsElapsed) };
  }
}
