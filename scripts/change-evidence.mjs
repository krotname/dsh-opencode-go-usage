import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

// This gate checks that a change carries evidence, not that the evidence is sufficient.
export function missingEvidence(paths) {
  const changed = paths.filter(path => /^(?:index\.js|client\.js|lib\/.+\.js|cordis\.patch\.yml)$/.test(path))
  if (!changed.length) return []
  const missing = []
  if (!paths.some(path => /^test\/.+\.test\.mjs$/.test(path))) missing.push('regression test')
  if (!paths.some(path => /^openspec\/(?:changes\/[^/]+\/)?specs\/[^/]+\/spec\.md$/.test(path))) {
    missing.push('OpenSpec contract or delta')
  }
  return missing
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = process.argv[2]
  if (!/^[a-f0-9]{40}$/.test(base ?? '')) throw new Error('Pass the exact base commit SHA')
  const paths = execFileSync('git', ['diff', '--name-only', '-z', '--no-renames', base, 'HEAD', '--'], { encoding: 'utf8' }).split('\0')
  const missing = missingEvidence(paths)
  if (missing.length) throw new Error(`Missing change evidence: ${missing.join(', ')}`)
}
