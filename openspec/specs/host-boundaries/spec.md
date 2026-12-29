# Host boundaries

## Purpose

Keep usage requests, profile edits and diagnostics predictable across host entry points.

## Requirements

### Requirement: Keep refreshes scoped to the caller

The host SHALL distinguish refresh syntax from provider identity and isolate each caller’s filter and cancellation.

#### Scenario: A provider has the same name as the refresh flag

- **WHEN** either slash command receives `refresh refresh` with providers `refresh` and `other` configured
- **THEN** only the provider named `refresh` is queried and shown; `refresh` alone remains an unfiltered refresh

#### Scenario: An unrelated reading is already cached

- **WHEN** an owner refreshes one of two cached providers via either HTTP route using `GET` with `refresh=1` or `refresh=true`, or `POST`
- **THEN** exactly one new upstream read supplies the selected result, the full ID list remains available and the unrelated reading remains cached

#### Scenario: A tool refresh reports the selected reading time

- **WHEN** either tool refreshes one provider in a populated cache
- **THEN** the snapshot timestamp matches the selected reading, the summary excludes other providers and the configured ID list remains complete

#### Scenario: A primary tool call is cancelled while its alias waits

- **WHEN** both tools share a pending refresh and the primary caller cancels
- **THEN** the primary result reports `ABORTED` and the alias receives the successful reading from the same upstream request

### Requirement: Distinguish provider failures from host failures

The host SHALL retain successful readings during a provider failure and exclude raw error bodies from public results and formatted reports.

#### Scenario: A refreshed snapshot has mixed upstream outcomes

- **WHEN** an owner posts to either usage route and one of two providers returns HTTP 503
- **THEN** the host returns HTTP 200 with the healthy reading and the failed provider’s HTTP status on separate items

#### Scenario: A 503 response has no explicit diagnostic

- **WHEN** a local metrics, RouterAI or OpenRouter request returns HTTP 503 with plain text or a JSON object without an explicit error message
- **THEN** neither the public provider item nor the formatted report includes the raw body and the report still identifies HTTP 503

### Requirement: Keep display edits independent of provider configuration

The preferences endpoint SHALL accept JSON media types with optional parameter whitespace and apply only validated panel fields without changing provider selection or collection.

#### Scenario: A JSON media type has parameter whitespace

- **WHEN** the owner sends a valid same-origin preference edit with a space or horizontal tab before the semicolon in `application/json; charset=utf-8`
- **THEN** the host persists the edit and returns it on the next read, while `application/jsonp` is rejected without a write

#### Scenario: One preference changes while a usage reading is cached

- **WHEN** an owner independently changes a display toggle, polling interval or warning threshold
- **THEN** the profile retains unrelated settings and account mappings, the next snapshot exposes the new preference and collection reuses the same cached reading

### Requirement: Keep confirmed payment dates across route mappings

The host SHALL preserve a confirmed payment date when combining mappings for the same reporting account unless another valid date replaces it.

#### Scenario: A second gateway path follows an explicit payment date

- **WHEN** two mappings share the same account ID, kind and credential reference and a date-only update for that ID occurs between them
- **THEN** filtering by either route returns the same account with both aliases and the confirmed payment date
