# Provider Usage release profile

- **Product:** Provider Usage for DeepSeek Harness, `@krt/dsh-opencode-go-usage`, plugin `opencode-go-usage`. Retain legacy aliases.
- **Channel:** stable GitHub Releases in `krotname/dsh-opencode-go-usage` only. An npm-format tarball is not an npm registry publication.
- **Identity:** `package.json` is authoritative for SemVer and runtime requirements. Use an annotated, signed `v<version>` tag on the exact tested `main` commit. Never replace a published version.
- **Review:** check the [Reversa map](reversa/README.md), accepted OpenSpec scenarios, diff against the previous tag, open review findings, and changelog. Use synthetic accounts only.
- **Gates:** run `npm run check`, `npm test`, strict OpenSpec validation and verify both CI jobs on the release commit. Test the packed entry points in a clean directory.
- **Build:** run `npm pack --ignore-scripts --json` on the approved build host from a clean checkout. Inspect the allowlist, version, locale assets and documentation; record SHA-256.

## GitHub Releases adapter

1. Read tags and existing releases with `gh release list` and `git ls-remote --tags origin`. Stop on an unexpected version or target.
2. Verify the signed tag before pushing it. Use `gh release create` with `--verify-tag`, the tarball, a SHA-256 checksum file, a title and release notes. Do not publish credentials or machine paths.
3. If the response is interrupted, read the exact tag and release before retrying. Verify the latest stable release, asset names, sizes and digest. Download the published archive and compare its SHA-256 to the original.
4. Record the release URL, commit, CI, artifact digest and inspection outcome in the release checkpoint. Do not auto-install a release in a user profile.
