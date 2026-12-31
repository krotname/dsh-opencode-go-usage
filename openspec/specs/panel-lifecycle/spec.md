# Panel state and rendering

## Purpose

Specify independent display and recovery behavior across supported client surfaces.

## Requirements

### Requirement: Keep stale or expired data out of live status

The client SHALL distinguish loss of a snapshot from a fresh denial of service.

#### Scenario: A credit expires between polls
- **WHEN** a confirmed credit becomes too old or expires during a five-minute poll interval
- **THEN** the panel and settings drop it without waiting for another usage request

#### Scenario: A failed snapshot after a quota block
- **WHEN** a quota was exhausted before a snapshot failure
- **THEN** model settings and the dock show stale information rather than a current block, and recover on a fresh result

#### Scenario: An unresolved active route and a failed first provider
- **WHEN** the model has no provider selection and the first reading is an error
- **THEN** the pill does not claim that error as the active account while an explicitly selected failing account still reports its error

### Requirement: Avoid inconsistent visual aggregates

Each summary SHALL use only values that belong to the same measured entity or limiting window.

#### Scenario: A missing reset on the most constrained model
- **WHEN** a less restricted model reports a reset but the limiting model does not
- **THEN** the client does not borrow that time and selects the earliest valid reset among tied maximums

#### Scenario: Missing GPU components
- **WHEN** VRAM capacity or usage is unavailable on individual cards
- **THEN** the compact ratio sums only complete valid pairs and preserves genuine zero usage

### Requirement: Keep settings and quota diagnostics distinct

The client SHALL distinguish intentional display choices from missing telemetry.

#### Scenario: Only the account balance was hidden
- **WHEN** a valid zero balance was the only value on the card and is hidden
- **THEN** a settings notice replaces the amount, whereas genuinely missing values show no data

#### Scenario: Only server cards were hidden
- **WHEN** the local server is the only configured reading and servers are hidden
- **THEN** the panel offers settings and does not claim that monitoring is unconfigured

#### Scenario: A real cap is still enforced
- **WHEN** the optional inactive notice is turned off
- **THEN** enforced limits, overages and diagnostics still appear

### Requirement: Keep the panel usable by keyboard and on small screens

The dialog SHALL maintain focus navigation and fit available viewport bounds.

#### Scenario: Keyboard navigation
- **WHEN** the dialog opens and the user navigates with Tab and Escape
- **THEN** focus stays inside the dialog while open and Escape returns to the trigger

#### Scenario: Short viewport
- **WHEN** available vertical space is less than a normal provider card
- **THEN** the popover is constrained to the viewport and retains scrollable overflow

#### Scenario: Narrow viewport
- **WHEN** the viewport is 360-412 CSS px wide
- **THEN** the popover opens above the composer pill without covering it, long provider and model names wrap, the header stays visible while the provider list scrolls so the close control remains available, the compact pill shows all pooled windows including the month and wraps instead of ellipsizing, and controls keep at least 32 px touch targets
