import { readFile, writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const ids = ['en', 'ru', 'de', 'es', 'fr', 'pt', 'ja', 'zh']
const dictionaries = {}
const variables = text => text.match(/\{[^{}]+\}/g)?.sort() ?? []
for (const id of ids) {
  const file = new URL(`../locale/${id}.json`, import.meta.url)
  const { meta, ui } = JSON.parse(await readFile(file, 'utf8'))
  assert.ok(meta.title?.trim() && meta.description?.trim(), `${id}: missing metadata`)
  const base = dictionaries.en ?? ui
  assert.deepEqual(Object.keys(ui).sort(), Object.keys(base).sort(), `${id}: translation keys`)
  for (const [key, value] of Object.entries(ui)) {
    assert.ok(typeof value === 'string' && value.trim(), `${id}.${key}: empty translation`)
    assert.deepEqual(variables(value), variables(base[key]), `${id}.${key}: placeholders`)
  }
  dictionaries[id] = ui
}

// The DSH module loader consumes one standalone script, without JSON imports.
const file = new URL('../client.js', import.meta.url)
const source = (await readFile(file, 'utf8')).replaceAll('\r\n', '\n')
const start = '    // BEGIN GENERATED LOCALES (npm run locales:sync)'
const end = '    // END GENERATED LOCALES'
const from = source.indexOf(start)
const to = source.indexOf(end)
assert.ok(from >= 0 && to > from, 'Missing locale markers')
const data = JSON.stringify(dictionaries, null, 2).replaceAll('\n', '\n    ')
const updated = source.slice(0, from) + `${start}\n    const DICT = ${data}\n` + source.slice(to)
if (process.argv.includes('--write')) await writeFile(file, updated)
else assert.ok(updated === source, 'Client translations are stale; run npm run locales:sync')
