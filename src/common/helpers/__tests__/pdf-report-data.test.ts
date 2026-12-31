/* ==================================================
 * PDF Report Data
 *
 * The Assumptions block never reaches the DOM - it is
 * handed straight to the renderer - so nothing the
 * component suite can read sees it. These are the only
 * assertions on what an exported report claims the plan
 * was, which matters most for the rows that say what a
 * SIMULATED figure rests on: a ruin percentage exported
 * with no sigma beside it cannot be reproduced by whoever
 * reads the PDF next.
 * ================================================== */

import { describe, it, expect } from "vitest";
import {
  dynamicWithdrawalAssumptions,
  guideMetrics,
  planAssumptions,
  type AssumptionLane,
} from "../pdf-report-data";
import { laneCashflows, type Cashflow } from "../cashflow-manager";
import { buildLanes } from "../lane-model";
import { toMcParams } from "../lane-monte-carlo";
import { guideInput, spendingGuide } from "../spending-guide";
import {
  DEFAULT_INPUTS,
  DEFAULT_SLIDERS,
  DEFAULT_TOGGLES,
} from "../state-manager";
import type { PlanInputs, SliderValues, TogglesState } from "../../types/types";

const plan = (o: Partial<PlanInputs> = {}): PlanInputs => ({
  initialAmount: 250_000,
  projectedGain: 7,
  yearsOfGrowth: 30,
  monthlyContribution: 500,
  monthlyWithdrawal: 2000,
  withdrawalStartYear: 10,
  inflationPct: 2.5,
  ...o,
});

const lane = (id: "A" | "B", o: Partial<PlanInputs> = {}): AssumptionLane => ({
  id,
  initialAmount: o.initialAmount ?? 250_000,
  plan: plan(o),
});

const rows = (
  toggles: Partial<TogglesState>,
  lanes: AssumptionLane[] = [lane("A")],
  sliders = DEFAULT_SLIDERS,
) =>
  Object.fromEntries(
    planAssumptions(lanes, { ...DEFAULT_TOGGLES, ...toggles }, sliders).map(
      (r) => [r.label, r.value],
    ),
  );

describe("planAssumptions", () => {
  it("states the plan itself whatever the tools are", () => {
    expect(rows({})).toEqual({
      "Initial Amount (A)": "$250,000",
      // Was "7%". Both engines apply an annual rate as twelve months of
      // rate/12, so the entered figure is nominal and the plan compounds at
      // (1 + 7/1200)^12 - 1 = 7.23%. The convention did not change; what
      // changed is that the report now says which of the two rates it used.
      "Return Rate (A)": "7% nominal (7.23% effective)",
      "Years (A)": "30",
      "Monthly Contribution (A)": "$500",
      "Monthly Withdrawal (A)": "$2,000",
      "Inflation Rate": "2.5%",
    });
  });

  it("states early access as it was entered, and only when it ran", () => {
    const early = {
      monthlyDraw: 800,
      startYear: 2,
      rothBasis: 20_000,
      annualConversion: 9_600,
    };
    const r = rows({ advanced: true }, [lane("B", { earlyAccess: early })]);
    expect(r["Early Draw (B)"]).toBe("$800/mo from year 2 to year 10");
    expect(r["Roth Contributions (B)"]).toBe("$20,000");
    expect(r["Yearly Conversion (B)"]).toBe("$9,600, drawn after five years");
    expect(rows({ advanced: true })["Early Draw (A)"]).toBeUndefined();
  });

  it("lists dated items by number, amount and year, never by name", () => {
    // Built the way the page builds one, so a name has every chance to leak
    const items: Cashflow[] = [
      {
        id: "1",
        name: "Acme pension",
        kind: "income",
        lane: "A",
        amount: 1_500,
        startYear: 7,
      },
      {
        id: "2",
        name: "Mum's house",
        kind: "income",
        lane: "A",
        amount: 240_000,
        startYear: 12.5,
        once: true,
        indexed: true,
      },
      {
        id: "3",
        name: "Elm School",
        kind: "expense",
        lane: "A",
        amount: 900,
        startYear: 2,
        endYear: 8,
        indexed: true,
      },
    ];
    const r = rows({ advanced: true, cashflows: true }, [
      lane("A", { cashflows: laneCashflows(items, "A", 30) }),
    ]);
    expect(r["Income 1 (A)"]).toBe(
      "$1,500/mo from year 7, in the dollars of the day",
    );
    expect(r["Income 2 (A)"]).toBe(
      "$240,000 once, in year 12.5, rising with inflation",
    );
    expect(r["Expense 1 (A)"]).toBe(
      "$900/mo from year 2 to year 8, rising with inflation",
    );
    expect(JSON.stringify(r)).not.toMatch(/Acme|Mum|Elm/);
  });

  it("never prints the age a SEPP was checked for", () => {
    const r = rows({ advanced: true, sepp: true }, [lane("A")], {
      ...DEFAULT_SLIDERS,
      fireCurrentAge: 47,
      seppRate: 4.5,
    });
    expect(r["SEPP Check"]).toBe("Estimate at 4.5% interest, not tax advice");
    expect(JSON.stringify(r)).not.toMatch(/\b47\b/);
    expect(rows({ advanced: true })["SEPP Check"]).toBeUndefined();
  });

  it("names the volatility every simulated figure rests on", () => {
    // Sigma moves the depletion figure further than any other single input,
    // and the Key Metrics section prints four figures that depend on it. A
    // ruin percentage exported without it cannot be reproduced.
    const r = rows({ advanced: true, monteCarlo: true });
    // Spelled out: the PDF's standard fonts hold no Greek letters
    expect(r["Volatility (A)"]).toBe("18% (sigma)");
    expect(r["Return Model"]).toBe("Clustered (bad years arrive in runs)");
    expect(
      rows({ advanced: true, monteCarlo: true, returnModel: "normal" })[
        "Return Model"
      ],
    ).toBe("Independent (each year drawn on its own)");
    // ...and neither row appears for a report with no simulation in it
    expect(rows({ advanced: true })["Volatility (A)"]).toBeUndefined();
    expect(rows({ advanced: true })["Return Model"]).toBeUndefined();
  });

  it("names the correlation between two accounts, which the user never chose", () => {
    // A combined 10th percentile is a claim about how the two accounts fail
    // together and cannot be reproduced from the per-lane rows above it. On
    // the taxed two-lane golden plan the engine printed a $146,165 floor
    // while the accounts were drawn from unrelated markets, and $0 once they
    // shared one; the assumption that moved it belongs on the page.
    const mc = { advanced: true, monteCarlo: true };
    expect(rows(mc, [lane("A"), lane("B")])["Account Correlation"]).toBe(
      "0.85 - both accounts move with one market, not independently",
    );
    // One account has nothing to move with, so the row would describe nothing
    expect(rows(mc)["Account Correlation"]).toBeUndefined();
    // ...and it is a simulation setting, so it goes when the simulation does
    expect(
      rows({ advanced: true }, [lane("A"), lane("B")])["Account Correlation"],
    ).toBeUndefined();
    // Basic mode resolves every tool off, so a two-lane basic report must not
    // claim a correlation it never applied
    expect(
      rows({ monteCarlo: true }, [lane("A"), lane("B")])["Account Correlation"],
    ).toBeUndefined();
  });

  it("says which figure the withdrawal is once a tax makes them differ", () => {
    // The Key Metrics section on the same page prints the DRAWN figure, which
    // is a third larger. Without the qualifier the two sections state two
    // different numbers for the same slider and neither says which is which.
    const taxed = rows({ advanced: true, taxes: true }, [
      lane("A", { withdrawalTaxPct: 25 }),
    ]);
    expect(taxed["Monthly Withdrawal (A)"]).toBe("$2,000 spendable");
    expect(taxed["Withdrawal Tax (A)"]).toBe("25% of every dollar drawn");
    // Unqualified when there is nothing to disambiguate
    expect(rows({ advanced: true })["Monthly Withdrawal (A)"]).toBe("$2,000");
  });

  it("records a spending rule that changes what the plan draws", () => {
    expect(rows({ advanced: true, spendingKeepsPace: true })["Spending"]).toBe(
      "Fixed withdrawals rise with inflation",
    );
    // And in BOTH states, which is the exception to the rule the block
    // otherwise follows. The tool being off is not a quantity of zero, it is
    // the other model: a fixed withdrawal held flat in nominal dollars is
    // worth about 45% of a 30-year plan's ending balance against one indexed
    // to inflation, and moves ruin on a stressed plan from 20.8% to 52.7%.
    // With the row absent the two runs printed identical withdrawal figures
    // and nothing said which had produced the outcome beside them.
    expect(rows({ advanced: true })["Spending"]).toBe(
      "Fixed withdrawals stay flat in nominal dollars",
    );
    // Still absent where there is no spending to describe
    expect(
      rows({ advanced: true }, [lane("A", { monthlyWithdrawal: 0 })])[
        "Spending"
      ],
    ).toBeUndefined();
  });

  it("says what the entered return rate actually compounds to", () => {
    // Both engines apply an annual rate X as twelve months of X/12, so X is a
    // NOMINAL rate and the plan grows at (1 + X/1200)^12 - 1. The convention
    // is deliberate and DEFAULT_VOLATILITY is calibrated against it, but it
    // was stated only in source comments: a reader reconciling this report
    // against their own spreadsheet had no way to know which rate ran.
    expect(rows({})["Return Rate (A)"]).toBe("7% nominal (7.23% effective)");
    expect(
      rows({}, [lane("A", { projectedGain: 10 })])["Return Rate (A)"],
    ).toBe("10% nominal (10.47% effective)");
    // A rate with nothing to disclose says nothing extra: 0% compounds to 0%,
    // and the two figures agree to the printed precision below about 0.1%
    expect(rows({}, [lane("A", { projectedGain: 0 })])["Return Rate (A)"]).toBe(
      "0%",
    );
  });

  it("gives a fixed withdrawal the draw rate a policy states for itself", () => {
    // A dollar figure carries no scale: $2,000/mo is prudent against one
    // balance and 9% a year against another, and only the second reading says
    // whether the plan is drawing too hard. A dynamic lane has printed its
    // rate all along; the lane that states its draw in dollars had nothing.
    const withBalance: AssumptionLane = {
      ...lane("A"),
      balanceAtFirstWithdrawal: 400_000,
      firstWithdrawal: 2000,
    };
    expect(
      rows({ advanced: true }, [withBalance])["Initial Withdrawal Rate (A)"],
    ).toBe("6.00% of $400,000 at first withdrawal");

    // BOTH SIDES NOMINAL, which is the whole of what this row has to get
    // right. The numerator is the draw the ENGINE made, never the slider: the
    // first version rebuilt it here, grossing up for tax but not for indexed
    // spending, which is a today's-dollars instruction escalated to the
    // withdrawal date. On a lane deferring 20.5 years at 3% that is a factor
    // of 1.833 - the row reported 5.37% where the plan drew 9.84%, on exactly
    // the lane the gap matters most.
    expect(
      rows({ advanced: true, spendingKeepsPace: true }, [
        { ...withBalance, firstWithdrawal: 3666 },
      ])["Initial Withdrawal Rate (A)"],
    ).toBe("11.00% of $400,000 at first withdrawal");
    // A tax is the same story and is likewise already in the engine's figure
    expect(
      rows({ advanced: true, taxes: true }, [
        {
          ...withBalance,
          plan: plan({ withdrawalTaxPct: 25 }),
          firstWithdrawal: 2000 / 0.75,
        },
      ])["Initial Withdrawal Rate (A)"],
    ).toBe("8.00% of $400,000 at first withdrawal");

    // Absent, not zero, when there is no draw, no balance, or no engine figure
    // to measure with - a rate is not something to guess at
    expect(
      rows({ advanced: true }, [
        { ...withBalance, plan: plan({ monthlyWithdrawal: 0 }) },
      ])["Initial Withdrawal Rate (A)"],
    ).toBeUndefined();
    expect(
      rows({ advanced: true }, [lane("A")])["Initial Withdrawal Rate (A)"],
    ).toBeUndefined();
    expect(
      rows({ advanced: true }, [
        { ...lane("A"), balanceAtFirstWithdrawal: 400_000 },
      ])["Initial Withdrawal Rate (A)"],
    ).toBeUndefined();
  });

  it("names the tools it did not run, so an absence is not a silence", () => {
    // Switching Monte Carlo off removes the volatility, the return model, the
    // correlation, three percentiles and every chance-of-running-out row. An
    // absence of eight rows reads like an app that cannot model risk, which is
    // the same complaint the spending row answered, on different fields.
    expect(rows({ advanced: true })["Not Modelled"]).toBe(
      "fees, withdrawal tax, Monte Carlo",
    );
    expect(
      rows({ advanced: true, fees: true, taxes: true })["Not Modelled"],
    ).toBe("Monte Carlo");
    // Nothing to say once everything ran
    expect(
      rows({ advanced: true, fees: true, taxes: true, monteCarlo: true })[
        "Not Modelled"
      ],
    ).toBeUndefined();
    // Basic mode runs none of them by design and says so by being a basic
    // report; listing every tool there would be noise, not disclosure
    expect(rows({})["Not Modelled"]).toBeUndefined();
  });

  it("runs no tool the plan is not actually running", () => {
    // Basic mode resolves every tool off, so an exported report of a basic
    // plan must not claim fees, taxes or a simulation it never ran
    const basic = rows({
      fees: true,
      taxes: true,
      monteCarlo: true,
      spendingKeepsPace: true,
    });
    for (const label of [
      "Annual Fee (A)",
      "Withdrawal Tax (A)",
      "Volatility (A)",
      "Return Model",
      "Spending",
    ]) {
      expect(basic[label], label).toBeUndefined();
    }
  });

  it("names every lane it was handed, then states the whole-plan settings", () => {
    const both = planAssumptions(
      [lane("A"), lane("B", { projectedGain: 5 })],
      { ...DEFAULT_TOGGLES, advanced: true },
      DEFAULT_SLIDERS,
    );
    expect(both.filter((r) => r.label.endsWith("(B)"))).not.toHaveLength(0);
    // Every per-lane row comes before every whole-plan row, which is the
    // ordering discipline this used to assert as "closes with the inflation
    // rate". It no longer closes there: these lanes withdraw, so the spending
    // rule is now stated in both of its states and follows the inflation rate
    // it is defined against.
    const laneRowCount = both.filter((r) => /\([AB]\)$/.test(r.label)).length;
    expect(both.slice(laneRowCount).map((r) => r.label)).toEqual([
      "Inflation Rate",
      "Spending",
      "Not Modelled",
    ]);
    expect(both[laneRowCount]).toEqual({
      label: "Inflation Rate",
      value: "2.5%",
    });
  });
});

describe("the Spending Guide in the report", () => {
  const built = (
    toggles: Partial<TogglesState> = {},
    sliders: Partial<SliderValues> = {},
  ) => {
    const t = {
      ...DEFAULT_TOGGLES,
      advanced: true,
      spendingGuide: true,
      ...toggles,
    };
    const lanes = buildLanes(
      {
        sliders: {
          ...DEFAULT_SLIDERS,
          projectedGainA: 7,
          monthlyWithdrawalA: 3_000,
          ...sliders,
        },
        inputs: { ...DEFAULT_INPUTS, currentAmountA: "1000000" },
        toggles: t,
      },
      new Date(2026, 0, 15),
    );
    const mc = { volatility: 18, seed: 3, returnModel: "clustered" } as const;
    const input = guideInput(
      lanes,
      {
        a: { ...toMcParams(lanes.A, mc), simCount: 200 },
        b: { ...toMcParams(lanes.B, mc), simCount: 200 },
      },
      t,
      { target: 90, cut: 80, raise: 95 },
    );
    const latest = input && { input, answer: spendingGuide(input) };
    return Object.fromEntries(
      guideMetrics([lanes.A, lanes.B], latest).map((r) => [r.label, r.value]),
    );
  };

  it("carries what the screen says in sentences", () => {
    const r = built();
    expect(r["(A) Chance of Lasting"]).toMatch(
      /^\d\d%: \$3,000 a month lasts to the end of its 30 years in that share of simulated markets$/,
    );
    expect(r["(A) Largest Withdrawal"]).toMatch(
      /^\$[\d,]+ a month lasts to the end of its 30 years in 90% of simulated markets$/,
    );
    // A lane that takes nothing out has a withdrawal it could, and no lines
    expect(r["(B) Largest Withdrawal"]).toBeDefined();
    expect(r["(B) Chance of Lasting"]).toBeUndefined();
    expect(r["(B) Cut Below"]).toBeUndefined();
  });

  it("says when the chance is of more than not running out", () => {
    // Beside "Chance of Running Out" the two would otherwise not add up
    const leaving = built({}, { targetValueA: 250_000 });
    expect(leaving["(A) Chance of Lasting"]).toContain(
      "lasts to the end of its 30 years and leaves $250,000 in",
    );
    expect(leaving["(A) Largest Withdrawal"]).toContain("leaves $250,000");
    const rolled = built({ rollover: true }, { yearsOfGrowthA: 10 });
    expect(rolled["(A) Chance of Lasting"]).toContain(
      "lasts until it rolls into B, with B lasting after it, in",
    );
  });

  it("carries a rule's own lines, which need no simulation", () => {
    const rule = { dynamicWithdrawal: true };
    const sliders = { withdrawalRateA: 6, guardrailWidthA: 20 };
    expect(built(rule, { ...sliders, withdrawalRateB: 0 })).toEqual({
      "(A) Cut Below": "About $833,000 at the first review, to about $4,170/mo",
      "(A) Raise Above":
        "About $1,250,000 at the first review, to about $6,250/mo",
    });
  });

  it("states the chances asked for, and the markets they were counted in", () => {
    const r = rows({ advanced: true, spendingGuide: true }, [
      lane("A"),
      lane("B"),
    ]);
    expect(r["Spending Guide"]).toBe(
      "90% chance of lasting and of leaving any target value; cut below 80%, raise above 95%",
    );
    // No cone, but a chance that cannot be reproduced without these
    expect(r["Volatility (A)"]).toBe("18% (sigma)");
    expect(r["Return Model"]).toBeDefined();
    expect(r["Account Correlation"]).toBeDefined();
    expect(r["Not Modelled"]).toBe("fees, withdrawal tax");
    // A rule simulates nothing, so the report claims nothing about markets
    const rule = rows({
      advanced: true,
      spendingGuide: true,
      dynamicWithdrawal: true,
    });
    expect(rule["Spending Guide"]).toBeUndefined();
    expect(rule["Volatility (A)"]).toBeUndefined();
    expect(rule["Not Modelled"]).toContain("Monte Carlo");
  });
});

describe("dynamicWithdrawalAssumptions", () => {
  const policy = { ratePct: 4, floor: 1000, ceiling: 3000 };

  it("prints the floor and the ceiling as entered when nothing is taxed", () => {
    expect(dynamicWithdrawalAssumptions("A", policy)).toEqual([
      { label: "Withdrawal Rate (A)", value: "4% of balance" },
      { label: "Guardrail Width (A)", value: "0%, reset every year" },
      { label: "Withdrawal Floor (A)", value: "$1,000/mo" },
      { label: "Withdrawal Ceiling (A)", value: "$3,000/mo" },
    ]);
    expect(
      dynamicWithdrawalAssumptions("A", { ...policy, widthPct: 20 })[1].value,
    ).toBe("20%, reviewed yearly");
  });

  it("says which figure a limit is once a tax makes them differ", () => {
    // The clamp the engine applies is the printed figure divided by (1 - t),
    // so the Key Metrics range legitimately exceeds the stated ceiling by a
    // third. A reader with only the PDF would otherwise conclude the draw was
    // capped at $3,000 with the tax taken out of it - wrong in both
    // directions. The RATE needs no qualifier: it is deliberately not grossed.
    const taxed = dynamicWithdrawalAssumptions("A", policy, 25);
    expect(taxed[0].value).toBe("4% of balance");
    expect(taxed[2].value).toBe("$1,000/mo spendable ($1,333/mo drawn)");
    expect(taxed[3].value).toBe("$3,000/mo spendable ($4,000/mo drawn)");
  });
});
