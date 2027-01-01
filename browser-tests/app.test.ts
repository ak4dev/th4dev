import { readFile } from "node:fs/promises";
import { inflateSync } from "node:zlib";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  inject,
  it,
} from "vitest";
import {
  chromium,
  firefox,
  webkit,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright-core";

/**
 * Made-up figures throughout. Every context is a clean profile, so nothing one
 * test stores can reach the next.
 */
const url = inject("appUrl");
let browser: Browser;
let context: BrowserContext;
/** Anything the page should not have done, gathered across a whole test */
let trouble: string[];

/**
 * The installed Chrome or Chromium, for which nothing is downloaded, unless
 * FI_BROWSER asks for one of the engines Playwright brings: `firefox`, or
 * `webkit`, which is the one inside Safari.
 */
const launch = (): Promise<Browser> => {
  if (process.env.FI_BROWSER === "firefox") return firefox.launch();
  if (process.env.FI_BROWSER === "webkit") return webkit.launch();
  const executablePath = process.env.FI_CHROME;
  return chromium.launch(
    executablePath ? { executablePath } : { channel: "chrome" },
  );
};
beforeAll(async () => {
  browser = await launch();
});
afterAll(async () => {
  await browser?.close();
});
afterEach(async () => {
  await context?.close();
  expect(trouble).toEqual([]);
});

const newContext = async (
  options: Parameters<Browser["newContext"]>[0] = {},
) => {
  trouble = [];
  context = await browser.newContext(options);
  // The app talks to nobody but its own server and, when asked, a price server
  context.on("request", (request) => {
    if (!request.url().startsWith(url) && !/^(blob|data):/.test(request.url()))
      trouble.push(`contacted ${request.url()}`);
  });
  return context;
};

const open = async (path = "?p=f"): Promise<Page> => {
  const page = await context.newPage();
  page.on("pageerror", (error) => trouble.push(String(error)));
  page.on("console", (message) => {
    if (/Content Security Policy/i.test(message.text()))
      trouble.push(message.text());
  });
  await page.goto(url + path);
  await page.getByRole("heading", { level: 1 }).waitFor({ state: "attached" });
  return page;
};

const turnOn = async (page: Page, ...labels: string[]) => {
  for (const label of labels)
    await page.getByRole("switch", { name: `${label}:`, exact: true }).click();
};
const box = (page: Page, name: string) =>
  page.getByLabel(name, { exact: true });
const enter = async (page: Page, name: string, value: string) => {
  await box(page, name).fill(value);
  await box(page, name).press("Enter");
};
/** The value of an info-panel row */
const row = (page: Page, label: string) =>
  page.locator(`span:text-is("${label}:") + span`);

const TOOLS = [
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
];

/** A plan file with a little of everything in it */
const planFile = (apiUrl?: string) => ({
  name: "plan.json",
  mimeType: "application/json",
  buffer: Buffer.from(
    JSON.stringify({
      theme: "nord",
      sliders: { withdrawalStartYearA: 10, monthlyWithdrawalA: 900 },
      inputs: { currentAmountA: "100000" },
      toggles: {
        advanced: true,
        rollover: false,
        showInflation: false,
        portfolio: true,
      },
      stock: {
        ...(apiUrl === undefined ? {} : { apiUrl }),
        holdings: [
          {
            symbol: "AAA",
            allocationPct: 60,
            currentPrice: 100,
            startPrice: 90,
          },
          { symbol: "BBB", allocationPct: 40, currentPrice: 55 },
        ],
      },
      budgetItems: [
        { id: "a", name: "Rent", amount: 1200, category: "Housing" },
      ],
      cashflows: [
        {
          id: "b",
          name: "Pension",
          kind: "income",
          lane: "A",
          amount: 700,
          startYear: 15,
          indexed: true,
        },
      ],
    }),
  ),
});
const chooseFile = (page: Page, apiUrl?: string) =>
  page.locator('input[type="file"]').setInputFiles(planFile(apiUrl));

describe("storage", () => {
  const stored = (page: Page) =>
    page.evaluate(async () => ({
      local: Object.keys(localStorage).sort(),
      session: Object.keys(sessionStorage),
      cookies: document.cookie,
      databases: (await indexedDB.databases()).length,
    }));
  const nothing = { local: [], session: [], cookies: "", databases: 0 };

  it("keeps nothing until it is told to, and nothing once it is told not to", async () => {
    await newContext();
    const page = await open("");
    await page.getByRole("button", { name: "Open calculator" }).click();
    await turnOn(page, "Advanced", ...TOOLS);
    await page.waitForTimeout(500);
    expect(await stored(page)).toEqual(nothing);

    await page.keyboard.press("Control+Shift+H");
    const consent = page.getByRole("switch", { name: "Local storage" });
    await consent.click();
    await expect
      .poll(async () => (await stored(page)).local)
      .toEqual(["th4_app_state", "th4_localstorage_enabled"]);
    await consent.click();
    await page.waitForTimeout(500);
    expect(await stored(page)).toEqual(nothing);

    // Back in again with nothing changed in between: it has to save afresh
    await consent.click();
    await expect
      .poll(async () => (await stored(page)).local)
      .toContain("th4_app_state");
  });

  it("does not let an older tab erase what a newer one saved", async () => {
    await newContext();
    const older = await open("");
    await older.getByRole("switch", { name: "Local storage" }).click();
    await older.waitForTimeout(400);

    const newer = await open();
    await turnOn(newer, "Advanced", "Scenarios");
    await newer.getByPlaceholder("Scenario name…").fill("Keep me");
    await newer.getByRole("button", { name: "Save", exact: true }).click();

    const scenarios = () =>
      older.evaluate(
        () =>
          (
            JSON.parse(localStorage.getItem("th4_app_state") ?? "{}") as {
              scenarios?: { name: string }[];
            }
          ).scenarios?.map((s) => s.name) ?? [],
      );
    await expect.poll(scenarios).toEqual(["Keep me"]);
    await older.getByRole("button", { name: "Open calculator" }).click();
    await older.waitForTimeout(700);
    expect(await scenarios()).toEqual(["Keep me"]);
    // and the older tab has it on screen, not just on disk
    await expect.poll(() => older.getByText("Keep me").count()).toBe(1);
  });
});

describe("entering amounts", () => {
  it("reads a pasted amount whatever is written around it", async () => {
    await newContext();
    const page = await open();
    const amount = box(page, "Investment A Current Amount");
    // Copied from a box on the page, since only Chrome grants a test the
    // clipboard itself
    await page.evaluate(() => {
      const source = document.createElement("textarea");
      source.id = "copy-from";
      document.body.append(source);
    });
    const source = page.locator("#copy-from");
    for (const [pasted, shown] of [
      ["$250,000.00", "$250,000"],
      ["USD 1,250,000.00", "$1,250,000"],
      ["1,000,000,000", "$1,000,000,000"],
      ["99999999999999", "$999,999,999,999"],
    ]) {
      await source.fill(pasted);
      await source.press("Control+A");
      await source.press("Control+C");
      await amount.click();
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Control+V");
      await page.keyboard.press("Tab");
      expect(await amount.inputValue(), pasted).toBe(shown);
    }
  });

  it("replaces an amount reached with the Tab key, as any box does", async () => {
    await newContext();
    const page = await open();
    const amount = box(page, "Investment A Current Amount");
    // The first stop, but for Firefox, which stops at a scrolling page itself
    const reached = () =>
      amount.evaluate((el) => el === document.activeElement);
    for (let i = 0; i < 2 && !(await reached()); i++)
      await page.keyboard.press("Tab");
    expect(await reached()).toBe(true);
    await page.keyboard.type("77000");
    await page.keyboard.press("Tab");
    expect(await amount.inputValue()).toBe("$77,000");
  });

  it("takes a contribution larger than the slider's usual span", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced");
    await enter(page, "Investment A Monthly Contribution", "8000");
    expect(
      await box(page, "Investment A Monthly Contribution").inputValue(),
    ).toBe("8000");
  });

  it("lets contributions follow Years again once the stop year is put back", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced");
    const stop = "Investment A Contribution Stop Year";
    await enter(page, stop, "20");
    await enter(page, stop, "30");
    await enter(page, "Investment A Years", "40");
    expect(await box(page, stop).inputValue()).toBe("40");
  });

  it("feeds FIRE from a budget built before FIRE was opened", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced", "Budget");
    await box(page, "Monthly amount").fill("5000");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await turnOn(page, "FIRE");
    expect(await box(page, "Annual Expenses").inputValue()).toBe("60000");
  });
});

describe("a target", () => {
  /** What the plan ends on, off the totals under the panels */
  const ending = async (page: Page) =>
    (await page
      .getByText(/^Investment A after/)
      .locator("..")
      .textContent())!
      .split("Investment")[0]
      .replace(/\D/g, "");

  it("moves the withdrawal as its slider is moved, and the plan ends on it", async () => {
    // With and without the other tool that can set the same withdrawal. It was
    // once taken off the slider for being that tool's job, and every test of
    // the day passed: they had been changed with it
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced");
    await enter(page, "Investment A Current Amount", "500000");
    const thumb = page.getByRole("slider", {
      name: "Investment A Target Value slider",
    });
    const withdrawal = box(page, "Investment A Monthly Withdrawal");
    for (const tool of ["", "Spending Guide"]) {
      if (tool) await turnOn(page, tool);
      await thumb.focus();
      await thumb.press("End");
      expect(Number(await withdrawal.inputValue())).toBeLessThan(50);
      const unspent = Number(await ending(page));
      let last = Number(await withdrawal.inputValue());
      for (let i = 0; i < 3; i++) {
        await thumb.press("PageDown");
        const now = Number(await withdrawal.inputValue());
        expect(now).toBeGreaterThan(last);
        last = now;
      }
      const goal = Number(
        await box(page, "Investment A Target Value").inputValue(),
      );
      expect(goal).toBeLessThan(unspent);
      // A dollar a month is worth about $2,300 by the end
      expect(Math.abs(Number(await ending(page)) - goal)).toBeLessThan(2_300);
    }
  });
});

describe("a rollover on the chart", () => {
  /** The ends of each of B's curves, in the chart's own pixels */
  const curvesOfB = (page: Page) =>
    page
      .locator('.recharts-wrapper path.recharts-curve[name="Investment B"]')
      .evaluateAll((paths) =>
        paths.map((path) => {
          const points = [
            ...path.getAttribute("d")!.matchAll(/(-?[\d.]+),(-?[\d.]+)/g),
          ].map(([, x, y]) => [Number(x), Number(y)]);
          return [points[0], points[points.length - 1]];
        }),
      );

  it("lifts B straight up on the day A joins it, under a marker that says so", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced", "Rollover");
    await enter(page, "Investment A Current Amount", "100000");
    await page.getByText(/^Rollover lands on the last day/).waitFor();
    await enter(page, "Investment A Years", "20");
    await page.getByText(/^Rollover lands on the last day/).waitFor({
      state: "detached",
    });
    await page.getByText("A rolls into B", { exact: true }).waitFor();

    const marker = Number(
      await page
        .locator(".recharts-reference-line line")
        .first()
        .getAttribute("x1"),
    );
    const [before, jump, after] = await curvesOfB(page);
    // Up to the day, straight up on it, and on from there
    expect(before[1][0]).toBeCloseTo(marker, 1);
    expect(jump.map(([x]) => x)).toEqual([before[1][0], before[1][0]]);
    expect(jump[0][1] - jump[1][1]).toBeGreaterThan(40);
    expect(after[0]).toEqual(jump[1]);

    // The day closes on the balance that includes A's
    const chart = page.locator(".recharts-wrapper");
    await chart.scrollIntoViewIfNeeded();
    const frame = (await chart.boundingBox())!;
    await page.mouse.move(frame.x + marker, frame.y + frame.height / 2);
    const tooltip = page.locator(".recharts-tooltip-wrapper");
    await tooltip.getByText("Year: 2047").waitFor();
    expect(await tooltip.textContent()).toMatch(
      /Investment A : \$732\.8KInvestment B : \$806\.1K/,
    );

    // One line again, and no marker, once it is switched off
    await turnOn(page, "Rollover");
    await page
      .getByText("A rolls into B", { exact: true })
      .waitFor({ state: "detached" });
    expect(await curvesOfB(page)).toHaveLength(1);
  });
});

describe("dated income and expenses", () => {
  it("are typed in, change the plan, and can be taken out again", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced", "Cashflows");
    await enter(page, "Investment A Current Amount", "900000");
    await enter(page, "Investment A Monthly Withdrawal", "4000");
    await page.getByRole("button", { name: "Add Income" }).click();
    // The new item's name is selected, so typing replaces it
    await page.keyboard.type("Pension");
    await enter(page, "Pension amount", "1500");
    await enter(page, "Pension from year", "7");
    const item = page.getByRole("group", { name: "Pension" });
    await item.getByRole("switch", { name: "Rises with inflation:" }).click();
    const drawn = row(page, "(A) Withdrawal");
    expect(await drawn.textContent()).toContain("$2,500–$4,000/mo");

    // An end is a date until the box is cleared again
    await enter(page, "Pension to year", "5");
    await item.getByText("it ends before it starts").waitFor();
    await enter(page, "Pension to year", "");
    await page.keyboard.press("Tab");
    expect(await box(page, "Pension to year").inputValue()).toBe("");
    expect(await drawn.textContent()).toContain("$2,500–$4,000/mo");

    await box(page, "Pension paid").selectOption("once");
    expect(await box(page, "Pension to year").count()).toBe(0);
    expect(await row(page, "(A) Cashflows").textContent()).toContain(
      "$1,500 in",
    );
    await item.getByRole("button", { name: "Remove Pension" }).click();
    expect(await row(page, "(A) Cashflows").count()).toBe(0);
  });
});

describe("replacing a plan", () => {
  it("says what an import replaces, and applies it only on a yes", async () => {
    await newContext();
    const page = await open();
    const amount = box(page, "Investment A Current Amount");
    await chooseFile(page);
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Replace your plan?").waitFor();
    await dialog.getByText("everything you have entered.").waitFor();
    // The file names no price server, so there is nothing to warn about
    expect(await dialog.getByText("share prices come from").count()).toBe(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    expect(await amount.inputValue()).toBe("$10,000");

    await chooseFile(page, "https://prices.example/{symbol}");
    await dialog.getByText("prices.example").waitFor();
    await dialog.getByRole("button", { name: "Replace" }).click();
    expect(await amount.inputValue()).toBe("$100,000");
    await page
      .getByText("Fetching sends these ticker symbols to prices.example.")
      .waitFor();
  });

  it("can take back a loaded and a deleted scenario", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced", "Scenarios");
    await page.getByPlaceholder("Scenario name…").fill("First");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    const amount = box(page, "Investment A Current Amount");
    await enter(page, "Investment A Current Amount", "77000");

    await page.getByRole("button", { name: "Load", exact: true }).click();
    expect(await amount.inputValue()).toBe("$10,000");
    await page.getByRole("button", { name: "Undo" }).click();
    expect(await amount.inputValue()).toBe("$77,000");

    await page.getByRole("button", { name: "Delete", exact: true }).click();
    await page.getByText("No saved scenarios yet").waitFor();
    await page.getByRole("button", { name: "Undo" }).click();
    await page.getByRole("button", { name: "Load", exact: true }).waitFor();
  });
});

describe("what leaves the browser", () => {
  it("locks an export, and opens it again only with its password", async () => {
    await newContext();
    const page = await open();
    const amount = box(page, "Investment A Current Amount");
    await enter(page, "Investment A Current Amount", "77000");
    await page.getByRole("button", { name: "Export JSON" }).click();

    const dialog = page.getByRole("dialog");
    const lock = dialog.getByRole("button", { name: "Encrypt & Download" });
    await box(page, "Password").fill("a made-up password");
    await box(page, "Confirm password").fill("another one");
    await lock.click();
    await dialog.getByText("Passwords don't match.").waitFor();
    await box(page, "Confirm password").fill("a made-up password");
    const download = page.waitForEvent("download");
    await lock.click();
    const file = await readFile(await (await download).path(), "utf8");
    expect(file).toContain("th4Encrypted");
    // Neither the figure nor the name of the box it was typed into
    expect(file).not.toMatch(/77000|currentAmount/);

    // Nothing was stored, so a fresh start has only the app's own figures
    await page.goto(`${url}?p=f`);
    expect(await amount.inputValue()).toBe("$10,000");
    await page.locator('input[type="file"]').setInputFiles({
      name: "locked.json",
      mimeType: "application/json",
      buffer: Buffer.from(file),
    });
    const unlock = dialog.getByRole("button", { name: "Decrypt" });
    await box(page, "Password").fill("not the password");
    await unlock.click();
    await dialog.getByText("Incorrect password").waitFor();
    await box(page, "Password").fill("a made-up password");
    await unlock.click();
    await dialog.getByRole("button", { name: "Replace" }).click();
    expect(await amount.inputValue()).toBe("$77,000");
  });

  it("asks for prices only from the server it names, and only when told to", async () => {
    await newContext();
    await context.route("https://prices.example/**", (route) =>
      route.fulfill({
        status: route.request().url().endsWith("BBB") ? 503 : 200,
        headers: { "access-control-allow-origin": "*" },
        json: { "Global Quote": { "05. price": "1,234.50" } },
      }),
    );
    const page = await open();
    await turnOn(page, "Advanced", "Portfolio");
    await page.keyboard.press("Control+Shift+S");
    const dialog = page.getByRole("dialog");
    await dialog
      .getByLabel("API URL")
      .fill("https://prices.example/quote?s={symbol}");
    await dialog.getByLabel("Symbols to add").fill("aaa, bbb");
    await dialog.getByRole("button", { name: "Add", exact: true }).click();
    expect(trouble).toEqual([]);

    await dialog.getByRole("button", { name: "Fetch", exact: true }).click();
    // One answers and one does not: the first is used, the second is reported
    await dialog
      .getByText(/BBB.*503/)
      .first()
      .waitFor();
    const start = (symbol: string) =>
      dialog.getByLabel(`${symbol} projection start price`).inputValue();
    expect(await start("AAA")).toBe("1234.5");
    expect(await start("BBB")).toBe("");
    // Everything that left the app is noted there: these two, and no more
    expect(trouble.splice(0).sort()).toEqual([
      "contacted https://prices.example/quote?s=AAA",
      "contacted https://prices.example/quote?s=BBB",
    ]);

    await dialog.getByRole("button", { name: "Close" }).click();
    await page
      .getByText("Fetching sends these ticker symbols to prices.example.")
      .waitFor();
    await page.getByText("$1,234.50").first().waitFor();
  });
});

describe("the error screen", () => {
  it("hands back a saved plan, and deletes it only on a second yes", async () => {
    await newContext();
    const page = await open("");
    await page.getByRole("switch", { name: "Local storage" }).click();
    await page.getByRole("button", { name: "Open calculator" }).click();
    const amount = box(page, "Investment A Current Amount");
    await enter(page, "Investment A Current Amount", "77000");
    const saved = () =>
      page.evaluate(() => localStorage.getItem("th4_app_state"));
    await expect.poll(saved).toContain("77000");

    /** Makes every render from here on throw, until the page is loaded again */
    const breakIt = async (width: number) => {
      await page.evaluate(() => {
        Object.defineProperty(Intl.NumberFormat.prototype, "format", {
          get: () => {
            throw new Error("A made-up failure");
          },
        });
      });
      // A new size redraws the chart, if nothing has been redrawn already
      await page.setViewportSize({ width, height: 800 });
      await page.getByRole("alert").getByText("A made-up failure").waitFor();
    };

    await breakIt(1000);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Download my data" }).click();
    const rescued = await readFile(await (await download).path(), "utf8");
    expect(rescued).toBe(await saved());
    await page.getByRole("button", { name: "Reload" }).click();
    await expect.poll(() => amount.inputValue()).toBe("$77,000");

    await breakIt(900);
    await page.getByRole("button", { name: "Reset stored data" }).click();
    expect(await saved()).toContain("77000");
    await page
      .getByRole("button", { name: "Delete saved data and reload" })
      .click();
    // The front page, as on a first visit, with nothing of the old plan left
    await page.getByRole("button", { name: "Open calculator" }).click();
    expect(await amount.inputValue()).toBe("$10,000");
    expect(await saved()).not.toContain("77000");
    // That failure was made here. Any other one still fails the test.
    trouble = trouble.filter((line) => !line.includes("A made-up failure"));
  });
});

describe("the simulation", () => {
  it("answers from its worker, under the live site's security policy", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced");
    await enter(page, "Investment A Monthly Withdrawal", "60");
    await turnOn(page, "Monte Carlo");
    await row(page, "(A+B) Median Outcome").waitFor();
    expect(page.workers()).toHaveLength(1);
    const first = await row(page, "(A+B) Median Outcome").textContent();

    // The last of a burst is the one that counts
    for (const gain of ["11", "12", "13"])
      await enter(page, "Investment A Return (%)", gain);
    await expect
      .poll(() => row(page, "(A+B) Median Outcome").textContent())
      .not.toBe(first);
    await page.getByRole("button", { name: "Export PDF" }).isEnabled();
  });

  it("still answers where a worker cannot be had", async () => {
    await newContext();
    await context.route(/monte-carlo\.worker/, (route) => route.abort());
    const page = await open();
    await turnOn(page, "Advanced", "Monte Carlo");
    await row(page, "(A+B) Median Outcome").waitFor();
  });

  it("hears an export pressed straight from a box, and waits for its figures", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced", "Monte Carlo", "Spending Guide");
    await row(page, "(A+B) Median Outcome").waitFor();
    // Typed and not confirmed: pressing the button is what commits it, and
    // every figure in the report then has to be worked out again
    await box(page, "Investment A Current Amount").fill("77000");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF" }).click();
    const report = await readFile(await (await download).path());
    const text = [...report.toString("latin1").matchAll(/stream\r?\n/g)]
      .map(({ index, 0: mark }) => {
        try {
          return inflateSync(report.subarray(index + mark.length)).toString(
            "latin1",
          );
        } catch {
          return "";
        }
      })
      .join();
    expect(text).toContain("$77,000");
    const shown = (await row(page, "(A+B) Median Outcome").textContent())!;
    expect(text).toContain(shown);
    // The guide's answer is on the page as a sentence and in the report as a row
    expect(text).toContain("Largest Withdrawal");
  });

  it("exports a report whose figures are finished", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced", "Monte Carlo");
    await row(page, "(A+B) Median Outcome").waitFor();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export PDF" }).click();
    const report = await download;
    expect(report.suggestedFilename()).toMatch(
      /^investment-report-\d{4}-\d{2}-\d{2}\.pdf$/,
    );

    // The chart is in it, at twice its size on screen, and is not a blank: an
    // empty picture of that size packs down to under 3 kB
    const chart = await page.locator(".recharts-wrapper").boundingBox();
    const pdf = await readFile(await report.path(), "latin1");
    const image = pdf
      .split("endobj")
      .find((object) => object.includes("/Subtype /Image"));
    const entry = (name: string) =>
      Number(image?.match(new RegExp(`/${name} (\\d+)`))?.[1]);
    expect(entry("Width")).toBe(Math.round((chart?.width ?? 0) * 2));
    expect(entry("Length")).toBeGreaterThan(10_000);
  });
});

describe("the spending guide", () => {
  const spending = async (page: Page) => {
    await turnOn(page, "Advanced", "Spending Guide");
    await enter(page, "Investment A Current Amount", "1000000");
    await enter(page, "Investment A Return (%)", "7");
    await enter(page, "Investment A Monthly Withdrawal", "6000");
  };
  const offer = (page: Page) => page.getByRole("button", { name: /^Set A to/ });

  it("sets the withdrawal it offers, which then has the chance it said", async () => {
    await newContext();
    const page = await open();
    await spending(page);
    await page
      .getByText(/\$6,000 a month lasts to the end of its 30 years/)
      .waitFor();
    expect(page.workers()).toHaveLength(1);
    const offered = (await offer(page).textContent())!.replace(/\D/g, "");
    await offer(page).click();
    expect(
      await box(page, "Investment A Monthly Withdrawal").inputValue(),
    ).toBe(offered);
    await page.getByText("That is the most that does in 90%.").waitFor();
    // The other tool, counting for itself
    await turnOn(page, "Monte Carlo");
    await row(page, "(A) Chance of Running Out").waitFor();
    expect(await row(page, "(A) Chance of Running Out").textContent()).toBe(
      "10%",
    );
    expect(page.workers()).toHaveLength(2);
  });

  it("still answers where a worker cannot be had", async () => {
    await newContext();
    await context.route(/spending-guide\.worker/, (route) => route.abort());
    const page = await open();
    await spending(page);
    await page
      .getByText(/\$6,000 a month lasts to the end of its 30 years/)
      .waitFor();
  });

  it("opens a plan from before it with its spending rule still on", async () => {
    await newContext();
    const page = await open();
    await page.locator('input[type="file"]').setInputFiles({
      name: "old.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({
          theme: "nord",
          sliders: { withdrawalRateA: 5, projectedGainA: 6 },
          inputs: { currentAmountA: "600000" },
          toggles: {
            advanced: true,
            rollover: false,
            showInflation: false,
            portfolio: false,
            dynamicWithdrawal: true,
          },
        }),
      ),
    });
    await page.getByRole("button", { name: "Replace" }).click();
    await page
      .getByText("Investment A pays 5% of its balance a year, $2,500 a month")
      .waitFor();
    expect(
      await box(page, "Investment A Guardrail Width (%)").inputValue(),
    ).toBe("0");
    // Back to a fixed withdrawal, and its own controls with it
    await turnOn(page, "Spending rule");
    await box(page, "Investment A Monthly Withdrawal").waitFor();
  });
});

describe("what fits and what shows", () => {
  for (const width of [360, 320]) {
    it(`fits every tool on a ${width}px phone`, async () => {
      await newContext({
        viewport: { width, height: 780 },
        isMobile: true,
        hasTouch: true,
      });
      const page = await open();
      await chooseFile(page);
      await page.getByRole("button", { name: "Replace" }).click();
      await turnOn(page, ...TOOLS.filter((tool) => tool !== "Portfolio"));
      // Rollover is among them, so the simulated pool goes by that name
      await row(page, "(Portfolio) Median Outcome").waitFor();
      const past = await page.evaluate(() => {
        const frame = document.querySelector("main")!.parentElement!;
        return frame.scrollWidth - frame.clientWidth;
      });
      expect(past).toBe(0);
    });
  }

  it("shows the keyboard where it is, on every kind of control", async () => {
    await newContext();
    const page = await open();
    await chooseFile(page);
    await page.getByRole("button", { name: "Replace" }).click();
    await turnOn(page, ...TOOLS.filter((tool) => tool !== "Portfolio"));
    await page.evaluate(() => {
      (document.activeElement as HTMLElement).blur();
      const still = document.createElement("style");
      still.textContent = "*{transition:none!important}";
      document.head.append(still);
    });
    const hidden = new Set<string>();
    const met = new Set<string>();
    for (let i = 0; i < 120; i++) {
      await page.keyboard.press("Tab");
      const control = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement) || el === document.body) return null;
        const look = () => {
          const { outlineStyle, outlineWidth, boxShadow, borderColor } =
            getComputedStyle(el);
          return [
            outlineStyle === "none" ? "0px" : outlineWidth,
            boxShadow,
            borderColor,
          ].join();
        };
        const focused = look();
        el.blur();
        const resting = look();
        el.focus({ focusVisible: true });
        return {
          kind: el.getAttribute("role") ?? el.tagName.toLowerCase(),
          name: el.getAttribute("aria-label") ?? el.textContent.trim(),
          shows: focused !== resting,
        };
      });
      if (!control) continue;
      met.add(control.kind);
      if (!control.shows) hidden.add(`${control.kind} ${control.name}`);
    }
    expect([...hidden]).toEqual([]);
    expect([...met]).toEqual(
      expect.arrayContaining(["switch", "button", "slider", "input"]),
    );
  });

  it("names both investments on screen, not only to a screen reader", async () => {
    await newContext();
    const page = await open();
    await turnOn(page, "Advanced");
    for (const name of ["Investment A", "Investment B"]) {
      await page.getByRole("heading", { name, exact: true }).waitFor();
      await page.getByText(`${name} after 30 years`).waitFor();
    }
  });
});
