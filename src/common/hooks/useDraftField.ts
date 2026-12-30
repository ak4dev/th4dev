import { useState } from "react";
import type { ChangeEvent, FocusEvent, KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import {
  numericFieldKeyAction,
  parseFieldValue,
  sanitizeNumericText,
  type NumericFieldPolicy,
} from "../helpers/numeric-field";

/**
 * The draft a number box holds while it has focus: committed on blur or
 * Enter, discarded on Escape.
 *
 * The three boxes that use it spelled this out one at a time and disagreed
 * about every part of it - one committed on blur alone, none of them heard
 * Escape, and each wrote out its own character filter - which is how the same
 * decimal-point bug had to be fixed by hand in three places. What the text
 * means (which characters survive a keystroke, what an unreadable entry is
 * worth, what happens outside the range) is the `policy`, and it lives in
 * numeric-field.ts where it can be tested without a DOM. Only the draft
 * itself lives here.
 */
export function useDraftField({
  display,
  policy,
  commit,
  seed,
}: {
  /** What the box shows when it is not being edited */
  display: string;
  policy: NumericFieldPolicy;
  /** Handed the parsed value; not called at all when the entry reverts */
  commit: (value: number) => void;
  /**
   * The text the draft starts from when the box takes focus. Only a box whose
   * display is FORMATTED needs one: without it the first keystroke would be
   * appended to "$250,000" and the filter would read the result back as a
   * number ten times the size.
   */
  seed?: () => string;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  /**
   * Writes the draft through. `keepEditing` is Enter rather than blur: the box
   * still has focus, so dropping the draft would put the FORMATTED display
   * back under the caret and the next keystroke would be appended to its
   * punctuation - "$250.000" plus "5" reads back as 250.0005. Holding the
   * committed number instead keeps typing where the user left it.
   */
  const commitDraft = (keepEditing = false) => {
    if (draft === null) return;
    const value = parseFieldValue(draft, policy);
    if (value !== "revert") commit(value);
    setDraft(keepEditing && value !== "revert" ? String(value) : null);
  };

  /**
   * Swaps the formatted text for the editable one, and selects it again.
   *
   * Tabbing into a box selects what it holds, so that typing replaces it. The
   * swap threw that selection away and left the caret at the end: Tab, then
   * 77000, turned $10,000 into $1,000,077,000. It has to happen inside the
   * event, before the first key can arrive. A click still puts the caret where
   * it lands, because the browser does that after the focus.
   */
  const startEditing =
    seed &&
    ((e: FocusEvent<HTMLInputElement>) => {
      const box = e.currentTarget;
      flushSync(() => setDraft(seed()));
      box.select();
    });

  return {
    value: draft ?? display,
    onFocus: startEditing,
    onChange: (e: ChangeEvent<HTMLInputElement>) =>
      setDraft(sanitizeNumericText(e.target.value, policy.decimal)),
    onBlur: () => commitDraft(),
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      const action = numericFieldKeyAction(e.key);
      if (action === "commit") commitDraft(true);
      else if (action === "revert") setDraft(null);
    },
  };
}
