## ADDED Requirements

### Requirement: Evaluate monthly spend before display rounding

The host SHALL evaluate the enforced OpenAI API monthly meter using the accumulated spend before rounding currency statistics to cents.

#### Scenario: Positive remainder smaller than one cent
- **WHEN** the monthly spend is USD 9.996 against an enforced USD 10 limit
- **THEN** the meter reports 99 percent with status `ok` even though monthly spend displays as USD 10.00

#### Scenario: Reaching the limit
- **WHEN** accumulated spend reaches or exceeds the enforced limit
- **THEN** the meter reports 100 percent with status `rate-limited`
