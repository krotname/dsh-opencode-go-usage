import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import { createUsageService } from '../lib/core.js'

const local = id => ({ id, kind: 'local', displayName: id, metricsUrl: `https://${id}.example/metrics` })
const lite = {
  ...local('proxy'), kind: 'litellm', baseURL: 'https://proxy.example/v1', apiKeyEnv: 'TEST_KEY',
}

function response(text, status = 200) {
  return { ok: status === 200, status, statusText: '', text: async () => text }
}

const ram = percent => response(`node_memory_MemTotal_bytes 1000\nnode_memory_MemAvailable_bytes ${1000 - 10 * percent}`)
const budget = spend => response(JSON.stringify({ info: { spend, max_budget: 4 } }))
const unavailable = () => response('', 503)

function pending() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

function createReader(providers, fetchImpl, config = {}) {
  const service = createUsageService({
    discover: () => providers,
    resolveCredential: async () => 'synthetic',
    fetchImpl,
    config: { minRefreshGapMs: 0, ...config },
  })
  return {
    invalidate: service.invalidate,
    async read(providerId = providers[0].id, refresh = false) {
      const snapshot = await service.getSnapshot({ providerId, refresh })
      assert.equal(snapshot.providers.length, 1)
      return snapshot.providers[0]
    },
  }
}

test('Global invalidation detaches a pending exporter at an unchanged URL', async () => {
  const old = pending()
  let calls = 0
  const { read, invalidate } = createReader([local('a')], async () => ++calls === 1 ? old.promise : ram(80))
  const before = read()
  await nextTurn()
  invalidate()
  const after = read()
  await nextTurn()
  old.resolve(ram(40))
  assert.equal((await before).server.ram.percent, 40)
  assert.equal((await after).server.ram.percent, 80)
  const cached = await read()
  assert.equal(cached.cached, true)
  assert.equal(cached.server.ram.percent, 80)
  assert.equal(calls, 2)
})

test('Invalidating a LiteLLM alias preserves an unrelated in-flight success for stale fallback', async () => {
  const second = pending()
  let calls = 0
  const { read, invalidate } = createReader([local('a'), lite, { ...lite, id: 'alias' }], async () => {
    calls++
    if (calls === 1) return ram(40)
    return calls === 2 ? second.promise : unavailable()
  })
  assert.equal((await read()).server.ram.percent, 40)
  const pendingRead = read('a', true)
  await nextTurn()
  invalidate('alias', { clearStale: false })
  second.resolve(ram(80))
  assert.equal((await pendingRead).server.ram.percent, 80)
  const stale = await read('a', true)
  assert.equal(stale.stale, true)
  assert.equal(stale.server.ram.percent, 80)
  assert.equal(calls, 3)
})

test('Targeted invalidation replaces only the affected pending exporter', async () => {
  const old = pending()
  const other = pending()
  let a = 0, b = 0
  const { read, invalidate } = createReader([local('a'), local('b')], async url => {
    if (url === local('a').metricsUrl) return ++a === 1 ? old.promise : ram(80)
    b++
    return other.promise
  })
  const first = read('a')
  const neighbor = read('b')
  await nextTurn()
  invalidate('a', { clearStale: false })
  const replacement = read('a')
  await nextTurn()
  other.resolve(ram(60))
  old.resolve(ram(40))
  assert.equal((await first).server.ram.percent, 40)
  assert.equal((await neighbor).server.ram.percent, 60)
  assert.equal((await replacement).server.ram.percent, 80)
  const cached = await read('b')
  assert.equal(cached.cached, true)
  assert.equal(cached.server.ram.percent, 60)
  assert.equal((await read('a')).server.ram.percent, 80)
  assert.deepEqual([a, b], [2, 1])
})

test('LiteLLM retains the newest exporter reading across consecutive key failures', async () => {
  let step = 0
  const { read } = createReader([lite], async url => {
    if (url === lite.metricsUrl) return [ram(40), ram(80), unavailable(), ram(20)][step]
    return [budget(2), unavailable(), unavailable(), budget(3)][step]
  })
  const refresh = () => read(lite.id, true)
  const initial = await refresh()
  assert.equal(initial.server.ram.percent, 40)
  assert.equal(initial.meters[0].percent, 50)
  step++
  const partial = await refresh()
  assert.equal(partial.stale, true)
  assert.equal(partial.server.ram.percent, 80)
  assert.ok(!partial.serverError)
  step++
  const stale = await refresh()
  assert.equal(stale.stale, true)
  assert.ok(stale.serverError)
  assert.equal(stale.server.ram.percent, 80)
  assert.equal(stale.meters[0].percent, 50)
  step++
  const recovered = await refresh()
  assert.ok(!recovered.stale && !recovered.serverError)
  assert.equal(recovered.server.ram.percent, 20)
  assert.equal(recovered.meters[0].percent, 75)
})

async function checkDeadline(blocked, warm) {
  const gate = pending()
  let phase = warm ? 'initial' : 'deadline'
  const { read } = createReader([lite], async url => {
    const source = url === lite.metricsUrl ? 'exporter' : 'key'
    if (phase === 'initial') return source === 'key' ? budget(2) : ram(40)
    if (phase === 'deadline' && source === blocked) return gate.promise
    return source === 'key' ? budget(3) : ram(80)
  }, { providerDeadlineMs: 40, timeoutMs: 1000 })
  const refresh = () => read(lite.id, true)
  if (warm) {
    const initial = await refresh()
    assert.equal(initial.meters[0].percent, 50)
    assert.equal(initial.server.ram.percent, 40)
  }
  phase = 'deadline'
  let result
  try {
    result = await refresh()
  } finally {
    gate.resolve(unavailable())
  }
  if (blocked === 'key') {
    assert.equal(result.server?.ram.percent, 80)
    assert.ok(!result.serverError)
    assert.equal(result.ok, warm)
    if (warm) {
      assert.equal(result.stale, true)
      assert.equal(result.staleCode, 'TIMEOUT')
      assert.equal(result.meters[0].percent, 50)
    } else {
      assert.equal(result.code, 'TIMEOUT')
      assert.equal(result.meters.length, 0)
    }
  } else {
    assert.equal(result.meters[0]?.percent, 75)
    assert.equal(result.stats.find(stat => stat.id === 'keySpend')?.amount, 3)
    assert.equal(result.ok, true)
    assert.ok(!result.stale)
    assert.ok(result.serverError)
    if (!warm) assert.ok(!result.server)
  }
  phase = 'recovery'
  await nextTurn()
  const recovered = await refresh()
  assert.ok(recovered.ok && !recovered.stale && !recovered.serverError)
  assert.equal(recovered.server.ram.percent, 80)
  assert.equal(recovered.meters[0].percent, 75)
}

test('LiteLLM returns live metrics when the first key lookup exceeds the provider deadline', () => checkDeadline('key', false))
test('LiteLLM pairs stale key usage with live metrics at the provider deadline', () => checkDeadline('key', true))
test('LiteLLM returns live key usage when the first exporter read exceeds the provider deadline', () => checkDeadline('exporter', false))
test('LiteLLM replaces cached key usage when only the exporter exceeds the provider deadline', () => checkDeadline('exporter', true))
