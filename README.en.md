# <img src="icon.svg" width="52" height="52" align="absmiddle" alt=""> Provider Usage for DeepSeek Harness

[Русский](README.md) · **English**

### Every AI limit in sight.

Live quotas, balances, spend limits and local GPU health for every model provider in DeepSeek Harness — in one quiet line in the composer dock.

![Provider Usage for DeepSeek Harness](docs/assets/hero-en.png)

*Synthetic preview; names and values are illustrative.*

**DSH `^0.3.0-rc.4`** · **Node.js 20+** · **MIT** · **English / Русский**

Package `@krt/dsh-opencode-go-usage`, plugin row `opencode-go-usage` and legacy aliases keep their original names for compatibility.

## Install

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

## What you get

- **All providers in one popover** — OpenCode Go, NanoGPT, Codex, RouterAI, OpenRouter, Antigravity / Cloud Code, OpenAI API and local LLMs.
- **Limits without surprises** — 5-hour, weekly and monthly windows, resets, plan labels, balances and spend limits. Exhausted providers collapse but keep remaining credits visible.
- **Local GPU health** — RAM, load average, VRAM, GPU utilization, temperature and power; grouped by server, active model only.
- **Quiet reliability** — stale-while-error, per-provider timeouts, Host-only secrets, no telemetry, live RU/EN interface, keyboard access.

## Screenshots

<p align="center">
  <img src="docs/assets/screenshots/real-panel-ru-anonymized.png" width="350" alt="Real Provider Usage popover in DeepSeek Harness">
</p>

*Real DSH capture, Russian UI. Account labels, host and model names, the subscription label and monetary values were replaced with fictional placeholders.*

<details>
<summary>Four synthetic feature previews</summary>

![Exhausted quotas and remaining credits](docs/assets/screenshots/feature-exhausted-en.png)
*Exhausted providers collapse; remaining credits and balances stay visible.*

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
| **OpenAI API** (`api.openai.com`) | Month-to-date and 30-day cost, monthly spend limit, amount left or over limit, enforcement warning |
| **Local / private LLM** (`localhost`, RFC1918, `.lan`, `.local`) | RAM, load average, node name, per-GPU VRAM, utilization, temperature, power and cap; one card per server, active model only |

Local metrics support NVIDIA DCGM, `nvidia_smi_*` (`nvidia_gpu_exporter`) and `node_exporter` memory/load/uname. Loopback and HTTPS metrics endpoints need an explicit `localMetricsUrls` entry.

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
    # locale: auto        # 'en' | 'ru' | 'auto', default follows DSH locale.preference
    # providers: [my-opencode, my-nanogpt]
    # providerKinds:
    #   my-custom-gateway: antigravity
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
    #   my-local-box: http://monitoring-host:9100/metrics
```

Credentials are resolved from DSH and the provider `apiKeyEnv` values in `llm-pi-ai`. Provider ids, hosts, model names and metrics URLs are installation data and are not shipped here.

</details>

<details>
<summary>Tests, runbook and references</summary>

- `npm run check` and `npm test` — 75 passing tests: provider adapters, Host API, client UI, fuzz, real TCP E2E and stress.
- Adding another OpenCode Go account: [RUNBOOK.md](RUNBOOK.md).
- Ideas reimplemented from MIT/Apache community projects: [dsh-quota-panel](https://github.com/brittanistrehlowll-oss/dsh-quota-panel), [dsh-quotacat](https://github.com/merrily01/dsh-quotacat), [dsh-usage-stats](https://github.com/Ychris12138/dsh-usage-stats), [dsh-ocgu](https://github.com/3575-Z/dsh-ocgu), [opencode-go-usage-plugin](https://github.com/ionutale/opencode-go-usage-plugin), [dsh-usage](https://github.com/Aisland-SJL/dsh-usage), [dsh-subscription-antigravity](https://github.com/shaomingbo/dsh-subscription-antigravity).
- Maintainer launch kit: [docs/marketing](docs/marketing/README.md).

</details>

## License

MIT
