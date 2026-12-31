import { describe, expect, it } from "vitest";
import type { SliderValues, TogglesState } from "../../types/types";
import type { Cashflow } from "../cashflow-manager";
import { buildLanes } from "../lane-model";
import { planCaveats, seppChecks } from "../plan-checks";
import {
  DEFAULT_INPUTS,
  DEFAULT_SLIDERS,
  DEFAULT_TOGGLES,
} from "../state-manager";

const TODAY = new Date(2026, 0, 15);

/** The rule is a setting of the guide, so it takes both */
const SHARE_OF_BALANCE = { spendingGuide: true, dynamicWithdrawal: true };

const build = (
  toggles: Partial<TogglesState> = {},
  sliders: Partial<SliderValues> = {},
  cashflows: Cashflow[] = [],
) => {
  const t = { ...DEFAULT_TOGGLES, advanced: true, ...toggles };
  const { A, B } = buildLanes(
    {
      sliders: {
        ...DEFAULT_SLIDERS,
        monthlyWithdrawalA: 2_000,
        yearsOfGrowthA: 20,
        ...sliders,
      },
      inputs: { ...DEFAULT_INPUTS, currentAmountA: "500000" },
      toggles: t,
      cashflows,
    },
    TODAY,
  );
  return { t, lanes: [A, B] };
};

const caveats = (...args: Parameters<typeof build>) => {
  const { t, lanes } = build(...args);
  return planCaveats(lanes, t, TODAY);
};

describe("planCaveats", () => {
  it("says what a steady return and a flat withdrawal leave out", () => {
    const [market, prices, ...rest] = caveats();
    expect(market).toMatch(/Turn on Monte Carlo/);
    // $2,000 / 1.025^20
    expect(prices).toContain("$2,000 a month");
    expect(prices).toContain("by 2046 that buys what $1,221 buys today");
    expect(prices).toMatch(/Turn on Indexed Spending/);
    expect(rest).toEqual([]);
  });

  it("goes quiet as each tool is switched on", () => {
    expect(caveats({ monteCarlo: true })).toHaveLength(1);
    expect(caveats({ spendingKeepsPace: true })).toHaveLength(1);
    expect(caveats({ monteCarlo: true, spendingKeepsPace: true })).toEqual([]);
  });

  it("has nothing to say about a plan that takes nothing out", () => {
    expect(caveats({}, { monthlyWithdrawalA: 0 })).toEqual([]);
    expect(caveats({ advanced: false })).toEqual([]);
  });

  it("does not warn of prices where they do no harm", () => {
    // No inflation to fall behind, or a policy that is re-read every year
    expect(caveats({ monteCarlo: true }, { yearlyInflation: 0 })).toEqual([]);
    expect(caveats({ monteCarlo: true, ...SHARE_OF_BALANCE })).toEqual([]);
  });

  it("dates the loss to the last payment of an account that runs dry", () => {
    const [text] = caveats({ monteCarlo: true }, { monthlyWithdrawalA: 9_000 });
    expect(text).toMatch(/by 203\d that buys/);
  });

  it("does not advise indexing a payment a SEPP has to hold level", () => {
    const { t, lanes } = build({ sepp: true, monteCarlo: true });
    const sepp = seppChecks(lanes, t, { currentAge: 45, ratePct: 5 });
    const [text] = planCaveats(lanes, t, TODAY, sepp);
    expect(text).toMatch(/SEPP payment has to stay level/);
    expect(text).not.toMatch(/Turn on Indexed Spending/);
  });
});

describe("seppChecks", () => {
  const check = (
    toggles: Partial<TogglesState>,
    sliders: Partial<SliderValues> = {},
    currentAge = 45,
    rolloverYear?: number,
  ) => {
    const { t, lanes } = build({ sepp: true, ...toggles }, sliders);
    return seppChecks(lanes, t, { currentAge, ratePct: 5 }, rolloverYear);
  };

  it("runs only while the tool is on, and only on a lane that needs it", () => {
    expect(check({ sepp: false })).toEqual({});
    expect(check({ advanced: false })).toEqual({});
    expect(Object.keys(check({}))).toEqual(["A"]);
    expect(check({}, {}, 60)).toEqual({});
  });

  it("compares what leaves the account, tax included", () => {
    // $2,000 of spending fits this limit; the $2,667 sold to deliver it at 25%
    // does not, and the limit is on the sale
    const untaxed = check({}, {}, 45).A!;
    const taxed = check({ taxes: true }, { withdrawalTaxA: 25 }, 45).A!;
    expect(untaxed.monthlyLimit).toBe(taxed.monthlyLimit);
    expect(untaxed.over).toBe(false);
    expect(taxed.over).toBe(true);
  });

  it("measures the balance on the day the payments start", () => {
    const now = check({}).A!;
    const later = check({}, { withdrawalStartYearA: 5 }).A!;
    expect(later.monthlyLimit).toBeGreaterThan(now.monthlyLimit * 1.5);
  });

  it("reads dated items for what they do to the payment", () => {
    // From 45 the series runs to year 14.5
    const item: Cashflow = {
      id: "p",
      name: "Pension",
      kind: "income",
      lane: "A",
      amount: 500,
      startYear: 0,
    };
    const dated = (change: Partial<Cashflow>) => {
      const { t, lanes } = build({ sepp: true, cashflows: true }, {}, [
        { ...item, ...change },
      ]);
      return seppChecks(lanes, t, { currentAge: 45, ratePct: 5 }).A!;
    };
    // The same $500 off every payment leaves them level, and smaller
    expect(dated({}).breaks).toEqual([]);
    expect(dated({}).balanceNeeded).toBeLessThan(check({}).A!.balanceNeeded);
    // One that starts, stops or rises with prices along the way does not
    expect(dated({ startYear: 6 }).breaks[0]).toMatch(/Cashflows/);
    expect(dated({ endYear: 9 }).breaks[0]).toMatch(/Cashflows/);
    expect(dated({ indexed: true }).breaks[0]).toMatch(/Cashflows/);
    // Past 59 and a half it no longer matters
    expect(dated({ startYear: 15 }).breaks).toEqual([]);
    // Income that covers the withdrawal puts the first payment off, and with
    // it the age the check is made at
    expect(dated({ amount: 2_000, endYear: 4 }).seriesYears).toBe(10.5);
  });

  it("carries the plan's own series-breakers through", () => {
    expect(check({ spendingKeepsPace: true }).A!.breaks).toHaveLength(1);
    expect(check(SHARE_OF_BALANCE).A!.breaks).toHaveLength(1);
    expect(check({}, { monthlyContributionA: 100 }).A!.breaks).toHaveLength(1);
    expect(check({}, {}, 45, 10).A!.breaks).toHaveLength(1);
  });
});
