import { describe, it, expect, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import Hub from "../InvestmentCalculatorModern";
import {
  DEFAULT_STATE,
  DEFAULT_TOGGLES,
  normalizeState,
} from "../../common/helpers/state-manager";
import type { Cashflow } from "../../common/helpers/cashflow-manager";
import type { InputValues, TogglesState } from "../../common/types/types";
import {
  BASIC_MODE_PLAN,
  DYNAMIC_POLICY_PLAN,
  FIXED_WITHDRAWAL_PLAN,
  PLAN_FIXTURES,
  ROLLOVER_PLAN,
  TAXED_SPENDING_PLAN,
  UNREACHABLE_TARGET_PLAN,
  type PlanFixture,
} from "./fixtures/plan-fixtures";

/**
 * Radix's Switch is swapped for a plain <button> that records the handler it
 * was handed, so a test can flip a toggle the way a user does: this suite runs
 * in the default node environment with no DOM and no testing-library, so there
 * is nothing to click. Everything else renders for real.
 *
 * The registry goes through vi.hoisted because vi.mock is hoisted above the
 * imports, and React is imported inside the factory for the same reason.
 */
const switches = vi.hoisted(
  () => [] as { id: string; onCheckedChange: (v: boolean) => void }[],
);

vi.mock("@radix-ui/react-switch", async () => {
  const { createElement: h } = await import("react");
  type RootProps = {
    id: string;
    checked: boolean;
    onCheckedChange: (v: boolean) => void;
    children?: unknown;
  } & Record<string, unknown>;
  return {
    Root: ({ id, checked, onCheckedChange, children, ...rest }: RootProps) => {
      switches.push({ id, onCheckedChange });
      return h(
        "button",
        {
          ...rest,
          id,
          type: "button",
          "data-state": checked ? "checked" : "unchecked",
        },
        children as never,
      );
    },
    Thumb: ({ children, ...rest }: Record<string, unknown>) =>
      h("span", rest, children as never),
  };
});

/**
 * The Radix Slider is kept EXACTLY as it renders — the real Root is still
 * what produces the markup — and only its onValueChange is recorded on the
 * way past, keyed by the accessible name its thumb carries. Replacing it
 * outright would have thrown away the rendered slider this suite also reads,
 * so the mock wraps rather than substitutes.
 *
 * This is what lets a test move a control the way a user drags it: there is
 * no DOM here to dispatch a pointer event into.
 */
const sliderControls = vi.hoisted(
  () => [] as { name: string; onValueChange: (value: number[]) => void }[],
);

vi.mock("@radix-ui/react-slider", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@radix-ui/react-slider")>();
  const { createElement: h, Children, isValidElement } = await import("react");
  type RootProps = {
    children?: import("react").ReactNode;
    onValueChange?: (value: number[]) => void;
  } & Record<string, unknown>;
  /** The aria-label of the Thumb this Root wraps; the control's own name */
  const thumbName = (children: RootProps["children"]): string | undefined => {
    for (const child of Children.toArray(children)) {
      if (!isValidElement<Record<string, unknown>>(child)) continue;
      const label = child.props["aria-label"];
      if (typeof label === "string") return label;
    }
    return undefined;
  };
  return {
    ...actual,
    Root: (props: RootProps) => {
      const name = thumbName(props.children);
      if (name !== undefined && props.onValueChange) {
        sliderControls.push({ name, onValueChange: props.onValueChange });
      }
      return h(actual.Root, props as never);
    },
  };
});

/** The spending rule is a setting of the guide, so it takes both switches */
const SHARE_OF_BALANCE = { spendingGuide: true, dynamicWithdrawal: true };

interface Overrides {
  toggles?: Partial<TogglesState>;
  sliders?: Record<string, number>;
  inputs?: Partial<InputValues>;
  cashflows?: Cashflow[];
  setSliders?: (update: unknown) => void;
  setToggles?: (update: (prev: TogglesState) => TogglesState) => void;
}

/**
 * Renders the hub and resets the control registries to this render's
 * switches and sliders.
 */
const render = ({
  toggles = {},
  sliders = {},
  inputs = {},
  cashflows = [],
  setSliders = () => {},
  setToggles = () => {},
}: Overrides = {}) => {
  switches.length = 0;
  sliderControls.length = 0;
  return renderToStaticMarkup(
    createElement(Hub, {
      theme: "gruvbox",
      setTheme: () => {},
      sliders: { ...DEFAULT_STATE.sliders, ...sliders },
      setSliders,
      inputs: { ...DEFAULT_STATE.inputs, ...inputs },
      setInputs: () => {},
      toggles: { ...DEFAULT_TOGGLES, ...toggles },
      setToggles,
      stockApiUrl: "",
      stockHoldings: [],
      setStockHoldings: () => {},
      budgetItems: [],
      setBudgetItems: () => {},
      cashflows,
      setCashflows: () => {},
      scenarios: [],
      setScenarios: () => {},
    } as never),
  );
};

/**
 * Activates the switch that the visible `label` text is bound to, which is
 * also what a click on that text does in a browser.
 */
const flipSwitchLabelled = (html: string, label: string, value: boolean) => {
  const tag = new RegExp(`<label[^>]*>${label}:</label>`).exec(html)?.[0] ?? "";
  const id = /for="([^"]+)"/.exec(tag)?.[1] ?? "";
  const control = switches.find((s) => s.id === id);
  expect(control, `no switch is bound to the "${label}" label`).toBeDefined();
  control?.onCheckedChange(value);
};

/** The `value` attribute of the input carrying `name` as its accessible name */
const inputValue = (html: string, name: string): string | undefined => {
  const tag = new RegExp(`<input[^>]*aria-label="${name}"[^>]*>`).exec(
    html,
  )?.[0];
  return tag === undefined ? undefined : /value="([^"]*)"/.exec(tag)?.[1];
};

/** The top of the slider whose thumb carries `name` as its accessible name */
const sliderMax = (html: string, name: string): string | undefined => {
  const tag = new RegExp(`<span[^>]*aria-label="${name} slider"[^>]*>`).exec(
    html,
  )?.[0];
  return tag === undefined
    ? undefined
    : /aria-valuemax="([^"]*)"/.exec(tag)?.[1];
};

/**
 * The Target Value control was once nested inside the advanced-mode block and
 * silently disappeared from basic mode. It is a core feature in every mode, so
 * its presence is pinned here.
 */
describe("Target Value control is present in every mode", () => {
  for (const [name, t] of [
    ["basic", {}],
    ["advanced (fixed withdrawals)", { advanced: true }],
    [
      "advanced + share of balance",
      { advanced: true, spendingGuide: true, dynamicWithdrawal: true },
    ],
  ] as const) {
    it(name, () => {
      const html = render({ toggles: t });
      expect(html).toContain("Target Value");
      expect(html).toMatch(/aria-label="Investment A Target Value"/);
    });
  }
});

describe("Inflated is a display toggle and nothing more", () => {
  it("moves no slider when it is flipped", () => {
    const setSliders = vi.fn<(update: unknown) => void>();
    const setToggles =
      vi.fn<(update: (prev: TogglesState) => TogglesState) => void>();
    // A goal the plan misses, which is exactly when an old handler re-solved
    // the lane and wrote the solved withdrawal back over the user's slider.
    const sliders = { targetValueA: 500_000, projectedGainA: 12 };

    const html = render({
      toggles: { advanced: true },
      sliders,
      setSliders,
      setToggles,
    });
    flipSwitchLabelled(html, "Inflated", true);

    expect(setSliders).not.toHaveBeenCalled();
    expect(setToggles).toHaveBeenCalledTimes(1);
  });

  it("writes only the toggle it names", () => {
    const setToggles =
      vi.fn<(update: (prev: TogglesState) => TogglesState) => void>();
    const before: TogglesState = { ...DEFAULT_TOGGLES, advanced: true };

    const html = render({ toggles: { advanced: true }, setToggles });
    flipSwitchLabelled(html, "Inflated", true);

    const update = setToggles.mock.calls[0]?.[0];
    expect(update?.(before)).toEqual({ ...before, showInflation: true });
  });
});

describe("rollover only lands when it fits inside lane B", () => {
  const longA = { yearsOfGrowthA: 30, yearsOfGrowthB: 10 };

  it("says so, and does not extend B, when A outlives B", () => {
    const html = render({
      toggles: { advanced: true, rollover: true },
      sliders: longA,
    });
    expect(html).toContain("cannot land");
    expect(html).toContain("Rollover Date");
    expect(html).toContain("Not applied");
    // B's Years control still describes B's plan
    expect(inputValue(html, "Investment B Years")).toBe("10");
  });

  it("says so when it lands as B ends, where the two never meet before the last day", () => {
    const note = "Rollover lands on the last day";
    const rolled = (yearsOfGrowthA: number, yearsOfGrowthB: number) =>
      render({
        toggles: { advanced: true, rollover: true },
        sliders: { yearsOfGrowthA, yearsOfGrowthB },
      });
    // Both investments open at 30 years, so this is what the switch alone does
    expect(rolled(30, 30)).toContain(note);
    // In whole months, which is what the roll is tested in
    expect(rolled(10.04, 10)).toContain(note);
    expect(rolled(20, 30)).not.toContain(note);
    expect(rolled(30, 20)).not.toContain(note);
    expect(
      render({ toggles: { advanced: true, rollover: false } }),
    ).not.toContain(note);
  });

  it("leaves B's ending balance exactly where rollover-off leaves it", () => {
    const on = render({
      toggles: { advanced: true, rollover: true },
      sliders: longA,
    });
    const off = render({ toggles: { advanced: true }, sliders: longA });
    const totals = (html: string) => [
      ...html.matchAll(/data-state="closed"[^>]*>(\$[\d,]+)</g),
    ];
    expect(totals(on)).toHaveLength(2);
    expect(totals(on)[1]?.[1]).toBe(totals(off)[1]?.[1]);
  });

  it("applies the roll when A finishes within B's horizon", () => {
    const html = render({
      toggles: { advanced: true, rollover: true },
      sliders: { yearsOfGrowthA: 10, yearsOfGrowthB: 30 },
    });
    expect(html).not.toContain("cannot land");
    expect(html).not.toContain("Not applied");
  });
});

describe("dependent year controls are clamped to the horizon", () => {
  it("shows the stop and start years the plan actually uses", () => {
    const html = render({
      toggles: { advanced: true },
      sliders: {
        yearsOfGrowthA: 10,
        contributionStopYearA: 30,
        withdrawalStartYearA: 25,
      },
    });
    expect(inputValue(html, "Investment A Contribution Stop Year")).toBe("10");
    expect(inputValue(html, "Investment A Withdrawal Start Year")).toBe("10");
  });
});

describe("tools are advanced-mode only", () => {
  const allOn = {
    portfolio: true,
    fire: true,
    scenarios: true,
    budget: true,
    cashflows: true,
    monteCarlo: true,
    fees: true,
  };

  it("renders no tool panel in basic mode even with every tool toggled on", () => {
    const html = render({ toggles: { advanced: false, ...allOn } });
    for (const panel of [
      "Portfolio Capital Preservation",
      "FIRE Calculator",
      "Scenario Snapshots",
      "Monthly Budget",
      "Cashflows",
      "Volatility",
      "Fees Paid",
    ]) {
      expect(html).not.toContain(panel);
    }
  });

  it("resolves the Monte Carlo mode to off in basic mode", () => {
    // No simulation ran, so the percentile rows the bands feed are absent
    const html = render({ toggles: { advanced: false, monteCarlo: true } });
    expect(html).not.toContain("Median Outcome");
    expect(html).not.toContain("Percentile");
  });

  it("renders the panels once Advanced is on", () => {
    const html = render({ toggles: { advanced: true, ...allOn } });
    expect(html).toContain("FIRE Calculator");
    expect(html).toContain("Scenario Snapshots");
    expect(html).toContain("Monthly Budget");
    expect(html).toContain("Add Income");
    expect(html).toContain("Volatility A");
  });
});

describe("the info panel labels what it measures", () => {
  it("names the percentile, not the decile, on the Monte Carlo rows", () => {
    const html = render({ toggles: { advanced: true, monteCarlo: true } });
    expect(html).toContain("90th Percentile");
    expect(html).toContain("10th Percentile");
    expect(html).toContain("1 in 10 end above");
    expect(html).toContain("1 in 10 end below");
    expect(html).not.toContain("Best 10%");
    expect(html).not.toContain("Worst 10%");
  });

  it("does not call a gross-growth heuristic a safe withdrawal", () => {
    const html = render({ toggles: { advanced: true } });
    expect(html).not.toContain("Safe Withdrawal");
    expect(html).toContain("Growth covers draw from");
  });
});

describe("the totals box is the popover trigger", () => {
  it("puts no div inside a button", () => {
    const html = render({ toggles: { advanced: true } });
    expect(html).not.toMatch(/<button[^>]*>\s*<div/);
  });
});

/* ==================================================
 * Golden plans
 *
 * Everything above pins a RULE. This section pins the
 * NUMBERS: five whole plans (fixtures/plan-fixtures.ts)
 * rendered end to end, with every figure the Info panel
 * prints compared against an exact expected value.
 *
 * It exists because all of the hub's engine-to-UI wiring
 * - buildLane, buildLanes, targetSolvesWithdrawal, the Monte Carlo
 * orchestration, laneRows and mcRows - is private to
 * InvestmentCalculatorModern.tsx and can only be reached
 * through rendered output. A refactor that moves those
 * parts into their own modules is a large mechanical
 * change, and the failure it can hide is not a crash: it
 * is one displayed number quietly becoming a different
 * number. So the assertions are exact values, never
 * snapshots. A snapshot goes green on any `-u` run, which
 * is precisely the failure mode this suite exists to
 * prevent.
 *
 * Two shapes in the panel are clock-dependent, and only
 * those two are rewritten before comparison (see
 * `relative`): a full date becomes its whole-month offset
 * from today, and a leading calendar year becomes its
 * offset in years. The OFFSET is the assertion - the
 * arithmetic that produced the date is pinned, the day
 * the suite happens to run is not.
 * ================================================== */

const escapeRegExp = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Undoes the five entities renderToStaticMarkup escapes */
const decodeEntities = (text: string) =>
  text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");

/** The value column of the Info-panel row whose label column reads `label` */
const infoValue = (html: string, label: string): string | undefined => {
  const match = new RegExp(
    `<span>${escapeRegExp(label)}:</span><span>([^<]*)</span>`,
  ).exec(html);
  return match === null ? undefined : decodeEntities(match[1]);
};

/** Every Info-panel row label, in the order the panel prints them */
const infoLabels = (html: string): string[] =>
  [...html.matchAll(/<span>([^<]*):<\/span><span>/g)].map((m) =>
    decodeEntities(m[1]),
  );

/** The ending balance in each lane's totals box, in render order */
const endingBalances = (html: string): string[] =>
  [...html.matchAll(/data-state="closed"[^>]*>(\$[\d,]+)</g)].map((m) => m[1]);

/**
 * Months between two dates by calendar month, computed here rather than
 * imported so the expected offset is arrived at independently of the
 * date-fns call the panel itself makes.
 */
const monthsBetween = (later: Date, earlier: Date) =>
  (later.getFullYear() - earlier.getFullYear()) * 12 +
  (later.getMonth() - earlier.getMonth());

/** The shape `Date.prototype.toDateString()` produces, e.g. "Wed Sep 03 2036" */
const DATE_STRING = /^[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}$/;

/**
 * Rewrites the two clock-dependent value shapes as offsets from today.
 *
 * A trailing parenthesised qualifier is split off first and put back after.
 * "Runs Out" names the engine it came from - "(plan line)" - because in an
 * exported PDF it lands in one flat list beside a simulated ruin percentage;
 * without this split the whole value stopped matching DATE_STRING and the
 * golden tables filled up with raw, clock-dependent dates.
 */
const relative = (value: string, today: Date): string => {
  const qualified = /^(.*?) (\([^()]*\))$/.exec(value);
  if (qualified !== null) {
    return `${relative(qualified[1], today)} ${qualified[2]}`;
  }
  if (DATE_STRING.test(value))
    return `+${monthsBetween(new Date(value), today)} mo`;
  const year = /^(\d{4})\b/.exec(value);
  return year === null
    ? value
    : `+${Number(year[1]) - today.getFullYear()} yr${value.slice(4)}`;
};

/** Every Info-panel row as a label -> value table, dates made relative */
const infoTable = (html: string): Record<string, string> => {
  const today = new Date();
  return Object.fromEntries(
    infoLabels(html).map((label) => [
      label,
      relative(infoValue(html, label) ?? "(row not found)", today),
    ]),
  );
};

/** Renders one whole plan the way App does: normalizeState, then the hub */
const renderPlan = (fixture: PlanFixture, overrides: Overrides = {}) => {
  const state = normalizeState(fixture.state);
  return render({
    sliders: state.sliders,
    inputs: state.inputs,
    toggles: state.toggles,
    ...overrides,
  });
};

/** Drags the control whose thumb carries `name`, as a pointer drag would */
const dragSliderNamed = (name: string, value: number) => {
  const control = sliderControls.find((c) => c.name === `${name} slider`);
  expect(control, `no slider is labelled "${name}"`).toBeDefined();
  control?.onValueChange([value]);
};

/** One plan and every figure it must produce */
interface GoldenPlan {
  fixture: PlanFixture;
  /** The ending balance box of each rendered lane, in order */
  totals: string[];
  /** What each lane's Target Value box shows; undefined = lane not rendered */
  targets: [string | undefined, string | undefined];
  /**
   * The top of each lane's Target Value slider: the lane's own no-withdrawal
   * balance where the target solves the withdrawal, its projection elsewhere.
   * It was once the balance at a 30% return and a $5,000 contribution, so it
   * is pinned here.
   */
  spans: [string | undefined, string | undefined];
  /** Every Info-panel row, in order, with its exact value */
  info: Record<string, string>;
}

const GOLDEN_PLANS: GoldenPlan[] = [
  {
    fixture: BASIC_MODE_PLAN,
    // $100,000 compounding at 8% for 20 years and nothing else. The stored
    // $1,000 contribution, $500 withdrawal and 1% fee would each move this
    // figure; basic mode resolves all three to nothing, so none of them do.
    totals: ["$492,680"],
    targets: ["", undefined],
    // Basic mode: the slider spans the projection itself
    spans: ["492680", undefined],
    info: {
      "(A) Target Reached": "N/A",
      // Rollover is stored ON, but a tool is advanced-only, so it is not
      // "Not applied" (which means the roll was tried and did not fit) - it
      // is not part of this plan at all
      "Rollover Date": "N/A",
      "Rollover Amount": "N/A",
      "Inflation Rate": "2.5%",
    },
  },
  {
    fixture: FIXED_WITHDRAWAL_PLAN,
    totals: ["$1,070,067", "$0"],
    targets: ["500000", ""],
    // Each lane's own balance with its withdrawal set to 0
    spans: ["2055874", "206426"],
    info: {
      "(A) Withdrawal Start": "+120 mo",
      "(A) Contributions End": "+120 mo",
      "(A) Runs Out": "Not within horizon (plan line)",
      "(A) Target Reached": "+9 yr (yr 9)",
      // Gross growth first covers the first year's $24,000 draw in year 4
      "(A) Growth covers draw from": "+4 yr ($2,050/mo gross, nominal)",
      "(A) Fees Paid": "$95,962",
      "(B) Withdrawal Start": "+0 mo",
      // B stores no stop year, so contributions run to its whole horizon
      "(B) Contributions End": "N/A", // was a horizon-end date for a lane contributing $0
      // $80,000 drawn at $1,500/mo does not last five years
      "(B) Runs Out": "+59 mo (plan line)",
      "(B) Target Reached": "N/A",
      "(B) Growth covers draw from": "Not within horizon",
      "(B) Fees Paid": "$509",
      "Rollover Date": "N/A",
      "Rollover Amount": "N/A",
      "Inflation Rate": "2.5%",
      // Individual mode, so each lane gets its own bands off one shared
      // random stream. The fixed seed is what makes these exact.
      // Individual mode, so each lane has its own band set and its own risk
      // row: the label already named the account it measured here, and the
      // figures moved only because the simulation now runs 2,000 paths under
      // the clustered market rather than 500 under the independent one
      "(A) Median Outcome": "$1,040,094",
      "(A) 90th Percentile": "$3,048,119 (1 in 10 end above)",
      "(A) 10th Percentile": "$100,838 (1 in 10 end below)",
      "(A) Chance of Running Out": "6%",
      "(B) Median Outcome": "$0",
      "(B) 90th Percentile": "$0 (1 in 10 end above)",
      "(B) 10th Percentile": "$0 (100% end with nothing)",
      "(B) Chance of Running Out": "100%",
    },
  },
  {
    fixture: DYNAMIC_POLICY_PLAN,
    // Today's dollars: $600,000 growing at 6% while 5% a year is drawn ends
    // near $770,000 nominal, which 25 years of 3% inflation deflates to this
    totals: ["$367,704", "$192,787"],
    targets: ["", ""],
    // A share-of-balance rule replaces the fixed withdrawal, so the target
    // moves nothing and the slider spans the projection
    spans: ["367704", "192787"],
    info: {
      "(A) Withdrawal Start": "+0 mo",
      "(A) Contributions End": "N/A", // was a horizon-end date for a lane contributing $0
      "(A) Runs Out": "Not within horizon (plan line)",
      // 5% of $600,000 is $2,500/mo on day one, and the top of the range is
      // above the stored $3,000 ceiling because both limits are indexed
      "(A) Withdrawal":
        "$2,500–$3,176/mo drawn nominal (5% of balance, floor and ceiling indexed)",
      "(A) Target Reached": "N/A",
      // Nominal, not the displayed real track: 6% of the year-1 NOMINAL
      // balance is $3,030/mo. Reading `y` here would report a deflated
      // balance against a nominal draw and answer a later year.
      "(A) Growth covers draw from": "+1 yr ($3,030/mo gross, nominal)",
      "(B) Withdrawal Start": "+60 mo",
      "(B) Contributions End": "N/A", // was a horizon-end date for a lane contributing $0
      "(B) Runs Out": "Not within horizon (plan line)",
      "(B) Withdrawal":
        "$899–$1,319/mo drawn nominal (4% of balance, floor and ceiling indexed)",
      "(B) Target Reached": "N/A",
      "(B) Growth covers draw from": "+1 yr ($1,061/mo gross, nominal)",
      "Rollover Date": "N/A",
      "Rollover Amount": "N/A",
      "Inflation Rate": "3%",
      // The three percentile rows describe the SUMMED portfolio and say so.
      // All three moved when the two lanes stopped being independent markets
      // (see LANE_CORRELATION): the 10th percentile fell from $289,303 and
      // the 90th rose from $1,190,193, because summing two uncorrelated
      // accounts was averaging away a spread that does not average away for
      // one household holding both.
      "(A+B) Median Outcome": "$575,649",
      "(A+B) 90th Percentile": "$1,298,220 (1 in 10 end above)",
      "(A+B) 10th Percentile": "$205,177 (1 in 10 end below)",
      // ...and the risk rows describe ACCOUNTS, which is a different pool.
      // One row used to carry the "(A+B)" label for the any-account figure,
      // so a reader took "1% chance of running out" as a statement about the
      // $205,177 above it. It never was: here A alone carries 1%, B carries
      // 2%, and the chance that EITHER runs dry is 3% - a figure that belongs
      // to neither account and to no percentile on screen.
      //
      // A's own figure is untouched by the correlation and B's moved by
      // sampling alone; what fell from 4% to 3% is the UNION, because two
      // accounts in one market run dry in the same runs rather than in
      // different ones.
      "(A) Chance of Running Out": "1%",
      "(B) Chance of Running Out": "2%",
      "(A or B) Chance of Running Out": "3% (either account, not the total)",
    },
  },
  {
    fixture: ROLLOVER_PLAN,
    // B's $2,325,482 is $60,000 of its own plus $250/mo for 30 years plus
    // A's whole $517,111 compounding at 6% for the remaining 20. Drop the
    // injection and B ends near $613,000.
    totals: ["$517,111", "$2,325,482"],
    targets: ["", ""],
    // Neither lane withdraws, so the no-withdrawal balance is the projection
    spans: ["517111", "2325482"],
    info: {
      "(A) Withdrawal Start": "N/A",
      "(A) Contributions End": "+120 mo",
      "(A) Runs Out": "N/A",
      "(A) Target Reached": "N/A",
      "(A) Growth covers draw from": "N/A",
      "(B) Withdrawal Start": "N/A",
      "(B) Contributions End": "+360 mo",
      "(B) Runs Out": "N/A",
      "(B) Target Reached": "N/A",
      "(B) Growth covers draw from": "N/A",
      // A finishes inside B's horizon, so the roll lands: the date is A's
      // finish and the amount is A's own ending balance
      "Rollover Date": "+120 mo",
      "Rollover Amount": "$517,111",
      "Inflation Rate": "2.5%",
      // Rollover mode outranks the Monte Carlo mode switch, and its bands
      // describe the whole portfolio rather than either lane
      // The rolled AMOUNT above is A's deterministic ending balance and did
      // not move; these three are the simulated portfolio, and they did, for
      // the reason LANE_CORRELATION gives
      "(Portfolio) Median Outcome": "$2,312,094",
      "(Portfolio) 90th Percentile": "$4,935,264 (1 in 10 end above)",
      "(Portfolio) 10th Percentile": "$1,069,168 (1 in 10 end below)",
      // No "Chance of Running Out": nothing here ever withdraws
    },
  },
  {
    fixture: UNREACHABLE_TARGET_PLAN,
    totals: ["$31,667", "$67,816"],
    // The stored goal is $100,000,000 and the control shows exactly that: a
    // goal the plan misses is still the goal. It used to show $85,984,731,
    // the balance a 30% return and a $5,000 contribution would have reached
    targets: ["100000000", ""],
    // The slider ends at the plan's own no-withdrawal balance, not at the
    // $85,984,731 a 30% return and a $5,000 contribution would reach; the
    // goal sits far past its end
    spans: ["205761", "67816"],
    info: {
      "(A) Withdrawal Start": "+120 mo",
      // No stop year is stored, so contributions run to the whole horizon
      "(A) Contributions End": "+240 mo",
      "(A) Runs Out": "Not within horizon (plan line)",
      "(A) Target Reached": "> 20 yrs",
      "(A) Growth covers draw from": "Not within horizon",
      "(B) Withdrawal Start": "N/A",
      "(B) Contributions End": "N/A", // was a horizon-end date for a lane contributing $0
      "(B) Runs Out": "N/A",
      "(B) Target Reached": "N/A",
      "(B) Growth covers draw from": "N/A",
      "Rollover Date": "N/A",
      "Rollover Amount": "N/A",
      "Inflation Rate": "2.5%",
    },
  },
];

GOLDEN_PLANS.push({
  fixture: TAXED_SPENDING_PLAN,
  totals: ["$964,102", "$705,080"],
  targets: ["", ""],
  spans: ["4580334", "1717625"],
  info: {
    "(A) Withdrawal Start": "+0 mo",
    "(A) Contributions End": "N/A", // was a horizon-end date for a lane contributing $0
    "(A) Runs Out": "Not within horizon (plan line)",
    // $2,500 of spending at a 25% rate costs the portfolio $3,333 on day one,
    // and $6,962 by year 25 because the same basket costs more then. The
    // slider shows $2,500 and would show $2,500 for ever; without this row
    // neither of the other two figures appears anywhere on screen.
    "(A) Withdrawal":
      "$3,333–$6,962/mo drawn nominal ($2,500/mo spendable, indexed)",
    "(A) Target Reached": "N/A",
    "(A) Growth covers draw from": "+1 yr ($4,758/mo gross, nominal)",
    "(B) Withdrawal Start": "+0 mo",
    "(B) Contributions End": "N/A", // was a horizon-end date for a lane contributing $0
    "(B) Runs Out": "Not within horizon (plan line)",
    "(B) Withdrawal":
      "$933–$1,949/mo drawn nominal ($700/mo spendable, indexed)",
    "(B) Target Reached": "N/A",
    "(B) Growth covers draw from": "+1 yr ($1,807/mo gross, nominal)",
    "Rollover Date": "N/A",
    "Rollover Amount": "N/A",
    "Inflation Rate": "3%",
    // The whole reason this change set exists, in five rows. The three
    // percentiles describe the SUMMED portfolio while the three risk rows
    // describe the ACCOUNTS inside it, one of which is dry in 34% of runs.
    // Read as one pool they say "the bad case still leaves me something and
    // there is a 36% chance of trouble", which is two different pots
    // described as one.
    //
    // This plan is also the sharpest measurement of the independence defect
    // LANE_CORRELATION fixed. The 10th percentile printed here used to be a
    // positive $146,165: a floor manufactured by summing two accounts drawn
    // from unrelated markets. Correlate them and it is $0 - one run in ten
    // ends with nothing - and no wording could have rescued the old figure,
    // because it was not a floor, it was a diversification artifact.
    "(A+B) Median Outcome": "$1,608,359",
    "(A+B) 90th Percentile": "$9,727,992 (1 in 10 end above)",
    // Two fixes meeting. Correlating the accounts took this from a
    // $146,165 "floor" to $0 - the floor was a diversification artifact of
    // summing two accounts drawn from unrelated markets - and a P10 pinned
    // to zero no longer claims "1 in 10 end below" when 15% end with
    // nothing. The 15% is the share whose TWO accounts are both empty at the
    // horizon; it read 36% while it borrowed the either-account figure below.
    "(A+B) 10th Percentile": "$0 (15% end with nothing)",
    // 36% is still strictly inside max(34, 16) and min(100, 34 + 16): the
    // any-account figure is a union, never a maximum and never a sum. It fell
    // from 45% for the same reason the percentiles moved - the two accounts
    // now fail in the SAME runs - while A's own figure did not move at all
    // and B's moved by one point of sampling.
    "(A) Chance of Running Out": "34%",
    "(B) Chance of Running Out": "16%",
    "(A or B) Chance of Running Out": "36% (either account, not the total)",
  },
});

describe("golden plans render exact figures", () => {
  it("covers every fixture the plan file exports", () => {
    // A fixture with no golden numbers beside it is a plan nobody is
    // checking, which is the one thing this suite cannot afford
    expect(GOLDEN_PLANS.map((g) => g.fixture)).toEqual([...PLAN_FIXTURES]);
  });

  for (const { fixture, totals, targets, spans, info } of GOLDEN_PLANS) {
    describe(fixture.name, () => {
      // One render per plan: these are pure functions of the fixture, and a
      // Monte Carlo plan pays for all of its simulations each time
      const html = renderPlan(fixture);
      // Every failure here says which wiring rule the fixture was holding
      // still, so the number that moved comes with the reason it mattered
      const why = fixture.pins;

      it("ends each lane on the balance the plan reaches", () => {
        expect(endingBalances(html), why).toEqual(totals);
      });

      it("shows each lane's target as the control stores it", () => {
        expect(
          [
            inputValue(html, "Investment A Target Value"),
            inputValue(html, "Investment B Target Value"),
          ],
          why,
        ).toEqual(targets);
      });

      it("spans each lane's target slider over its own reachable range", () => {
        expect(
          [
            sliderMax(html, "Investment A Target Value"),
            sliderMax(html, "Investment B Target Value"),
          ],
          why,
        ).toEqual(spans);
      });

      it("prints every info row with the value it measured", () => {
        expect(infoTable(html), why).toEqual(info);
      });

      it("prints those rows, and only those, in this order", () => {
        expect(infoLabels(html)).toEqual(Object.keys(info));
      });
    });
  }
});

/** Every info row on screen, which is also the PDF's Key Metrics list */
const infoRows = (html: string): Record<string, string | undefined> =>
  Object.fromEntries(
    infoLabels(html).map((label) => [label, infoValue(html, label)]),
  );

describe("the plan says what its line leaves out", () => {
  const spending = { monthlyWithdrawalA: 500, yearsOfGrowthA: 20 };

  it("prints the caveats above the chart until both tools are on", () => {
    const html = render({ toggles: { advanced: true }, sliders: spending });
    const note = html.indexOf("What this projection leaves out");
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(html.indexOf("Investment Growth Projection"));
    expect(
      render({
        toggles: { advanced: true, monteCarlo: true, spendingKeepsPace: true },
        sliders: spending,
      }),
    ).not.toContain("What this projection leaves out");
  });
});

describe("SEPP Limit", () => {
  const html = render({
    toggles: { advanced: true, sepp: true },
    inputs: { currentAmountA: "300000" },
    sliders: {
      monthlyWithdrawalA: 3000,
      yearsOfGrowthA: 20,
      fireCurrentAge: 47,
    },
  });

  it("shows the limit, the balance it would take and the years to run", () => {
    // Worked out from the notice's method outside this codebase: 6.1115% of
    // the balance a year at 47 and 5%, or $1,527.88 a month
    expect(html).toContain("could pay at most about $1,527");
    expect(html).toContain("at 5% interest");
    expect(html).toContain("stay level for about 12.5 years, until you reach");
    expect(html).toContain("Investment B needs no SEPP");
  });

  it("gives the exported rows the verdict and none of the figures", () => {
    // These rows ARE the PDF's Key Metrics. A limit beside a balance and a
    // rate can be solved for the age, so the report gets neither
    const rows = infoRows(html);
    expect(rows["(A) SEPP Check"]).toBe("Above the estimated limit");
    expect(rows["(B) SEPP Check"]).toBeUndefined();
    expect(Object.values(rows).join(" ")).not.toMatch(/1,527|12\.5|\b47\b/);
  });
});

describe("Early Access", () => {
  const early = (sliders: Record<string, number>) =>
    render({
      toggles: { advanced: true, earlyAccess: true },
      inputs: { currentAmountB: "200000" },
      sliders: { yearsOfGrowthB: 30, ...sliders },
    });

  it("reports what it paid and when it first could not", () => {
    const rows = infoRows(
      early({ withdrawalStartYearB: 10, earlyDrawB: 500, rothBasisB: 12000 }),
    );
    expect(rows["(B) Early Draws"]).toBe("$500/mo drawn nominal");
    expect(rows["(B) Early Draws Fall Short"]).toMatch(/^From .*plan line/);
    // Taking money out early is taking money out: it can run dry
    expect(rows["(B) Runs Out"]).toBe("Not within horizon (plan line)");
    expect(rows["(A) Early Draws"]).toBeUndefined();
  });

  it("explains itself instead of showing controls that cannot do anything", () => {
    const html = early({ withdrawalStartYearB: 0, earlyDrawB: 500 });
    expect(html).toContain("so there are none to cover");
    expect(inputValue(html, "Investment B Early Draw")).toBeUndefined();
  });
});

describe("Cashflows", () => {
  const pension: Cashflow = {
    id: "p",
    name: "Acme pension",
    kind: "income",
    lane: "A",
    amount: 1_500,
    startYear: 5,
  };
  const dated = (cashflows: Cashflow[]) =>
    render({
      toggles: { advanced: true, cashflows: true },
      inputs: { currentAmountA: "600000" },
      sliders: { monthlyWithdrawalA: 4_000, yearsOfGrowthA: 10 },
      cashflows,
    });

  it("says what the account sells once income pays for the rest", () => {
    const rows = infoRows(dated([pension]));
    expect(rows["(A) Withdrawal"]).toBe(
      "$2,500–$4,000/mo drawn nominal ($4,000/mo spendable, net of income)",
    );
    // Five years of $1,500 a month
    expect(rows["(A) Cashflows"]).toBe("$90,000 in (nominal, whole plan)");
    expect(rows["(B) Cashflows"]).toBeUndefined();
  });

  it("says the account sells nothing in a month that income covers", () => {
    // It rises past $4,000 in year 8, and the month before it does the account
    // still sells a few dollars: that is not the least it ever sells
    const rising = { ...pension, amount: 3_300, indexed: true };
    expect(infoRows(dated([rising]))["(A) Withdrawal"]).toBe(
      "$0–$4,000/mo drawn nominal ($4,000/mo spendable, net of income)",
    );
  });

  it("dates the first withdrawal when the account first pays one", () => {
    // Six years of income that covers it, from today
    const rows = infoTable(
      dated([{ ...pension, amount: 4_000, startYear: 0, endYear: 6 }]),
    );
    expect(rows["(A) Withdrawal Start"]).toBe("+72 mo");
    expect(infoTable(dated([]))["(A) Withdrawal Start"]).toBe("+0 mo");
  });

  it("keeps the names out of the rows, which are the report's metrics", () => {
    const html = dated([pension]);
    expect(html).toContain("Acme pension");
    expect(JSON.stringify(infoRows(html))).not.toContain("Acme");
  });

  it("says so beside an item that can never be paid", () => {
    expect(dated([pension])).not.toContain("Never paid");
    const late = dated([{ ...pension, startYear: 12 }]);
    expect(late).toContain("Never paid: Investment A ends after 10 years.");
    expect(infoRows(late)["(A) Cashflows"]).toBeUndefined();
    expect(dated([{ ...pension, startYear: 5, endYear: 3 }])).toContain(
      "Never paid: it ends before it starts.",
    );
  });
});

describe("Spending Guide", () => {
  const spending = {
    monthlyWithdrawalA: 3_000,
    yearsOfGrowthA: 30,
    projectedGainA: 7,
  };
  const guided = (
    toggles: Partial<TogglesState> = {},
    more: Omit<Overrides, "toggles"> = {},
  ) =>
    render({
      toggles: { advanced: true, spendingGuide: true, ...toggles },
      inputs: { currentAmountA: "1000000" },
      ...more,
      sliders: { ...spending, ...more.sliders },
    });
  /** The page's text as it is read, tags and entities gone */
  const text = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, ""));

  it("agrees with the risk row beside it about the same withdrawal", () => {
    const html = guided({ monteCarlo: true });
    const risk = /^(\d+)%$/.exec(
      infoValue(html, "(A) Chance of Running Out") ?? "",
    )?.[1];
    expect(risk).toBeDefined();
    expect(text(html)).toContain(
      `$3,000 a month lasts to the end of its 30 years in ${100 - Number(risk)}% of simulated markets`,
    );
  });

  it("offers the withdrawal, and writes it only when its button is pressed", () => {
    // The figure is on the button, and on no slider until then
    const setSliders = vi.fn<(update: unknown) => void>();
    const html = guided({}, { setSliders });
    const offered = /Set A to \$([\d,]+)</.exec(html)?.[1].replace(",", "");
    expect(setSliders).not.toHaveBeenCalled();
    expect(inputValue(html, "Investment A Monthly Withdrawal")).toBe("3000");
    // Once it is set there is nothing left to press, and it says so
    const set = guided(
      {},
      { sliders: { monthlyWithdrawalA: Number(offered) } },
    );
    expect(set).not.toContain("Set A to");
    expect(text(set)).toContain("That is the most that does in 90%.");
  });

  it("shows the markets it simulates, and nothing about a cone it does not draw", () => {
    const html = guided();
    expect(html).toContain("Volatility A");
    expect(html).toContain("Return model");
    expect(html).not.toContain("Monte Carlo mode");
    expect(html).not.toContain("Median Outcome");
  });

  it("says when to act at once, and when there is room", () => {
    expect(
      text(guided({}, { sliders: { monthlyWithdrawalA: 6_000 } })),
    ).toContain("That is under your 80% line, so cut it now.");
    expect(
      text(guided({}, { sliders: { monthlyWithdrawalA: 500 } })),
    ).toContain("That is over your 95% line, so there is room now.");
  });

  it("counts leaving the Target Value as part of lasting", () => {
    expect(text(guided({}, { sliders: { targetValueA: 750_000 } }))).toContain(
      "$3,000 a month lasts to the end of its 30 years and leaves $750,000 in ",
    );
  });

  it("leaves the target slider setting the withdrawal, and says how likely that is", () => {
    const setSliders = vi.fn<(update: unknown) => void>();
    guided({}, { setSliders });
    dragSliderNamed("Investment A Target Value", 750_000);
    const update = setSliders.mock.calls[0]?.[0] as (
      prev: Record<string, number>,
    ) => Record<string, number>;
    const { monthlyWithdrawalA, targetValueA } = update({ ...spending });
    expect(targetValueA).toBe(750_000);
    // What the plan line can pay and still end there, which is more than most
    // simulated markets can: the two tools answer different questions
    expect(monthlyWithdrawalA).toBeGreaterThan(5_500);
    const html = text(
      guided({}, { sliders: { monthlyWithdrawalA, targetValueA } }),
    );
    expect(html).toContain(
      `$${monthlyWithdrawalA.toLocaleString("en-US")} a month lasts to the end of its 30 years and leaves $750,000 in `,
    );
    expect(html).toContain("That is under your 80% line, so cut it now.");
  });

  it("puts the rule's own changes in dollars, and simulates nothing for it", () => {
    const html = guided(
      { dynamicWithdrawal: true },
      { sliders: { withdrawalRateA: 6, guardrailWidthA: 20 } },
    );
    // $5,000 at first, and a fifth either way of it at 6%
    expect(text(html)).toContain(
      "Investment A pays 6% of its balance a year, $5,000 a month to spend at first. It is left alone while it stands within 20% of that share. At the first review: below $833,000, cut to $4,170 or less. Above $1,250,000, raised to $6,250 or more.",
    );
    expect(html).not.toContain("Volatility A");
    expect(html).not.toContain("Chance of Lasting");
    expect(inputValue(html, "Investment A Guardrail Width \\(%\\)")).toBe("20");
  });

  it("is where the spending rule is switched", () => {
    const setToggles =
      vi.fn<(update: (prev: TogglesState) => TogglesState) => void>();
    flipSwitchLabelled(guided({}, { setToggles }), "Spending rule", true);
    const before = { ...DEFAULT_TOGGLES, advanced: true, spendingGuide: true };
    expect(setToggles.mock.calls[0]?.[0](before)).toEqual({
      ...before,
      dynamicWithdrawal: true,
    });
  });
});

describe("every switch says what it does", () => {
  /**
   * A toggle's name is not its meaning. "Indexed Spending" reads as a display
   * option and is worth about 45% of a 30-year plan's ending balance; "Return
   * model" names two words that mean nothing without the sentence behind them.
   * Each switch carries an info button, and this is what stops a new one
   * shipping without one.
   */
  const hintNames = (html: string) =>
    [...html.matchAll(/aria-label="What ([^"]+) does"/g)].map((m) => m[1]);

  it("gives every toggle on screen an info button", () => {
    const html = render({
      toggles: { advanced: true, monteCarlo: true },
    });
    expect(hintNames(html)).toEqual([
      "Advanced",
      "Inflated",
      "Rollover",
      "Fees",
      "Portfolio",
      "Monte Carlo",
      "FIRE",
      "Scenarios",
      "Budget",
      "Cashflows",
      "Spending Guide",
      "Taxes",
      "Indexed Spending",
      "SEPP Limit",
      "Early Access",
      "Return model",
      "Monte Carlo mode",
    ]);
  });

  it("hides the tool hints with the tools, and keeps the core two", () => {
    // Basic mode has no tool switches to explain, so it has no buttons for
    // them either - a hint for a control that is not on screen is clutter
    expect(hintNames(render())).toEqual(["Advanced", "Inflated"]);
  });

  it("puts the button outside the label, so it cannot flip the switch", () => {
    // A <button> nested in a <label> activates the labelled control when it is
    // clicked, which would make asking what a toggle does turn it on
    const html = render({ toggles: { advanced: true } });
    expect(/<label[^>]*>[^<]*<button/.test(html)).toBe(false);
  });

  it("keeps the hint text out of the page until it is asked for", () => {
    // Radix portals a closed popover, so fourteen sentences cost the reader
    // nothing until one is opened - and cost a screen reader nothing either
    const html = render({ toggles: { advanced: true } });
    expect(html).not.toContain("Rolls A's ending balance into B");
    // Asserted against text that is really in the hints, so rewording one
    // fails this rather than quietly making it vacuous
    expect(hintNames(html)).toContain("Rollover");
  });
});

describe("basic mode runs none of the tools its plan has switched on", () => {
  // Every tool toggle in this fixture is stored ON, so what is missing below
  // is missing because isTool gated it, not because nobody asked for it
  const html = renderPlan(BASIC_MODE_PLAN);

  it("draws no lane B", () => {
    expect(inputValue(html, "Investment B Current Amount")).toBeUndefined();
    expect(endingBalances(html)).toHaveLength(1);
  });

  it("draws no tool panel", () => {
    for (const panel of [
      "Portfolio Capital Preservation",
      "FIRE Calculator",
      "Scenario Snapshots",
      "Monthly Budget",
      "Volatility A",
    ]) {
      expect(html).not.toContain(panel);
    }
  });

  it("runs no simulation", () => {
    expect(html).not.toContain("Median Outcome");
  });
});

describe("a small but real chance of running out is not rounded to zero", () => {
  /*
   * The same plan as FIXED_WITHDRAWAL_PLAN with lane A drawing $1,000/mo
   * instead of $2,000: a handful of the paths still fail, so the honest
   * answer is a fraction of a percent rather than the "0%" that reads as
   * impossible. At $2,000 the same row reads "6%", so the branch is
   * exercised from both sides.
   */
  const state = normalizeState(FIXED_WITHDRAWAL_PLAN.state);
  const html = renderPlan(FIXED_WITHDRAWAL_PLAN, {
    sliders: { ...state.sliders, monthlyWithdrawalA: 1000 },
  });

  it("says <1% rather than 0%", () => {
    expect(infoValue(html, "(A) Chance of Running Out")).toBe("<1%");
  });

  it("still reports the plan's own ending balance", () => {
    expect(endingBalances(html)[0]).toBe("$1,562,970");
  });
});

/*
 * The "(capped)" annotation is derived from the lane on every render, so a
 * static render of the sliders a solve stored shows it. It is pinned below
 * along with the rest of what the solve decided, which is the part a
 * refactor would break: which sliders the update touches, the lane it
 * touches them on, and the goal it stores.
 */

/** Drags lane A's Target Value and returns the slider update the hub wrote */
const dragTarget = (fixture: PlanFixture, target: number) => {
  const setSliders = vi.fn<(update: unknown) => void>();
  const before = normalizeState(fixture.state).sliders as Record<
    string,
    number
  >;
  renderPlan(fixture, { setSliders });
  dragSliderNamed("Investment A Target Value", target);
  expect(setSliders).toHaveBeenCalledTimes(1);

  const update = setSliders.mock.calls[0]?.[0] as (
    prev: Record<string, number>,
  ) => Record<string, number>;
  const after = update(before);
  const changed = Object.fromEntries(
    Object.entries(after).filter(([key, value]) => before[key] !== value),
  );
  return { before, after, changed };
};

describe("solving for an unreachable target", () => {
  const { after, changed } = dragTarget(UNREACHABLE_TARGET_PLAN, 90_000_000);

  it("writes the goal as asked and zeroes the withdrawal, nothing more", () => {
    expect(changed).toEqual({
      // The one input a target may move, at the bound that helps most
      monthlyWithdrawalA: 0,
      // The $90,000,000 that was asked for, not the balance the plan reaches.
      // The $200 contribution and 7% return are the user's own and survive.
      targetValueA: 90_000_000,
    });
  });

  it("stores exactly what the Target Value control shows", () => {
    // Display and store agree; the goal itself is pinned by the test above
    expect(String(after["targetValueA"])).toBe(
      inputValue(
        renderPlan(UNREACHABLE_TARGET_PLAN, { sliders: after }),
        "Investment A Target Value",
      ),
    );
  });

  it("moves lane B's sliders not at all", () => {
    expect(Object.keys(changed).filter((key) => key.endsWith("B"))).toEqual([]);
  });

  it("prints the goal as capped once the withdrawal is at 0 and it is still missed", () => {
    expect(
      infoValue(
        renderPlan(UNREACHABLE_TARGET_PLAN, { sliders: after }),
        "(A) Target Reached",
      ),
    ).toBe("> 20 yrs (capped)");
    // With the fixture's own $1,000 withdrawal the goal is missed but the
    // withdrawal could still be cut, so it is not capped
    expect(
      infoValue(renderPlan(UNREACHABLE_TARGET_PLAN), "(A) Target Reached"),
    ).toBe("> 20 yrs");
  });
});

describe("FIRE compounds the pot it was handed", () => {
  /*
   * The pot is the SUM over the rendered lanes, so the rate that grows it has
   * to describe both of them. Lane A's rate alone kept lane B's money while
   * discarding lane B's return, which told a user whose second lane grows far
   * faster that they would never reach FIRE and had to save more every month.
   *
   * Asserted as a difference rather than an exact year count: if the panel
   * were fed one lane's rate again, lane B's return would not move a single
   * figure here, whatever the arithmetic of the blend.
   */
  const metric = (html: string, label: string): string | undefined =>
    new RegExp(`<span[^>]*>${label}</span><span[^>]*>([^<]*)</span>`).exec(
      html,
    )?.[1];

  const withLaneB = (projectedGainB: number) =>
    render({
      toggles: { advanced: true, fire: true },
      inputs: { currentAmountA: "100000", currentAmountB: "100000" },
      sliders: {
        projectedGainA: 4,
        projectedGainB,
        yearsOfGrowthA: 30,
        yearsOfGrowthB: 30,
        fireAnnualExpenses: 40000,
        fireSWR: 4,
        fireCurrentAge: 30,
        fireRetirementAge: 65,
      },
    });

  it("moves when the second lane's return does", () => {
    const slow = withLaneB(4);
    const fast = withLaneB(14);
    expect(metric(slow, "FIRE Number")).toBe("$1,000,000");
    expect(metric(fast, "FIRE Number")).toBe("$1,000,000");
    // The same pot, the same goal; only the rate compounding it differs
    expect(metric(fast, "Years to FIRE")).not.toBe(
      metric(slow, "Years to FIRE"),
    );
  });

  it("reaches FIRE sooner the faster the money grows", () => {
    const years = (html: string) =>
      Number(/(\d+) yrs/.exec(metric(html, "Years to FIRE") ?? "")?.[1]);
    expect(years(withLaneB(14))).toBeLessThan(years(withLaneB(4)));
  });
});

describe("the Target Value control moves no input but the withdrawal", () => {
  /*
   * The regression this pins: a target used to raise the assumed return in
   * basic mode, and zero the withdrawal, max the contribution and then raise
   * the return in advanced mode, so one slider drag rewrote the plan and its
   * ending balance with it. In every mode the update may carry the goal and
   * - only where a fixed withdrawal is on screen - that withdrawal.
   */
  const modes: [string, PlanFixture, string[]][] = [
    ["basic mode", BASIC_MODE_PLAN, ["targetValueA"]],
    [
      "advanced mode with fixed withdrawals",
      FIXED_WITHDRAWAL_PLAN,
      ["monthlyWithdrawalA", "targetValueA"],
    ],
    [
      "advanced mode with a share of the balance",
      DYNAMIC_POLICY_PLAN,
      ["targetValueA"],
    ],
  ];

  for (const [mode, fixture, allowed] of modes) {
    describe(mode, () => {
      for (const target of [12_345, 750_000, 50_000_000]) {
        it(`writes only ${allowed.join(" and ")} for a goal of ${target}`, () => {
          const { before, after, changed } = dragTarget(fixture, target);
          // The goal always; the withdrawal only where it is on screen and
          // the solve had to move it
          expect(Object.keys(changed).sort()).toEqual(
            changed["monthlyWithdrawalA"] !== undefined
              ? allowed
              : ["targetValueA"],
          );
          // The assumed return and the contribution are the user's own
          expect(after["projectedGainA"]).toBe(before["projectedGainA"]);
          expect(after["monthlyContributionA"]).toBe(
            before["monthlyContributionA"],
          );
          // And the goal round-trips through the display track exactly
          expect(
            inputValue(
              renderPlan(fixture, { sliders: after }),
              "Investment A Target Value",
            ),
          ).toBe(String(target));
        });
      }
    });
  }

  it("can be lowered all the way down: the goal is stored, never snapped back", () => {
    // A goal far below what the plan reaches. The withdrawal rises to meet
    // it as far as it can, and the goal itself stays at $1
    const { before, changed } = dragTarget(FIXED_WITHDRAWAL_PLAN, 1);
    expect(changed["targetValueA"]).toBe(1);
    expect(changed["monthlyWithdrawalA"]).toBeGreaterThan(
      before["monthlyWithdrawalA"],
    );
    expect(Object.keys(changed).sort()).toEqual([
      "monthlyWithdrawalA",
      "targetValueA",
    ]);
  });
});

describe("the risk row names the account it measures", () => {
  /** A combined-mode plan where exactly one of the two lanes spends */
  const oneSpender = (spender: "A" | "B") =>
    render({
      toggles: { advanced: true, monteCarlo: true, monteCarloMode: "combined" },
      inputs: { currentAmountA: "400000", currentAmountB: "400000" },
      sliders: {
        yearsOfGrowthA: 20,
        yearsOfGrowthB: 20,
        [`monthlyWithdrawal${spender}`]: 3000,
        [`withdrawalStartYear${spender}`]: 0,
      },
    });

  it("moves with the account that can actually run dry", () => {
    // A hard-coded "(A)" passes a single-case test; only the swap proves the
    // label follows the money. The summed percentiles keep their "(A+B)" in
    // both renders, which is what says the two rows describe different pools.
    const aSpends = oneSpender("A");
    expect(infoValue(aSpends, "(A) Chance of Running Out")).toBeDefined();
    expect(infoValue(aSpends, "(B) Chance of Running Out")).toBeUndefined();
    expect(infoValue(aSpends, "(A+B) Chance of Running Out")).toBeUndefined();
    expect(infoValue(aSpends, "(A+B) Median Outcome")).toBeDefined();

    const bSpends = oneSpender("B");
    expect(infoValue(bSpends, "(B) Chance of Running Out")).toBeDefined();
    expect(infoValue(bSpends, "(A) Chance of Running Out")).toBeUndefined();
    expect(infoValue(bSpends, "(A+B) Median Outcome")).toBeDefined();
  });

  it("prints no roll-up when only one account can fail", () => {
    // Any-account ruin IS that account's ruin then, so a third row would be
    // the same number under a third name
    expect(
      infoValue(oneSpender("A"), "(A or B) Chance of Running Out"),
    ).toBeUndefined();
  });

  it("says in words that the roll-up is not about the total", () => {
    const both = render({
      toggles: { advanced: true, monteCarlo: true, monteCarloMode: "combined" },
      inputs: { currentAmountA: "400000", currentAmountB: "400000" },
      sliders: {
        yearsOfGrowthA: 20,
        yearsOfGrowthB: 20,
        monthlyWithdrawalA: 3000,
        monthlyWithdrawalB: 2500,
      },
    });
    expect(infoValue(both, "(A or B) Chance of Running Out")).toContain(
      "either account, not the total",
    );
  });

  it("does not call a portfolio a Portfolio when the roll cannot land", () => {
    // resolveMcMode answers "rollover" on the toggle alone while the engine
    // runs a plain A+B portfolio when the roll does not fit, so these bands
    // used to be labelled "(Portfolio)" two rows above "Rollover Date: Not
    // applied"
    const cannotLand = render({
      toggles: { advanced: true, monteCarlo: true, rollover: true },
      sliders: { yearsOfGrowthA: 30, yearsOfGrowthB: 10 },
    });
    expect(infoValue(cannotLand, "Rollover Date")).toBe("Not applied");
    expect(infoValue(cannotLand, "(Portfolio) Median Outcome")).toBeUndefined();
    expect(infoValue(cannotLand, "(A+B) Median Outcome")).toBeDefined();
  });
});

describe("the simulation settings reach the engine", () => {
  const withModel = (returnModel: TogglesState["returnModel"]) =>
    render({
      toggles: {
        advanced: true,
        monteCarlo: true,
        monteCarloMode: "individual",
        returnModel,
      },
      inputs: { currentAmountA: "400000" },
      sliders: { yearsOfGrowthA: 20, monthlyWithdrawalA: 2000 },
    });

  it("draws a different market for each return model", () => {
    // The likeliest wiring failure is a setting that lands in state, renders
    // its control and never reaches toMcParams - invisible to every engine
    // test and to every string-matching UI test
    expect(infoValue(withModel("clustered"), "(A) Median Outcome")).not.toBe(
      infoValue(withModel("normal"), "(A) Median Outcome"),
    );
  });

  it("shows what a taxed plan actually sells, not just what it spends", () => {
    // With Taxes on and a fixed $2,000 slider, the portfolio pays $2,666 a
    // month. Before this row there was no label and no control anywhere on
    // screen carrying that figure.
    const taxed = render({
      toggles: { advanced: true, taxes: true },
      inputs: { currentAmountA: "400000" },
      sliders: { monthlyWithdrawalA: 2000, withdrawalTaxA: 25 },
    });
    expect(infoValue(taxed, "(A) Withdrawal")).toBe(
      "$2,667/mo drawn nominal ($2,000/mo spendable)",
    );
    // ...and it stays off screen for a plan with nothing to disclose
    expect(
      infoValue(render({ toggles: { advanced: true } }), "(A) Withdrawal"),
    ).toBeUndefined();
  });
});

describe("indexed spending is disclosed as well as applied", () => {
  it("shows the range the payment actually covers", () => {
    // The slider shows the first payment and goes on showing it, so without
    // this row a plan whose draw rises 3% a year says so nowhere
    const indexed = render({
      toggles: { advanced: true, spendingKeepsPace: true },
      inputs: { currentAmountA: "1000000" },
      sliders: {
        monthlyWithdrawalA: 2000,
        withdrawalStartYearA: 0,
        yearsOfGrowthA: 20,
        yearlyInflation: 3,
      },
    });
    expect(infoValue(indexed, "(A) Withdrawal")).toBe(
      "$2,000–$3,603/mo drawn nominal ($2,000/mo spendable, indexed)",
    );
  });
});

describe("a rollover names the pool the engine actually simulated", () => {
  /** A + B, rollover on; A outlives B unless `fits`, so the roll cannot land */
  const rolled = (fits: boolean, mode: "combined" | "individual") =>
    render({
      toggles: {
        advanced: true,
        monteCarlo: true,
        rollover: true,
        monteCarloMode: mode,
      },
      inputs: { currentAmountA: "400000", currentAmountB: "300000" },
      sliders: {
        yearsOfGrowthA: fits ? 10 : 30,
        yearsOfGrowthB: fits ? 30 : 10,
        monthlyWithdrawalA: 3000,
        withdrawalStartYearA: 0,
      },
    });

  for (const mode of ["combined", "individual"] as const) {
    it(`calls a non-firing roll an A+B portfolio in ${mode} mode`, () => {
      // resolveMcMode answers "rollover" on the toggle alone while the engine
      // computes `fires` for itself, so these bands are the summed A+B
      // portfolio. In individual mode the label used to fall through to "(A)"
      // and print the any-account risk as lane A's own — a two-account figure
      // under one account's name, beside "Rollover Date: Not applied".
      const html = rolled(false, mode);
      expect(infoValue(html, "Rollover Date")).toBe("Not applied");
      expect(infoValue(html, "(A+B) 10th Percentile")).toBeDefined();
      expect(infoValue(html, "(A) 10th Percentile")).toBeUndefined();
      expect(infoValue(html, "(Portfolio) Median Outcome")).toBeUndefined();
    });
  }

  it("reports a roll that lands as a portfolio, plus the bridge account", () => {
    // Once the roll fires there are no longer two accounts to break down:
    // lane B has BECOME the portfolio, so a "(B)" row would describe the same
    // money as the "(Portfolio)" percentiles under a different name. What
    // stays meaningful is whether the bridge ran dry before it could roll.
    const html = rolled(true, "combined");
    expect(infoValue(html, "(Portfolio) Median Outcome")).toBeDefined();
    expect(infoValue(html, "(Portfolio) Chance of Running Out")).toBeDefined();
    // Dated by the same clock and in the same shape as the row that names
    // the roll, so the two cannot drift into describing different instants
    expect(infoValue(html, "(A) Runs Dry Before Rollover")).toContain(
      `(by ${infoValue(html, "Rollover Date")})`,
    );
    expect(infoValue(html, "(B) Chance of Running Out")).toBeUndefined();
    expect(infoValue(html, "(A or B) Chance of Running Out")).toBeUndefined();
  });
});

describe("a withdrawal row means the same thing whichever policy made it", () => {
  const drainedBy = (dynamic: boolean) =>
    render({
      toggles: {
        advanced: true,
        taxes: true,
        spendingGuide: true,
        dynamicWithdrawal: dynamic,
      },
      inputs: { currentAmountA: "400000" },
      sliders: {
        yearsOfGrowthA: 20,
        monthlyWithdrawalA: 3000,
        withdrawalStartYearA: 0,
        withdrawalRateA: 12,
        withdrawalFloorA: 3000,
        withdrawalCeilingA: 3000,
        withdrawalTaxA: 25,
        yearlyInflation: 0,
      },
    });

  it("never prints the dying part-payment as the bottom of the range", () => {
    // A plan that runs dry records the balance as its last withdrawal. Left
    // in, a flat $4,000/mo draw prints as "$107–$4,000/mo", implying months
    // the policy never had. The dynamic helper always filtered it; the fixed
    // one did not, and they serve the same row.
    expect(infoValue(drainedBy(false), "(A) Runs Out")).not.toBe("N/A");
    expect(infoValue(drainedBy(false), "(A) Withdrawal")).toBe(
      "$4,000/mo drawn nominal ($3,000/mo spendable)",
    );
  });

  it("names the spendable figure under a policy too", () => {
    // A percentage-of-balance rate is deliberately not grossed up, so nothing
    // in the drawn figure moves with the tax: without this the row was
    // byte-identical at 0% and at 40% and never said what was spendable,
    // beside a helper claiming the sliders are what you get to spend.
    expect(infoValue(drainedBy(true), "(A) Withdrawal")).toContain("spendable");
  });
});

describe("a ceiling nobody chose says so on screen", () => {
  it("names the ceiling, not the rate, as what set the withdrawal", () => {
    // The flag is plumbing; the disclosure is the deliverable. $5,000,000 on a
    // 4% policy asks for $16,667/mo and gets the DEFAULT $10,000 ceiling - a
    // ceiling nobody set - so a flat number that looks like a policy would
    // be the plan silently disagreeing with the rate above it.
    const html = render({
      toggles: { advanced: true, ...SHARE_OF_BALANCE },
      inputs: { currentAmountA: "5000000" },
      sliders: {
        withdrawalRateA: 4,
        withdrawalFloorA: 0,
        withdrawalCeilingA: 10000,
        withdrawalStartYearA: 0,
        yearlyInflation: 0,
      },
    });
    expect(infoValue(html, "(A) Withdrawal")).toBe(
      "$10,000/mo drawn nominal (4% of balance, held at the ceiling)",
    );
  });
});
