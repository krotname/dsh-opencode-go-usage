# Runtime evidence

## Purpose

Define the checks that accompany runtime changes and the evidence produced by synthetic load, lifecycle and release tests. These checks do not certify live accounts or a running DSH profile.

## Requirements

### Requirement: Require regression and contract evidence

The change gate SHALL require both a regression test path and a capability specification or delta for changes to the host, client, JavaScript under `lib/` or the Cordis patch. This path check does not assess the content of either file.

#### Scenario: Check both kinds of evidence for a runtime change

- **WHEN** a runtime change includes only a test or only a capability specification
- **THEN** the gate identifies the missing counterpart and accepts a test paired with either an accepted specification or a change delta

#### Scenario: Leave readme and locale edits outside the runtime gate

- **WHEN** only the readme and a locale resource change
- **THEN** the path check requires no runtime evidence

### Requirement: Discover the complete test suite

CI SHALL run `npm test` with automatic Node.js test discovery rather than a list of known files.

#### Scenario: Add a regression file without editing the test command

- **WHEN** a change adds `test/new-provider.test.mjs` alongside runtime and contract changes
- **THEN** the file qualifies as test evidence and the suite command uses `node --test` without a file allowlist

### Requirement: Exercise shared reads and failures under load

Synthetic load tests SHALL check upstream call counts, caller-visible failures and fresh recovery rather than just the number of completed promises.

#### Scenario: Read five providers from a hundred concurrent snapshots

- **WHEN** 100 callers read two cloud providers and three local providers sharing one exporter
- **THEN** each snapshot contains all five distinct successful provider IDs, with one usage read per cloud provider and one shared metrics read

#### Scenario: Observe an outage and recovery during a refresh storm

- **WHEN** 60 callers mix refreshes, invalidations and cancellations while every third cloud request returns HTTP 503
- **THEN** at least one waiting caller observes HTTP 503, cancelled callers receive ABORTED, unaffected local readings succeed and a subsequent refresh returns fresh results from both providers

### Requirement: Release resources on every composer disposal

The simulated client SHALL release its pending refresh, listeners, styles and timers on each unmount and plugin disposal.

#### Scenario: Dispose an open composer panel during refresh repeatedly

- **WHEN** the simulated dock mounts and opens its panel in each of 25 cycles with a refresh pending
- **THEN** each disposal aborts the pending refresh and leaves no tracked document or window listeners, styles, timeouts or intervals

### Requirement: Verify dictionary parity and compatibility wiring

Release checks SHALL compare source dictionaries with the standalone client and use a pinned DSH boot package for the compatibility probe.

#### Scenario: Check the embedded dictionaries without rewriting the client

- **WHEN** the locale check runs without the synchronization flag
- **THEN** metadata and UI strings are nonempty, UI keys and placeholder lists match English and the embedded dictionaries match the source resources

#### Scenario: Use the isolated boot package for the compatibility check

- **WHEN** CI prepares the DSH admission check
- **THEN** the workflow installs an exact boot package version under the runner temporary directory and passes that same prefix to the probe
