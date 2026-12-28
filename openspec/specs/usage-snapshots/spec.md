# Usage snapshots

## Purpose

Let callers compare usage across configured accounts without confusing missing data, old readings and exhausted quotas.

## Requirements

### Requirement: Monitor upstream subscriptions separately from inference

An explicitly mapped proxy route SHALL report each configured upstream subscription, not a catalog count. Without a mapping direct providers SHALL continue to work.

#### Scenario: Shared route and disabled renewal
- **WHEN** two Go accounts serve one LiteLLM route and automatic renewal is disabled
- **THEN** filtering or invalidating that route covers both accounts and their access end is not presented as a payment
- **AND** remaining quota is calculated from reported usage, never from a missing percentage

### Requirement: Keep reporting accounts independent of the model picker

The host SHALL support opt-in monitor-only accounts behind a matching proxy using fixed adapter destinations and no inference routes.

#### Scenario: A subscription spans distinct path prefixes
- **WHEN** two explicit mappings with the same account ID, kind and credential reference match different paths on a gateway
- **THEN** each alias resolves to one shared subscription and neither path implicitly authorizes another path

#### Scenario: Independent balances
- **WHEN** the gateway matches and an allowed monitor-only account is configured
- **THEN** it appears once in the full snapshot but not in the inference pool
- **AND** a nonmatching gateway or an excluded account is not queried

#### Scenario: Positive remainder close to the limit
- **WHEN** actual usage is below 100 percent with no explicit rate limit
- **THEN** rounding alone cannot mark the quota exhausted

### Requirement: Keep OpenAI prepaid credit independent of monthly spending

The host SHALL accept credit only from an explicit reporting source, never calculate it from a limit or infer a zero from missing data.

#### Scenario: Fresh verified credit
- **WHEN** a matching source reports a finite USD credit up to 30 minutes old
- **THEN** the balance preserves zero or negative values separately from spend and enforced limits
- **AND** the collector receives neither an OpenAI credential nor a redirected request

#### Scenario: Independent failures
- **WHEN** the costs API is down but fresh credit is available
- **THEN** the host retains the current credit and labels cached costs stale; a later credit failure never resurrects an old balance

#### Scenario: Missing or expired credit
- **WHEN** the reading is expired, mismatched or unavailable
- **THEN** no current credit is shown and known costs remain visible

#### Scenario: Long month
- **WHEN** a month has a 31st day
- **THEN** month-to-date includes day one while the 30 UTC days ending today do not

### Requirement: Select only configured providers

The service SHALL discover configured providers, apply the configured ID allowlist when nonempty and prefer a recognized `providerKinds` override to automatic classification.

#### Scenario: Select one account by ID
- **WHEN** two eligible accounts use the same adapter and the caller requests one ID
- **THEN** `providers` contains only the matching account and `configuredIds` still lists both eligible IDs

#### Scenario: Unknown account
- **WHEN** a nonblank provider filter matches no eligible ID
- **THEN** the service returns an empty `providers` array without querying any adapter

### Requirement: Group equivalent LiteLLM routes

The service SHALL read each LiteLLM endpoint and credential reference once and report it as one provider item, while preserving every configured route ID as an alias.

#### Scenario: Several effort routes share one proxy credential
- **WHEN** multiple LiteLLM providers resolve to the same key-info endpoint, use the same `apiKeyEnv` and the same metrics target
- **THEN** the snapshot contains one LiteLLM item whose `providerIds` lists all configured route IDs
- **AND** the key API and shared metrics exporter are requested once per group per refresh

#### Scenario: Filter, render settings or invalidate by an alias
- **WHEN** a caller filters `provider_usage` by any ID in `providerIds`, renders settings for that route, or invalidates that route
- **THEN** the operation addresses the whole LiteLLM group and leaves unrelated providers unchanged

#### Scenario: Configuration without LiteLLM
- **WHEN** the configuration contains no LiteLLM provider
- **THEN** all other configured providers and local server metrics remain available without a LiteLLM group

### Requirement: Read LiteLLM usage for the configured virtual key

The host SHALL report `kind: litellm` using the standard provider item. It SHALL read only the configured key’s usage, without a master key or an organization-wide query.

#### Scenario: Recognize a proxy by provider ID
- **WHEN** the provider ID is `litellm` or matches `litellm-*` and no recognized override applies
- **THEN** the service selects LiteLLM even for a local proxy
- **AND** other IDs require an explicit `providerKinds` mapping to `litellm`

#### Scenario: Read the current key behind a path prefix
- **WHEN** the proxy base URL is `https://proxy.example/team/v1` and the provider’s `apiKeyEnv` resolves to a key
- **THEN** the host sends `GET https://proxy.example/team/key/info` with the existing key as a Bearer token in the `Authorization` header and no query parameters
- **AND** only a terminal `/v1` is removed; the origin and path prefix are preserved
- **AND** the key and raw response are excluded from public results and errors

#### Scenario: Reject unsafe destinations
- **WHEN** the key lookup would use anything other than HTTPS or local HTTP, or the proxy returns a redirect
- **THEN** the host does not send credentials to the unsafe URL or follow the redirect

#### Scenario: Report a key with a positive budget and known spend
- **WHEN** the proxy reports spend and a positive budget for the configured key
- **THEN** `stats` includes `keySpend`, `keyBudget` and the applicable `keyRemaining` or `keyOverage`, each with `amount` and `currency: USD`
- **AND** `meters` includes `id: litellm-budget`, `labelKey: keyBudget`, usage `percent`, `status` and `resetsAt` when known, without assuming a monthly period

#### Scenario: Distinguish an uncapped key from missing data
- **WHEN** the proxy explicitly reports no key budget cap
- **THEN** `stats` includes `keyUnlimited` with `flag: true` (“No key budget cap”) without a budget meter or an invented remaining amount
- **AND** missing data alone does not imply an uncapped key

#### Scenario: Report key restrictions
- **WHEN** the proxy reports a blocked key and per-minute request and token limits
- **THEN** `stats` includes `keyBlocked` with `flag: true` (“Key blocked”) and `rpmLimit` and `tpmLimit` with their respective `count` values

#### Scenario: Inference-only deployment hides the management API

- **WHEN** the same proxy returns HTTP 404 for `GET /key/info`
- **THEN** the host may read `GET /v1/models` with the same prefix and credentials, report only a distinct model count and label the key budget unavailable
- **AND** missing budget information is neither a zero balance nor an unlimited key; authorization and rate errors do not trigger the fallback

### Requirement: Keep LiteLLM server metrics independent of the key lookup

The service SHALL use the local provider’s `server` and `serverError` fields and honor `localMetricsUrls` for the same provider ID. It SHALL NOT send the LiteLLM key to the metrics exporter.

#### Scenario: The key is unavailable but the exporter responds
- **WHEN** the key is missing or its lookup fails and the exporter returns metrics
- **THEN** the adapter returns `ok: false`, an error `code` and `server` on the same item
- **AND** with no prior success to reuse, the panel shows both the key error and the server metrics

#### Scenario: Only the exporter fails
- **WHEN** key usage is available but the configured exporter fails
- **THEN** the item retains `ok: true` and the available key `stats` and `meters` alongside `serverError`

#### Scenario: Several LiteLLM groups share one server
- **WHEN** multiple LiteLLM provider groups use the same metrics exporter
- **THEN** the panel and formatted report show the server metrics once while preserving each group's key usage

#### Scenario: Stale and fresh readings share one server
- **WHEN** LiteLLM groups sharing a server include a stale cached reading and a fresher successful reading
- **THEN** the panel and formatted report show the freshest successful reading and mark it stale only when no fresh reading exists

#### Scenario: Both LiteLLM requests fail after success

- **WHEN** the key API and exporter fail after a successful combined reading
- **THEN** the previous server and key readings remain visible as stale, with the failure indicators cleared on recovery

#### Scenario: Explicit local provider with a custom DNS name

- **WHEN** the operator explicitly classifies a provider as `local` and its non-loopback hostname is outside automatic local detection
- **THEN** the service derives the exporter on port 9100 without extending automatic discovery to public LiteLLM endpoints

### Requirement: Bound independent reads

The service SHALL return a result for each selected provider, even when another provider fails or exceeds its deadline.

#### Scenario: One adapter hangs on a first read
- **WHEN** a healthy provider replies and another has no previous reading and misses its deadline
- **THEN** the snapshot includes the healthy reading and a `TIMEOUT` failure for the other provider

#### Scenario: One caller cancels a shared read
- **WHEN** a caller aborts while a second caller is waiting for the same provider
- **THEN** the cancelled caller receives `ABORTED` without cancelling the shared work for the other caller

### Requirement: Reuse work without hiding refreshes

The service SHALL share concurrent reads for the same provider configuration and limit repeat requests. Defaults are a 60-second success cache and a 1.5-second minimum gap for explicit refreshes.

#### Scenario: Refresh a recent success with default settings
- **WHEN** a caller refreshes one second after a successful read
- **THEN** the cached result is returned with `cached: true`
- **AND** a refresh two seconds after the original read can fetch new data despite the 60-second cache

#### Scenario: An exhausted window resets inside the cache lifetime
- **WHEN** a request reaches a known reset of a blocked window after a pre-reset reading
- **THEN** that account is eligible for a fresh read despite the cache TTL and minimum gap
- **AND** a post-reset response still reporting the same past deadline does not trigger repeated requests
- **AND** a failed refresh before reset retains the future deadline from the last good reading

#### Scenario: Weekly exhaustion without a usage percentage
- **WHEN** Go explicitly blocks a window or NanoGPT reports zero weekly tokens remaining with a positive allowance or evidence of use and no declared limit
- **THEN** the window has no available quota even without a numeric usage percentage
- **AND** absent data or a reset date alone does not imply exhaustion

#### Scenario: Several local models share one exporter
- **WHEN** local providers request the same metrics URL concurrently
- **THEN** one in-flight exporter request supplies the readings while the provider IDs remain distinct

### Requirement: Preserve provenance on failure

After a failed refresh with a usable prior reading, the service SHALL preserve that reading and its original `fetchedAt`, identify it as `stale` and expose the reason. A cached result alone does not imply a failed refresh.

#### Scenario: A provider becomes unavailable
- **WHEN** a provider succeeds once and its next upstream request fails
- **THEN** the prior values remain available with `ok: true`, `stale: true`, an error and a `staleCode`

#### Scenario: A local exporter stops responding
- **WHEN** a local provider previously returned server metrics and now reports `serverError` without a server reading
- **THEN** the previous server reading is marked stale rather than replaced with zero utilization

#### Scenario: Failed refresh retains values, not a success status

- **WHEN** an HTTP 200 reading is followed by a failed refresh with HTTP 503
- **THEN** the stale result retains the earlier readings but reports status 503 for the failed refresh

### Requirement: Invalidate data on identity changes

The service SHALL discard cached and last successful readings on credential or settings updates and prevent pre-update work from repopulating those caches.

#### Scenario: Old work finishes after a credential update
- **WHEN** a credential changes during a request and another read starts after invalidation
- **THEN** the new caller does not join the old request and the old completion cannot overwrite the new cached reading

#### Scenario: A model finishes a turn
- **WHEN** an assistant message identifies a configured provider
- **THEN** its next read can fetch current usage while retaining its previous success as a fallback
