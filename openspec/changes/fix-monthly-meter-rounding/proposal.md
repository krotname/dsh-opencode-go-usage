## Why

A monthly spend of USD 9.996 rounds to USD 10.00. Using that display value to test a USD 10 limit incorrectly marks the account exhausted.

## What Changes

- Compute monthly meter status and usage from the accumulated costs before rounding to cents.
- Keep monetary statistics, public fields and provider requests unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `usage-snapshots` clarifies the existing positive-remainder rule for enforced spend limits.

## Impact

Only the OpenAI API monthly meter in `lib/core.js` changes. The panel, command and tool consume that meter.
