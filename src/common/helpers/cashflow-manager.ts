/* ==================================================
 * Cashflow Manager
 *
 * Pure CRUD helpers for the dated income and expenses of a
 * plan, and the one definition of what a stored one may be.
 * Functions compute and return new arrays without
 * side effects — persistence is handled by the
 * consent-gated useEffect in App.tsx.
 *
 * What an item does to an account is not decided here: see
 * plan-flows.ts.
 * ================================================== */

import {
  LANE_IDS,
  MAX_AMOUNT,
  MAX_YEARS_OF_GROWTH,
  MIN_VALUE,
  type LaneId,
} from "../constants/app-constants";
import type { PlanCashflow } from "../types/types";
import { activeMonths } from "./plan-flows";
import { toMonths } from "./plan-time";

/* ---------- Types ---------- */

/** One item of the list: what the plan is told, and what tells it from the others */
export interface Cashflow extends PlanCashflow {
  id: string;
  name: string;
  /** The investment it is paid into or taken out of */
  lane: LaneId;
}

/* ---------- Constants ---------- */

export const MAX_CASHFLOWS = 20;

/* ---------- Reading ---------- */

const clamp = (value: number, max: number): number =>
  Math.min(max, Math.max(MIN_VALUE, value));

/**
 * Holds an item to the ranges its own boxes allow and drops anything that is
 * not part of it. Both writers come through here, the panel on every edit and
 * normalizeState on the way in from a file, so a value cannot be typed that a
 * reload would then change.
 */
export const cleanCashflow = (item: Cashflow): Cashflow => ({
  id: item.id,
  name: item.name,
  kind: item.kind,
  lane: item.lane,
  amount: clamp(item.amount, MAX_AMOUNT),
  startYear: clamp(item.startYear, MAX_YEARS_OF_GROWTH),
  // 0 can only mean "no end": nothing that starts today or later ends by then
  endYear: item.endYear
    ? clamp(item.endYear, MAX_YEARS_OF_GROWTH) || undefined
    : undefined,
  once: item.once || undefined,
  indexed: item.indexed || undefined,
});

/** Whether a row from a file has the types that make it an item at all */
export function isValidCashflow(value: unknown): value is Cashflow {
  if (typeof value !== "object" || value === null) return false;
  const o = value as Record<string, unknown>;
  const optional = (key: string, type: "number" | "boolean") =>
    o[key] === undefined || typeof o[key] === type;
  return (
    typeof o["id"] === "string" &&
    typeof o["name"] === "string" &&
    (o["kind"] === "income" || o["kind"] === "expense") &&
    LANE_IDS.includes(o["lane"] as LaneId) &&
    Number.isFinite(o["amount"]) &&
    Number.isFinite(o["startYear"]) &&
    optional("endYear", "number") &&
    optional("once", "boolean") &&
    optional("indexed", "boolean")
  );
}

/* ---------- CRUD ---------- */

/** A new item starts today and runs to the end, in today's dollars, at $0 */
export function addCashflow(
  kind: Cashflow["kind"],
  items: Cashflow[],
): Cashflow[] {
  if (items.length >= MAX_CASHFLOWS) {
    throw new Error(`Maximum of ${MAX_CASHFLOWS} cashflows reached.`);
  }
  const id = `cashflow-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return [
    ...items,
    {
      id,
      name: kind === "income" ? "Income" : "Expense",
      kind,
      lane: "A",
      amount: 0,
      startYear: 0,
      indexed: true,
    },
  ];
}

export function updateCashflow(
  id: string,
  changes: Partial<Omit<Cashflow, "id">>,
  items: Cashflow[],
): Cashflow[] {
  return items.map((item) =>
    item.id === id ? cleanCashflow({ ...item, ...changes }) : item,
  );
}

export function deleteCashflow(id: string, items: Cashflow[]): Cashflow[] {
  return items.filter((item) => item.id !== id);
}

/* ---------- Plan ---------- */

/**
 * One investment's items as its plan carries them, or undefined when it has
 * none. The name and the id stay behind: no figure depends on them, and a plan
 * that carried them would be simulated again at every letter typed.
 *
 * Only what the plan can carry out. An item that falls outside the horizon is
 * left out, and an end past it is no end at all, because a report must not
 * print a date nothing happens on. The panel says so beside the item.
 *
 * @param years - The investment's own horizon, in years
 */
export function laneCashflows(
  items: readonly Cashflow[],
  lane: LaneId,
  years: number,
): PlanCashflow[] | undefined {
  const months = toMonths(years);
  const own = items.flatMap((item): PlanCashflow[] => {
    const [from, to] = activeMonths(item, months);
    if (item.lane !== lane || !(item.amount > 0) || from >= to) return [];
    const { kind, amount, startYear, endYear, once, indexed } = item;
    const ends = !once && to < months;
    return [
      {
        kind,
        amount,
        startYear,
        endYear: ends ? endYear : undefined,
        once,
        indexed,
      },
    ];
  });
  return own.length > 0 ? own : undefined;
}
