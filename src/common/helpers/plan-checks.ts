/* ==================================================
 * Plan Checks
 *
 * What a built plan should say about itself: the ways
 * its line looks safer than it is, and whether its
 * withdrawals before 59 1/2 fit inside a SEPP.
 *
 * Pure. It reads lanes the screen has already built and
 * returns text or figures; it moves no input.
 * ================================================== */

import { addMonths } from "date-fns/addMonths";
import { formatCurrency } from "./format";
import { guardrailIndex, toMonths } from "./plan-time";
import { checkSepp, type SeppCheck } from "./sepp";
import { isTool, type Lane } from "./lane-model";
import type { LaneId } from "../constants/app-constants";
import type { TogglesState } from "../types/types";

/* ---------- SEPP ---------- */

/** The SEPP verdict for each lane that needs one */
export type SeppChecks = Partial<Record<LaneId, SeppCheck>>;

/**
 * Runs the SEPP check on every lane on screen.
 *
 * The draw compared is what LEAVES the account, so a withdrawal tax is already
 * in it: the limit is on the distribution, not on what is left to spend.
 *
 * @param rolloverYear - Year the rollover lands, when one does; it moves money
 *   out of one account and into the other, so it bears on both
 */
export function seppChecks(
  lanes: readonly Lane[],
  toggles: TogglesState,
  { currentAge, ratePct }: { currentAge: number; ratePct: number },
  rolloverYear?: number,
): SeppChecks {
  if (!isTool(toggles, "sepp")) return {};
  return Object.fromEntries(
    lanes.flatMap((lane) => {
      const { plan } = lane;
      const check = checkSepp(
        {
          balance: lane.balanceAtStart,
          monthlyDraw: lane.withdrawals[0] ?? 0,
          startYear: plan.withdrawalStartYear,
          dynamic: plan.dynamicWithdrawal !== undefined,
          indexed: plan.spendingKeepsPace === true && plan.inflationPct > 0,
          contributionsEndYear:
            plan.monthlyContribution > 0
              ? (plan.contributionStopYear ?? plan.yearsOfGrowth)
              : 0,
          rolloverYear,
        },
        currentAge,
        ratePct,
      );
      return check ? [[lane.id, check] as const] : [];
    }),
  );
}

/* ---------- Caveats ---------- */

/**
 * Sentences to print beside a plan line that looks safer than it is.
 *
 * Only for a plan that takes money out. Before that, a steady return and flat
 * prices change how much there will be; afterwards they decide whether it
 * lasts, and a line that never dips says nothing about either.
 *
 * @param sepp - Lanes with a SEPP to keep level, which must not be told to
 *   index a payment the rules say has to stay the same
 */
export function planCaveats(
  lanes: readonly Lane[],
  toggles: TogglesState,
  today: Date,
  sepp: SeppChecks = {},
): string[] {
  if (!toggles.advanced || !lanes.some((lane) => lane.draws)) return [];
  const caveats: string[] = [];

  if (!isTool(toggles, "monteCarlo")) {
    caveats.push(
      "The plan line assumes the same return every year. Real returns vary, and a few bad years early on can empty an account this line shows lasting. Turn on Monte Carlo to see how likely that is.",
    );
  }

  if (!isTool(toggles, "spendingKeepsPace")) {
    for (const lane of lanes) {
      const { id, plan } = lane;
      if (
        lane.withdrawals.length === 0 ||
        plan.dynamicWithdrawal ||
        !(plan.inflationPct > 0)
      ) {
        continue;
      }
      // The last month it is actually paid, not the horizon: an account that
      // has run dry is not paying a shrinking withdrawal, it is paying none
      const lastMonth =
        lane.calc.getDepletedAtMonth() ?? toMonths(plan.yearsOfGrowth);
      const worth =
        plan.monthlyWithdrawal / guardrailIndex(plan.inflationPct, lastMonth);
      caveats.push(
        `Investment ${id} pays you the same ${formatCurrency(plan.monthlyWithdrawal)} a month throughout. At ${plan.inflationPct}% inflation, by ${addMonths(today, lastMonth).getFullYear()} that buys what ${formatCurrency(worth)} buys today. ${
          sepp[id]
            ? "A SEPP payment has to stay level, so the gap needs covering from somewhere else."
            : "Turn on Indexed Spending to raise it with prices."
        }`,
      );
    }
  }
  return caveats;
}
