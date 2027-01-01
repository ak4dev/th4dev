/* ==================================================
 * PDF Export Button
 *
 * Gathers the current assumptions and metrics from
 * the DOM and generates a downloadable PDF report.
 * ================================================== */

import { useEffect, useRef, useState } from "react";
import { styled } from "../../../stitches.config";
import type { PdfKeyValue } from "../../common/helpers/pdf-report-data";
import { ErrorText } from "../ui/primitives";

/* ---------- Props ---------- */

interface PdfExportButtonProps {
  /** Selector for the chart container element */
  chartSelector?: string;
  /** Assumptions to include in the report */
  assumptions: PdfKeyValue[];
  /** Key metrics to include in the report */
  metrics: PdfKeyValue[];
  /** True while the figures above are still being worked out; a report asked for meanwhile waits for them */
  waiting?: boolean;
}

/* ---------- Styled Components ---------- */

const Button = styled("button", {
  display: "flex",
  alignItems: "center",
  gap: "6px",
  borderRadius: "8px",
  border: "1px solid $comment",
  backgroundColor: "$currentLine",
  color: "$foreground",
  padding: "8px 14px",
  fontSize: "0.82rem",
  fontWeight: 600,
  cursor: "pointer",
  transition: "all 0.15s",
  marginTop: "12px",
  "&:hover": {
    backgroundColor: "$cyanInk",
    color: "$background",
    borderColor: "$cyanInk",
  },
  "&:disabled": {
    opacity: 0.5,
    cursor: "wait",
  },
});

/* ---------- Renderer ---------- */

/**
 * Fetches the PDF renderer on demand.
 *
 * jspdf is ~400 kB that only this button ever needs, so it is a lazy chunk
 * rather than part of the entry bundle every visitor pays for. That chunk can
 * fail to arrive - the user is offline, or the hashed asset 404s - and the
 * message a module loader throws for that names a URL, which is not something a
 * user can act on. So it is restated as advice and reported through the same
 * ErrorText as any other export failure.
 */
async function loadPdfRenderer() {
  try {
    const { generatePdfReport } =
      await import("../../common/helpers/pdf-export");
    return generatePdfReport;
  } catch {
    throw new Error(
      "the report tools could not be downloaded. Check your connection, reload the page and try again.",
    );
  }
}

/* ---------- Component ---------- */

export default function PdfExportButton({
  chartSelector,
  assumptions,
  metrics,
  waiting = false,
}: PdfExportButtonProps) {
  const [asked, setAsked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const making = useRef(false);

  // Asking and making are two steps, because a press is often what unsettles
  // the figures: it takes the focus out of a number box, which commits what was
  // typed there, between the button going down and coming up again. The button
  // used to be switched off while figures were being worked out, and one that is
  // switched off half-way through a press never hears the click.
  useEffect(() => {
    if (!asked || waiting || making.current) return;
    making.current = true;
    const make = async () => {
      try {
        const generatePdfReport = await loadPdfRenderer();
        await generatePdfReport({
          title: "fi Investment Report",
          generatedAt: new Date().toLocaleString(),
          assumptions,
          metrics,
          chartElement: chartSelector
            ? document.querySelector<HTMLElement>(chartSelector)
            : null,
        });
      } catch (err) {
        // Without this the button just slides back to "Export PDF" and the only
        // trace of the failure is an unhandled rejection in the console.
        setError(
          err instanceof Error && err.message
            ? `PDF export failed: ${err.message}`
            : "PDF export failed. Please try again.",
        );
      } finally {
        making.current = false;
        setAsked(false);
      }
    };
    void make();
  }, [asked, waiting, assumptions, metrics, chartSelector]);

  return (
    <>
      <Button
        onClick={() => {
          setError(null);
          setAsked(true);
        }}
        disabled={asked}
      >
        {asked ? "Generating..." : "Export PDF"}
      </Button>
      {error && <ErrorText css={{ marginTop: "6px" }}>{error}</ErrorText>}
    </>
  );
}
