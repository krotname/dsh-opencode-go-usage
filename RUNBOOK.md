# Runbook: adding a new OpenCode Go account

This is the reusable checklist for adding another OpenCode Go subscription/key to the machine and to DeepSeek Harness (DSH), including this usage plugin. Replace `KRTN` with the new account label and `<key>` with the new `oc_sk_…` key.

> Never commit the key, paste it into README/runbooks, put it in provider display names, or echo it from API/CLI output. Keep the secret in the password manager; shell commands below read it into a variable without writing it to disk.

## 0. Prerequisites

- One existing working OpenCode Go provider in DSH (for example `opencode-main`) to copy settings from.
- OpenCode CLI v2.4.5 or newer. Verify the existing executable instead of installing a second copy:
  ```powershell
  opencode --version
  opencode auth list
  ```
- The new OpenCode Go key created in the provider dashboard and stored in Google Password Manager/Vaultwarden.

## 1. Add the key to DSH credentials

DSH provider entries reference credentials by name; the actual key stays in the user's DSH credential file.

1. Choose a unique environment-style ref, for example `OPENCODE_KRTN_API_KEY`.
2. Add the value under `refs:` in `~/.dsh/.credentials.yaml` (Windows: `C:\Users\<user>\.dsh\.credentials.yaml`). Keep the existing file layout and never print the value:
   ```yaml
   refs:
     OPENCODE_KRTN_API_KEY: <key>
   ```
3. If DSH supports a credentials UI/API on the current build, use it instead; the file edit is the verified fallback for the desktop profile. Reload/recompose the profile or restart DSH after editing.

Check only the key names, never their values:

```powershell
Select-String -LiteralPath "$HOME\.dsh\.credentials.yaml" -Pattern '^\s+OPENCODE_KRTN_API_KEY:'
```

## 2. Add the DSH provider (copy from the working account)

In the active profile's `cordis.patch.yml` (Windows desktop profile: `C:\Users\<user>\.dsh\profiles\desktop\cordis.patch.yml`), inside the existing `llm-pi-ai` row's `config.providers:`, copy the complete working OpenCode Go provider block and change only the id, label, and credential ref:

```yaml
- id: llm-pi-ai
  config:
    providers:
      opencode-krtn:
        displayName: OpenCode подписка KRTN
        apiKeyEnv: OPENCODE_KRTN_API_KEY
        api: openai-completions
        baseURL: https://opencode.ai/inference/go/openai/v1
        reasoning: max
        models:
          - id: deepseek-v4.1-flash
            name: DeepSeek V4.1 Flash 1214
            contextWindow: 1000000
            maxTokens: 65536
            input: [text, image]
            reasoningEfforts: { low: low, high: high, max: max }
          - id: muse-ember-1.1
            name: Muse Ember 1.1
            contextWindow: 1048576
            maxTokens: 128000
            input: [text, image]
            reasoningEfforts: { minimal: minimal, low: low, medium: medium, high: high, xhigh: xhigh, max: max }
        modelOverrides: {}
        compat:
          supportsReasoningEffort: true
          thinkingFormat: openai
          maxTokensField: max_tokens
          chatTemplateKwargs: {}
          supportsDeveloperRole: false
          chatTemplateArgs: {}
        defaultContextWindow: 1000000
        defaultMaxTokens: 128000
        defaultInput: [text]
        headers:
          x-opencode-session: dsh-desktop-shared-01
        thinkingBudgets: {}
        streamIdleTimeoutMs: 300000
        maxRequestImageBytes: 20971520
        maxRequestImages: 50
        requestImagePixelBudget: 4194304
        requestImageMaxBytes: 1048576
```

To make the new account the default for new DSH sessions, update the existing `agent-default-model` row:

```yaml
- id: agent-default-model
  name: '@deepseek-ai/dsh-agent-default-model'
  config:
    provider: opencode-krtn
    model: deepseek-v4.1-flash
    reasoningEffort: high
```

Do not duplicate or overwrite existing providers. The usage plugin auto-discovers every `llm-pi-ai` provider, so no key belongs in the plugin configuration. If the plugin row has an explicit `providers:` allow-list, add `opencode-krtn` there and reload the plugin (disable → enable, or restart DSH).

## 3. Add/activate the key in OpenCode

OpenCode v2.4.5 stores accounts in its credential store (not only the legacy `auth.json`) and supports several saved accounts for the `opencode-go` integration.

```powershell
# Inspect integration/account metadata; contains no secret values
opencode auth list
opencode auth list --format json
```

Add a new key through the local OpenCode API (uses the running service automatically) and activate it:

```powershell
$key = Read-Host 'New OpenCode Go API key'   # paste from password manager; do not echo
$label = 'KRTN <host> <YYYY-MM-DD>'
$body = [ordered]@{
  integrationID = 'opencode-go'
  label         = $label
  value         = [ordered]@{ type = 'key'; key = $key }
  activate      = $true
} | ConvertTo-Json -Depth 5 -Compress

$raw = & opencode api POST /api/credential --data $body 2>$null | Out-String
$created = ($raw | ConvertFrom-Json).data
# Print metadata only — the created object also contains value.key.
"created=$($created.id) label=$($created.label) active=$($created.active)"

# Readback of saved account labels/ids (not secrets)
$info = (& opencode api GET /api/integration/opencode-go 2>$null | Out-String | ConvertFrom-Json).data
$info.connections | Where-Object type -eq 'credential' | Select-Object id,label,method
```

Alternative for an already-added account:

```powershell
opencode auth switch opencode-go <credential-id>
```

Switch back to an older account at any time with the same command and its credential id. Keep existing credentials; adding a new one must not delete them. Do not edit `opencode.db` directly while the service is running.

With the default `opencode-go/...` model selection in `opencode.jsonc`, the active credential is used automatically. No provider model list change is needed when switching accounts for the same `opencode-go` integration.

## 4. Verify

1. **DSH/plugin provider readback:** refresh the plugin state (disable → enable `opencode-go-usage` in plugin manager, or call `provider_usage` with the new provider id and `refresh: true`). Expected: `opencode-krtn` appears in `configuredIds` and the summary shows 5-hour, weekly, and monthly windows.
2. **DSH default:** open a new session; the default model should use `opencode-krtn` / `deepseek-v4.1-flash`. Existing sessions keep their current selection.
3. **OpenCode:** `opencode auth list` shows the new account; `auth switch` succeeds and the account has `active=1` in OpenCode's own state. Optionally run a tiny OpenCode Go request from OpenCode.
4. **Usage popover:** open the composer pill; the new provider appears alphabetically/with the OpenCode group. Exhausted providers (limit reached / 100%) collapse to a compact two-line card automatically and expand after reset, keeping the popover within viewport height.
5. **Secret hygiene:** confirm the new key is not present in the repository or profile snapshots you publish:
   ```powershell
   git grep -n -E 'oc_sk_[A-Za-z0-9_-]{8,}' -- . ':!test'
   ```
   Check the output is empty; do not paste the key into terminal transcripts or issue trackers.

## 5. Rollback / disable

- To stop using the account in OpenCode: `opencode auth switch opencode-go <previous-credential-id>` and keep or delete the new credential through the OpenCode UI/API.
- To remove it from DSH: set the default provider back to the previous id, remove only the new `opencode-krtn` provider block and its `OPENCODE_KRTN_API_KEY` ref, then reload the profile/plugin.
- Never delete or overwrite another account's provider block or credential ref.
