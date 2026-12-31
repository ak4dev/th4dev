/* ==================================================
 * PDF Report Data
 *
 * The rows a PDF report is built from, and the helpers
 * that shape them. Deliberately free of jspdf and
 * html2canvas: the hub reads these types and helpers on
 * every render, and importing them used to pin ~584 kB
 * of renderer into the entry chunk for every visitor.
 * The renderer itself lives in pdf-export.ts, which is
 * loaded on demand when Export PDF is pressed.
 * ================================================== */

import type {
  DynamicWithdrawal,
  FeatureToggles,
  PlanCashflow,
  PlanInputs,
  SliderValues,
  TogglesState,
} from "../types/types";
import {
  DEFAULT_GUIDE_CUT,
  DEFAULT_GUIDE_RAISE,
  DEFAULT_GUIDE_TARGET,
  DEFAULT_SEPP_RATE,
  DEFAULT_VOLATILITY,
  MONTHS_PER_YEAR,
  PERCENTAGE_DIVISOR,
  laneKey,
} from "../constants/app-constants";
import type { LaneId } from "../constants/app-constants";
import { formatAbout, formatChance, formatCurrency } from "./format";
import type { Lane } from "./lane-model";
import { LANE_CORRELATION } from "./monte-carlo";
import {
  describeLasting,
  describeMost,
  guideSimulates,
  ruleGuide,
  usedChances,
  type Guide,
  type GuideInput,
} from "./spending-guide";

/* ---------- Types ---------- */

export interface PdfKeyValue {
  label: string;
  value: string;
}

/**
 * What planAssumptions needs of a lane, which is strictly less than a Lane:
 * naming the fields lets a test state a plan rather than build one.
 */
export interface AssumptionLane {
  id: LaneId;
  initialAmount: number;
  plan: PlanInputs;
  /**
   * The balance this lane holds when its first withdrawal is taken, which is
   * what an initial draw rate has to be measured against. Optional because it
   * is a simulated quantity rather than a setting: a caller that has not built
   * the lane simply gets no rate row.
   */
  balanceAtFirstWithdrawal?: number;
  /**
   * The first withdrawal the engine actually made, in nominal dollars - the
   * same figure the Key Metrics "Withdrawal" row prints as the bottom of its
   * drawn range, and the only correct numerator for a rate whose denominator
   * is a nominal balance.
   *
   * It cannot be reconstructed from the slider. Under a tax the slider holds
   * spending and the draw is grossed up; under indexed spending the slider is
   * a TODAY'S-DOLLARS instruction and the draw is escalated by inflation to
   * the withdrawal date. Rebuilding it here got the first right and the second
   * wrong, which put a real numerator over a nominal denominator and
   * understated a 20-year-deferred draw by 45%.
   */
  firstWithdrawal?: number;
}

/* ---------- Report data helpers ---------- */

/**
 * Assumption rows describing a lane's dynamic withdrawal policy.
 *
 * The floor and the ceiling are printed as entered, which under a tax means
 * they are SPENDABLE figures while the clamp the plan applies is each of them
 * divided by (1 - t). Saying so matters because the Key Metrics section of the
 * same report prints the drawn range, which at a 25% rate legitimately exceeds
 * the ceiling stated here by a third: a reader with only the PDF would
 * otherwise conclude the draw was capped at the printed figure with the tax
 * taken out of it, which is the wrong reading in both directions.
 *
 * The RATE carries no such qualifier because it needs none - it is a draw on
 * the balance and is deliberately not grossed up.
 */
export function dynamicWithdrawalAssumptions(
  lane: string,
  policy: DynamicWithdrawal,
  taxPct = 0,
): PdfKeyValue[] {
  const limit = (amount: number) =>
    taxPct > 0
      ? `${formatCurrency(amount)}/mo spendable (${formatCurrency(amount / (1 - taxPct / PERCENTAGE_DIVISOR))}/mo drawn)`
      : `${formatCurrency(amount)}/mo`;
  return [
    {
      label: `Withdrawal Rate (${lane})`,
      value: `${policy.ratePct}% of balance`,
    },
    // Always, not only when there is one: with no width the report would read
    // the same for two plans that spend quite differently
    {
      label: `Guardrail Width (${lane})`,
      value: policy.widthPct
        ? `${policy.widthPct}%, reviewed yearly`
        : "0%, reset every year",
    },
    {
      label: `Withdrawal Floor (${lane})`,
      value: limit(policy.floor),
    },
    {
      label: `Withdrawal Ceiling (${lane})`,
      value: limit(policy.ceiling),
    },
  ];
}

/**
 * The entered return rate, plus what it actually compounds to when they
 * differ.
 *
 * Both engines apply an annual rate X as twelve months of X/12, so X is a
 * NOMINAL rate and a year returns (1 + X/1200)^12 - 1. That convention is
 * deliberate and is what DEFAULT_VOLATILITY is calibrated against - changing
 * it would silently recalibrate every band - but it was stated only in source
 * comments, so nothing the user ever saw distinguished the 10% they typed
 * from the 10.47% the plan grew at.
 */
const effectiveRateLabel = (annualPct: number): string => {
  const effective =
    (Math.pow(
      1 + annualPct / PERCENTAGE_DIVISOR / MONTHS_PER_YEAR,
      MONTHS_PER_YEAR,
    ) -
      1) *
    PERCENTAGE_DIVISOR;
  // A rate of 0 compounds to 0, and rounding hides the difference below about
  // 0.1%; printing "0% nominal (0.00% effective)" would be noise, not
  // disclosure
  return Math.abs(effective - annualPct) < 0.005
    ? `${annualPct}%`
    : `${annualPct}% nominal (${effective.toFixed(2)}% effective)`;
};

/**
 * The dated items a lane ran with, by amount and by year.
 *
 * Numbered, never named. The names are the user's own words - an employer, a
 * relative, a school - and this report is made to be shared, while the amounts
 * and the years are what its figures cannot be reproduced without.
 */
const cashflowAssumptions = (
  lane: LaneId,
  cashflows: readonly PlanCashflow[] = [],
): PdfKeyValue[] => {
  const seen = { income: 0, expense: 0 };
  return cashflows.map((c) => {
    const amount = formatCurrency(c.amount);
    const when = c.once
      ? `${amount} once, in year ${c.startYear}`
      : `${amount}/mo from year ${c.startYear}${c.endYear === undefined ? "" : ` to year ${c.endYear}`}`;
    return {
      label: `${c.kind === "income" ? "Income" : "Expense"} ${++seen[c.kind]} (${lane})`,
      value: `${when}, ${c.indexed ? "rising with inflation" : "in the dollars of the day"}`,
    };
  });
};

/** Whether money actually leaves this plan, by either withdrawal mechanism */
const withdraws = (p: PlanInputs): boolean =>
  p.dynamicWithdrawal !== undefined || p.monthlyWithdrawal > 0;

/**
 * The opening draw rate of a FIXED withdrawal, which a dynamic policy states
 * for itself and a dollar figure cannot.
 *
 * Measured on what leaves the PORTFOLIO against the balance the plan is
 * holding when the first withdrawal is taken - so under a tax it is the
 * grossed-up draw, not the spendable figure, because sustainability is a
 * question about the portfolio. Absent rather than zero when the lane never
 * withdraws or the balance is not known.
 */
const initialWithdrawalRateRow = (l: AssumptionLane): PdfKeyValue[] => {
  const {
    plan: p,
    balanceAtFirstWithdrawal: balance,
    firstWithdrawal: drawn,
  } = l;
  if (
    !(p.monthlyWithdrawal > 0) ||
    balance === undefined ||
    !(balance > 0) ||
    drawn === undefined ||
    !(drawn > 0)
  ) {
    return [];
  }
  // BOTH SIDES NOMINAL, and the numerator is the engine's own figure rather
  // than anything rebuilt from the slider - see AssumptionLane.firstWithdrawal
  // for what rebuilding it got wrong.
  const rate = ((drawn * MONTHS_PER_YEAR) / balance) * PERCENTAGE_DIVISOR;
  return [
    {
      label: `Initial Withdrawal Rate (${l.id})`,
      value: `${rate.toFixed(2)}% of ${formatCurrency(Math.round(balance))} at first withdrawal`,
    },
  ];
};

/**
 * The tools that were available and did not run, named for the report.
 *
 * Only the three whose absence removes rows silently. Rollover already prints
 * "Not applied" in its own rows, and the spending rule is now stated in both
 * of its states, so neither belongs here.
 */
const notModelled = (toggles: TogglesState): string[] =>
  (
    [
      ["fees", "fees"],
      ["taxes", "withdrawal tax"],
      ["monteCarlo", "Monte Carlo"],
    ] as const
  )
    .filter(([key]) => !toggles[key])
    // The guide's figures come from the same simulation, cone or no cone
    .filter(([key]) => key !== "monteCarlo" || !guideSimulates(toggles))
    .map(([, name]) => name);

/**
 * The Spending Guide's answers, as rows of the report. On screen they are
 * sentences beside the buttons that act on them (see SpendingGuidePanel), so
 * the info panel does not repeat them; a report on its own has to carry them.
 *
 * @param latest - The guide with the question it answered, or null when the
 *   rule answers for itself or the tool is off
 */
export function guideMetrics(
  lanes: readonly Lane[],
  latest: { input: GuideInput; answer: Guide } | null,
): PdfKeyValue[] {
  const line = (label: string, when: string, to: number): PdfKeyValue => ({
    label,
    value: `${when}, to about ${formatAbout(to)}/mo`,
  });
  return lanes.flatMap((lane) => {
    const { id, plan } = lane;
    if (plan.dynamicWithdrawal) {
      const { cut, raise } = ruleGuide(lane) ?? {};
      const at = (balance: number) =>
        `About ${formatAbout(balance)} at the first review`;
      return [
        ...(cut
          ? [line(`(${id}) Cut Below`, at(cut.balance), cut.withdrawal)]
          : []),
        ...(raise
          ? [line(`(${id}) Raise Above`, at(raise.balance), raise.withdrawal)]
          : []),
      ];
    }
    const guide = latest?.answer[id];
    if (!latest || !guide) return [];
    const { input } = latest;
    const now = (id === "A" ? input.a : input.b).monthlyWithdrawal;
    const at = (balance: number) => `About ${formatAbout(balance)} today`;
    const lasts = describeLasting(lane, input);
    const inTarget = `in ${input.chances.target}% of simulated markets`;
    return [
      ...(now > 0
        ? [
            {
              label: `(${id}) Chance of Lasting`,
              value: `${formatChance(guide.chance)}: ${formatCurrency(now)} a month ${lasts} in that share of simulated markets`,
            },
          ]
        : []),
      {
        label: `(${id}) Largest Withdrawal`,
        value:
          guide.withdrawal === undefined
            ? `None: even $0 does not ${describeLasting(lane, input, "")} ${inTarget}`
            : `${describeMost(guide.withdrawal)} a month ${lasts} ${inTarget}`,
      },
      ...(guide.cut
        ? [
            line(
              `(${id}) Cut Below`,
              at(guide.cut.balance),
              guide.cut.withdrawal,
            ),
          ]
        : []),
      ...(guide.raise
        ? [
            line(
              `(${id}) Raise Above`,
              at(guide.raise.balance),
              guide.raise.withdrawal,
            ),
          ]
        : []),
    ];
  });
}

/**
 * Every Assumptions row of a PDF report: what the plan was, per lane, plus
 * the whole-plan settings that shaped it.
 *
 * It lives HERE, as a pure function of a built plan, rather than inside the
 * hub's render. The rows never reach the DOM - they are handed straight to
 * the renderer - so a component test cannot see them, and four of them are
 * the only place an exported report says what a simulated figure rests on.
 * The volatility row in particular exists because a ruin percentage exported
 * with no sigma beside it cannot be reproduced by whoever reads the PDF next,
 * and a row nothing can assert is a row that can quietly stop being printed.
 *
 * The block lists SETTINGS IN FORCE, not the quantities they happen to bite
 * on: Fees prints "0%", Taxes prints "0% of every dollar drawn", and a lane
 * that never withdraws still prints "$0". That is why nothing here hides
 * itself when its setting does no work.
 */
export function planAssumptions(
  lanes: readonly AssumptionLane[],
  toggles: TogglesState,
  sliders: SliderValues,
): PdfKeyValue[] {
  const on = (key: keyof FeatureToggles) => toggles.advanced && toggles[key];
  // The markets behind a chance of lasting are assumptions like those behind a
  // cone, whichever of the two tools asked for them
  const simulated = on("monteCarlo") || guideSimulates(toggles);
  const chances = usedChances({
    target: sliders.guideTarget ?? DEFAULT_GUIDE_TARGET,
    cut: sliders.guideCut ?? DEFAULT_GUIDE_CUT,
    raise: sliders.guideRaise ?? DEFAULT_GUIDE_RAISE,
  });
  const laneRows = (l: AssumptionLane): PdfKeyValue[] => {
    const { id, plan: p } = l;
    return [
      {
        label: `Initial Amount (${id})`,
        value: formatCurrency(l.initialAmount),
      },
      {
        // Both engines apply an annual rate X as twelve months of X/12, so the
        // figure the user typed is a NOMINAL rate and the plan compounds at
        // (1 + X/1200)^12 - 1. At 10% that is 10.47%, and it is worth 12% of
        // the ending balance over 30 years. The convention is deliberate and
        // load-bearing - DEFAULT_VOLATILITY is calibrated against it - but it
        // was documented only where developers read, so a reader reconciling
        // this report against their own spreadsheet had no way to know which
        // of the two rates the plan had used. The effective figure is printed
        // only when it differs from the entered one, so a 0% plan says "0%".
        label: `Return Rate (${id})`,
        value: effectiveRateLabel(p.projectedGain),
      },
      { label: `Years (${id})`, value: `${p.yearsOfGrowth}` },
      {
        label: `Monthly Contribution (${id})`,
        value: formatCurrency(p.monthlyContribution),
      },
      ...(p.dynamicWithdrawal
        ? dynamicWithdrawalAssumptions(
            id,
            p.dynamicWithdrawal,
            p.withdrawalTaxPct,
          )
        : [
            {
              // Says which of the two figures it is whenever they differ:
              // under a tax the slider holds spending, not the draw, and the
              // Key Metrics row on the same page prints the draw
              label: `Monthly Withdrawal (${id})`,
              value: p.withdrawalTaxPct
                ? `${formatCurrency(p.monthlyWithdrawal)} spendable`
                : formatCurrency(p.monthlyWithdrawal),
            },
            // The same figure a dynamic policy prints as "Withdrawal Rate", for
            // the lane that states its draw in dollars instead. A dollar
            // withdrawal carries no scale: $3,414/mo is prudent against one
            // balance and 9% a year against another, and only the second
            // reading answers whether the plan is drawing too hard. The report
            // had no way to say which without the reader dividing by hand.
            //
            // Stated, not judged. There is no threshold and no warning icon:
            // this app deliberately stopped labelling any figure a safe
            // withdrawal rate (see Lane.growthCoversDraw), because safety
            // depends on horizon, sequence and spending flexibility that a
            // ratio does not carry. The rows that DO answer sustainability -
            // "Runs Out" and "Chance of Running Out" - are already on the page.
            ...initialWithdrawalRateRow(l),
          ]),
      ...(p.earlyAccess
        ? [
            {
              label: `Early Draw (${id})`,
              value: `${formatCurrency(p.earlyAccess.monthlyDraw)}/mo from year ${p.earlyAccess.startYear} to year ${p.withdrawalStartYear}`,
            },
            {
              label: `Roth Contributions (${id})`,
              value: formatCurrency(p.earlyAccess.rothBasis),
            },
            {
              label: `Yearly Conversion (${id})`,
              value: `${formatCurrency(p.earlyAccess.annualConversion)}, drawn after five years`,
            },
          ]
        : []),
      ...cashflowAssumptions(id, p.cashflows),
      ...(on("fees")
        ? [{ label: `Annual Fee (${id})`, value: `${p.annualFeePct ?? 0}%` }]
        : []),
      ...(on("taxes")
        ? [
            {
              label: `Withdrawal Tax (${id})`,
              value: `${p.withdrawalTaxPct ?? 0}% of every dollar drawn`,
            },
          ]
        : []),
      ...(simulated
        ? [
            {
              // Spelled out, not "\u03c3": the report is set in one of the PDF
              // standard fonts, which hold no Greek, and the letter came out
              // of the renderer as a different character altogether
              label: `Volatility (${id})`,
              value: `${sliders[laneKey("volatility", id)] ?? DEFAULT_VOLATILITY}% (sigma)`,
            },
          ]
        : []),
    ];
  };
  return [
    ...lanes.flatMap(laneRows),
    { label: "Inflation Rate", value: `${lanes[0]?.plan.inflationPct ?? 0}%` },
    // Printed in BOTH states, unlike the tool rows above it, and the exception
    // is deliberate. Fees and Taxes off mean a quantity of zero, which the
    // withdrawal figures already show. Indexed spending off is not zero of
    // anything - it is the other model, and a materially different one:
    // holding a fixed withdrawal flat in nominal dollars rather than raising
    // it with inflation is worth about 45% of a 30-year plan's ending balance,
    // and moves ruin on a stressed plan from 20.8% to 52.7%. With the row
    // absent, the two runs printed identical withdrawal figures and a reader
    // could not tell which of them had produced the outcome beside it.
    //
    // Gated on advanced mode AND a lane actually withdrawing, because with
    // nothing going out there is no spending to index and the row would
    // describe nothing. Basic mode resolves every withdrawal to zero, so an
    // exported basic report must not claim a spending rule it never applied.
    ...(toggles.advanced && lanes.some((l) => withdraws(l.plan))
      ? [
          {
            label: "Spending",
            value: on("spendingKeepsPace")
              ? "Fixed withdrawals rise with inflation"
              : "Fixed withdrawals stay flat in nominal dollars",
          },
        ]
      : []),
    // The rate and what the verdict is worth, and deliberately not the age it
    // was worked out for: see SeppPanel for what stays on the screen
    ...(on("sepp")
      ? [
          {
            label: "SEPP Check",
            value: `Estimate at ${sliders.seppRate ?? DEFAULT_SEPP_RATE}% interest, not tax advice`,
          },
        ]
      : []),
    // What the report does NOT rest on, named once rather than left as an
    // absence for the reader to notice.
    //
    // The block's rule is that it lists settings IN FORCE, and for a quantity
    // that rule is right: a 0% fee changes no figure, and its row appearing
    // only with the tool on costs the reader nothing. Monte Carlo is not a
    // quantity. Switching it off removes the volatility, the return model, the
    // correlation, three percentiles and every chance-of-running-out row - the
    // report's whole statement about risk - and an absence of eight rows reads
    // exactly like an app that cannot model risk at all. That was the
    // complaint behind the spending row, arriving on a different set of
    // fields.
    //
    // One row rather than a "not applied" line per tool: the point is to close
    // the gap between "did not run" and "cannot run", which one sentence does.
    ...(toggles.advanced && notModelled(toggles).length > 0
      ? [
          {
            label: "Not Modelled",
            value: notModelled(toggles).join(", "),
          },
        ]
      : []),
    // What "lasting" is asked to mean, or the chances in the metrics below
    // cannot be read. A goal is part of it: see spending-guide.ts.
    ...(guideSimulates(toggles)
      ? [
          {
            label: "Spending Guide",
            value: `${chances.target}% chance of lasting and of leaving any target value; cut below ${chances.cut}%, raise above ${chances.raise}%`,
          },
        ]
      : []),
    ...(simulated
      ? [
          {
            label: "Return Model",
            value:
              toggles.returnModel === "clustered"
                ? "Clustered (bad years arrive in runs)"
                : "Independent (each year drawn on its own)",
          },
        ]
      : []),
    // The one assumption on this page the user never chose, printed for
    // exactly that reason.
    //
    // A combined 10th percentile is a claim about how two accounts fail
    // TOGETHER, and it is not reproducible from anything else on the page.
    // The engine used to draw the two lanes from unrelated markets - nobody
    // chose that either; it fell out of simulating one lane after the other -
    // and the figure it produced was not a portfolio floor but a
    // diversification artifact: on the taxed two-lane plan this suite pins,
    // the 10th percentile it printed was $146,165 where the correlated answer
    // is $0. It also moves the any-account ruin row by up to nine points,
    // downwards, because two accounts in one market run dry in the same runs.
    // A reader holding only the PDF cannot tell those two readings apart
    // without this row, which is the same argument the Volatility row above
    // is here for.
    //
    // Gated on two lanes because one account has nothing to move with - not
    // on the Monte Carlo MODE, even though individual mode never sums the two
    // and the number does no work there. This block lists settings in force,
    // not the quantities they happen to bite on; that is why Fees prints "0%".
    ...(simulated && lanes.length > 1
      ? [
          {
            label: "Account Correlation",
            value: `${LANE_CORRELATION} - both accounts move with one market, not independently`,
          },
        ]
      : []),
  ];
}
