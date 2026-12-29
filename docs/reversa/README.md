# Reversa inspection map

Use this map with the [accepted contracts](../../openspec/README.md). It describes how to review a candidate, not a claim of certification. Record the exact revision and tool version before reviewing.

| Surface | Trace | Negative case | Evidence |
| --- | --- | --- | --- |
| Provider discovery and reads | `lib/core.js` → configured adapters → snapshot | Partial response, timeout, identity change | `test/core.test.mjs`, `test/stress.test.mjs` |
| Host boundaries | `index.js` → authorization → shared service → public projection | Denied request, absent credential, accidental secret in output | `test/host.test.mjs`, `test/e2e.test.mjs` |
| Rendering | `client.js` → selected provider → dock and settings | Stale data, exhausted balance, obsolete response, disposal | `test/client.test.mjs`, `test/stress.test.mjs` |
| Language | `locale/*.json` → `scripts/locales.mjs` → standalone client; host formatter → command and tool summary | Missing placeholder, regional or unknown tag, live switch | `npm run check`, client and host tests |
| Distribution | `package.json` → tarball → extracted imports | Missing file, private address, unusable entry point | `test/e2e.test.mjs` |

## Product-wide contract review

The [scenario ledger](coverage.json) is keyed by capability. Each row follows the accepted specification in order and names the tests and the observation they establish. `full` means that the specified conditions have direct assertions in the synthetic environment, not a certification of an external service. `partial` discloses what requires separate acceptance. Do not count the number of spec files or passing tests as a coverage percentage.

The reviewed baseline contained 21 requirements and 67 scenarios. The expanded review covers 49 requirements and 141 scenarios across nine capabilities. Two scenarios still need evidence outside unit assertions: admission in a linked host and physical layout. CI additionally exercises DSH compatibility. For layout, check a populated desktop panel and small viewport without changing a user profile.

The consistency test rejects missing scenario rows, ambiguous test names and unmarked gaps. Run `npm test` and `npm run spec:validate` when changing a contract. Register reproduction, fix and delivery evidence separately; do not ship the private tracker or test credentials.

## Regression record: subscription cards behind a proxy

Reversa 1.3.6 · focused discovery and depth inspection, not a security certification.
The baseline is `942fec8` (compact exhausted cards). `1336a0e` kept real proxy budgets expanded to preserve overage, and `74eacee` grouped route aliases. `7f8bbbf` inadvertently exempted every account with `periodEndsAt`. The mixed-pool test even required all ten bars. `7cd023c` fixed a different path in model settings.

| Finding | Cause and regression check |
| --- | --- |
| Display preferences | `Panel preferences validate`, `General and advanced preferences`, `A late usage response` and the HTTP E2E cover profile isolation, draft handling and consistency. Inactive caps use the ordinary secondary text style. |
| Dated accounts stayed expanded | `client.js` bypassed the exhaustion check. `Dated pool` now requires five compact cards, one full card, independent reset and stale recovery. |
| Stale status looked current | A failed snapshot retained previous flags. `Failed and timed-out refresh` checks the compact state and badge, not just the spinner. |
| Weekly block lost or displayed past reset | Missing percentages dropped explicit blocks and the cache outlived reset. `Explicit weekly`, `NanoGPT weekly depletion`, `Weekly then monthly reset` and `Weekly reset automatically` verify both layers. |
| Quota bars shrank with usage | `Usage bars grow` checks that the bar and its accessible value track consumption while the label reports the remainder. `Popover keeps provider spacing compact` covers wrapping and adaptive GPU layout. |
| Near-limit usage could look exhausted | `lib/core.js` rounded before testing the threshold. `Near-limit readings` covers 99.5%, 99.99%, 100% and explicit limits. |
| Catalog placeholders obscured balances | An unmatched path is not a subscription. `Distinct proxy lanes` and `Catalog-only routes` exercise explicit mappings, independent reporting and error visibility. |

Reproduce from a clean checkout with `npm run check`, `npm test` and strict OpenSpec validation. Test doubles only. Compare the composer and Settings separately; never publish customer profiles, account names or snapshots.

## Review a candidate

1. In a disposable checkout, run Reversa discovery. Read the diff, build an entry-point map and compare it with this table. No real profiles, provider keys or production traffic.
2. Run depth inspection against the relevant OpenSpec scenarios. Trace contracts, data conversions, error paths, concurrent updates, permissions and missing test assertions. Record verified defects separately from hypotheses.
3. For each defect, record expected and observed behavior, code location, a failing fixture and its reproducer. Fix the cause, rerun the regression and inspect the affected paths at the final revision.
4. Save a sanitized review record with the base and candidate revisions, scope, tool version, tests, remaining risks and disposition. Keep raw Reversa working files private. A prepared workspace or a green CI run alone is not an inspection.
