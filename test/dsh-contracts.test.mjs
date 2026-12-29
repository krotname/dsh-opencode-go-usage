import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import fs from 'node:fs/promises'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { dirname, resolve } from 'node:path'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

// Use npm’s bundled SemVer for an offline range check. The separate CI step
// runs scripts/check-dsh.mjs against the actual DSH loader without exemptions.
const npmEntry = process.env.npm_execpath || resolve(dirname(process.execPath),
  process.platform === 'win32' ? '.' : '../lib', 'node_modules/npm/package.json')
const semver = createRequire(npmEntry)('semver')
const options = { includePrerelease: true }

test('DSH range starts at 0.3.0-rc.4 and admits later 0.x prereleases and releases', () => {
  const range = new semver.Range(manifest.engines.dsh, options)
  assert.equal(semver.minVersion(range, options)?.version, '0.3.0-rc.4')
  for (const version of ['0.3.0-rc.4', '0.3.0', '0.4.0-rc.1', '0.4.0', '0.10.0-beta.2', '0.99.0']) {
    assert.ok(range.test(version), `Unexpected refusal: ${version}`)
  }
})

test('DSH range excludes older hosts and every tested 1.x boundary including prereleases', () => {
  const range = new semver.Range(manifest.engines.dsh, options)
  for (const version of ['0.2.99', '0.3.0-rc.3', '1.0.0-0', '1.0.0-alpha.1', '1.0.0', '1.1.0-rc.1']) {
    assert.equal(range.test(version), false, `Unexpected admission: ${version}`)
  }
})

test('Standalone client validation rejects a renamed locale placeholder before checking generated code', async (t) => {
  const read = fs.readFile
  const target = new URL('../locale/ru.json', import.meta.url)
  const mock = t.mock.method(fs, 'readFile', async (url, encoding) => {
    const text = await read(url, encoding)
    if (url.href !== target.href) return text
    const locale = JSON.parse(text)
    locale.ui.resetsIn = locale.ui.resetsIn.replace('{countdown}', '{wrongName}')
    return JSON.stringify(locale)
  })
  try {
    syncBuiltinESMExports()
    await assert.rejects(import('../scripts/locales.mjs?renamed-placeholder'), {
      code: 'ERR_ASSERTION', message: /ru\.resetsIn: placeholders/,
    })
  } finally {
    mock.mock.restore()
    syncBuiltinESMExports()
  }
})
