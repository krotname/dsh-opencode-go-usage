# <img src="icon.svg" width="42" height="42" align="absmiddle" alt=""> Provider Usage for DeepSeek Harness

**English** · [Русский](README.ru.md) · [Install](#install) · [Screenshots](#screenshots) · [Contribute](CONTRIBUTING.md)

[![CI](https://github.com/krotname/dsh-opencode-go-usage/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/krotname/dsh-opencode-go-usage/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) ![Node.js 20+](https://img.shields.io/badge/node-%3E%3D20-43853d)

[Latest stable release](https://github.com/krotname/dsh-opencode-go-usage/releases/latest) · [Changelog](CHANGELOG.md)

See how much quota is left, when it resets and what you have spent without leaving the DSH composer. Open the panel to compare providers or check local GPU load before switching models.

![Provider Usage for DeepSeek Harness](docs/assets/hero-en.png)

*Illustrative data. The plugin reads usage, not prompts or model responses.*

**Requires** DeepSeek Harness `>=0.3.0-rc.4 <1.0.0-0` and Node.js 20+. No runtime npm dependencies.

Package `@krt/dsh-opencode-go-usage`, plugin row `opencode-go-usage` and legacy aliases keep their original names for compatibility.

**Upgrading DSH?** Version 2.10.1 fixes the 0.4.0-rc.1 startup refusal. Later 0.x releases, including prereleases, are allowed by version, not guaranteed API-compatible. If the indicator disappears, check the installed bundle version and source in Plugins. For linked checkouts, update that checkout, not just a separate clone. Reapply the bundle and verify `/provider-usage`.

## Install

In **Plugins → Add plugin**, add the repository URL below to your current profile and enable `opencode-go-usage`. Run `/provider-usage` to check the result.

```text
https://github.com/krotname/dsh-opencode-go-usage
```

Already installed? Update the existing bundle instead of adding a second copy. [Privacy and data flows](PRIVACY.md) · [Report a security issue](SECURITY.md).

<details>
<summary>📋 Copy the prompt for your AI agent</summary>

```text
Install and configure the Provider Usage plugin for DeepSeek Harness:
https://github.com/krotname/dsh-opencode-go-usage

Work in my current DSH profile. Read the repository README and check whether bundle
@krt/dsh-opencode-go-usage (row `opencode-go-usage`) is already installed; update or verify
it instead of installing a duplicate, and keep my other plugins intact.

Otherwise add this repository as a DSH bundle (Plugins → Add plugin or the equivalent
`dsh plugin --profile <profile> add ...`) and enable row `opencode-go-usage`.

Use my existing llm-pi-ai providers and DSH credentials. Do not ask for or print API keys,
OAuth tokens or other secrets, and do not add telemetry. Verify that the usage pill appears
in the composer dock and `/provider-usage` (or `provider_usage`) returns data. Ask for an
optional Prometheus URL only if I want local GPU metrics. Report what you installed or
checked, which providers returned data and what still needs credentials, permissions or a
metrics URL.
```

</details>

Or install manually: run `dsh plugin --profile <profile> add https://github.com/krotname/dsh-opencode-go-usage`, enable `opencode-go-usage`, then run `/provider-usage`. Plugins → Add plugin works too.

## Languages

The panel follows DSH: English, Russian, German, Spanish, French, Portuguese, Japanese (rōmaji) and Chinese (pinyin). The last two use Latin transliterations. Regional tags such as `pt-BR` select the base language. Unknown languages fall back to English.

## What you get

- **All providers in one popover** — OpenCode Go, NanoGPT, Codex, RouterAI, OpenRouter, Antigravity / Cloud Code, OpenAI API, LiteLLM and local LLMs.
- **Limits without surprises** — 5-hour, weekly and monthly windows, resets, plan labels, balances and spend limits. Bars grow from left to right as usage increases. The text shows what is left (62% used means 38% remaining). Exhausted providers collapse but keep remaining credits visible.
- **Local GPU health** — RAM, load average, VRAM, GPU utilization, temperature and power; grouped by server, active model only.
- **Quiet reliability** — stale-while-error, per-provider timeouts, Host-only secrets, no telemetry, live RU/EN interface, keyboard access.

## Panel settings

Open **Provider usage → Settings** in the popover, or **Settings → Provider usage** in DSH.

- **General** controls collapsing exhausted cards and showing balances, subscription dates and local server metrics in the popover. All four options start enabled. Hiding details is a display choice, not a privacy or monitoring switch.
- **Advanced** controls regular polling (1, 2 or 5 minutes), the quota warning threshold (70%, 80%, 90% or 95% consumed) and the neutral note about inactive spending limits. Defaults: 1 minute, 80%, note visible. Scheduled quota resets still trigger their own check.

**Save** applies changes to this DSH profile. **Reset to defaults** stages the defaults; save to confirm. Leaving discards unsaved edits. If another window saved first, refresh to load its values. Older hosts without an editable entry show a read-only form.

## Screenshots

<p align="center">
  <img src="docs/assets/screenshots/real-panel-ru-anonymized.png" width="350" alt="Real Provider Usage popover in DeepSeek Harness">
</p>

*Real DSH capture, Russian UI. Account labels, host and model names, the subscription label and monetary values were replaced with fictional placeholders.*

<details>
<summary>Four synthetic feature previews</summary>

![Exhausted quotas and remaining credits](docs/assets/screenshots/feature-exhausted-en.png)
*A weekly limit collapses the card just like a monthly one. The panel checks again at reset and expands once no limit blocks the account. Balances stay visible.*

![OpenAI API spend limit](docs/assets/screenshots/feature-spend-en.png)
*Monthly spend, limit, amount left and an honest warning when the limit is not enforced.*

![Local GPU and server metrics](docs/assets/screenshots/feature-gpu-en.png)
*RAM, load average and per-GPU metrics from Prometheus in the same popover.*

![Stale-while-error](docs/assets/screenshots/feature-stale-en.png)
*A failed refresh keeps the last good numbers with a warning.*

</details>

<details>
<summary>Supported providers and local metrics</summary>

| Provider | What is shown |
| --- | --- |
| **OpenCode Go** (`opencode.ai/.../go`) | 5-hour / weekly / monthly windows with resets; Go, Go Plus or Go Teams |
| **OpenAI Codex** (`openai-codex`) | Plan, 5-hour/weekly windows, credits balance; refreshes expiring OAuth |
| **Antigravity / Cloud Code** (`antigravity-cpa`, loopback `antigravity`) | Gemini and Claude/GPT groups, per-model Gemini details; Google AI Pro / Plus / Ultra / Free tiers |
| **NanoGPT** (`nano-gpt.com`) | Weekly input tokens, images today, cash balance, 30-day spend/requests/tokens |
| **RouterAI** (`routerai.ru`) | RUB balance, monthly spend and optional monthly limit |
| **OpenRouter** (`openrouter.ai`) | Remaining credits (`total_credits` minus `total_usage` from `/credits`), credits purchased and used; optional per-key limit |
| **OpenAI API** (`api.openai.com`) | Monthly and 30-day UTC costs, enforced cap and independently verified credit |
| **LiteLLM** | Key spend, budget, remaining amount or overage in USD, reset time, blocked status and rate caps; one card per virtual key and one server card per host |
| **Local / private LLM** (`localhost`, RFC1918, `.lan`, `.local`) | RAM, load average, node name, per-GPU VRAM, utilization, temperature, power and cap; one card per server, active model only |

Local metrics support NVIDIA DCGM, `nvidia_smi_*` (`nvidia_gpu_exporter`) and `node_exporter` memory/load/uname. Loopback and HTTPS metrics endpoints need an explicit `localMetricsUrls` entry.

**Subscription monitoring behind LiteLLM (2.12.0).** Put an optional JSON array in `~/.config/dsh-provider-usage/accounts.json` on the host and restart DSH. This per-user file applies to matching routes in all profiles. Use the upstream credential **reference**, never its value or a proxy key. Only statistics go directly to Go or NanoGPT; inference is unchanged. Supported kinds: `opencode-go`, `nanogpt`, `local` (exporter only). A route filter returns all accounts in its pool. Use an ID-only row with `nextPaymentAt` for a confirmed payment date on an existing subscription. Expired dates disappear. A renewal estimate or end of access is not proof of a charge. The UI shows remaining quota; API `percent` remains usage. The model catalog is not shown.

```json
[
  {"id":"go-a","kind":"opencode-go","displayName":"Go A","apiKeyEnv":"GO_A","proxy":"https://proxy.example/v1","routes":["litellm","litellm-high"]},
  {"id":"go-b","kind":"opencode-go","displayName":"Go B","apiKeyEnv":"GO_B","proxy":"https://proxy.example/v1","routes":["litellm","litellm-high"]},
  {"id":"openai-codex","nextPaymentAt":"2030-01-15"}
]
```

**Separate gateway paths.** Map each exact `proxy` prefix and its `routes`. For one NanoGPT subscription behind two paths, repeat its `id`, `kind` and `apiKeyEnv` for each path. Unknown paths do not inherit a credential. Catalog-only proxy cards are omitted. Exhausted accounts collapse to limiting windows, reset times, known billing dates and balances. Model settings retain the full meters.

For an independent balance, add this entry to the array. `monitorOnly` supports `openrouter`, `routerai` and `openai-api`, adds no models and uses fixed provider endpoints. Optional references: `managementKeyEnv` for OpenRouter, `usageKeyEnv` for OpenAI API. When using a `providers` allowlist, include both the gateway route and the monitor ID.

```json
{"id":"credits","kind":"openrouter","monitorOnly":true,"proxy":"https://proxy.example/v1","apiKeyEnv":"CREDITS_REF"}
```

**OpenAI API credit.** Spend, headroom under an enforced cap and prepaid credit are different. Credit is never derived from cost. Optionally add `creditSource` to the `openai-api` entry in your reporting map. The host sends an anonymous GET without redirects over HTTPS or local HTTP. Use a trusted, organization-specific collector that verifies the Billing account. Return `schema_version: 1`, `provider: "openai"`, matching `account` and `source`, `currency: "USD"`, numeric `balance` and Unix seconds `at`. Snapshots older than 30 minutes are rejected.

```json
{"creditSource":{"url":"http://localhost:8099/openai-balance.json","account":"example","source":"billing"}}
```

**LiteLLM (since 2.11.0).** Provider IDs `litellm` and `litellm-*` are recognized automatically. For another ID, such as `team-proxy`, set `providerKinds` as shown below. The figures cover only the configured virtual key, not the organization. The proxy sets the budget period. “No key budget cap” does not rule out other limits; “Key blocked” means the proxy reports the key as blocked.

The host uses the existing key from the provider’s `apiKeyEnv` as a Bearer token. Do not supply a master key. It sends `GET /key/info` without query parameters to the same proxy, removing a trailing `/v1` but keeping any path prefix. For example, `https://proxy.example/team/v1` becomes `https://proxy.example/team/key/info`. Only HTTPS or local HTTP is allowed; redirects are not followed.

An HTTP 404 on `/key/info` means the proxy does not expose key usage. The catalog is not a subscription quota.

Several `llm-pi-ai` routes with the same proxy endpoint (a trailing `/v1` is ignored), the same `apiKeyEnv` and the same metrics target represent one virtual key: `/key/info` is read once and the panel shows one card. Every original ID is kept in `providerIds`, so the active card, settings and `provider_usage(provider=...)` filter work with any of them. LiteLLM is optional: without such providers, other provider cards and server metrics render as before.

To add server metrics, use `localMetricsUrls` with the same provider ID. If the key is missing or the proxy denies access, the panel shows the error alongside any available metrics. A metrics failure does not erase key usage. GPU and RAM are shown once per server instead of being repeated in every key card; provider settings keep the inline server readings.

</details>

<details>
<summary>Configuration</summary>

Plugin row id: `opencode-go-usage`. All fields are optional; defaults are safe for public use.

```yaml
- id: opencode-go-usage
  config:
    usageUrl: https://opencode.ai/inference/go/v1/usage
    # opencodeGoStatusUrl: https://opencode.ai/console/api/go/status
    cacheTtlMs: 60000
    timeoutMs: 10000
    # minRefreshGapMs: 1500
    # providerDeadlineMs: 20250
    # locale: auto        # auto | en | ru | de | es | fr | pt | ja | zh, default follows DSH locale.preference
    # providers: [my-opencode, my-nanogpt]
    # providerKinds:
    #   my-custom-gateway: antigravity
    #   team-proxy: litellm
    #   my-local-box: local
    # cpaAuthDir: C:\Users\<user>\AppData\Local\ClaudeSubscriptionGateway\auth
    # antigravityUserAgent: antigravity/hub/2.42.0 (aidev_client; os_type=windows; arch=amd64; cl=1021296516)
    openaiAdminKeyEnv: OPENAI_ADMIN_API_KEY
    # openaiAdminKeyEnvs:
    #   my-openai-api: MY_OPENAI_ADMIN_KEY
    openrouterManagementKeyEnv: OPENROUTER_MANAGEMENT_API_KEY
    # openrouterManagementKeyEnvs:
    #   my-openrouter: MY_OPENROUTER_MANAGEMENT_KEY
    # localMetricsUrls:
    #   team-proxy: https://monitoring.example/metrics
    #   my-local-box: http://monitoring-host:9100/metrics
```

Credentials are resolved from DSH and the provider `apiKeyEnv` values in `llm-pi-ai`. Provider ids, hosts, model names and metrics URLs are installation data and are not shipped here.

</details>

<details>
<summary>Tests, runbook and references</summary>

- `npm run check` and `npm test` — provider adapters, Host API, client UI, fuzz, real TCP E2E and stress.
- Adding another OpenCode Go account: [RUNBOOK.md](RUNBOOK.md).
- Ideas reimplemented from MIT/Apache community projects: [dsh-quota-panel](https://github.com/brittanistrehlowll-oss/dsh-quota-panel), [dsh-quotacat](https://github.com/merrily01/dsh-quotacat), [dsh-usage-stats](https://github.com/Ychris12138/dsh-usage-stats), [dsh-ocgu](https://github.com/3575-Z/dsh-ocgu), [opencode-go-usage-plugin](https://github.com/ionutale/opencode-go-usage-plugin), [dsh-usage](https://github.com/Aisland-SJL/dsh-usage), [dsh-subscription-antigravity](https://github.com/shaomingbo/dsh-subscription-antigravity).
- Maintainer launch kit: [docs/marketing](https://github.com/krotname/dsh-opencode-go-usage/blob/main/docs/marketing/README.md).

</details>

## License

MIT

## Development

Run `npm run check` and `npm test` from a checkout. See the [contribution guide](CONTRIBUTING.md), [AI coding rules](AGENTS.md), [OpenSpec contracts](openspec/README.md), [Reversa review map](docs/reversa/README.md) and [changelog](CHANGELOG.md).
