# Contributing to Provider Usage

Start with the [Code of Conduct](CODE_OF_CONDUCT.md). Before posting, search
[existing issues](https://github.com/krotname/dsh-opencode-go-usage/issues).
For suspected vulnerabilities, follow the [security policy](SECURITY.md) instead.

## Questions, bugs and feature requests

Choose a [report form](https://github.com/krotname/dsh-opencode-go-usage/issues/new/choose).
Tell us where you saw the result: the panel, a slash command or an agent tool.
For example, “After a successful refresh, a timeout changed 37% to 0% instead
of marking the old reading stale” is more useful than “usage is wrong.” Use
made-up values and provider IDs. See [Privacy](PRIVACY.md) before sharing output.

## Making a change

1. Create a focused branch from `main`. For a new provider or a change to the
   public output, describe the use case and an example result before coding.
2. Read the relevant [OpenSpec scenarios](openspec/) and [agent guidance](AGENTS.md).
   Reproduce the problem with a minimal fixture. Change the scenario, code and
   tests together when the expected behavior changes.
3. Use Node.js 20 or newer with npm. From the repository root, run:

   ```sh
   npm run check
   npm test
   ```

   The first command checks JavaScript syntax and the generated locale block. The suite includes core, host,
   client, fuzz and stress tests, a local HTTP round trip and an `npm pack`
   test. Allow loopback connections and temporary files. Use synthetic responses,
   not a personal DSH profile or live provider credentials.

## DSH upgrade checks

Run the same isolated check as CI, using a new temporary directory as `<prefix>`:

```sh
npm install --prefix <prefix> --ignore-scripts --no-audit --no-fund --no-save @deepseek-ai/dsh-app-boot@0.4.0-rc.1
node scripts/check-dsh.mjs <prefix>
```

When testing a newer host, also run the probe with that release of app-boot and verify both client slots and a host command. The probe tests version admission, not runtime API behavior.

## Translation workflow

Edit `meta` and `ui` in `locale/<language>.json`, preserving placeholders. Run
`npm run locales:sync` and commit the updated `client.js` with the source JSON.
The DSH loader reads a standalone script. Never edit its generated block by hand.
Use Latin transliterations for `ja` and `zh`. Run `npm run check` before submitting.

## Where changes belong

| Area | Files | What to check |
| --- | --- | --- |
| Discovery, quotas and balances | `lib/core.js` | Units, missing fields, timeouts and stale data |
| DSH integration | `index.js` | Credential handling, HTTP permissions, tools and command aliases |
| Panel and translations | `client.js`, `locale/` | Loading, errors, narrow layouts and language fallback |
| Packaging | `package.json`, `cordis.patch.yml` | The packed bundle includes the files it references |

## Pull requests

Explain the user-visible difference, list checks and their results, and note
any skipped checks. For UI work, include a synthetic before/after example.
Do not commit credentials, generated archives or private logs. You are
responsible for reviewing and testing every change, including AI-assisted work.
