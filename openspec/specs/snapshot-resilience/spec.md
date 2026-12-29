# Snapshot resilience

## Purpose

Keep independent provider readings available across configuration changes, partial outages and provider deadlines.

## Requirements

### Requirement: Isolate exporter requests across invalidation boundaries

The service SHALL detach pending exporter reads for invalidated accounts without losing successful work for unrelated accounts.

#### Scenario: A settings update keeps the same exporter URL
- **WHEN** all providers are invalidated while a local exporter is responding and the next read uses the same URL
- **THEN** the two callers receive their respective readings from two requests and the next cache hit returns the post-update reading

#### Scenario: An unrelated local refresh overlaps an alias update
- **WHEN** a LiteLLM alias is invalidated during a local refresh and the next local request fails
- **THEN** the local stale fallback uses the successful reading completed during invalidation, not its predecessor

#### Scenario: Two independent exporters overlap a targeted reset
- **WHEN** two accounts are reading different exporters and only the first account is invalidated and read again
- **THEN** the first account gets a new reading while the second finishes once and its result remains cached

### Requirement: Retain independent LiteLLM readings through successive failures

The service SHALL remember the last successful metrics independently of the last successful key lookup.

#### Scenario: The key fails before the exporter goes offline
- **WHEN** a successful combined reading is followed by a key failure with fresh metrics and then both sources fail
- **THEN** the stale item combines the last successful key budget with the newer metrics and reports an exporter error until recovery

### Requirement: Preserve completed LiteLLM results at the provider deadline

The service SHALL return the completed part of a LiteLLM read when the other part misses the provider deadline, whether or not a cached reading exists.

#### Scenario: The first key lookup misses its deadline
- **WHEN** the exporter responds before the provider deadline but the first key lookup is still pending
- **THEN** the item returns live metrics without a server error, reports `ok: false` and `code: TIMEOUT` without a budget, and recovers on the next successful refresh

#### Scenario: A cached key lookup misses its deadline
- **WHEN** a prior combined success exists and only the key lookup is pending at the provider deadline
- **THEN** the item keeps the old budget as `stale` with `staleCode: TIMEOUT` alongside live metrics without a server error and clears the stale state on recovery

#### Scenario: The first exporter read misses its deadline
- **WHEN** the key responds before the provider deadline but the first exporter read is still pending
- **THEN** the item reports fresh key spend and budget with `ok: true` and `serverError`, omits server readings and clears the error on recovery

#### Scenario: A previously available exporter misses its deadline
- **WHEN** a prior combined success exists and only the exporter is pending at the provider deadline
- **THEN** the new spend and budget replace the cached key values without marking them stale, and `serverError` clears on recovery
