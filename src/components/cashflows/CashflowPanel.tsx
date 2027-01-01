/* ==================================================
 * Cashflow Panel
 *
 * The plan's dated income and expenses: a pension, Social
 * Security, school fees, the sale of a house. Each one is
 * paid into or out of one investment, between two dates.
 *
 * What they do to that investment is decided where both
 * engines read it, in plan-flows.ts. This is the list.
 * ================================================== */

import { memo, useState } from "react";
import { styled } from "../../../stitches.config";
import { compactModernInputStyles } from "../../common/constants/input-styles";
import {
  LANE_IDS,
  MAX_YEARS_OF_GROWTH,
  MIN_VALUE,
  type LaneId,
} from "../../common/constants/app-constants";
import {
  MAX_CASHFLOWS,
  addCashflow,
  deleteCashflow,
  updateCashflow,
  type Cashflow,
} from "../../common/helpers/cashflow-manager";
import { activeMonths } from "../../common/helpers/plan-flows";
import { toMonths } from "../../common/helpers/plan-time";
import { useDraftField } from "../../common/hooks/useDraftField";
import { CurrencyInput, ToggleSwitch } from "../calculator/NumericInputs";
import { SliderValueInput } from "../calculator/numeric-input-parts";
import {
  AddRow,
  CountLabel,
  DeleteButton,
  EmptyMessage,
  HelperText,
  ItemList,
  PanelButton,
  PanelContainer,
  PanelTitle,
  Select,
} from "../ui/primitives";

/* ---------- Styled Components ---------- */

const ItemCard = styled("div", {
  display: "flex",
  flexDirection: "column",
  gap: "10px",
  backgroundColor: "$background",
  borderRadius: "8px",
  padding: "12px",
});

const CardHead = styled("div", {
  display: "flex",
  flexWrap: "wrap",
  alignItems: "center",
  gap: "8px",
});

const KindTag = styled("span", {
  fontSize: "0.72rem",
  fontWeight: 600,
  textTransform: "uppercase",
  letterSpacing: "0.04em",
  variants: {
    kind: {
      income: { color: "$greenInk" },
      expense: { color: "$orangeInk" },
    },
  },
});

const NameBox = styled("input", {
  ...compactModernInputStyles,
  flex: "1 1 90px",
  width: "auto",
});

/** As many abreast as fit, down to one on the narrowest phones */
const Fields = styled("div", {
  display: "grid",
  gap: "10px",
  gridTemplateColumns: "repeat(auto-fit, minmax(100px, 1fr))",
  alignItems: "end",
});

/** A control under its own caption, which also takes a click meant for it */
const Field = styled("label", {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  minWidth: 0,
  fontSize: "0.7rem",
  fontWeight: 500,
  color: "$label",
});

/** In a field the caption is above it, so what it would grow by is its height */
const FieldSelect = styled(Select, { flex: "none", minWidth: 0 });

/** Keeps the switch beside the words it belongs to on a wide screen */
const SwitchCell = styled("div", { maxWidth: "290px" });

/* ---------- Year box ---------- */

function YearBox({
  name,
  value,
  onCommit,
  optional = false,
}: {
  name: string;
  value: number | undefined;
  /** Handed 0 when an optional box is cleared */
  onCommit: (year: number) => void;
  /** Whether an empty box means something: here, that there is no such year */
  optional?: boolean;
}) {
  const field = useDraftField({
    display: value === undefined ? "" : String(value),
    policy: {
      decimal: true,
      min: MIN_VALUE,
      max: MAX_YEARS_OF_GROWTH,
      fallback: optional ? 0 : "revert",
    },
    commit: onCommit,
  });
  return (
    <SliderValueInput
      type="text"
      align="left"
      inputMode="decimal"
      aria-label={name}
      placeholder={optional ? "End" : undefined}
      {...field}
    />
  );
}

/* ---------- Component ---------- */

interface CashflowPanelProps {
  items: Cashflow[];
  setItems: (items: Cashflow[]) => void;
  /** How long each investment runs; an item stops when its investment does */
  years: Record<LaneId, number>;
  /** Whether withdrawals are a share of the balance rather than a fixed sum */
  dynamic: boolean;
}

/** Why an item never does anything, or undefined when it does */
const neverPaid = (item: Cashflow, years: number): string | undefined => {
  const months = toMonths(years);
  const [from, to] = activeMonths(item, months);
  if (from < to) return undefined;
  return from >= months
    ? `Never paid: Investment ${item.lane} ends after ${years} years.`
    : "Never paid: it ends before it starts.";
};

function CashflowPanel({
  items,
  setItems,
  years,
  dynamic,
}: CashflowPanelProps) {
  /** The item just added, whose name is the first thing to change about it */
  const [added, setAdded] = useState<string | null>(null);

  const add = (kind: Cashflow["kind"]) => {
    const next = addCashflow(kind, items);
    setItems(next);
    setAdded(next[next.length - 1].id);
  };

  const full = items.length >= MAX_CASHFLOWS;

  return (
    <PanelContainer>
      <PanelTitle>
        Cashflows{" "}
        <CountLabel>
          ({items.length}/{MAX_CASHFLOWS})
        </CountLabel>
      </PanelTitle>

      <AddRow>
        <PanelButton
          color="green"
          disabled={full}
          onClick={() => add("income")}
        >
          Add Income
        </PanelButton>
        <PanelButton
          color="cyan"
          disabled={full}
          onClick={() => add("expense")}
        >
          Add Expense
        </PanelButton>
      </AddRow>

      <ItemList>
        {items.length === 0 && (
          <EmptyMessage>
            Nothing dated yet. Add a pension, Social Security, school fees or
            the sale of a house.
          </EmptyMessage>
        )}
        {items.map((item) => {
          const update = (changes: Partial<Omit<Cashflow, "id">>) =>
            setItems(updateCashflow(item.id, changes, items));
          const never = neverPaid(item, years[item.lane]);
          return (
            <ItemCard key={item.id} role="group" aria-label={item.name}>
              <CardHead>
                <KindTag kind={item.kind}>{item.kind}</KindTag>
                <NameBox
                  type="text"
                  aria-label={`${item.kind} name`}
                  value={item.name}
                  onChange={(e) => update({ name: e.target.value })}
                  onFocus={(e) => e.currentTarget.select()}
                  autoFocus={item.id === added}
                  maxLength={60}
                />
                <DeleteButton
                  onClick={() => setItems(deleteCashflow(item.id, items))}
                  aria-label={`Remove ${item.name}`}
                  title="Remove"
                >
                  ✕
                </DeleteButton>
              </CardHead>
              <Fields>
                <Field>
                  {item.once ? "Amount" : "Amount a Month"}
                  <CurrencyInput
                    name={`${item.name} amount`}
                    value={String(item.amount)}
                    onChange={(v) => update({ amount: Number(v) })}
                    fullWidth
                    align="left"
                  />
                </Field>
                <Field>
                  Paid
                  <FieldSelect
                    aria-label={`${item.name} paid`}
                    value={item.once ? "once" : "monthly"}
                    onChange={(e) =>
                      update({ once: e.target.value === "once" })
                    }
                  >
                    <option value="monthly">Monthly</option>
                    <option value="once">Once</option>
                  </FieldSelect>
                </Field>
                <Field>
                  {item.once ? "In Year" : "From Year"}
                  <YearBox
                    name={`${item.name} ${item.once ? "in" : "from"} year`}
                    value={item.startYear}
                    onCommit={(startYear) => update({ startYear })}
                  />
                </Field>
                {!item.once && (
                  <Field>
                    To Year
                    <YearBox
                      name={`${item.name} to year`}
                      value={item.endYear}
                      onCommit={(endYear) => update({ endYear })}
                      optional
                    />
                  </Field>
                )}
                <Field>
                  Investment
                  <FieldSelect
                    aria-label={`${item.name} investment`}
                    value={item.lane}
                    onChange={(e) => update({ lane: e.target.value as LaneId })}
                  >
                    {LANE_IDS.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </FieldSelect>
                </Field>
              </Fields>
              <SwitchCell>
                <ToggleSwitch
                  label="Rises with inflation"
                  hint="On, the amount is in today's dollars and keeps its value, as Social Security does. Off, the same dollars are paid throughout, as many pensions do."
                  checked={item.indexed ?? false}
                  onCheckedChange={(indexed) => update({ indexed })}
                />
              </SwitchCell>
              {never && <HelperText>{never}</HelperText>}
            </ItemCard>
          );
        })}
      </ItemList>

      <HelperText>
        Years count from today, and an empty To Year runs to the end of the
        investment. Income pays for that month&apos;s expenses first
        {dynamic
          ? ". While the withdrawal is a share of the balance, the rest is spent on top of it and counts towards the floor and the ceiling; before withdrawals begin it is paid into the investment."
          : ", then for the withdrawal, and what is left over is paid into the investment."}{" "}
        The investment sells only what income does not cover. Enter amounts
        after tax. An expense taken from a retirement account before 59½ can
        cost a further 10%, which is not counted. The PDF report lists the
        amounts and the years, but not the names.
      </HelperText>
    </PanelContainer>
  );
}

/** Memoized, like LanePanel: of a slider's movements it reads only the years */
export default memo(CashflowPanel);
