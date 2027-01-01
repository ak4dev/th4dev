# Copilot Instructions for fi

## Project Overview

fi is a React + TypeScript investment calculator with:

- Dual-track (A/B) investment growth projections
- Monte Carlo confidence bands
- FIRE (Financial Independence, Retire Early) calculator
- Fee & expense ratio tracking
- Budget builder with category breakdown
- Dated income and expenses (cashflows)
- Spending guide: the withdrawal for a chosen chance of lasting, and when to change it
- Scenario snapshot save/load/compare
- PDF report export
- Portfolio capital preservation analysis
- CDK infrastructure for multi-environment AWS deployment (S3 + CloudFront + Route53)

## Commit Conventions

All commits MUST use **Conventional Commits** format:

```
type(scope): short description

Optional body with more detail.

Co-authored-by: Copilot <223556219+Copilot@users.noreply.github.com>
```

### Types

- `feat` — New feature
- `fix` — Bug fix
- `refactor` — Code restructuring without behavior change
- `test` — Adding or updating tests
- `docs` — Documentation changes
- `chore` — Tooling, config, dependency updates
- `style` — Formatting only (no logic change)

### Scopes

Use the feature area: `fees`, `monte-carlo`, `fire`, `scenarios`, `budget`, `pdf`, `portfolio`, `ui`, `infra`, `chart`, etc.

## Code Style

- **Language**: TypeScript (strict mode)
- **CSS-in-JS**: Stitches (`stitches.config.ts` for theme tokens)
- **Components**: Radix UI primitives for accessible toggles, popovers, sliders
- **Charts**: Recharts (`ComposedChart` with Area + Line)
- **Testing**: Vitest with `globals: false` (import `describe`, `it`, `expect`, `vi`), test files in `src/**/__tests__/**/*.test.ts`. Those run without a browser; what only one can answer goes in `browser-tests/`
- **Formatting**: Prettier (pinned devDependency, default config) formats the whole repo — `npm run format` writes, `prettier --check .` verifies. Prettier's defaults put semicolons at EOL; match the surrounding file, never restyle it.
- **Comments**: Only when clarifying non-obvious logic. No commented-out code.
- **No emojis**: Never use emoji characters in UI text, labels, or code unless explicitly requested by the user.
- **Theme colors**: Always use Stitches theme tokens (`$cyan`, `$green`, `$comment`, etc.) for colors. Quiet TEXT is `$label`; `$comment` is for borders and fills, and is too faint to read in most themes. Coloured TEXT and chart lines use the accent's `Ink` (`$greenInk`), worked out per theme to be readable; the plain accent is for fills. Never hardcode colors outside of `stitches.config.ts` theme definitions.
- **Conventional Commits**: All commits must follow Conventional Commits format (`type(scope): description`).
- **No auto-push**: Never `git push` unless the user explicitly asks. Commit locally only.

## Architecture

### Toggle System

- Core toggles (Advanced, Inflated) always visible
- Tool toggles (Rollover, Fees, Portfolio, Monte Carlo, FIRE, Scenarios, Budget, Cashflows, Spending Guide, Taxes, Indexed Spending, SEPP Limit, Early Access) visible only in Advanced mode
- `TogglesState` is defined ONCE, in `src/common/types/types.ts` (`TH4State.toggles` is a `TogglesState`) — never redeclare it locally

### State Management

- Sliders: `SliderValues`, inputs: `InputValues` — both keyed by the vocabulary in `app-constants.ts`, so a mistyped key does not compile
- Toggles: Typed object (`TogglesState`)
- All persisted to localStorage when user consents, through one `createStateLink` per tab: several tabs share the record, and each has to take in what the others save before it writes

### Calculator Engine

- `InvestmentCalculatorProps` (`src/common/types/types.ts`) is a plain input object with no setter callbacks; callers construct an `InvestmentCalculator`, call `calculateGrowth()`, and read results from its getters (`getGrowthMatrix()`, `getWithdrawalSchedule()`, `getCumulativeFees()`, ...)
- `dynamicWithdrawal?: DynamicWithdrawal` (the share-of-balance rule: rate %, floor, ceiling, guardrail width) replaces `monthlyWithdrawal` when present. It is a setting of the Spending Guide, so the hub passes it only when `isDynamic(toggles)`; both engines ask `ruleWithdrawal` once a year
- The Spending Guide (`spending-guide.ts`) asks the simulation and never works a figure out for itself: it replays the markets of `drawMarkets` with one number of the plan changed. Anything that changes how a run is simulated is therefore already in it
- A target (`solveLaneTarget`) moves the fixed monthly withdrawal and no other input, and only where that withdrawal is on screen (`targetSolvesWithdrawal`); `target-contract.test.ts` holds it to that
- `cashflows?: PlanCashflow[]` (dated income and expenses) is set against the fixed withdrawal by `planFlows` in `plan-flows.ts`, once per plan; both engines step the result — change the order money is used in there, never in one engine
- `earlyAccess?: EarlyAccess` (draws before `withdrawalStartYear`) is stepped by ONE ledger, `EarlyAccessLedger` in `early-access.ts`, which both engines call — change the rules there, never in one engine

### Privacy

- **User privacy is held above all else.** No data of any kind may be stored or persisted without explicit opt-in via the localStorage consent toggle.
- CRUD helper functions (budget-manager, cashflow-manager, scenario-manager) must be **pure** — they compute and return new arrays without localStorage side effects.
- The PDF is made to be shared: never export the user's age, or a figure it can be worked back from (see `SeppPanel.tsx`), or the names the user gave their cashflows.
- All persistence flows through the single consent-gated `useEffect` in `App.tsx`.
- Whenever consent is absent (at boot and on revoke), all localStorage keys (including legacy standalone keys) are purged.

### Adding a New Feature Toggle

1. Add the field to `TogglesState` in `src/common/types/types.ts`
2. Add its default (`false`) to `DEFAULT_TOGGLES` in `src/common/helpers/state-manager.ts`
3. Nothing to add to `isValidTH4State`: the guard iterates the keys of `DEFAULT_TOGGLES` (a boolean or nothing for every switch, a string for the two that name a mode, whose value `normalizeState` checks; only `advanced`, `rollover`, `showInflation` and `portfolio` are required so older exports still import)
4. Add the key, label and hint (what the tool changes) to `TOOL_TOGGLES` in `src/components/calculator/ToolSwitches.tsx` (rendered as a `ToggleSwitch` in the Tools section)
5. Conditionally render feature UI when the toggle is on

## Testing

- Run app tests: `npx vitest run`
- Run browser tests: `npm run test:browser` (builds the app, needs Chrome installed; `FI_BROWSER=firefox` or `webkit` for the others)
- Run CDK tests: `cd infra && npx jest` (needs no `deploy-config.json`; tests use temp files)
- Use `vi.useFakeTimers()` frozen to Jan 15, 2026 for time-sensitive tests
- `InvestmentCalculator` class is instantiated fresh per test
- Target: all tests pass before every commit

## CDK Infrastructure

- Located in `infra/`
- Run `npm run configure` (ts-node, no build step) to add, edit, or remove deployment targets
- Each deployment gets its own CloudFormation stack; run `npm run build` at the repo root first because the stack deploys `./dist`
- Config stored in `infra/deploy-config.json` (gitignored); `loadConfig()` validates it and `bin/app.ts` prints the validation error
- Every stack must deploy to `us-east-1` (CloudFront only accepts ACM certificates from there); other regions are rejected at synth
- Hashed `assets/` are uploaded immutable and never pruned; `index.html` is uploaded `no-cache, must-revalidate` and triggers a `/*` invalidation
