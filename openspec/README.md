# Provider Usage contracts

These specifications describe what the plugin does today. They do not certify live provider access or a particular release.

| Question | Contract |
| --- | --- |
| Which accounts are queried? How fresh is a reading? | [Usage snapshots](specs/usage-snapshots/spec.md) |
| Who can read a snapshot? What do the panel, tools and commands display? | [DSH integration](specs/dsh-integration/spec.md) |

The [Reversa map](../docs/reversa/README.md) connects these requirements to implementation and tests. It also lists the evidence needed for a release review.

## Changing behavior

Describe a proposed change under `changes/<change-id>/` with a proposal, tasks and a delta for each affected capability. Include a design when changing trust boundaries, caching or concurrency. Give each requirement a `SHALL` statement and at least one `#### Scenario:` with `WHEN` and `THEN`. Update the relevant tests and reconcile the accepted delta with `specs/` when archiving the change.

From the repository root, with the OpenSpec CLI available:

```sh
openspec validate --all --strict --no-interactive
```

Validation checks document structure. Run the plugin tests separately to verify behavior.
