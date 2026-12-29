# Provider Usage contracts

These specifications describe what the plugin does today. They do not certify live provider access or a particular release.

| Question | Contract |
| --- | --- |
| Which accounts are queried? How fresh is a reading? | [Usage snapshots](specs/usage-snapshots/spec.md) |
| Who can read a snapshot? What do the panel, tools and commands display? | [DSH integration](specs/dsh-integration/spec.md) |
| How are Go, NanoGPT, Codex and Antigravity normalized? | [cloud-quotas](specs/cloud-quotas/spec.md) |
| How do provider-specific periods, money and enforcement interact? | [spending](specs/spending/spec.md) |
| How do RAM, GPU memory, load averages and model lists behave? | [server-metrics](specs/server-metrics/spec.md) |
| Which credentials, routes and settings may be used? | [host-boundaries](specs/host-boundaries/spec.md) |
| What survives timeouts and concurrent invalidation? | [snapshot-resilience](specs/snapshot-resilience/spec.md) |
| What happens to expired, hidden and stale values? | [panel-lifecycle](specs/panel-lifecycle/spec.md) |
| How are testing, evidence and compatibility checked? | [runtime-evidence](specs/runtime-evidence/spec.md) |

The [Reversa map](../docs/reversa/README.md) connects these requirements to implementation and tests. It also lists the evidence needed for a release review.

## Changing behavior

Describe a proposed change under `changes/<change-id>/` with a proposal, tasks and a delta for each affected capability. Include a design when changing trust boundaries, caching or concurrency. Give each requirement a `SHALL` statement and at least one `#### Scenario:` with `WHEN` and `THEN`. Update the relevant tests and reconcile the accepted delta with `specs/` when archiving the change.

From the repository root, with the OpenSpec CLI available:

```sh
openspec validate --all --strict --no-interactive
```

CI uses OpenSpec 2.0.0 on Node.js 22.12+ and runs `node scripts/change-evidence.mjs <base-sha>` on pull requests. Changes to runtime JS or the Cordis patch must include a test and a capability spec or delta. File presence does not prove that the scenario is adequately tested.

Validation checks document structure. Run the plugin tests separately to verify behavior.
