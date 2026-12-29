import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { missingEvidence } from '../scripts/change-evidence.mjs'

test('Runtime changes require both a test and a capability spec or delta', () => {
  const spec = 'openspec/specs/dsh-integration/spec.md'
  const delta = 'openspec/changes/live-switch/specs/dsh-integration/spec.md'
  const testFile = 'test/client.test.mjs'
  assert.deepEqual(missingEvidence(['README.md', 'locale/de.json']), [])
  for (const source of ['index.js', 'lib/core.js', 'client.js', 'cordis.patch.yml']) {
    assert.equal(missingEvidence([source, 'openspec/README.md']).length, 2)
    assert.deepEqual(missingEvidence([source, spec]), ['regression test'])
    assert.deepEqual(missingEvidence([source, testFile]), ['OpenSpec contract or delta'])
    assert.deepEqual(missingEvidence([source, testFile, spec]), [])
    assert.deepEqual(missingEvidence([source, testFile, delta]), [])
  }
})

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const { scripts } = JSON.parse(read('package.json'))
const workflow = read('.github/workflows/ci.yml')

test('New regression files enter npm test through Node test discovery', () => {
  const added = 'test/new-provider.test.mjs'
  assert.deepEqual(missingEvidence(['lib/core.js', added, 'openspec/specs/usage-snapshots/spec.md']), [])
  // A hand-maintained list can satisfy the evidence gate without running the added file.
  assert.equal(scripts.test, 'node --test')
  assert.match(workflow, /^\s*run: npm test\s*$/m)
})

test('The locale check verifies dictionary parity and the standalone client without writing', async () => {
  assert.match(scripts.check, /(?:^|&& )node scripts\/locales\.mjs$/)
  assert.ok(!process.argv.includes('--write'))
  await import('../scripts/locales.mjs')
})

test('CI wires the compatibility probe to a pinned DSH boot package in a temporary prefix', () => {
  const install = workflow.match(/^ +npm install --prefix "([^"]+)" .*@deepseek-ai\/dsh-app-boot@\d+\.\d+\.\d+(?:-[\w.-]+)?\s*$/m)
  assert.ok(install, 'pin an exact boot release')
  assert.ok(install[1].startsWith('$RUNNER_TEMP/'))
  const probe = `node scripts/check-dsh.mjs "${install[1]}"`
  assert.ok(workflow.indexOf(probe) > install.index, 'probe the installed boot package')
})
