# Server metrics

## Purpose

Show local server load, memory and GPU measurements without treating missing samples as zero or confusing load averages with CPU utilization.

## Requirements

### Requirement: Read Prometheus host samples

The parser SHALL read supported Prometheus text samples independently. It SHALL retain the exporter host, use the node name when supplied and keep missing readings distinct from zero.

#### Scenario: Node identity and mixed sample formats
- **WHEN** a scrape contains comments, unrelated counters, a node name and valid samples with labels, CRLF, tabs, exponents or timestamps
- **THEN** the server keeps the exporter hostname and reported node name and uses the sample values, not their timestamps

#### Scenario: Available and free host memory differ
- **WHEN** total memory is positive and both available and free bytes are reported
- **THEN** used bytes equal total minus available, free bytes stay separate and the used percentage is rounded to the nearest integer

#### Scenario: Free memory or capacity alone
- **WHEN** a positive total is present but available memory is absent
- **THEN** free bytes serve as the fallback when present; otherwise only capacity is reported, without invented usage

#### Scenario: Load averages with a missing interval
- **WHEN** one, five and fifteen minute load averages are supplied, or a window is missing, negative or non-finite
- **THEN** the server retains only valid nonnegative averages as `load1`, `load5` and `load15`; the report preserves their order with a dash for missing intervals, not CPU percentages

### Requirement: Normalize GPU measurements

The parser SHALL merge measurements by GPU identity, preserve byte counts, normalize DCGM framebuffer MiB to bytes and NVIDIA utilization ratios to percentages, and keep temperature in Celsius and power in watts.

#### Scenario: Indexed devices in different metric families
- **WHEN** custom and `nvidia_smi_*` samples arrive out of order for two GPUs of the same model
- **THEN** measurements for each index form one GPU, sorted numerically; byte counts, utilization, temperature, power draw and cap remain distinct

#### Scenario: DCGM framebuffer capacity with and without a total
- **WHEN** DCGM reports used and free MiB for a device with or without an explicit total
- **THEN** the parser uses the explicit total or else the sum of used and free, multiplies MiB by 1,048,576 and computes the percentage against the selected total

#### Scenario: Partial GPU memory samples
- **WHEN** only used bytes or only capacity is known for a GPU, with no RAM reading
- **THEN** the local adapter keeps the available GPU fields and omits the missing memory value and percentage; the text report does not print a VRAM pair

#### Scenario: GPU samples without an index
- **WHEN** device labels provide a UUID instead of an index or contain no identity at all
- **THEN** fields for each UUID stay together and unlabelled measurements share a single default device

#### Scenario: Model allocations span multiple devices
- **WHEN** the same model has positive component allocations on several GPUs
- **THEN** their sizes are added before ranking loaded models, zero allocations are ignored and the report names only the largest model

### Requirement: Keep local availability separate from monitoring

A local provider SHALL stay quota-free when monitoring is disabled or fails. The adapter SHALL distinguish no exporter from a failed scrape, and return a server only for a usable sample.

#### Scenario: No exporter configured for a loopback model
- **WHEN** a loopback inference URL has no explicit exporter mapping
- **THEN** the adapter makes no request and returns a successful item with no server, monitoring error, quota or balance

#### Scenario: An explicit exporter supplies host metadata
- **WHEN** a local provider maps to an HTTPS exporter with a timestamp and an explicit collector success flag
- **THEN** the adapter sends an unauthenticated GET to the mapped URL, preserves the flag and converts epoch seconds to an ISO timestamp; without a node name the hostname identifies the server

#### Scenario: Scrape without host capacity or GPU readings
- **WHEN** a successful HTTP response is empty or contains only comments, load, CPU counters, invalid memory or unusable GPU samples
- **THEN** the parser rejects it and the adapter reports `METRICS_UNAVAILABLE` with `serverError`, HTTP 200 and no server instead of a zero reading

#### Scenario: Exporter HTTP and transport failures
- **WHEN** the exporter returns HTTP 503 with a body that resembles metrics, fails to connect or times out
- **THEN** the adapter reports the HTTP status or transport error code and a monitoring error without parsing a server or inventing quota

#### Scenario: Scrape exceeds the response limit
- **WHEN** the exporter declares a response longer than four MiB
- **THEN** the adapter rejects the response before reading the body and exposes `RESPONSE_TOO_LARGE` without a partial server

### Requirement: Select readings for grouped local reports

The text report SHALL group local model readings by server name and host, prefer fresh data over stale data and flag a group as stale only when no fresh reading is available.

#### Scenario: Local models disagree on freshness
- **WHEN** two models share a server and one has stale GPU utilization while the other has a fresh sample
- **THEN** the report shows only the fresh value in either provider order, and warns when all readings are stale

#### Scenario: Two exporters share a node name
- **WHEN** two local models have identical node names but different exporter hosts
- **THEN** the report retains both servers and their distinct measurements
