# Money and active budgets

## Purpose

Keep reported balances distinct from spending and quota decisions.

## Requirements

### Requirement: Compare unrounded costs before displaying currency

The OpenAI adapter SHALL decide whether an enforced same-currency cap is exhausted using the original month-to-date total.

#### Scenario: Fractional cents before a cap
- **WHEN** the month costs USD 9.996 or 9.999 and the enforced cap is USD 10
- **THEN** the meter remains at 99% and available even though the displayed spend rounds to 10.00

#### Scenario: At or above a cap
- **WHEN** the same month reaches or exceeds USD 10
- **THEN** the meter reports 100% and a blocking status
- **AND** splitting the same cost across decimal rows or days does not change the decision, while a genuine fractional remainder still prevents blocking

### Requirement: Reject incomplete monetary totals

The host SHALL distinguish a known zero from invalid rows and SHALL NOT combine incompatible currencies.

#### Scenario: Empty periods and zero costs
- **WHEN** the page is empty, has a day with no purchases or explicitly reports zero
- **THEN** the reported monthly spend is zero

#### Scenario: Malformed or mixed monetary rows
- **WHEN** a bucket is malformed, an amount is blank, null or invalid, or currency units conflict
- **THEN** the response fails with INVALID_RESPONSE and no invented budget meter

#### Scenario: Missing spend during an active subscription
- **WHEN** a successful reading of 7 is followed by a null amount and then 8
- **THEN** the previous 7 is marked stale before a fresh 8 replaces it

#### Scenario: Cost credentials and inference remain separate
- **WHEN** a usage credential is configured for organization costs
- **THEN** the host prefers it and falls back to the inference key only in its absence

### Requirement: Match RouterAI spend to its own period

The RouterAI adapter SHALL report monthly RUB usage separately from the active cap.

#### Scenario: RUB budgets with named windows
- **WHEN** the daily, weekly and monthly spend are 1, 3 and 15 respectively under a limit of 10
- **THEN** the corresponding windows show 10%, 30% and 100% and monthly spend remains 15

#### Scenario: An unsupported or missing RouterAI window
- **WHEN** the named period is unknown or its spend is unavailable
- **THEN** no unrelated usage is substituted and the confirmed zero credit balance remains visible

### Requirement: Keep OpenRouter account totals distinct from key spending

The OpenRouter adapter SHALL keep the account balance independent of the optional inference-key cap.

#### Scenario: Account credits and management credential
- **WHEN** a management credential is configured separately from the inference key
- **THEN** the account lookup uses the management credential while the balance is purchased credits minus usage, including negative results

#### Scenario: Explicit and inferred OpenRouter headroom
- **WHEN** an account has a positive key limit
- **THEN** a reported remaining amount takes priority; otherwise only the active period and applicable BYOK spend determine usage, not lifetime spend for a named window
