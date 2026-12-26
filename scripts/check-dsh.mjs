// Run against the actual DSH boot module, never a hand-written range matcher.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const requireFrom = createRequire(resolve(process.argv[2] ?? '.', 'package.json'))
const entry = requireFrom.resolve('@deepseek-ai/dsh-app-boot')
const { evaluatePluginCompatibility, getDshRuntimeVersion } = await import(pathToFileURL(entry))
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const actual = getDshRuntimeVersion()
assert.ok(manifest.engines.dsh, 'Declare the supported DSH interval explicitly')
assert.equal(evaluatePluginCompatibility(manifest), undefined, `DSH ${actual} rejects the release`)
for (const version of ['0.3.0-rc.4', '0.3.0-rc.5', '0.3.1', '0.4.0-rc.1', '0.4.0', '0.5.0-rc.1', '0.9.9']) {
  assert.equal(evaluatePluginCompatibility(manifest, {}, version), undefined, `Unexpected refusal: ${version}`)
}
for (const version of ['0.2.9', '0.3.0-rc.3', '1.0.0-alpha.1', '1.0.0']) {
  assert.ok(evaluatePluginCompatibility(manifest, {}, version), `Unexpected admission: ${version}`)
}
console.log(`DSH ${actual}: release admitted, 11 range boundary checks passed`)
