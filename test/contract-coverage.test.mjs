import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const directory = path => readdirSync(new URL('../' + path, import.meta.url), { withFileTypes: true })

test('Every accepted scenario cites existing tests and discloses incomplete evidence', () => {
  const map = JSON.parse(read('docs/reversa/coverage.json'))
  const capabilities = directory('openspec/specs').filter(entry => entry.isDirectory()).map(entry => entry.name)
  assert.deepEqual(Object.keys(map).sort(), capabilities.sort())
  const tests = new Set()
  for (const file of directory('test').filter(entry => entry.name.endsWith('.test.mjs'))) {
    for (const match of read('test/' + file.name).matchAll(/^test\((['"`])(.+?)\1,\s/gm)) {
      assert.ok(!tests.has(match[2]), `Test title is ambiguous: ${match[2]}`)
      tests.add(match[2])
    }
  }
  for (const name of capabilities) {
    const spec = read(`openspec/specs/${name}/spec.md`)
    const scenarios = [...spec.matchAll(/^#### Scenario: (.+)$/gm)].map(m => m[1].trim())
    assert.ok(scenarios.length > 0)
    assert.equal(new Set(scenarios).size, scenarios.length, `Duplicate scenario in ${name}`)
    assert.deepEqual(map[name].map(row => row.scenario), scenarios, name)
    for (const row of map[name]) {
      assert.ok(['full', 'partial'].includes(row.status), row.scenario)
      assert.equal(Boolean(row.gap.trim()), row.status === 'partial', row.scenario)
      assert.ok(row.evidence.trim() && row.tests.length, row.scenario)
      assert.equal(new Set(row.tests).size, row.tests.length, row.scenario)
      for (const title of row.tests) assert.ok(tests.has(title), `Missing test: ${title}`)
    }
  }
})
