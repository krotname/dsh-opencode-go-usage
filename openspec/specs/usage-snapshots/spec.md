# Usage snapshots

## Purpose

Let callers compare usage across configured accounts without confusing missing data, old readings and exhausted quotas.

## Requirements

### Requirement: Select only configured providers

The service SHALL discover configured providers, apply the configured ID allowlist when nonempty and prefer a recognized `providerKinds` override to automatic classification.

#### Scenario: Select one account by ID
- **WHEN** two eligible accounts use the same adapter and the caller requests one ID
- **THEN** `providers` contains only the matching account and `configuredIds` still lists both eligible IDs

#### Scenario: Unknown account
- **WHEN** a nonblank provider filter matches no eligible ID
- **THEN** the service returns an empty `providers` array without querying any adapter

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
