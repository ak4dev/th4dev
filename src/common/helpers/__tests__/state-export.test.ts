/* ==================================================
 * State Export/Import Tests
 *
 * Exercises the real export -> file -> import path:
 * JSON serialisation, the optional encrypted envelope,
 * the isValidTH4State guard and normalizeState.  A fully
 * populated state must come back byte-for-byte equal.
 * ================================================== */

import { describe, it, expect } from "vitest";
import {
  DEFAULT_SLIDERS,
  DEFAULT_STATE,
  DEFAULT_TOGGLES,
  isValidTH4State,
  normalizeState,
} from "../state-manager";
import {
  encryptToEnvelope,
  decryptFromEnvelope,
  isEncryptedEnvelope,
} from "../crypto-manager";
import type { NormalizedState } from "../state-manager";

/** Every tool's values populated, all in range, so normalizeState is the identity */
const fullState: NormalizedState = {
  theme: "dracula",
  sliders: {
    ...DEFAULT_SLIDERS,
    projectedGainA: 8,
    projectedGainB: 12,
    yearsOfGrowthA: 25,
    yearsOfGrowthB: 15,
    monthlyContributionA: 500,
    monthlyContributionB: 300,
    monthlyWithdrawalA: 200,
    withdrawalStartYearA: 10,
    yearlyInflation: 3,
    targetValueA: 500000,
    annualFeeA: 0.5,
    annualFeeB: 0.25,
    volatilityA: 15,
    volatilityB: 10,
    withdrawalRateA: 3.5,
    withdrawalFloorA: 1500,
    withdrawalCeilingA: 6000,
    fireAnnualExpenses: 48000,
    fireSWR: 3.5,
    fireCurrentAge: 35,
    fireRetirementAge: 55,
  },
  inputs: { currentAmountA: "50000", currentAmountB: "25000" },
  toggles: {
    advanced: true,
    rollover: false,
    showInflation: true,
    portfolio: true,
    fees: true,
    monteCarlo: true,
    fire: true,
    scenarios: true,
    budget: true,
    cashflows: true,
    spendingGuide: true,
    // Key order matters here and only here: the round trip compares BYTES, and
    // normalizeState emits toggles in DEFAULT_TOGGLES order
    dynamicWithdrawal: true,
    taxes: true,
    spendingKeepsPace: true,
    sepp: true,
    earlyAccess: true,
    monteCarloMode: "individual",
    returnModel: "normal",
  },
  stock: {
    apiUrl: "https://example.com/api?symbol={symbol}",
    holdings: [
      { symbol: "AAPL", allocationPct: 60, currentPrice: 180, startPrice: 170 },
      { symbol: "MSFT", allocationPct: 40, currentPrice: 400, startPrice: 380 },
    ],
  },
  budgetItems: [
    { id: "b1", name: "Rent", amount: 1500, category: "Housing" },
    { id: "b2", name: "Groceries", amount: 400, category: "Food" },
  ],
  cashflows: [
    {
      id: "c1",
      name: "Pension",
      kind: "income",
      lane: "A",
      amount: 1500,
      startYear: 12,
    },
    {
      id: "c2",
      name: "School fees",
      kind: "expense",
      lane: "B",
      amount: 900,
      startYear: 2.5,
      endYear: 6.5,
      indexed: true,
    },
    {
      id: "c3",
      name: "New roof",
      kind: "expense",
      lane: "A",
      amount: 24_000,
      startYear: 8,
      once: true,
      indexed: true,
    },
  ],
  scenarios: [
    {
      id: "s1",
      name: "Conservative",
      createdAt: "2025-01-01T00:00:00.000Z",
      // A snapshot is the plan alone: no page, no scenario list of its own and
      // no stock endpoint, which is where the user's API key lives
      state: {
        theme: DEFAULT_STATE.theme,
        sliders: { ...DEFAULT_SLIDERS, projectedGainA: 6 },
        inputs: { currentAmountA: "30000", currentAmountB: "0" },
        toggles: { ...DEFAULT_TOGGLES, showInflation: true },
        stock: { holdings: [] },
        budgetItems: [],
        cashflows: [],
      },
    },
  ],
  activePage: "f",
};

/** Mirrors what a file import sees: parsed JSON of unknown shape */
const parseFile = (contents: string): unknown => JSON.parse(contents);

/** Copy of `obj` without the given keys */
const without = (obj: object, ...keys: string[]): Record<string, unknown> =>
  Object.fromEntries(Object.entries(obj).filter(([k]) => !keys.includes(k)));

describe("state export/import round trip", () => {
  it("plain export passes the guard and normalises back to the same state", () => {
    const parsed = parseFile(JSON.stringify(fullState));
    expect(isEncryptedEnvelope(parsed)).toBe(false);
    expect(isValidTH4State(parsed)).toBe(true);
    if (!isValidTH4State(parsed)) return;
    expect(normalizeState(parsed)).toEqual(fullState);
  });

  it("re-exports the very bytes it imported", () => {
    // Key order included: the slider map is keyed by a compile-checked
    // vocabulary now, and a re-ordering of it would show up here as a diff a
    // user syncing files between machines would see
    const exported = JSON.stringify(fullState);
    const parsed = parseFile(exported);
    expect(isValidTH4State(parsed)).toBe(true);
    if (!isValidTH4State(parsed)) return;
    expect(JSON.stringify(normalizeState(parsed))).toBe(exported);
  });

  it("encrypted export is unreadable as state and round-trips through the envelope", async () => {
    const envelope = await encryptToEnvelope(JSON.stringify(fullState), "pw");
    const parsedEnvelope = parseFile(JSON.stringify(envelope));
    expect(isValidTH4State(parsedEnvelope)).toBe(false);
    expect(isEncryptedEnvelope(parsedEnvelope)).toBe(true);
    if (!isEncryptedEnvelope(parsedEnvelope)) return;

    const parsed = parseFile(await decryptFromEnvelope(parsedEnvelope, "pw"));
    expect(isValidTH4State(parsed)).toBe(true);
    if (!isValidTH4State(parsed)) return;
    expect(normalizeState(parsed)).toEqual(fullState);
  });

  it("an export from an older build imports with the new fields defaulted", () => {
    const { toggles, sliders } = fullState;
    const parsed = parseFile(
      JSON.stringify({
        ...fullState,
        toggles: without(toggles, "dynamicWithdrawal", "monteCarloMode"),
        sliders: without(
          sliders,
          "withdrawalRateA",
          "withdrawalFloorA",
          "withdrawalCeilingA",
        ),
      }),
    );
    expect(isValidTH4State(parsed)).toBe(true);
    if (!isValidTH4State(parsed)) return;
    expect(normalizeState(parsed)).toEqual({
      ...fullState,
      toggles: {
        ...toggles,
        dynamicWithdrawal: false,
        monteCarloMode: "combined",
      },
      sliders: {
        ...sliders,
        withdrawalRateA: DEFAULT_SLIDERS.withdrawalRateA,
        withdrawalFloorA: DEFAULT_SLIDERS.withdrawalFloorA,
        withdrawalCeilingA: DEFAULT_SLIDERS.withdrawalCeilingA,
      },
    });
  });
});
