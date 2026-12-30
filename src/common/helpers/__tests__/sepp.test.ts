import { describe, expect, it } from "vitest";
import {
  MORTALITY_RATE,
  SINGLE_LIFE_EXPECTANCY,
} from "../../constants/sepp-tables";
import { checkSepp, seppPayments, type SeppAccount } from "../sepp";

describe("the tables", () => {
  it("cover every age the regulation lists", () => {
    // 0 to 119, and "120+"
    expect(SINGLE_LIFE_EXPECTANCY).toHaveLength(121);
    expect(MORTALITY_RATE).toHaveLength(121);
  });

  it("never let a longer life expectancy follow a shorter one", () => {
    // A slipped digit in a hand-checked table shows up as a bump
    for (let age = 1; age < SINGLE_LIFE_EXPECTANCY.length; age++) {
      expect(SINGLE_LIFE_EXPECTANCY[age], `age ${age}`).toBeLessThanOrEqual(
        SINGLE_LIFE_EXPECTANCY[age - 1],
      );
    }
  });
});

describe("seppPayments", () => {
  it("reproduces the IRS's own worked example to the dollar", () => {
    // Notice 2022-6 and the IRS SEPP FAQ: age 50, $400,000, 4%. The FAQ
    // rounds the RMD figure, $11,049.72, to $11,050
    const p = seppPayments(400_000, 50, 4);
    expect(Math.round(p.rmd)).toBe(11_050);
    expect(Math.round(p.amortization)).toBe(21_102);
    expect(Math.round(p.annuitization)).toBe(22_030);
  });

  it("scales with the balance and nothing else about it", () => {
    const one = seppPayments(1, 45, 5);
    const many = seppPayments(750_000, 45, 5);
    expect(many.annuitization).toBeCloseTo(one.annuitization * 750_000, 4);
  });

  it("stays finite at a 0% rate and past the end of the table", () => {
    for (const [age, rate] of [
      [50, 0],
      [120, 5],
      [130, 5],
    ]) {
      for (const payment of Object.values(seppPayments(100_000, age, rate))) {
        expect(Number.isFinite(payment), `${age} at ${rate}%`).toBe(true);
      }
    }
  });
});

describe("checkSepp", () => {
  const account = (o: Partial<SeppAccount> = {}): SeppAccount => ({
    balance: 400_000,
    monthlyDraw: 1_500,
    startYear: 0,
    dynamic: false,
    indexed: false,
    contributionsEndYear: 0,
    ...o,
  });

  it("allows whatever the most generous method allows", () => {
    // $22,030 / 12. The amortization method alone would stop at $1,758, so a
    // $1,800 withdrawal must not be reported as too much
    const check = checkSepp(account({ monthlyDraw: 1_800 }), 50, 4)!;
    expect(Math.round(check.monthlyLimit)).toBe(1_836);
    expect(check.over).toBe(false);
  });

  it("flags a larger withdrawal and says what balance would support it", () => {
    const check = checkSepp(account({ monthlyDraw: 2_000 }), 50, 4)!;
    expect(check.over).toBe(true);
    const enough = account({
      monthlyDraw: 2_000,
      balance: check.balanceNeeded,
    });
    expect(checkSepp(enough, 50, 4)!.over).toBe(false);
  });

  it("is not needed with no withdrawal, or from 59 and a half", () => {
    expect(checkSepp(account({ monthlyDraw: 0 }), 50, 5)).toBeUndefined();
    expect(checkSepp(account({ balance: 0 }), 50, 5)).toBeUndefined();
    expect(checkSepp(account({ startYear: 9.5 }), 50, 5)).toBeUndefined();
    expect(checkSepp(account({ startYear: 9 }), 50, 5)).toBeDefined();
  });

  it("runs to 59 and a half, and never for less than five years", () => {
    expect(checkSepp(account(), 50, 5)!.seriesYears).toBe(9.5);
    expect(checkSepp(account(), 58, 5)!.seriesYears).toBe(5);
    // Measured from the first payment, not from today
    expect(checkSepp(account({ startYear: 2 }), 50, 5)!.seriesYears).toBe(7.5);
  });

  it("names what would break the series, and nothing that would not", () => {
    const breaks = (o: Partial<SeppAccount>) =>
      checkSepp(account(o), 50, 5)!.breaks;
    expect(breaks({})).toEqual([]);
    expect(breaks({ indexed: true })[0]).toMatch(/Indexed Spending/);
    // A dynamic policy replaces the fixed withdrawal, so indexing it is moot
    expect(breaks({ dynamic: true, indexed: true })).toHaveLength(1);
    expect(breaks({ contributionsEndYear: 3 })[0]).toMatch(/Contributions/);
    expect(breaks({ startYear: 3, contributionsEndYear: 3 })).toEqual([]);
    expect(breaks({ rolloverYear: 5 })[0]).toMatch(/Rollover/);
    // Before the first payment, or after the last one the rule covers
    expect(breaks({ startYear: 5, rolloverYear: 5 })).toEqual([]);
    expect(breaks({ rolloverYear: 9.5 })).toEqual([]);
  });
});
