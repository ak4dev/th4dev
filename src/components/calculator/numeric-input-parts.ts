/* ==================================================
 * Numeric Input Parts
 *
 * What the slider controls and the target control have
 * in common. Apart from the controls themselves because
 * a file that exports anything but components cannot be
 * hot-reloaded while developing.
 * ================================================== */

import { styled } from "../../../stitches.config";
import { MAX_AMOUNT } from "../../common/constants/app-constants";
import { compactModernInputStyles } from "../../common/constants/input-styles";
import {
  AMOUNT_FIELD,
  type NumericFieldPolicy,
} from "../../common/helpers/numeric-field";

/** One control: its number box on the left, its track filling the rest */
export const SliderControlRow = styled("div", {
  display: "flex",
  gap: "10px",
  alignItems: "flex-end",
});
export const SliderInputGroup = styled("div", {
  display: "flex",
  flexDirection: "column",
  gap: "4px",
  flexShrink: 0,
  minWidth: 0,
  variants: {
    size: {
      default: { width: "24%", minWidth: "78px" },
      narrow: { width: "19%", minWidth: "62px" },
    },
  },
  defaultVariants: { size: "default" },
});
export const SliderInlineLabel = styled("label", {
  fontSize: "0.7rem",
  color: "$label",
  fontWeight: 500,
  whiteSpace: "nowrap",
});
export const SliderValueInput = styled("input", {
  ...compactModernInputStyles,
  width: "100%",
  minWidth: 0,
  maxWidth: "none",
  variants: {
    align: {
      left: { textAlign: "left" },
      right: { textAlign: "right" },
    },
  },
  defaultVariants: {
    align: "right",
  },
});

/**
 * What the two money boxes read. The bound is on the NUMBER, applied once the
 * text is clean, and never a maxLength on the box: that cuts pasted text
 * before the commas and letters are out of it, which turned "USD 1,250,000"
 * into $125,000.
 */
export const AMOUNT_BOX = {
  ...AMOUNT_FIELD,
  max: MAX_AMOUNT,
} satisfies NumericFieldPolicy;
