/* ==================================================
 * Plan Flows
 *
 * What a plan asks of its account, and what it pays in,
 * month by month: the fixed withdrawal, and the dated
 * income and expenses set against it.
 *
 * Worked out once for a plan and stepped by BOTH engines,
 * because none of it depends on what the balance does. A
 * share-of-balance rule does, so each engine asks for that
 * on the way (see ruleWithdrawal).
 *
 * Money is used in the same order every month. Income pays
 * for the dated expenses, then for the withdrawal, and what
 * is left goes into the account. Every amount is money
 * spent or received, so only the part the account has to
 * cover is grossed up for tax: a pension that passed
 * through the account would have been taxed twice.
 *
 * Under a share-of-balance rule income is spent, not saved,
 * once withdrawals have begun. The rule says what the
 * ACCOUNT can bear and a pension comes on top of it, but it
 * does count towards the floor and the ceiling, which are
 * about what there is to live on, from the first review it
 * is there for.
 *
 * Not modelled, and said on screen: tax on the income
 * itself, and the 10% additional tax on an expense taken
 * from a retirement account before 59 1/2.
 * ================================================== */

import type { PlanCashflow, PlanInputs } from "../types/types";
import {
  grossWithdrawal,
  priceIndex,
  spendingIndex,
  toMonths,
} from "./plan-time";

/** The parts of a plan its flows are read from */
export type FlowPlan = Pick<
  PlanInputs,
  | "yearsOfGrowth"
  | "monthlyWithdrawal"
  | "withdrawalStartYear"
  | "inflationPct"
  | "dynamicWithdrawal"
  | "withdrawalTaxPct"
  | "spendingKeepsPace"
  | "cashflows"
>;

/** One figure for every month of the plan, in that month's dollars */
export interface PlanFlows {
  /** What the fixed withdrawal takes OUT of the account; 0 under a rule */
  withdrawal: readonly number[];
  /** What dated expenses take out besides, tax included */
  expense: readonly number[];
  /** Income the month had no use for, which goes into the account */
  surplus: readonly number[];
  /** Income left once the dated expenses are paid, for a rule's floor and ceiling */
  income: readonly number[];
}

/**
 * The months a dated flow is paid in: from the first up to, not including, the
 * second. Empty when it starts after the plan ends, or ends before it starts.
 */
export function activeMonths(
  { startYear, endYear, once }: PlanCashflow,
  planMonths: number,
): [from: number, to: number] {
  const from = toMonths(startYear);
  const to = once
    ? from + 1
    : endYear === undefined
      ? planMonths
      : toMonths(endYear);
  return [from, Math.min(to, planMonths)];
}

/** Dated income and expenses as instructed, before either is set against anything */
function datedFlows(plan: FlowPlan): { income: number[]; expense: number[] } {
  const months = Math.max(0, toMonths(plan.yearsOfGrowth));
  const income = new Array<number>(months).fill(0);
  const expense = new Array<number>(months).fill(0);
  // Once a month, not once an item: most items rise with prices
  const index = plan.cashflows?.some(({ indexed }) => indexed)
    ? income.map((_, month) => priceIndex(plan.inflationPct, month))
    : [];
  for (const flow of plan.cashflows ?? []) {
    const by = flow.kind === "income" ? income : expense;
    const [from, to] = activeMonths(flow, months);
    for (let month = from; month < to; month++) {
      by[month] += flow.indexed ? flow.amount * index[month] : flow.amount;
    }
  }
  return { income, expense };
}

export function planFlows(plan: FlowPlan): PlanFlows {
  const { withdrawalTaxPct } = plan;
  const { income, expense } = datedFlows(plan);
  const startMonth = toMonths(plan.withdrawalStartYear);
  const withdrawal: number[] = [];
  const surplus: number[] = [];

  for (let month = 0; month < income.length; month++) {
    const withdrawing = month >= startMonth;
    // A fixed withdrawal is a nominal instruction unless the plan says the
    // spending it pays for keeps pace with prices, in which case the slider
    // is a today's-dollars figure and the plan pays what it is worth on the
    // day - the same treatment a policy's floor and ceiling always get.
    const spending =
      !withdrawing || plan.dynamicWithdrawal
        ? 0
        : plan.monthlyWithdrawal * spendingIndex(plan, month);
    const left = Math.max(0, income[month] - expense[month]);
    expense[month] = grossWithdrawal(
      Math.max(0, expense[month] - income[month]),
      withdrawalTaxPct,
    );
    withdrawal.push(
      grossWithdrawal(Math.max(0, spending - left), withdrawalTaxPct),
    );
    surplus.push(
      withdrawing && plan.dynamicWithdrawal ? 0 : Math.max(0, left - spending),
    );
    income[month] = left;
  }
  return { withdrawal, expense, surplus, income };
}

/** What the dated flows come to over the whole plan, as instructed, in nominal dollars */
export function datedTotals(plan: FlowPlan): {
  income: number;
  expense: number;
} {
  const { income, expense } = datedFlows(plan);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  return { income: sum(income), expense: sum(expense) };
}
