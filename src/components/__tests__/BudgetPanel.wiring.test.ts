import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import BudgetPanel from "../budget/BudgetPanel";
import type { BudgetItem } from "../../common/helpers/budget-manager";

/**
 * What the panel tells FIRE, and when. There is no DOM here to drag a slider
 * in, so the Radix Root is wrapped to record the handler it was given - the
 * same arrangement InvestmentCalculatorModern.test.ts explains at length.
 */
const drags = vi.hoisted(() => [] as ((value: number[]) => void)[]);

vi.mock("@radix-ui/react-slider", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@radix-ui/react-slider")>();
  const { createElement: h } = await import("react");
  return {
    ...actual,
    Root: (props: { onValueChange?: (value: number[]) => void }) => {
      if (props.onValueChange) drags.push(props.onValueChange);
      return h(actual.Root, props as never);
    },
  };
});

const items: BudgetItem[] = [
  { id: "1", name: "Rent", amount: 2000, category: "Housing" },
  { id: "2", name: "Groceries", amount: 500, category: "Food" },
];

const mount = () => {
  const setItems = vi.fn<(items: BudgetItem[]) => void>();
  const onAnnualTotalChange = vi.fn<(annual: number) => void>();
  renderToStaticMarkup(
    createElement(BudgetPanel, { items, setItems, onAnnualTotalChange }),
  );
  return { setItems, onAnnualTotalChange };
};

beforeEach(() => {
  drags.length = 0;
});

describe("the budget feeds FIRE when it is edited", () => {
  it("writes the item and the new annual total together", () => {
    const { setItems, onAnnualTotalChange } = mount();
    drags[1]([600]);
    expect(setItems).toHaveBeenCalledWith([
      items[0],
      { ...items[1], amount: 600 },
    ]);
    expect(onAnnualTotalChange).toHaveBeenCalledExactlyOnceWith(31200);
  });

  it("writes nothing for a budget that merely arrived", () => {
    // Opening a page or loading a scenario hands the panel a budget nobody
    // edited, and the FIRE figure saved beside it must survive that
    const { onAnnualTotalChange } = mount();
    expect(onAnnualTotalChange).not.toHaveBeenCalled();
  });
});
