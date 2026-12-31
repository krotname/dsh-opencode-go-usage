# DSH integration

## Purpose

Expose the same usage service through the DSH web client, agent tools and slash commands while preserving access controls and the meaning of each reading.

## Requirements

### Requirement: Remain discoverable across DSH 0.x upgrades

The bundle SHALL declare a minimum DSH version of 0.3.0-rc.4 and accept subsequent 0.x versions, including prereleases, without an exemption. This is a loader policy, not a guarantee about future APIs.

#### Scenario: Upgrade a linked bundle to DSH 0.4.0-rc.1

- **WHEN** the host evaluates the installed manifest with no version exemptions
- **THEN** the bundle is admitted and its host and client can register their existing entry points

#### Scenario: Host is outside the supported interval

- **WHEN** DSH evaluates the bundle for 0.3.0-rc.3 or 1.0.0-alpha.1
- **THEN** the compatibility check rejects the bundle

### Requirement: Authorize web requests before reading usage

The host SHALL register `/api/provider-usage` and `/api/opencode-go-usage` as authenticated routes, require an owner principal and reject cross-site requests.

#### Scenario: Non-owner or cross-site request
- **WHEN** the principal is not an owner, `Sec-Fetch-Site` is `cross-site`, or a supplied Origin is invalid or has a mismatched host
- **THEN** the route returns HTTP 403 without requesting provider data

#### Scenario: Unsupported method
- **WHEN** an authorized same-origin caller sends `DELETE`
- **THEN** the route returns HTTP 405 with `Allow: GET, POST`

#### Scenario: Refresh through either route
- **WHEN** the owner sends a same-origin POST or a GET with `refresh=1` or `refresh=true`
- **THEN** the route passes a refresh request and any `provider` filter to the usage service
- **AND** a successful snapshot returns HTTP 200 even when individual providers report errors

#### Scenario: Stream provider results as they complete
- **WHEN** the owner requests either usage route with `Accept: application/x-ndjson`
- **THEN** the host sends an NDJSON metadata frame, one provider frame for each result as soon as it resolves, and a final completed snapshot frame
- **AND** a slow provider does not delay frames from already completed providers; a client disconnect stops the stream promptly; plain JSON requests keep the existing single-response behavior

### Requirement: Edit panel preferences in the active DSH profile

The client SHALL expose the same preferences from the usage popover and the `settings.section` contribution. The settings form SHALL load independently of usage and save only on an explicit action.

#### Scenario: General settings
- **WHEN** a user opens settings with no overrides
- **THEN** exhausted cards collapse and the popover includes balances, subscription dates and local server metrics
- **AND** the user can toggle each behavior independently without changing the collection of usage or model configuration

#### Scenario: Advanced settings
- **WHEN** a user edits polling, the warning threshold or the note for an inactive spending limit
- **THEN** polling supports 1, 2 and 5 minutes (default 1) without disabling deadline checks, and the warning threshold supports 70, 80, 90 and 95 percent consumed (default 80)
- **AND** the inactive-limit note is secondary text by default and can be hidden without hiding actual errors, active limits or overages

#### Scenario: Safe profile persistence
- **WHEN** an authenticated owner saves the current form over a same-origin JSON PUT to `/api/provider-usage/preferences`
- **THEN** the host uses the DSH config editor, preserves unrelated fields, and accepts only the seven panel fields with valid values
- **AND** a GET exposes only panel preferences, supported choices, defaults and write availability, never credentials or account mappings
- **AND** a stale edit is refused and the draft is retained until the user explicitly reloads or leaves the form
- **AND** without an editor the UI remains read-only; failed writes do not show success, and older usage responses cannot undo a successful save
- **AND** a delayed response from a closed or superseded editor cannot replace a newer saved preference in the shared display
- **AND** the newest successful save updates the panel immediately even if the user has already left the editor

### Requirement: Preserve tool and command compatibility

The host SHALL support `provider_usage` and `opencode_go_usage` as equivalent tools and `/provider-usage` and `/opencode-usage` as equivalent commands.

#### Scenario: Read a provider through a tool
- **WHEN** either tool receives a `provider` ID and `refresh: true`
- **THEN** the host requests a filtered refresh and returns `fetchedAt`, `configuredIds`, `providers` and a localized `summary`

#### Scenario: Request an unknown ID through a command
- **WHEN** either command receives an ID absent from the configured provider set
- **THEN** it returns a localized error naming the requested ID and listing configured IDs or indicating that none are configured

### Requirement: Present the selected provider in context

The client SHALL distinguish the active provider in the composer from the full list in the popover and render provider-specific usage on the settings card.

#### Scenario: No active provider can be resolved
- **WHEN** the session and model directory do not identify an active provider
- **THEN** the composer does not present an unrelated failing provider as the active model

#### Scenario: Several models share a server
- **WHEN** the popover lists multiple local models with the same server identity
- **THEN** the client groups their server metrics rather than repeating a server panel for each model

#### Scenario: Local exporter first in a pool
- **WHEN** the first account has no server metrics
- **THEN** model settings still display the remaining subscription accounts

#### Scenario: A route represents a subscription pool

- **WHEN** multiple accounts list the selected route in `providerIds`
- **THEN** the popover highlights all matching accounts and settings lists each account
- **AND** the composer shows the pool size and a single remaining percentage per window (sum of available remaining percentages divided by the number of reporting accounts, rounded to one decimal place), marking partial coverage without inventing readings for failed accounts
- **AND** cloud accounts and proxy pills do not include local GPUs or substitute model counts for quotas
- **AND** the selected model alias resolves to the account that supplies its quota: paid Mistral through OpenRouter or RouterAI shows that provider balance, Astra and Sol subscription aliases show shared Codex quota, and Gemini selection shows only Gemini limits (never the Go pool or Claude/GPT limits; this includes the `litellm-google` subscription transport provider)

#### Scenario: Remaining quota, reset and billing have independent meanings

- **WHEN** a direct or proxied subscription reports usage
- **THEN** the dock and settings label remaining quota, including zero, while the bar fills left to right by consumption and exposes that same percentage to assistive technology
- **AND** 62% consumed shows a 62%-wide fill and 38% remaining; an unused quota is empty, not missing
- **AND** it shows the reset date separately from a confirmed `nextPaymentAt` (calendar dates never shift with the viewer’s time zone)
- **AND** the countdown rounds the original interval once: whole days from 24 hours, otherwise whole hours, using a less-than-one-hour label for a positive sub-hour interval
- **AND** a reset or subscription timestamp less than 36 hours away includes local time; at 36 hours or more only the exact local date is shown
- **AND** the display rules apply to compact and expanded cards, model settings, and reports without changing reset scheduling or last-update clocks
- **AND** `periodEndsAt` describes expiry with renewal disabled, expected renewal, a prepaid next period or simply the period end according to `renewalStatus`, never an inferred payment
- **AND** missing dates are omitted, never inferred from a reset or charge

### Requirement: Collapse exhausted accounts in the composer

The composer SHALL collapse each fresh exhausted subscription independently, including active aliases and accounts with billing dates. Settings SHALL retain the full readings.

#### Scenario: Five of six subscriptions have reached a limit
- **WHEN** four accounts have exhausted their week, one has exhausted its month and one has quota left
- **THEN** five cards show only their header, exhausted windows and resets, known dates and any balances, with no progress bars
- **AND** the remaining account shows its full set of meters

#### Scenario: Weekly and monthly blocks reset independently
- **WHEN** a fresh weekly window is exhausted but the rolling window and month still have capacity
- **THEN** even the selected account collapses and shows the weekly restriction and known reset without healthy bars
- **AND** at the reset the visible client requests a new reading, or does so upon returning from a hidden tab
- **AND** a confirmed recovery expands the card unless another window still blocks it; an exhausted month stays compact on its own
- **AND** a stale reading expands without cancelling the future check; Gemini model windows schedule checks only when contributing to a visible summary

#### Scenario: The next reading changes availability
- **WHEN** an exhausted account recovers or its last reading becomes stale
- **THEN** its card expands and a stale reading is not labeled as a current limit hit

#### Scenario: The proxy returned only a catalog
- **WHEN** a successful proxy reading contains a model count but no usage
- **THEN** the composer omits that placeholder, keeping server metrics, actual budgets and errors visible
- **AND** for the shared-account `litellm-astra` subscription aliases (Astra 6.3, Sol 6.2 and 6.1), the pill shows available `openai-codex` quota labeled Codex, never for paid API or unknown models
- **AND** the Codex pill shows reported credits alongside remaining quota even before exhaustion, or alone when windows are unavailable

### Requirement: Distinguish exhaustion from warnings

The client SHALL distinguish an exhausted quota from an advisory spend limit or a stale reading in every supported language.

#### Scenario: A spending threshold does not block use
- **WHEN** an OpenAI API spend limit reaches 100% but is not enforced
- **THEN** the panel keeps the card expanded and uses a neutral optional note for the inactive limit
- **AND** it does not show a quota bar, a high-use badge or headroom for that threshold

#### Scenario: Dense desktop list
- **WHEN** space is available next to a quota, the reset label shares that row
- **THEN** spacing stays compact without reducing font sizes and overflow remains scrollable on small screens
- **AND** balances can share the header row and multiple GPUs can share a row when space permits without changing the ordering of provider cards

#### Scenario: Old usage is available after failure
- **WHEN** a provider returns a stale reading after a failed refresh
- **THEN** the panel retains the values, labels them stale and does not classify the account as exhausted from that reading

### Requirement: Keep the most recent client request authoritative

The client SHALL prevent obsolete responses from overwriting newer state and end the loading indication when a request fails.

#### Scenario: A poll completes after a manual refresh
- **WHEN** a manual refresh succeeds before an earlier poll completes
- **THEN** the user continues to see the refresh result after the old poll returns

#### Scenario: A refresh times out after a successful load
- **WHEN** the panel request times out with a previous snapshot available
- **THEN** the panel keeps the previous readings, reports the failure and clears the refresh indicator

### Requirement: Follow DSH language changes

The client SHALL follow the active DSH locale without reloading and SHALL use the same message keys and named placeholders for en, ru, de, es, fr, pt, ja and zh. Japanese and Chinese SHALL use Latin transliterations.

#### Scenario: Switch while the composer is mounted

- **WHEN** DSH switches from English to `pt-BR`
- **THEN** the accessible title, quota labels and time units use Portuguese without another provider request

#### Scenario: Diagnostic language follows the active panel

- **WHEN** a provider returns an error with a known code and the user changes language
- **THEN** translated messages and their tooltips use the new language and preserve the applicable HTTP status

#### Scenario: Unsupported active language

- **WHEN** DSH explicitly selects an unknown language but the browser prefers Russian
- **THEN** the client uses English rather than overriding the DSH preference with the browser language

#### Scenario: Distribute a standalone client

- **WHEN** a contributor changes a placeholder or omits a locale from the package
- **THEN** validation or the package test fails before the bundle can be accepted

### Requirement: Distribute a consistent release bundle

The installable archive SHALL identify the same version as its manifest in the default provider User-Agent and include the files referenced locally from both user guides.

#### Scenario: Install in a directory with spaces or a number sign

- **WHEN** the release archive is unpacked under a path containing spaces and `#`
- **THEN** the host loads, the client and locale exports resolve, and the version suffix in the default User-Agent matches the installed manifest

#### Scenario: Read the packaged guides without a checkout

- **WHEN** a user opens either guide from the unpacked release
- **THEN** every relative file link and screenshot in that guide resolves inside the archive
