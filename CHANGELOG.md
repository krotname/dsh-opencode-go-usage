# Changelog

## 2.15.7 — 2027-01-01

- Release an NDJSON usage stream promptly when the client disconnects. Node marks the response `destroyed` before `writableEnded` on disconnect, so the previous guard skipped `AbortController.abort()` and the handler stayed open until the provider deadline.
- Ignore provider frames that arrive after the final `done` frame, so a late duplicate can no longer flip a completed refresh back into the refreshing state.

## 2.15.6 — 2026-12-31

- Stream provider limits as they load. The owner HTTP API answers `Accept: application/x-ndjson` with an immediate metadata frame, a frame for each provider the moment it settles, and a final completed snapshot; plain JSON clients and tools keep the existing response shape.
- The composer pill, popover and model cards merge streamed providers into the current view immediately. Already loaded limits appear while slower providers keep their loading state, refresh indicators clear only after the final frame, partial data is kept on stream interruption, and stale frames from superseded requests are ignored.

## 2.15.5 — 2026-12-31

- Keep the composer pill visible below the Provider Usage popover on phones. Pin the popover header while the provider list scrolls so close and settings stay reachable, and keep the final card and footer clear of the bottom edge.
- Show the month in the compact pooled pill on narrow screens: omit the redundant leading "Remaining" word, tighten phone spacing and let long values wrap instead of truncating.
- Remove the NanoGPT daily image-generation quota from usage output, the panel and locale dictionaries. Token windows, balance and 30-day usage remain.

## 2.15.4 — 2026-12-31

- Keep the Provider Usage panel fully inside phone viewports: on widths up to 480 px it opens as a full-height scroll sheet inside safe-area insets, so the composer anchor no longer clips lower provider cards and their monthly rows. Touch scrolling is explicitly enabled with contained overscroll; every card and the footer remain reachable on 360–412 px screens.

## 2.15.3 — 2026-12-31

- Fit the composer pill, popover and provider cards to narrow phone viewports (360–412 px, including folded phones): long provider and model names wrap instead of overflowing, balance and meter rows stack without horizontal scrolling, GPU cards use one column, and controls keep 32 px touch targets. Desktop layout is unchanged.

## 2.15.2 — 2026-12-29

- Isolate in-flight provider and exporter reads and preserve independently available LiteLLM data through failures and timeouts.
- Compare unrounded organization costs to enforced caps, keep incomplete amounts out of totals, and match RouterAI spend to the active period. The fractional-cent case was reported in #16.
- Avoid unrelated Gemini reset dates, incorrect VRAM totals, old model limits, expired credits, and duplicate account mappings losing known payment dates. Keep unstructured upstream bodies out of diagnostics.
- Expand the OpenSpec contracts and publish a scenario-to-test ledger, including explicit limits of the evidence.

## 2.15.1 — 2026-12-29

- Show one rounded countdown unit across quota cards and reports. Keep the exact local date, adding clock time only for events less than 36 hours away. Quota checks still use the original timestamp.

## 2.15.0 — 2026-12-28

- Add General and Advanced preferences in the popover and DSH Settings, with explicit save, defaults and stale-edit protection.
- Render the inactive spend-limit note as secondary text and let users hide it. Keep actual warnings and errors separate.

## 2.14.2 — 2026-12-28

- Grow quota bars left to right with consumption, keeping the remaining percentage in the label. Apply the same scale in the dock and model settings.
- Use available desktop width for balances, resets and GPU details to reduce scrolling. Keep small panels scrollable without shrinking fonts.

## 2.14.1 — 2026-12-28

- Collapse weekly blocks like monthly ones, including explicit Go blocks and confirmed zero remaining NanoGPT weekly tokens without percentages.
- Recheck exhausted quotas at reset without waiting for cached readings to expire. Keep other blocking windows compact until they recover.

## 2.14.0 — 2026-12-28

- Separate OpenAI API credit from monthly costs. Only enforced caps show quota remaining. Support opt-in fresh credit snapshots and correct the 30-day boundary.
- Reduce popover spacing, keeping font sizes, dates, compact accounts and small-screen scrolling.

## 2.13.0 — 2026-12-27

- Restore compact exhausted cards even with billing dates. Preserve resets and credits; expand on recovery or stale readings.
- Prevent rounding a usable quota to exhausted. Omit empty billing and catalog placeholders.
- Support opt-in balance monitoring independently of model routes. Document path-specific mappings and the regression audit.

## 2.12.0 — 2026-12-27

- Show quota remaining and reset times by account, including pools behind LiteLLM. Keep API usage percentages compatible.
- Separate confirmed payment dates, subscription expiry and expected renewal. Hide model counts and missing proxy budget notices.

## 2.11.2 — 2026-12-27

- Collapse LiteLLM routes that share one proxy endpoint, credential reference and metrics target into one panel card and one usage read; preserve every configured route ID in `providerIds` for filters, active-card highlighting and settings.
- Show GPU and RAM server metrics once per server using the freshest successful reading instead of repeating them inside every LiteLLM card; keep inline server metrics in provider settings.
- Keep unmatched and non-LiteLLM providers working unchanged, including configurations without LiteLLM.

## 2.11.1 — 2026-12-26

- Preserve automatic metrics discovery for custom DNS names explicitly classified as local.
- Keep the last successful LiteLLM GPU and RAM snapshot marked stale when both the key API and exporter fail. Clear warnings on recovery.

## 2.11.0 — 2026-12-26

- Read LiteLLM virtual key spend, budget, overage, reset time, RPM/TPM caps and blocked status from the configured proxy. No management key is needed.
- Keep local server metrics visible even when the key lookup fails. Never pass the inference key to the metrics exporter.
- Detect `litellm` and `litellm-*` providers or set `providerKinds` explicitly. Choose `local` for metrics only.

## 2.10.1 — 2026-12-26

- Fix a startup compatibility check that hid the entire bundle on DeepSeek Harness 0.4.0-rc.1. Keep the existing minimum and admit later 0.x releases without exemptions.
- Check the manifest with the official DSH boot evaluator in CI, including prerelease and major-version boundaries.

## 2.10.0 — 2026-12-26

- Follow eight DSH interface languages, including Latin transliterations for Japanese and Chinese. Check translation keys and placeholders before packaging.
- Show OpenRouter spend for the active reset window. Preserve negative balances and avoid false exhaustion when rounding.
- Preserve the HTTP status of a failed refresh when displaying older readings. Localize diagnostic tooltips and compact token counts.
- Ship both guides, screenshots and privacy information with the bundle. Derive the provider user agent from the package version.
- Add contributor guidance, OpenSpec contracts and a release inspection map.

## 2.9.0

- Add OpenRouter account credits and per-key spending limits.
