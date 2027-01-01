# fi — Investment Growth Calculator

A client-side investment planning app built with React 18, TypeScript, Vite,
Stitches, Radix UI, and Recharts. Everything runs in the browser — no backend,
no accounts; state persistence is opt-in via localStorage or JSON export.

## Features

- **Dual investment lanes (A/B)** with monthly compound growth, contributions,
  withdrawals, fees, and inflation adjustment
- **Partial years** — horizon, contribution stop year, and withdrawal start
  year all accept fractional values (e.g. `10.5`), resolved to whole months
- **Rollover** — roll Investment A's ending balance into B at A's finish year.
  The chart marks the day, and B's line rises on it
- **Target value** — mark a goal for the ending balance: a dashed line on the
  chart, and the info panel reports the first year the plan reaches it. In
  advanced mode with fixed withdrawals the app also solves the monthly
  withdrawal that lands on the goal. The target never moves the assumed
  return, the contribution or any other input, and it is stored exactly as
  entered even when the plan does not reach it; both rules are pinned by
  `src/common/helpers/__tests__/target-contract.test.ts`
- **Spending guide** — the largest fixed withdrawal with the chance of lasting
  you choose, and the balances at which it is worth cutting or has room to rise.
  Every figure is the plan put through the same 2,000 markets Monte Carlo draws,
  with one number changed, so the guide and the "Chance of Running Out" rows
  count the same runs and a withdrawal it suggests has, once set, the chance it
  was suggested for (`src/common/helpers/spending-guide.ts`, held to that by its
  contract test). Where there is a target value, lasting includes leaving it.
  The target slider sets what the plan line can pay and still end there; the
  guide says what most markets can, and sets it only when its button is pressed
- **Spending rule** — part of the same tool: a fixed withdrawal, or a share of
  the balance reviewed once a year and held between a floor and a ceiling, on the
  plan line and in every simulated market. With a Guardrail Width a review leaves
  the withdrawal alone until it has drifted that far from the rate; at 0 it is
  reset every year. This was a tool of its own, Dynamic Withdrawal: plans saved
  with it open with the rule on, no width, and the figures they had
- **Withdrawal tax** — one flat effective rate on every dollar drawn. With it
  on, the withdrawal figures are what you get to **spend**, and the plan sells
  `spending ÷ (1 − rate)` to deliver it. A share-of-balance rate stays a draw on
  the balance ("4% of the balance" has a settled meaning outside this app); its
  floor and ceiling are spending, so they gross up like the fixed figure.
- **Indexed spending** — the fixed monthly withdrawal is a today's-dollars
  figure that rises with inflation, rather than a flat nominal instruction. A
  plan told prices rise 3% a year and then handed a grocery bill held flat for
  twenty years is describing a 45% real spending cut it never announces.
- **SEPP limit** — for withdrawals that begin before 59½, compares the first one
  with the most a series of substantially equal periodic payments could pay
  (the highest of the three methods in IRS Notice 2022-6, on the IRS tables,
  which ship with the app), and names whatever in the plan would break the
  series. An estimate, not tax advice. The age and the interest rate are typed
  in and never looked up. The PDF carries the verdict without the age, the
  dollar limit or the end date, because a limit printed beside a balance and a
  rate can be worked back to an age.
- **Early access** — draws on an account before its ordinary withdrawals begin,
  from Roth contributions and then from yearly conversions once each has aged
  five years. The plan line and every Monte Carlo path step the same ledger
  (`src/common/helpers/early-access.ts`, which lists what it leaves out).
  Running short of _reachable_ money is reported apart from running out: the
  account can be full and the money still waiting.
- **Cashflows** — income and expenses with dates: a pension, Social Security,
  school fees, the sale of a house. Income pays for that month's expenses, then
  for the withdrawal, and what is left over goes into the account, so the
  account sells only what income does not cover, and only that part is grossed up
  for tax. The plan line and every Monte Carlo path step the same monthly figures
  (`src/common/helpers/plan-flows.ts`). An item can rise with inflation or stay
  the same dollars, and one that falls outside its investment's years says on
  screen that it is never paid. The PDF lists amounts and years, never the names.
- **What the line leaves out** — an Advanced-mode plan that takes money out says
  so above the chart: that the line assumes the same return every year while
  Monte Carlo is off, and what a flat withdrawal will buy by the end while
  Indexed Spending is off.
- **Monte Carlo simulation** — percentile bands (P10–P90) from randomized
  annual returns, in combined, individual, or rollover modes. Like every tool
  toggle it is Advanced-mode only: leaving Advanced mode stops the simulation
  rather than hiding a cone that cannot be switched off. The seed is a
  fixed constant, so the same plan always draws the same cone. The return
  slider is the _arithmetic mean_ of the annual draw, so the simulated median
  trails the deterministic plan line — the more volatility and the longer the
  horizon, the further (1.5% at σ 12 over 30 years, 10% at σ 30). That gap is
  the cost of compounding a volatile return rather than a steady one, and it is
  deliberately left uncorrected: see the header of
  `src/common/helpers/monte-carlo.ts`
- **Return model** — `clustered` (the default) or `normal`. Both keep the
  return and volatility sliders' plain reading exactly, including over a long
  horizon; only the ORDER bad years arrive in changes. `normal` draws every
  year independently. `clustered` switches between a calm and a crisis market
  that each tend to persist, so bad years arrive in runs the way 1973–74,
  2000–02 and 2008–09 did — which is what actually empties a portfolio being
  drawn down, and which independent draws almost never produce.
- **Per-account depletion** — in combined and rollover mode the percentile
  rows describe the **summed** portfolio while the depletion rows describe the
  **accounts**, and each says which. They are different pools: a lane drawing
  9% a year beside a lane that only saves reports the spending lane's risk
  next to a 10th percentile made almost entirely of the saving lane's money.
- **Portfolio capital preservation** — the share price each holding has to reach
  for the plan to hold (live quotes via a configurable stock API). Prices grow at
  the plan's own return after fees; money paid in or taken out changes how many
  shares there are, not what each has to be worth. They are always in the dollars
  of the day, because that is what a quote is in.
- **FIRE calculator** — years to FIRE is read off the same engine as the chart,
  run on every account and summed, so contributions stay level and stop when the
  plan says. The plan's own withdrawals are left out.
- **Budget builder, scenario snapshots, PDF export**

### Modelling defaults that changed

Three defaults moved because they were wrong, not because they were arbitrary.
They do **not** all reach the same people, and the difference matters:

| Setting       | Was | Now         | Who it reaches                                                                                                                                                                                                                                                                                                                                                                            |
| ------------- | --- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Volatility σ  | 12  | 18          | **Only new plans.** `volatilityA/B` has been in `DEFAULT_SLIDERS` for a while, so every export and every localStorage record written since then carries an explicit value that `normalizeState` preserves. A stored 12 stays 12 — which means the defect below stays in force, silently, for exactly the people who already have plans. Set σ to 18 by hand to get the corrected figures. |
| Return model  | —   | `clustered` | **Every plan.** It is a toggle no previous build ever wrote, so it is absent from every existing export and record, and all of them take the new default on load. Set it back with the Return model switch.                                                                                                                                                                               |
| Paths per run | 500 | 2,000       | **Every plan, unavoidably.** `MONTE_CARLO_SIM_COUNT` is a module constant with no key in the saved state and no control anywhere, so there is nothing to set by hand.                                                                                                                                                                                                                     |

Why each is right:

- **σ 18.** σ is the spread of the annual _rate_ the engine compounds monthly,
  so the calendar years it produces are ~1.115× wider. σ 18 gives years
  averaging 12.1% arithmetic / 10.3% geometric with a 20.1-point spread — the
  US large-cap record. σ 12 produced a market a third less variable than any
  broad index has ever been. The simulated geometric mean is unchanged, so this
  widens the cone without moving the return the plan compounds.
- **`clustered`.** Independent annual draws almost never produce the clustered
  bad sequence that actually sinks a withdrawal plan. Measured on a $400,000
  pot drawing $1,333/mo over 30 years at the same mean and σ: 0.07% ruin under
  `normal`, 0.27% under `clustered`; at σ 18, 1.97% and 2.56%.
- **2,000 paths.** At 500 the depletion share printed to whole-percent
  resolution carries a sampling standard deviation of about 2 points. A fixed
  seed made that error reproducible, not small.

### Deliberately not modelled

- **The guide's own lines, followed automatically.** A fixed withdrawal stays
  fixed in the simulation: the guide says when you would change it. Following it
  would mean asking for a chance of lasting at every review of every path, on the
  plan line as well as in the cone, and a table prepared beforehand cannot stand
  in for that once a pension is still to come, which is when the answer matters
  most. A rule that reads the balance needs neither, so that is the one that is
  simulated.
- **Stochastic inflation.** Measured at **0.00 percentage points** of ruin on
  both a stressed and a near-safe plan at every setting tried, because
  inflation then reached the balance through exactly one channel (a
  share-of-balance rule's indexed floor and ceiling) and that clamp does not
  bind on the app's own defaults. The only figure it moved — the real-track
  10–90 width — moved less than the arbitrary choice of `MONTE_CARLO_SEED`
  already moves it. Indexed spending and cashflows that rise with inflation are
  the first-order version of the same concern; the first of them moves ruin by
  tens of points.
- **A historical block bootstrap.** It would need a hard-coded annual return
  table in a client-side bundle, and it would silently override the return and
  volatility sliders — a bootstrap's mean is whatever history was. The
  regime-switching model gets the clustering while keeping the sliders exact.
- **Fat tails as a separate model.** The engine draws one return per _year_,
  and fat tails are a daily/monthly fact that averaging washes out by the time
  a year is up. The non-normality that does survive annual aggregation is
  negative skew (about −0.43), so it is folded into the clustered model's
  innovation rather than shipped as a family of its own.
- **Multiple asset classes, glide paths, rebalancing, correlations.** A static
  stock/bond blend with no rebalancing is arithmetically just a lower mean and
  a lower σ, which the two existing sliders already express. The one thing a
  multi-asset model buys that they cannot is a glide path, and that is
  structural.
- **The share-of-balance rule's default ceiling.** It is the default track span
  ($10,000/mo), so it binds on any portfolio above about $3,000,000 — a
  figure nobody chose. Raising the default is not the fix: the withdrawal,
  floor and ceiling controls must span every stored one, so a large
  default stretches all three tracks and leaves a real $2,000 withdrawal at
  0.2% of the slider. A ceiling that is genuinely absent needs an optional
  value rather than a large one. Until then the binding is **disclosed** — the
  withdrawal row says "held at the ceiling" rather than printing a flat number
  that looks like a policy — and it is **escapable**: the three withdrawal
  boxes accept any figure up to $1,000,000/mo whatever their track shows, and
  the track re-spans around what you type.

## Development

```sh
npm install
npm --prefix infra install   # lint type-checks the CDK sources too
npm run dev          # start Vite dev server (plain http, this machine only)
npm run dev -- --host # same, but reachable from your network (e.g. a phone)
npm run dev:https    # plus a mkcert TLS cert (see Local Subdomain Testing)
npm test             # run vitest suite
npm run test:browser # build the app and drive it in the installed Chrome
npm run lint         # eslint, --max-warnings 0
npm run typecheck    # tsc -b
npm run format       # prettier --write .
npm run format:check # prettier --check . (what CI runs; never rewrites)
npm run build        # tsc -b + vite build → dist/
```

`npm run build` is side-effect free: it writes `dist/` and nothing else. The
same five checks — `lint`, `typecheck`, `format:check`, `test`, `build` — run
in CI (`.github/workflows/ci.yml`) and in CodeBuild (`buildspec.yml`).

`npm run test:browser` runs in CI as well, as a job of its own, in Chrome, Firefox
and WebKit (the engine inside Safari). It covers what only a browser can answer:
two tabs sharing one saved plan, pasting, an encrypted export and back, price
lookups, the PDF's chart, the error screen, what fits on a phone, where the
keyboard is, and that the app works under the live site's content security policy.

On your machine it uses the Chrome already installed and downloads nothing; point
`FI_CHROME` at another Chromium to use that instead
(`FI_CHROME=/usr/bin/chromium npm run test:browser`). For one of the others:

```bash
npx playwright-core install firefox          # or webkit
FI_BROWSER=firefox npm run test:browser
```

The dev server answers this machine only. One the whole network can reach is also
one that every flaw in it reaches, and Vite has had one that ran code on the
developer's machine (CVE-2026-140097), so opening it up is a flag you pass rather
than the default. To update dependencies use npm 11 (`npx npm@11 audit fix`): the
npm that comes with Node 22 crashes on this lockfile.

There are no npm workspaces here, so the root install does not populate
`infra/node_modules`. `npm run lint` lints `infra/**/*.ts` with full type
information and fails on a fresh clone until `npm --prefix infra install` has
been run; both pipelines install it for the same reason.

## Deployment (AWS)

The site deploys as a static bundle to S3 behind CloudFront. Hashed files
under `assets/` are uploaded with a one-year immutable cache header; everything
else (`index.html`) is `no-cache`, so a new deploy is picked up immediately.

**There are two deploy paths, and only the first one is live today.** Pushing to
`master` is neither: it runs the checks and publishes nothing.

`fi.ak4.dev` is currently served by a CloudFront distribution and an S3 bucket
that were created by hand and belong to no CloudFormation stack. The CDK app
in `infra/` describes the site it _should_ be, but it has never been deployed
for this domain: its stack does not exist. Deploying it as-is would not update
the live site — it would try to create a second distribution claiming the same
alias, which CloudFront refuses while another distribution holds it.

**Deploy the live site** (what shipping this app means today):

```sh
FI_BUCKET=<bucket> FI_DIST_ID=<distribution-id> npm run deploy
```

The bucket and distribution ID are not in the repo. `deploy` builds, uploads
with the cache-control policy above, and invalidates the distribution.

`scripts/deploy.sh` wraps that with the things a bare `npm run deploy` leaves
to you: it installs the `aws` CLI into a venv when the machine has none, runs
the same five checks CI does **before** anything reaches AWS, prints the commit
being shipped and warns when it is not what the remote has, and then polls the
live site until it serves the content-hashed entry chunk that was just built —
so a deploy that uploaded but never became visible is reported as a failure
rather than a success. It ends by warning if the page is served without its
caching rule or its security headers.

The security headers on the live site come from a CloudFront response headers
policy attached to the distribution by hand. It repeats the one in
`infra/lib/static-site-stack.ts`; change them together. The browser tests run the
app under the stack's copy.

It reads `FI_BUCKET` and `FI_DIST_ID` from the environment and has **no
defaults**, so the script names no bucket, distribution, account or domain.
`FI_SITE` is optional; without it the last step has nothing to poll and is
skipped. If the site sits behind HTTP Basic auth, set `FI_SITE_AUTH` to
`user:password` so that poll is let in. Keep your own values in a wrapper
outside version control:

```sh
#!/usr/bin/env bash
FI_BUCKET=... FI_DIST_ID=... FI_SITE=https://... \
  exec "$HOME/th4dev/scripts/deploy.sh" "$@"
```

```sh
scripts/deploy.sh              # build, publish, verify
scripts/deploy.sh --dry-run    # everything up to the build; writes nothing
scripts/deploy.sh --no-verify  # skip the post-publish fetch
```

**Deploy the CDK stack** (`npm run deploy:cdk`) provisions the intended
infrastructure from scratch: bucket, certificate, distribution with security
headers, and Route 53 aliases. Moving the domain onto it means releasing the
aliases from the existing distribution first, so it is a migration with a
cutover, not an update. `fi.ak4.dev` is its only target and it provisions that
one name only: no wildcard SANs and no `*.fi.ak4.dev` records, though the
live distribution does serve `*.fi.ak4.dev`. The `f.` subdomain the app knows
about is a local-development convenience (see Local Subdomain Testing); in
production the same page is reached as `fi.ak4.dev/?p=f`.

Its cache-control policy lives in exactly one place, the `BucketDeployment`
pair in `infra/lib/static-site-stack.ts`, which is why the `sync` script
duplicates rather than defines it.

```sh
cd infra
npm install
npm run configure   # writes deploy-config.json (see deploy-config.example.json)
npm test            # CDK assertion tests (no deploy-config.json needed)
cd .. && npm run deploy:cdk
```

First-time prerequisites for the CDK path, in this order:

0. Install the CDK toolchain: `npm --prefix infra install`.
1. The Route 53 public hosted zone for the domain must already exist — the
   stack looks it up by attributes rather than creating it, and its zone ID
   goes into `deploy-config.json`.
2. Bootstrap the target account/region once:
   `npx cdk bootstrap aws://<account-id>/us-east-1`. `BucketDeployment`
   publishes S3 assets, so an unbootstrapped environment fails the first
   deploy with a CDK bootstrap-version error.

Every stack deploys to `us-east-1` (CloudFront only accepts ACM certificates
from that region); any other `region` in `deploy-config.json` is rejected.

**CodeBuild**: an AWS pipeline runs `buildspec.yml` on every push to `master`: the
same lint/typecheck/format/test gate as GitHub Actions, then a build. Its publish
step is switched off on purpose. It used to copy the build to the live bucket a
few minutes after each push, without the cache-control metadata and without
clearing CloudFront, so it undid part of every deploy made in the meantime.

## Local Subdomain Testing

This project supports subdomain-based routing in development.

- Map both hostnames to your machine first — `local.dev` and `f.local.dev` are
  real registrable `.dev` names, so without this the browser resolves them on
  the public internet. Add to `/etc/hosts`:

  ```
  127.0.0.1 local.dev f.local.dev
  ```

- Run the dev server with TLS: `npm run dev:https` (that is `FI_HTTPS=1 vite`;
  the env var is what `vite.config.ts` checks)
- Open your mapped host with HTTPS, for example: `https://f.local.dev:5173`.
  Opening `f.local.dev` immediately redirects to `local.dev:5173/?p=f`, so
  every visit ends up on the one origin and all saved state stays in a single
  `localStorage` bucket rather than being split per subdomain.
- Without a subdomain, `?p=<page>` on the root origin (e.g. `?p=f`) is equivalent to the `f.` subdomain and takes priority over the remembered page

Why HTTPS is required here, and only here:

- Browsers enforce HTTPS for `.dev` domains via HSTS preload.
- If you use HTTP with a `.dev` hostname, browsers will try TLS anyway and can
  show SSL errors.
- Plain `http://localhost:5173` is already a secure context, so the app itself
  never needs TLS locally. That is why `npm run dev` does not set it up:
  `vite-plugin-mkcert` downloads the `mkcert` binary and runs `mkcert -install`,
  which writes a root CA into your system and browser trust stores and usually
  wants sudo. `npm run dev:https` opts into that; `npm run dev` does not, and so
  it also starts in sandboxes and containers with no TTY.
