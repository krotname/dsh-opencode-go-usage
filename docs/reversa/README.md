# Reversa inspection map

Use this map with the [accepted contracts](../../openspec/README.md). It describes how to review a candidate, not a claim of certification. Record the exact revision and tool version before reviewing.

| Surface | Trace | Negative case | Evidence |
| --- | --- | --- | --- |
| Provider discovery and reads | `lib/core.js` → configured adapters → snapshot | Partial response, timeout, identity change | `test/core.test.mjs`, `test/stress.test.mjs` |
| Host boundaries | `index.js` → authorization → shared service → public projection | Denied request, absent credential, accidental secret in output | `test/host.test.mjs`, `test/e2e.test.mjs` |
| Rendering | `client.js` → selected provider → dock and settings | Stale data, exhausted balance, obsolete response, disposal | `test/client.test.mjs`, `test/stress.test.mjs` |
| Language | `locale/*.json` → `scripts/locales.mjs` → standalone client; host formatter → command and tool summary | Missing placeholder, regional or unknown tag, live switch | `npm run check`, client and host tests |
| Distribution | `package.json` → tarball → extracted imports | Missing file, private address, unusable entry point | `test/e2e.test.mjs` |

## Review a candidate

1. In a disposable checkout, run Reversa discovery. Read the diff, build an entry-point map and compare it with this table. No real profiles, provider keys or production traffic.
2. Run depth inspection against the relevant OpenSpec scenarios. Trace contracts, data conversions, error paths, concurrent updates, permissions and missing test assertions. Record verified defects separately from hypotheses.
3. For each defect, record expected and observed behavior, code location, a failing fixture and its reproducer. Fix the cause, rerun the regression and inspect the affected paths at the final revision.
4. Save a sanitized review record with the base and candidate revisions, scope, tool version, tests, remaining risks and disposition. Keep raw Reversa working files private. A prepared workspace or a green CI run alone is not an inspection.
