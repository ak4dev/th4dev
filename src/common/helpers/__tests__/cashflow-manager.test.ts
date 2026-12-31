import { describe, expect, it } from "vitest";
import {
  MAX_CASHFLOWS,
  addCashflow,
  cleanCashflow,
  deleteCashflow,
  isValidCashflow,
  laneCashflows,
  updateCashflow,
  type Cashflow,
} from "../cashflow-manager";
import { MAX_AMOUNT, MAX_YEARS_OF_GROWTH } from "../../constants/app-constants";

const pension: Cashflow = {
  id: "c1",
  name: "Acme pension",
  kind: "income",
  lane: "A",
  amount: 1_500,
  startYear: 7,
};

describe("editing the list", () => {
  it("adds an item that is harmless until it is filled in", () => {
    const [item] = addCashflow("expense", []);
    expect(item).toMatchObject({
      kind: "expense",
      lane: "A",
      amount: 0,
      startYear: 0,
      indexed: true,
    });
    expect(laneCashflows([item], "A", 30)).toBeUndefined();
  });

  it("gives every item an id of its own, up to the limit", () => {
    let items: Cashflow[] = [];
    for (let i = 0; i < MAX_CASHFLOWS; i++)
      items = addCashflow("income", items);
    expect(new Set(items.map((i) => i.id)).size).toBe(MAX_CASHFLOWS);
    expect(() => addCashflow("income", items)).toThrow(/Maximum/);
  });

  it("changes and removes the one it is asked to, and returns new arrays", () => {
    const items = [pension, { ...pension, id: "c2" }];
    const updated = updateCashflow("c2", { amount: 900 }, items);
    expect(updated.map((i) => i.amount)).toEqual([1_500, 900]);
    expect(items[1].amount).toBe(1_500);
    expect(deleteCashflow("c1", items).map((i) => i.id)).toEqual(["c2"]);
    expect(items).toHaveLength(2);
  });

  it("reads a cleared end as no end, and keeps one through a one-off", () => {
    const ending = updateCashflow("c1", { endYear: 12 }, [pension]);
    expect(ending[0].endYear).toBe(12);
    // Switched to a single payment and back, the end is still there
    const once = updateCashflow("c1", { once: true }, ending);
    expect(updateCashflow("c1", { once: false }, once)[0].endYear).toBe(12);
    expect(updateCashflow("c1", { endYear: 0 }, ending)[0].endYear).toBe(
      undefined,
    );
  });
});

describe("reading an item from a file", () => {
  it("clamps what is out of range rather than losing the item", () => {
    expect(
      cleanCashflow({
        ...pension,
        amount: -5,
        startYear: 1e6,
        endYear: 1e6,
      }),
    ).toMatchObject({
      amount: 0,
      startYear: MAX_YEARS_OF_GROWTH,
      endYear: MAX_YEARS_OF_GROWTH,
    });
    expect(cleanCashflow({ ...pension, amount: 1e300 }).amount).toBe(
      MAX_AMOUNT,
    );
    expect(cleanCashflow({ ...pension, endYear: NaN }).endYear).toBe(undefined);
  });

  it("carries no key an item does not have", () => {
    const junk = { ...pension, evil: "x".repeat(10) } as Cashflow;
    expect(JSON.stringify(cleanCashflow(junk))).toBe(JSON.stringify(pension));
  });

  it("turns away a row that is not an item", () => {
    expect(isValidCashflow(pension)).toBe(true);
    for (const broken of [
      null,
      "junk",
      { ...pension, id: 1 },
      { ...pension, kind: "refund" },
      { ...pension, lane: "C" },
      { ...pension, amount: "1500" },
      { ...pension, startYear: NaN },
      { ...pension, endYear: "12" },
      { ...pension, once: "yes" },
    ]) {
      expect(isValidCashflow(broken), JSON.stringify(broken)).toBe(false);
    }
  });
});

describe("what a plan is told", () => {
  it("is this investment's items, without their names", () => {
    const other = { ...pension, id: "c2", lane: "B" as const, amount: 80 };
    expect(laneCashflows([pension, other], "A", 30)).toEqual([
      { kind: "income", amount: 1_500, startYear: 7 },
    ]);
    expect(JSON.stringify(laneCashflows([pension], "A", 30))).not.toMatch(
      /Acme|c1/,
    );
    expect(laneCashflows([pension], "B", 30)).toBeUndefined();
  });

  it("leaves out what can never happen, and an end past the plan's own", () => {
    expect(laneCashflows([pension], "A", 7)).toBeUndefined();
    expect(laneCashflows([pension], "A", 7.5)).toHaveLength(1);
    const ends = (endYear: number, years: number) =>
      laneCashflows([{ ...pension, endYear }], "A", years)?.[0].endYear;
    expect(ends(20, 30)).toBe(20);
    expect(ends(20, 20)).toBeUndefined();
    expect(ends(20, 15)).toBeUndefined();
  });
});
