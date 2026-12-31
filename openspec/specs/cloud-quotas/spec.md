# Cloud quotas

## Purpose

Explain how OpenCode Go, NanoGPT, Codex and Antigravity readings become comparable quota windows without losing provider-specific units or reset dates.

## Requirements

### Requirement: Keep Go quota windows independent of plan metadata

The Go adapter SHALL preserve reported usage windows when the optional plan lookup fails and distinguish a subscription term from a quota reset.

#### Scenario: Go usage survives an unavailable plan
- **WHEN** the status endpoint fails but usage reports a zero rolling percentage, a weekly percentage with an offset timestamp and a monthly window without a percentage
- **THEN** the snapshot keeps zero and the weekly percentage, converts the reset to UTC, omits the empty month and has no plan

#### Scenario: Prepaid Go term takes precedence over cancellation
- **WHEN** a Go Plus account has both a paid next period and cancellation at term end, with distinct term and access end dates
- **THEN** the normalized plan is Go Plus and the prepaid term ends at `termEndsAt`, not the fallback access date

#### Scenario: Go renewal requires positive scheduling evidence
- **WHEN** a Go account has only an access end date and no prepaid period
- **THEN** nested cancellation yields `cancelled`, explicit auto-renewal yields `scheduled`, and a pause, a stop reason or an unspecified renewal choice yields `unknown`

### Requirement: Interpret NanoGPT subscription and usage units

The NanoGPT adapter SHALL treat subscription fractions, billing dates, cash balances and 30-day totals as separate measurements. Image-generation quotas are not reported in usage output or the panel.

#### Scenario: NanoGPT quota units and ignored image windows
- **WHEN** a subscription reports fractional token usage, a millisecond reset and an image quota window (healthy or degraded)
- **THEN** the token meters show used percentages and UTC resets, and no image quota meter is reported

#### Scenario: NanoGPT renewal needs two active states
- **WHEN** automatic renewal is enabled and the subscription has a valid period end distinct from the quota reset
- **THEN** the end is scheduled only when both subscription and provider are active; either inactive state leaves renewal unknown

#### Scenario: NanoGPT reports net cost independently of cash
- **WHEN** the subscription request fails but balance and usage succeed
- **THEN** zero cash stays visible, positive pending spend is separate, and 30-day spend prefers zero net cost over gross cost but falls back to gross when net is null

### Requirement: Interpret Codex windows and credits

The Codex adapter SHALL distinguish provider-wide restrictions from individual windows and credit availability.

#### Scenario: Codex reset timestamps take precedence over countdowns
- **WHEN** a five-hour window reports both an absolute reset and a countdown and a weekly window reports only a countdown
- **THEN** the first uses Unix seconds and the second adds seconds to the fetch time; used percentages are not fractions

#### Scenario: Codex additional windows require a rate object
- **WHEN** a named additional window is returned with or without a top-level `rate_limit` object
- **THEN** only the object-backed response includes the named window, and a provider denial does not mark a healthy window exhausted

#### Scenario: Codex zero, missing and unlimited credits
- **WHEN** a usable primary window accompanies finite zero, absent, explicitly unavailable or unlimited credits
- **THEN** only eligible finite credit and unlimited credit appear as balances, and an overage flag remains independent

### Requirement: Keep Antigravity quota identity and reset provenance

The Antigravity adapter SHALL convert remaining fractions into usage and keep each reset associated with the window it describes.

#### Scenario: Antigravity groups survive model and plan failures
- **WHEN** only the group quota request succeeds with remaining fractions and a missing fraction
- **THEN** the group keeps the valid used percentages, window names and reset, without inventing a meter for missing data or a plan

#### Scenario: Antigravity selects distinct Gemini buckets and the paid tier
- **WHEN** the group request fails and model buckets repeat a Gemini model and token type alongside another token type and a non-Gemini model
- **THEN** the first valid bucket per Gemini model and token type survives, and the paid Ultra tier takes precedence over the current free tier

#### Scenario: Gemini summary has no reset for an undated maximum
- **WHEN** the exhausted Gemini model has no reset and a less-used model has a known reset without a Gemini group summary
- **THEN** the command reports exhaustion without a reset or countdown from the less-used model

#### Scenario: Gemini summary resolves tied maximum resets
- **WHEN** two equally exhausted Gemini models have different reset times and a healthier model resets earlier
- **THEN** the command shows the earliest known reset among the exhausted models regardless of input order
