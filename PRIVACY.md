# Privacy in Provider Usage

The panel preferences endpoint reads only display preferences and supported controls. Explicit saves go through the DSH profile editor. No provider keys, account mappings or arbitrary configuration are accepted by this form. Hiding a card detail does not disable collection or redact the agent report.

The optional OpenAI `creditSource` is a trusted, operator-configured endpoint. Only an anonymous GET is sent. The account and source labels are matched locally and not copied into the returned snapshot. Do not put browser credentials in URLs or configuration.

A `monitorOnly` entry authorizes read-only reporting calls to the built-in OpenRouter, RouterAI or OpenAI API endpoints with the named credentials, including an optional management or usage reference. These accounts do not add inference routes.

Optional per-user reporting accounts use credential references to contact upstream subscription APIs directly, independently of inference routing. Payment dates and account labels appear in owner reports. Keep the local map private.

The plugin runs in DeepSeek Harness (DSH). The panel asks the DSH host for a
snapshot. The host may contact external services to produce it, so opening or
refreshing the panel is not necessarily an offline operation.

## What the host reads and sends

- **Provider configuration.** The host reads provider IDs, names, endpoints
  and credential references. It can resolve keys through DSH credentials or
  environment variables. Some billing queries use separate admin or management
  keys. Review endpoint overrides before enabling a provider: authenticated
  requests can carry credentials to the configured destination.
- **Cloud accounts.** Requests can retrieve quotas, plan names, balances, key
  limits and spending. Codex requests can include an account ID. When refreshing
  an expiring Codex grant, the host can update the DSH credential record. For
  Antigravity, it reads local authentication files and uses an access token and
  project ID for Google Cloud Code requests.
- **LiteLLM virtual keys.** The host sends the key referenced by the provider’s
  `apiKeyEnv` only to the configured proxy for this lookup, as a Bearer token
  on `GET /key/info`. It keeps the proxy path prefix, removes a final `/v1`
  and sends no query parameters. It uses HTTPS or local HTTP and does not
  follow redirects. Use a trusted proxy and network: HTTP is unencrypted.
  Do not provide a master key. This reads one key’s spend, budget, limits and
  blocked status, not organization-wide usage. Neither the key nor the raw
  response is included in the snapshot. The separate metrics request never
  carries the LiteLLM key, even when `localMetricsUrls` points to another host.
  Only an HTTP 404 triggers a request for `/v1/models` on that proxy. The plugin
  retains the number of distinct models, not their identifiers or metadata.
- **Local servers.** The host can query a configured metrics URL or derive an
  exporter address from a local provider URL. The default derived URL uses
  plain HTTP on port 9100. Use a trusted network. Metrics can identify the host,
  loaded models and GPUs and reveal memory use, load and temperature.

## Where the results go

The service caches readings in host memory. The default cache interval is 60
seconds, not a deletion deadline. After a failed refresh, the last successful
reading can still appear marked as stale.

The panel uses owner-restricted HTTP routes. Slash commands and agent tools
also return usage information. Tool results can become part of an AI session
and may reach the model provider. Treat provider IDs, financial figures, error
messages and server details as sensitive even when no API key is visible.
DSH and the services you use have their own storage and retention policies.

## Sharing a report

Use a made-up example instead of a raw snapshot. Remove account identifiers,
hosts, private URLs, credentials and unrelated conversation text from any
attachment. If you suspect a leak, follow the [security policy](SECURITY.md).
