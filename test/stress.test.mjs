import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { DEFAULT_USAGE_URL, createUsageService } from '../lib/core.js'

const CLIENT_CODE = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function jsonResponse(body, status = 200) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return { ok: status >= 200 && status < 300, status, statusText: '', async text() { return text } }
}

test('Stress: 100 concurrent getSnapshot calls coalesce into 1 upstream request per cloud provider and 1 shared local metrics fetch', async () => {
  const counts = { opencode: 0, openai: 0, metrics: 0 }
  const providers = [
    { id: 'opencode-go', displayName: 'OC', kind: 'opencode-go', apiKeyEnv: 'K1', usageUrl: DEFAULT_USAGE_URL },
    { id: 'openai-api', displayName: 'OA', kind: 'openai-api', apiKeyEnv: 'K2', usageKeyEnv: 'K_ADMIN', baseURL: 'https://api.openai.com/v1' },
    { id: 'local-1', displayName: 'L1', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
    { id: 'local-2', displayName: 'L2', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
    { id: 'local-3', displayName: 'L3', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
  ]
  const sampleMetrics = 'node_memory_MemTotal_bytes 10737418240\nnode_memory_MemAvailable_bytes 5368709120\n'
  const service = createUsageService({
    discover: () => providers,
    resolveCredential: async () => 'sk-stress-key',
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 1_500, timeoutMs: 2_000 },
    fetchImpl: async (url) => {
      await new Promise((r) => setTimeout(r, 20))
      if (String(url) === DEFAULT_USAGE_URL) {
        counts.opencode += 1
        return jsonResponse({ usage: { rolling: { status: 'ok', percent: 35 }, weekly: null, monthly: null } })
      }
      if (String(url).includes('/organization/costs')) {
        counts.openai += 1
        return jsonResponse({ data: [{ results: [{ amount: { value: 10, currency: 'usd' } }] }] })
      }
      if (String(url).includes('/organization/spend_limit')) {
        return jsonResponse({}, 404)
      }
      if (String(url) === 'http://10.0.0.10:9100/metrics') {
        counts.metrics += 1
        return jsonResponse(sampleMetrics)
      }
      throw new Error(`unexpected ${url}`)
    },
  })

  const results = await Promise.all(Array.from({ length: 100 }, () => service.getSnapshot()))
  assert.equal(results.length, 100)
  assert.equal(counts.opencode, 1)
  assert.equal(counts.openai, 1)
  assert.equal(counts.metrics, 1)
  for (const snap of results) {
    assert.deepEqual(snap.providers.map(p => p.id).sort(), providers.map(p => p.id).sort())
    assert.ok(snap.providers.every((p) => p.ok))
  }
})

test('Stress: concurrency storm with interleaved refreshes, invalidations, aborts, and flaky upstreams never deadlocks or throws', async () => {
  let cloudCalls = 0
  let failures = 0
  let flaky = true
  const providers = [
    { id: 'oc', displayName: 'OC', kind: 'opencode-go', apiKeyEnv: 'K', usageUrl: DEFAULT_USAGE_URL },
    { id: 'loc', displayName: 'LOC', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
  ]
  const sampleMetrics = 'node_memory_MemTotal_bytes 10737418240\nnode_memory_MemAvailable_bytes 5368709120\n'
  const service = createUsageService({
    discover: () => providers,
    resolveCredential: async () => 'sk-storm',
    config: { minRefreshGapMs: 0 },
    fetchImpl: async (url) => {
      if (String(url) === DEFAULT_USAGE_URL) {
        const call = ++cloudCalls
        // Capture the request number before yielding to other generations.
        await Promise.resolve()
        if (flaky && call % 3 === 0) {
          failures += 1
          return jsonResponse('flaky 503', 503)
        }
        return jsonResponse({ usage: { rolling: { status: 'ok', percent: call }, weekly: null, monthly: null } })
      }
      return jsonResponse(sampleMetrics)
    },
  })

  const ops = []
  for (let i = 0; i < 60; i += 1) {
    const ctrl = new AbortController()
    if (i % 7 === 0) service.invalidate('oc', { clearStale: i % 14 === 0 })
    ops.push(service.getSnapshot({ refresh: i % 2 === 0, signal: ctrl.signal }))
    if (i % 4 === 0) ctrl.abort()
  }
  const settled = await Promise.all(ops)
  assert.equal(cloudCalls, 9, 'one shared cloud read per invalidation generation')
  assert.equal(failures, 3, 'every third cloud read must deliver HTTP 503')
  let observedFailures = 0
  let observedSuccesses = 0
  for (const [i, snap] of settled.entries()) {
    assert.equal(snap.providers.length, 2)
    const cloud = snap.providers.find(p => p.id === 'oc')
    const local = snap.providers.find(p => p.id === 'loc')
    if (i % 4 === 0) {
      assert.equal(cloud.code, 'ABORTED')
      assert.equal(local.code, 'ABORTED')
      continue
    }
    assert.ok(local.ok && !local.stale)
    if (cloud.ok) {
      assert.ok(!cloud.stale)
      observedSuccesses += 1
    } else {
      assert.equal(cloud.code, 'HTTP_ERROR')
      assert.equal(cloud.statusCode, 503)
      observedFailures += 1
    }
  }
  assert.ok(observedFailures > 0, 'at least one waiting caller must see the outage')
  assert.ok(observedSuccesses > 0, 'the storm must include healthy cloud readings')

  flaky = false
  const beforeRecovery = cloudCalls
  const finalSnap = await service.getSnapshot({ refresh: true })
  assert.equal(cloudCalls, beforeRecovery + 1)
  assert.deepEqual(finalSnap.providers.map(p => p.id).sort(), ['loc', 'oc'])
  assert.ok(finalSnap.providers.every(p => p.ok && !p.stale && !p.cached))
  assert.equal(finalSnap.providers.find(p => p.id === 'oc').meters[0].percent, cloudCalls)
})

test('Stress: 25 mount/open/refresh/unmount/dispose cycles leave zero leaked DOM listeners, styles, or timers', async () => {
  const docListeners = new Map()
  const winListeners = new Map()
  const activeTimers = new Set()
  const activeIntervals = new Set()
  let abortedCount = 0

  const doc = {
    visibilityState: 'visible',
    head: {
      children: [],
      appendChild(el) { el.parentNode = doc.head; this.children.push(el); return el },
      removeChild(el) { const i = this.children.indexOf(el); if (i >= 0) this.children.splice(i, 1); el.parentNode = null; return el },
    },
    createElement(tag) { return { tag, attrs: {}, textContent: '', parentNode: null, setAttribute(k, v) { this.attrs[k] = v } } },
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn) },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn) },
  }
  const window = {
    innerWidth: 1024,
    innerHeight: 768,
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn) },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn) },
    __ModuleLoader__: null,
  }
  let definition = null
  window.__ModuleLoader__ = { load(def) { definition = def } }

  const pending = new Set()
  const fetchImpl = async (_url, init) => {
    if (init.method === 'GET') {
      return { ok: true, json: async () => ({ ok: true, configuredIds: ['oc'], providers: [
        { id: 'oc', displayName: 'OC', kind: 'opencode-go', ok: true, meters: [], balances: [], stats: [] },
      ] }) }
    }
    assert.equal(init.method, 'POST')
    return new Promise((_, reject) => {
      pending.add(init.signal)
      init.signal.addEventListener('abort', () => {
        pending.delete(init.signal)
        abortedCount += 1
        const error = new Error('aborted'); error.name = 'AbortError'; reject(error)
      }, { once: true })
    })
  }

  const sandbox = {
    window,
    document: doc,
    navigator: { language: 'en-US', languages: ['en-US'] },
    fetch: fetchImpl,
    AbortController,
    console,
    setTimeout(fn, ms) { const t = setTimeout(() => { activeTimers.delete(t); fn() }, ms); activeTimers.add(t); return t },
    clearTimeout(t) { activeTimers.delete(t); clearTimeout(t) },
    setInterval(fn, ms) { const t = setInterval(fn, ms); activeIntervals.add(t); return t },
    clearInterval(t) { activeIntervals.delete(t); clearInterval(t) },
  }
  vm.createContext(sandbox)
  new vm.Script(CLIENT_CODE, { filename: 'client.js' }).runInContext(sandbox)

  const countMap = (m) => [...m.values()].reduce((sum, s) => sum + s.size, 0)

  for (let cycle = 0; cycle < 25; cycle += 1) {
    let active = null
    const ReactFacade = {
      Fragment: Symbol('F'),
      createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
      useState: (init) => {
        const i = active.i++; const s = active.h[i] || (active.h[i] = { k: 's', v: typeof init === 'function' ? init() : init })
        return [s.v, (n) => { s.v = typeof n === 'function' ? n(s.v) : n }]
      },
      useEffect: (fn) => {
        const i = active.i++; const s = active.h[i] || (active.h[i] = { k: 'e' })
        if (s.c) s.c(); const c = fn(); s.c = typeof c === 'function' ? c : null
      },
      useRef: (init) => { const i = active.i++; return active.h[i] || (active.h[i] = { current: init }) },
      useCallback: (fn) => fn,
      useSyncExternalStore: (sub, get) => {
        const i = active.i++; const s = active.h[i] || (active.h[i] = { k: 'u' })
        if (!s.u) s.u = sub(() => {})
        return get()
      },
    }
    const disposers = []
    let Comp = null
    const ctx = {
      locale: { getSnapshot: () => ({ active: 'en' }), subscribe: () => () => {} },
      get: (n) => (n === 'locale' ? ctx.locale : undefined),
      effect: (cb) => { const d = cb(); if (typeof d === 'function') disposers.push(d) },
      slots: { inject: (_k, cb) => cb(), register: (m, c) => { if (m.name === 'conversation.composer.dock') Comp = c; return () => {} } },
    }
    definition.factory(() => ReactFacade).apply(ctx)
    active = { i: 0, h: [] }
    const render = () => {
      active.i = 0
      return Comp({ sessionId: `s-${cycle}`, useProjection: () => null, useSession: () => false, useDocumentPortal: () => null })
    }
    try {
      render()
      await new Promise(resolve => setImmediate(resolve))
      const trigger = render().children[0]
      assert.equal(trigger.props['aria-expanded'], false)
      trigger.props.onClick()
      assert.equal(render().children[0].props['aria-expanded'], true)
      await new Promise(resolve => setImmediate(resolve))
      assert.equal(pending.size, 1)
      assert.ok(docListeners.get('keydown')?.size && winListeners.get('resize')?.size)
      assert.ok(doc.head.children.length && activeIntervals.size && activeTimers.size)
    } finally {
      for (const slot of active.h) {
        if (slot.k === 'e' && slot.c) slot.c()
        if (slot.k === 'u' && slot.u) slot.u()
      }
      for (const d of disposers.reverse()) d()
    }
    assert.equal(abortedCount, cycle + 1)
    assert.equal(pending.size, 0)
    assert.equal(doc.head.children.length, 0, 'remove styles')
    assert.equal(countMap(docListeners), 0, 'remove document listeners')
    assert.equal(countMap(winListeners), 0, 'remove window listeners')
    assert.equal(activeIntervals.size, 0, 'clear polling and countdown intervals')
    assert.equal(activeTimers.size, 0, 'clear pending request and focus timers')
  }
})
