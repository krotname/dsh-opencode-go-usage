import test from 'node:test'
import assert from 'node:assert/strict'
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
