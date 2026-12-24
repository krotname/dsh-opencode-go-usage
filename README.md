# <img src="icon.svg" width="52" height="52" align="absmiddle" alt=""> Provider Usage for DeepSeek Harness

**English** · [Русский](README.ru.md)

### Every AI limit in sight.

Live quotas, reset countdowns, balances, spend limits and local GPU health for every model provider in DeepSeek Harness — in one quiet line in the composer dock.

[Install with AI](#install-with-ai) · [Manual install](#manual-install) · [Screenshots](#screenshots) · [Supported providers](#supported-providers) · [Configuration](#configuration)

**DeepSeek Harness `^0.3.0-rc.4`** · **Node.js 20+** · **MIT** · **English / Русский**

![Provider Usage for DeepSeek Harness — every limit in sight](docs/assets/hero-en.png)

*Synthetic preview; provider names and values are illustrative. The real UI capture and more examples are below.*

> Package id `@krt/dsh-opencode-go-usage`, plugin row `opencode-go-usage`, and the legacy command and tool aliases keep their original names for backward compatibility.

## Why Provider Usage

- **No surprise limits.** See 5-hour, weekly and monthly quota windows with reset countdowns, high-usage warnings and an explicit exhausted state before a run stops halfway.
- **Every provider in one popover.** OpenCode Go, NanoGPT, OpenAI Codex, RouterAI, Antigravity / Cloud Code, OpenAI API and local/private LLM servers share one consistent view.
- **Exhausted is not out of options.** Used-up providers collapse to compact cards, but their remaining credits and balances stay visible — for example, OpenAI Codex credits remain usable after its weekly subscription quota is exhausted.
- **GPU health in the same place.** Optional Prometheus metrics add host RAM, load average and per-GPU VRAM, utilization, temperature and power, grouped by server and showing only the active loaded model.
- **Private by design.** Credentials are resolved on the Host and never sent to the browser. No telemetry is collected. Same-origin guards and response size limits protect the local HTTP API.
- **Speaks your language.** The interface and Host replies switch live between Russian and English. The popover is keyboard-accessible, stays inside the viewport and keeps the last good reading on screen during temporary API failures.

## Install with AI

**📋 Copy a prompt for your AI**

Use the copy button at the top right of this block, then send the text to your DSH agent. It checks for an existing installation, installs the bundle in your current profile without duplicating it, keeps your other plugins intact and verifies the result.

```text
Install and configure the Provider Usage plugin for DeepSeek Harness from:
https://github.com/krotname/dsh-opencode-go-usage

Work in my current DSH profile. Read the repository README first and check whether the
bundle @krt/dsh-opencode-go-usage (plugin row `opencode-go-usage`) is already installed.
If it is, verify its configuration and update it only when appropriate; do not install
a duplicate or disable other plugins.

Otherwise add this repository as a DSH plugin bundle using DSH's current installation
flow (Plugins → Add plugin or the equivalent `dsh plugin --profile <profile> add ...`),
then enable row `opencode-go-usage`.

Use my existing llm-pi-ai providers and DSH credentials. Do not ask me to paste API keys,
OAuth tokens or other secrets into chat or into files; never print secrets or add telemetry.
Provider ids, hostnames, balances and metrics URLs are installation data and are not
shipped with the plugin.

After installation, verify that the provider-usage pill appears in the composer dock and
that `/provider-usage` (or the `provider_usage` tool) returns data for my configured
providers. Ask me for optional Prometheus endpoint URLs only if I want local GPU/server
metrics and they are not already configured.

Report what you installed or verified, which providers returned data, and which provider
still needs credentials, permissions or a metrics URL.
```

## Manual install

1. Add this repository as a DSH bundle: open **Plugins → Add plugin** in DSH, or run:

   ```sh
   dsh plugin --profile <profile> add https://github.com/krotname/dsh-opencode-go-usage
   ```

   A local clone path works as well.
2. Enable plugin row `opencode-go-usage`. All configuration fields are optional; defaults are safe for public use.
3. Open a chat and click the provider-usage pill in the composer dock. Run `/provider-usage` (or `/provider-usage refresh <provider-id>`) to check providers from the command line. The `provider_usage` agent tool and legacy `/opencode-usage` command are also available.

**Requirements:** DeepSeek Harness `^0.3.0-rc.4`, Node.js 20+, and at least one provider configured in `llm-pi-ai`. For local GPU/server metrics, add a Prometheus endpoint as shown in [Configuration](#configuration).

## Screenshots

### Real UI capture

<p align="center">
  <img src="docs/assets/screenshots/real-panel-ru-anonymized.png" width="360" alt="Real Provider Usage popover in DeepSeek Harness: seven provider cards with quota bars, plan labels, balances, spend limit and local GPU metrics">
</p>

*Real DSH capture, Russian interface. Account labels, host and model names, the subscription label, and monetary values were replaced with fictional placeholders; the interface and layout are unchanged.*

### Synthetic feature previews

Every image below is a synthetic illustration built for this README, not a live provider reading. All names, plans and values are fictional.

![Quota exhaustion and remaining credits](docs/assets/screenshots/feature-exhausted-en.png)

*Quotas that reach 100% collapse to compact cards, keeping the reset countdown and any remaining credits or balance in view.*

![OpenAI API monthly spend limit](docs/assets/screenshots/feature-spend-en.png)

*OpenAI API month-to-date spend, the monthly limit and what is left to the limit — with an explicit warning when that limit is not enforced.*

![Local GPU and server metrics](docs/assets/screenshots/feature-gpu-en.png)

*Local GPU health sits in the same popover: server RAM, load average and every GPU with VRAM, load, temperature and power.*

![Stale-while-error behaviour](docs/assets/screenshots/feature-stale-en.png)

*When a provider times out, the last good numbers stay visible with a warning instead of turning into a blank screen.*

## Supported providers

| Provider kind | Source | What is shown |
| --- | --- | --- |
| **OpenCode Go** — matched by an `opencode.ai` URL containing `/go` | `GET /inference/go/v1/usage`; plan: `GET /console/api/go/status` | 5-hour rolling, weekly, and monthly quota windows with reset countdowns, plus a subscription-plan chip: **Go**, **Go Plus**, or **Go Teams** (best-effort from the Console status API on the official host; its failure never hides quotas) |
| **NanoGPT** — matched by a `nano-gpt.com` host | subscription usage, check-balance, daily usage | Weekly input-token quota, images today, optional daily input tokens, cash balance, 30-day spend/requests/tokens |
| **OpenAI Codex** — provider id `openai-codex` | ChatGPT `wham/usage` | Plan (`PRO` / `PLUS` / etc. from `plan_type`), 5-hour/weekly windows, credits balance; refreshes an expiring DSH OAuth grant |
| **RouterAI** — matched by a `routerai.ru` host | credits + key endpoints | RUB balance, monthly spend, optional monthly spending limit |
| **Antigravity / Cloud Code** — id `antigravity-cpa`, or an `antigravity` id on loopback | `retrieveUserQuotaSummary` + `retrieveUserQuota`; plan: `loadCodeAssist` | Every quota group returned by the service (including **Gemini models weekly + 5-hour windows** and Claude/GPT groups), with per-model Gemini details in the 5-hour tooltip, plus a subscription-plan chip from `paidTier`/`currentTier` (**Google AI Pro**, **Google AI Plus**, **Google AI Ultra 5x / 20x**, **Free**); reads an OAuth token from a compatible local gateway auth directory (`cpaAuthDir`) |
| **OpenAI API** — matched by an `api.openai.com` host | organization costs + organization spend limit | Month-to-date and 30-day cost, monthly hard spend limit, amount until the limit, over-limit amount, enforcement warning, and a monthly-limit meter. The OpenAI Admin API does **not** expose prepaid credit balance; that is shown only in OpenAI Platform → Billing. The plugin labels the difference as “To spend limit” rather than “balance”. |
| **Local / private LLM servers** — loopback, RFC1918, `.lan`, `.local` URLs | optional Prometheus endpoint per provider | Color-coded host RAM bar, load average, nodename, and per-GPU VRAM bar/usage, GPU load, temperature, power and power cap. Local providers sharing the same server (name + host) are merged into one server card/block and share one coalesced metrics request; the card lists only the active (largest-memory) loaded model and does not list the individual provider profiles. |

### Local GPU metrics formats

Any Prometheus text endpoint can be configured per provider. The parser recognizes:

- NVIDIA DCGM exporter: `DCGM_FI_DEV_FB_USED`, `DCGM_FI_DEV_FB_FREE`, `DCGM_FI_DEV_GPU_UTIL`, `DCGM_FI_DEV_GPU_TEMP`, `DCGM_FI_DEV_POWER_USAGE`, `DCGM_FI_DEV_POWER_MGMT_LIMIT`;
- `nvidia_smi_*` metrics from `nvidia_gpu_exporter` (`nvidia_smi_memory_used_bytes`, `nvidia_smi_memory_total_bytes`, `nvidia_smi_utilization_gpu_ratio`, `nvidia_smi_temperature_gpu`, `nvidia_smi_power_draw_watts`, `nvidia_smi_power_limit_watts`);
- standard `node_exporter` memory, load, and `uname` metrics (plus optional custom GPU exporter series compatible with `node_exporter` textfile collectors).

For a private (non-loopback) provider URL the plugin derives plain `http://<host>:9100/metrics` by default even when the inference endpoint itself uses HTTPS. Loopback providers (for example an SSH tunnel) and HTTPS metrics endpoints need an explicit `localMetricsUrls` entry.

## Surfaces

- **Composer pill** (`conversation.composer.dock`, id `opencode-go-usage`): active provider compact summary. Click opens a keyboard-accessible popover with all providers, progress bars, reset countdowns, balances, and **Refresh**. The popover is clamped to the visible viewport height; exhausted providers (limit reached / 100% / `RATE_LIMITED`) automatically collapse to a compact status card with the limiting window and reset countdown, and expand again on the next refresh after the quota resets. Compact cards keep their remaining credit/balance badges — for example OpenAI Codex can still work from its credits after the subscription quota is used up — and the active-provider pill also shows that balance beside the exhausted meter.
- **Settings → Models cards** (`settings.models.provider-card`, key `llm-pi-ai`): inline usage block for each provider.
- **Slash commands**: `/provider-usage [refresh] [provider-id]` and legacy `/opencode-usage`.
- **Agent tools**: `provider_usage` and legacy `opencode_go_usage`.
- **Host HTTP API**: `GET`/`POST /api/provider-usage` (alias `/api/opencode-go-usage`), owner-authenticated, same-origin guarded, `Cache-Control: no-store`, 60 s TTL cache with request coalescing.

### Reliability, privacy and accessibility

- **Per-provider isolation**: every provider has its own timeout and hard deadline; one hanging endpoint cannot block healthy providers.
- **Stale-while-error**: a failed refresh keeps the last successful reading, marks it `stale: true` with `staleCode`, shows a hollow warning dot and stale chip, and keeps old values visible. Post-turn cache expiry keeps `lastGood` intact, while explicit credential/config invalidation clears it. Snapshot `fetchedAt` reflects the latest actual provider fetch, not a cache-hit time.
- **Bounded HTTP & client refresh**: Host enforces response byte caps (1 MiB JSON, 4 MiB Prometheus metrics), strict `http:`/`https:` URL validation, and isolated per-caller cancellation. Client aborts superseded/disposed fetches and 30-second timeouts, keeping old data visible for retry.
- **Bilingual live locale**: Client follows `ctx.locale` snapshot `active` and switches live; Host slash commands and agent tools follow DSH's `locale.preference` setting (or optional `config.locale`).
- **Privacy**: API keys/OAuth tokens are resolved only on the Host; browser responses never contain credentials. Both raw and URL-encoded secrets are redacted from errors. Same-origin and `Sec-Fetch-Site` guards protect HTTP routes. No telemetry is sent.
- **Viewport fit**: popover position and `max-height` are recalculated on open/resize/scroll so it opens above or below the pill and stays inside the viewport. On short screens spacing tightens via a height media query while still allowing wheel/touch scrolling as a final fallback.
- **Accessibility**: session-scoped popover `id`, `aria-controls`, `aria-busy`, labelled dialog and progress bars, Escape closes and restores focus, countdowns tick every 30 seconds while the popover is open without extra network calls.

## Configuration

Plugin row id: `opencode-go-usage`. All fields are optional; defaults are safe for public use.

```yaml
- id: opencode-go-usage
  config:
    # OpenCode Go usage endpoint (only used for OpenCode Go providers)
    usageUrl: https://opencode.ai/inference/go/v1/usage
    # Optional plan lookup override; defaults to <official opencode.ai origin>/console/api/go/status
    # opencodeGoStatusUrl: https://opencode.ai/console/api/go/status
    cacheTtlMs: 60000
    timeoutMs: 10000
    # minRefreshGapMs: 1500
    # providerDeadlineMs: 20250
    # Host text-summary locale override ('en' | 'ru' | 'auto'; default follows DSH locale.preference)
    # locale: auto

    # Limit monitoring to specific llm-pi-ai provider ids (default: every configured provider)
    # providers: [my-opencode, my-nanogpt]

    # Force an adapter kind for custom provider ids or non-standard endpoints
    # providerKinds:
    #   my-custom-gateway: antigravity
    #   my-local-box: local

    # Antigravity OAuth credential directory (defaults to the local gateway auth directory)
    # cpaAuthDir: C:\Users\<user>\AppData\Local\ClaudeSubscriptionGateway\auth
    # Optional User-Agent override for Cloud Code quota calls
    # antigravityUserAgent: antigravity/hub/2.42.0 (aidev_client; os_type=windows; arch=amd64; cl=1021296516)

    # Separate OpenAI Admin API key reference(s). The inference key is left untouched.
    openaiAdminKeyEnv: OPENAI_ADMIN_API_KEY
    # openaiAdminKeyEnvs:
    #   my-openai-api: MY_OPENAI_ADMIN_KEY

    # Explicit metrics URL per local provider. There are no built-in personal defaults.
    # localMetricsUrls:
    #   my-local-box: http://monitoring-host:9100/metrics
```

Environment/credential lookup: DSH credentials are preferred; the provider `apiKeyEnv` values come from the user's `llm-pi-ai` configuration. Provider ids, hostnames, IP addresses, model names, and metrics URLs are installation data and are not shipped in this repository.

### Adding another OpenCode Go account (DSH + OpenCode + this plugin)

Follow the reusable [OpenCode account onboarding runbook](RUNBOOK.md). It covers the DSH credential ref, the `llm-pi-ai` provider block, making the new provider the DSH default, adding/activating a saved account in OpenCode's credential API, verification, and rollback without printing or committing keys.

## Tests

```sh
npm run check
npm test
```

- `test/core.test.mjs` — provider classification and explicit kind overrides, OpenCode/NanoGPT/Codex/RouterAI/Antigravity/OpenAI adapters, OpenCode Go / Go Plus / Go Teams plan lookup and optional-plan failure handling, Antigravity paid/current tier mapping (Pro, Plus, Ultra 5x/20x, Free), Antigravity Gemini weekly + 5h group windows, strict number parsing, local metrics parsers (DCGM, `nvidia_smi_*`, custom GPU textfile metrics, active-model ranking, stable GPU identity for unlabeled/UUID-only series, CRLF/tabs/prototype safety), HTTP derivation for local metrics, shared-URL coalescing, per-caller abort isolation, in-flight detachment on credential invalidation, deadlines, stale-while-error, localization.
- `test/host.test.mjs` — Host tool/command/HTTP route harness, live EN/RU Host locale resolution, real `assistant/message` event shape invalidation, credential precedence, post-turn vs credential invalidation, partial failures, stale retention and recovery, same-origin/CSRF checks, config fallbacks, merging standalone catalog-backed provider rows with the main providers dict.
- `test/client.test.mjs` — client render harness: popover, multi-group compact pill, plan chips (Go Plus, Google AI Pro, Pro) including compact cards, exhausted Codex credits still visible in the compact card and active pill with fractional precision (EN/RU), server card showing only the active model with no local-profile list, semantic server color coding + VRAM/RAM bars, mobile/narrow/tiny-height viewport clamping, dynamic collapse/expand of exhausted provider cards, hidden Gemini buckets not collapsing healthy cards, RATE_LIMITED without invented limiting windows, unenforced OpenAI spend limit warnings at 100%, dialog focus entry/Tab trap/Escape restoration, live localization switching, stale/high-usage/accessibility states, partial refresh and retry.
- `test/fuzz.test.mjs` — deterministic seeded fuzzing across the Prometheus parser, all 7 provider adapters, URL/SSRF validators, secret redaction, formatters, `sameOrigin`, and command argument parsing.
- `test/e2e.test.mjs` — real TCP loopback end-to-end test (`client.js` → real HTTP Host server → real upstream stubs including oversized/failing/recovering responses) plus `npm pack` tarball extraction, import, and personal-data/secret verification.
- `test/stress.test.mjs` — 100-caller concurrency coalescing test, interleaved abort/invalidation/flaky-upstream storm, and 25-cycle client mount/unmount/dispose DOM/timer/fetch leak test.

## Community references

This project reimplemented ideas from these MIT/Apache-licensed community projects (no third-party code copied):

- [brittanistrehlowll-oss/dsh-quota-panel](https://github.com/brittanistrehlowll-oss/dsh-quota-panel) (MIT) — stale-while-error, hollow warning state, ARIA attributes, Host-side secrets.
- [merrily01/dsh-quotacat](https://github.com/merrily01/dsh-quotacat) (MIT) — high-usage warning chip and quota agent-tool pattern.
- [Ychris12138/dsh-usage-stats](https://github.com/Ychris12138/dsh-usage-stats) (MIT) — budgets as first-class data and accurate freshness metadata.
- [3575-Z/dsh-ocgu](https://github.com/3575-Z/dsh-ocgu) (MIT) — compact quota indicator and live reset countdowns.
- [ionutale/opencode-go-usage-plugin](https://github.com/ionutale/opencode-go-usage-plugin) (MIT) — bounded refresh handling and countdown updates; automatic account failover was intentionally not added because model routing belongs to DSH.
- [Aisland-SJL/dsh-usage](https://github.com/Aisland-SJL/dsh-usage) (MIT) — local-only/privacy-first handling of provider data.
- [shaomingbo/dsh-subscription-antigravity](https://github.com/shaomingbo/dsh-subscription-antigravity) (MIT) — Antigravity per-model quota and summary handling references.

## License

MIT
