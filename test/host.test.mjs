import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply, parseCommandArgs, sameOrigin } from '../index.js'

function jsonResponse(body, status = 200) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    async text() { return text },
  }
}

const SAMPLE_LOCAL_METRICS = [
  'black_gpu_exporter_success 1',
  'black_gpu_sample_timestamp_seconds 1.7980304966589746e+09',
  'black_gpu_memory_total_bytes{gpu="0",name="Tesla P40",uuid="GPU-a"} 2.5769803776e+10',
  'black_gpu_memory_total_bytes{gpu="1",name="Tesla P40",uuid="GPU-b"} 2.5769803776e+10',
  'black_gpu_memory_used_bytes{gpu="0",name="Tesla P40",uuid="GPU-a"} 6.12892672e+09',
  'black_gpu_memory_used_bytes{gpu="1",name="Tesla P40",uuid="GPU-b"} 1.5354298368e+10',
  'black_gpu_utilization_percent{gpu="0",name="Tesla P40",uuid="GPU-a"} 0',
  'black_gpu_utilization_percent{gpu="1",name="Tesla P40",uuid="GPU-b"} 7',
  'black_gpu_temperature_celsius{gpu="0",name="Tesla P40",uuid="GPU-a"} 50',
  'black_gpu_temperature_celsius{gpu="1",name="Tesla P40",uuid="GPU-b"} 40',
  'black_gpu_power_watts{gpu="0",name="Tesla P40",uuid="GPU-a"} 49.51',
  'black_gpu_power_cap_watts{gpu="0",name="Tesla P40",uuid="GPU-a"} 125',
  'black_gpu_memory_component_bytes{component="example-model-7b-instruct-q4",gpu="0",name="Tesla P40",uuid="GPU-a"} 6.125780992e+09',
  'node_memory_MemTotal_bytes 1.9793014784e+11',
  'node_memory_MemAvailable_bytes 1.61492422656e+11',
  'node_memory_MemFree_bytes 7.753965568e+09',
  'node_load1 0.23',
  'node_load5 0.29',
  'node_load15 0.27',
  'node_uname_info{nodename="gpu-node-1"} 1',
].join('\n')

function createHostHarness({ providers = {}, refs = {}, records = {}, cpaAuthDir, fetchImpl, config = {}, describeImpl, configRows, entry, edit, locale = 'ru' } = {}) {
  const previousFetch = globalThis.fetch
  if (fetchImpl) globalThis.fetch = fetchImpl

  const refsMap = { ...refs }
  const recordMap = new Map(Object.entries(records))
  const tools = new Map()
  const commands = new Map()
  const routes = new Map()
  const events = new Map()
  const disposers = []
  const calls = []

  const credentials = {
    async resolve(ref) {
      return Object.prototype.hasOwnProperty.call(refsMap, ref) ? { value: refsMap[ref] } : undefined
    },
    async readRecord(key) {
      return recordMap.get(key)
    },
    async listRecords() {
      return [...recordMap.entries()].map(([key, rec]) => ({ key, kind: rec.kind }))
    },
    async modifyRecord(key, mutate) {
      const current = recordMap.get(key)
      const next = await mutate(current)
      if (next === undefined) return current
      recordMap.set(key, next)
      return next
    },
  }

  const toolsApi = {
    register(definition) {
      tools.set(definition.name, definition)
      return () => { tools.delete(definition.name) }
    },
  }
  const commandsApi = {
    register(definition) {
      commands.set(definition.name, definition)
      return () => { commands.delete(definition.name) }
    },
  }
  const webServer = {
    register(route) {
      routes.set(route.path, route)
      return () => { routes.delete(route.path) }
    },
  }

  const settingsService = {
    describe() {
      if (describeImpl) return describeImpl()
      const rows = [{ ns: 'llm-pi-ai', value: { providers } }]
      if (locale) rows.push({ ns: 'locale', value: { preference: locale } })
      return rows
    },
  }
  const configEditor = {
    edit,
    configuration() {
      return configRows || []
    },
  }

  const ctx = {
    fiber: { entry },
    get(name) {
      if (name === 'settings') return settingsService
      if (name === 'credentials') return credentials
      if (name === 'configEditor') return configEditor
      return undefined
    },
    on(event, listener) {
      if (!events.has(event)) events.set(event, new Set())
      events.get(event).add(listener)
      return () => events.get(event)?.delete(listener)
    },
    effect(callback) {
      const result = callback()
      if (typeof result === 'function') disposers.push(result)
      return result
    },
    inject(names, callback) {
      const child = {
        ...ctx,
        webServer,
        tools: toolsApi,
        commands: commandsApi,
      }
      callback(child)
    },
  }

  apply(ctx, { cacheTtlMs: 60_000, timeoutMs: 5_000, cpaAuthDir, usageAccounts: [], ...config })

  function emit(event, ...args) {
    for (const listener of events.get(event) || []) listener(...args)
  }

  async function callRoute(routePath, {
    method = 'GET',
    url = routePath,
    body = '',
    headers = { host: '127.0.0.1:52113' },
    peer = { principal: { kind: 'owner' } },
  } = {}) {
    const route = routes.get(routePath)
    assert.ok(route, `route ${routePath} should be registered`)
    let status = 0
    let rawBody = ''
    const responseHeaders = {}
    const res = {
      setHeader(name, value) { responseHeaders[name.toLowerCase()] = value },
      end(chunk) { rawBody = chunk ? String(chunk) : '' },
      get statusCode() { return status },
      set statusCode(value) { status = value },
    }
    await route.handler({ method, url, headers, async *[Symbol.asyncIterator]() { yield Buffer.from(body) } }, res, peer)
    let json = null
    try { json = rawBody ? JSON.parse(rawBody) : null } catch { json = null }
    return { status, headers: responseHeaders, body: rawBody, json, route }
  }

  return {
    tools,
    commands,
    routes,
    credentials,
    recordMap,
    calls,
    emit,
    callRoute,
    getRecord: (key) => recordMap.get(key),
    cleanup() {
      for (const disposer of disposers.reverse()) {
        try { disposer() } catch { /* ignore */ }
      }
      globalThis.fetch = previousFetch
    },
  }
}

function createTrackedHost(options = {}) {
  const calls = []
  const h = createHostHarness({
    locale: 'en',
    providers: {
      refresh: { displayName: 'Selected', baseURL: 'https://first.example/v1', apiKeyEnv: 'FIRST' },
      other: { displayName: 'Unrelated', baseURL: 'https://second.example/v1', apiKeyEnv: 'SECOND' },
    },
    refs: { FIRST: 'test-first', SECOND: 'test-second' },
    fetchImpl: async url => {
      calls.push(String(url))
      return jsonResponse({ info: { spend: calls.length, max_budget: 100 } })
    },
    ...options,
    config: { minRefreshGapMs: 0, providerKinds: { refresh: 'litellm', other: 'litellm' }, ...options.config },
  })
  return { ...h, calls }
}

test('Host boundaries: refresh can also be the requested command ID', async t => {
  const h = createTrackedHost()
  t.after(h.cleanup)
  assert.deepEqual(parseCommandArgs('refresh'), { refresh: true, providerId: undefined })
  assert.deepEqual(parseCommandArgs('other -r'), { refresh: true, providerId: 'other' })
  assert.deepEqual(parseCommandArgs('refresh -r other'), { refresh: true, providerId: 'other' })
  assert.deepEqual(parseCommandArgs('-r --refresh'), { refresh: true, providerId: undefined })
  for (const name of ['provider-usage', 'opencode-usage']) {
    h.calls.length = 0
    const result = await h.commands.get(name).handler({ rawInput: 'refresh refresh' })
    assert.equal(result.kind, 'success')
    assert.deepEqual(h.calls, ['https://first.example/key/info'])
    assert.match(result.text, /Selected/)
    assert.doesNotMatch(result.text, /Unrelated/)
  }
})

const panelRoute = '/api/provider-usage/preferences'
const panelHeaders = { host: 'example.test', origin: 'http://example.test', 'content-type': 'application/json' }

test('Host boundaries: JSON preference writes allow optional whitespace before parameters', async t => {
  let current = {}
  const h = createHostHarness({ entry: {}, edit: async (_, change) => { current = change(current) } })
  t.after(h.cleanup)
  for (const type of ['application/json ; charset=utf-8', 'Application/JSON\t; charset=utf-8']) {
    const previous = (await h.callRoute(panelRoute)).json.values
    const next = { ...previous, showBilling: !previous.showBilling }
    const response = await h.callRoute(panelRoute, { method: 'PUT', headers: { ...panelHeaders, 'content-type': type },
      body: JSON.stringify({ previous, next }) })
    assert.equal(response.status, 200)
    assert.deepEqual(current.panel, next)
    assert.deepEqual((await h.callRoute(panelRoute)).json.values, next)
  }
  const previous = current.panel
  const bad = await h.callRoute(panelRoute, { method: 'PUT', headers: { ...panelHeaders, 'content-type': 'application/jsonp' },
    body: JSON.stringify({ previous, next: { ...previous, warnAt: 95 } }) })
  assert.equal(bad.status, 400)
  assert.equal(current.panel, previous)
})

test('Host boundaries: adding a second proxy mapping preserves a confirmed payment date', async t => {
  const [first, second] = ['one', 'two'].map(id => ({ id: 'go-a', kind: 'opencode-go', apiKeyEnv: 'GO_A',
    routes: [`litellm-${id}`], proxy: `https://gateway.example/${id}/v1` }))
  const payment = { id: 'go-a', nextPaymentAt: '2099-01-15' }
  const h = createHostHarness({
    providers: Object.fromEntries([first, second].map(row => [row.routes[0], { baseURL: row.proxy }])),
    config: { usageAccounts: [first, payment, second] },
    fetchImpl: async () => { throw new Error('No upstream credentials in this fixture') },
  })
  t.after(h.cleanup)
  for (const provider of ['litellm-one', 'litellm-two']) {
    const result = await h.tools.get('provider_usage').execute({ provider }, {})
    assert.deepEqual(result.providers.map(p => p.id), ['go-a'])
    assert.deepEqual(result.providers[0].providerIds, ['go-a', 'litellm-one', 'litellm-two'])
    assert.equal(result.providers[0].nextPaymentAt, payment.nextPaymentAt)
  }
})

const usageRoutes = ['/api/provider-usage', '/api/opencode-go-usage']

test('Host boundaries: both routes reject unauthorized and invalid-origin reads before collection', async t => {
  const h = createTrackedHost()
  t.after(h.cleanup)
  for (const route of usageRoutes) {
    assert.equal(h.routes.get(route).auth, 'required')
    for (const options of [
      { peer: { principal: { kind: 'viewer' } } },
      { headers: { host: 'example.test', 'sec-fetch-site': 'cross-site' } },
      { headers: { host: 'example.test', origin: 'not a URL' } },
      { headers: { host: 'example.test', origin: 'https://different.example' } },
    ]) {
      assert.equal((await h.callRoute(route, options)).status, 403)
    }
    const unsupported = await h.callRoute(route, { method: 'DELETE', headers: panelHeaders })
    assert.equal(unsupported.status, 405)
    assert.equal(unsupported.headers.allow, 'GET, POST')
  }
  assert.deepEqual(h.calls, [])
  assert.equal((await h.callRoute(usageRoutes[0])).status, 200)
  assert.equal(h.calls.length, 2)
})

test('Host boundaries: both routes refresh only the filtered provider on GET 1, GET true and POST', async t => {
  const h = createTrackedHost()
  t.after(h.cleanup)
  const initial = await h.callRoute(usageRoutes[0])
  assert.deepEqual(initial.json.configuredIds, ['refresh', 'other'])
  assert.equal(h.calls.length, 2)
  for (const route of usageRoutes) {
    for (const [method, suffix] of [['GET', '&refresh=1'], ['GET', '&refresh=true'], ['POST', '']]) {
      const count = h.calls.length
      const res = await h.callRoute(route, { method, headers: panelHeaders, url: `${route}?provider=refresh${suffix}` })
      assert.equal(res.status, 200)
      assert.equal(res.headers['cache-control'], 'no-store')
      assert.deepEqual(res.json.configuredIds, ['refresh', 'other'])
      assert.deepEqual(res.json.providers.map(p => p.id), ['refresh'])
      assert.equal(res.json.providers[0].stats.find(s => s.id === 'keySpend').amount, count + 1)
      assert.deepEqual(h.calls.slice(count), ['https://first.example/key/info'])
      const cached = await h.callRoute(route, { url: `${route}?provider=other` })
      assert.equal(cached.json.providers[0].cached, true)
      assert.deepEqual(cached.json.providers[0].stats, initial.json.providers[1].stats)
      assert.equal(h.calls.length, count + 1)
    }
  }
})

test('Host boundaries: both tools return a localized filtered refresh and its source timestamp', async t => {
  const h = createTrackedHost()
  t.after(h.cleanup)
  await h.tools.get('provider_usage').execute({}, {})
  for (const name of ['provider_usage', 'opencode_go_usage']) {
    const count = h.calls.length
    const result = await h.tools.get(name).execute({ provider: 'refresh', refresh: true }, {})
    assert.deepEqual(h.calls.slice(count), ['https://first.example/key/info'])
    assert.deepEqual(result.configuredIds, ['refresh', 'other'])
    assert.deepEqual(result.providers.map(p => p.id), ['refresh'])
    assert.equal(result.fetchedAt, result.providers[0].fetchedAt)
    assert.equal(new Date(result.fetchedAt).toISOString(), result.fetchedAt)
    assert.equal(result.providers[0].stats.find(s => s.id === 'keySpend').amount, count + 1)
    assert.match(result.summary, /Selected/)
    assert.match(result.summary, /spend/i)
    assert.doesNotMatch(result.summary, /Unrelated/)
  }
})

test('Host boundaries: both commands report unknown IDs with populated and empty configurations', async () => {
  for (const empty of [false, true]) {
    const h = createTrackedHost(empty ? { providers: {} } : {})
    try {
      for (const name of ['provider-usage', 'opencode-usage']) {
        assert.deepEqual(await h.commands.get(name).handler({ rawInput: 'missing' }), {
          kind: 'error', text: `Provider "missing" not found. Configured: ${empty ? 'none' : 'refresh, other'}.`,
        })
      }
      assert.deepEqual(h.calls, [])
    } finally { h.cleanup() }
  }
})

test('Host boundaries: preferences expose exactly the editable fields and preserve collection settings', async t => {
  const defaults = { collapseExhausted: true, showBalances: true, showBilling: true, showServers: true,
    pollSeconds: 60, warnAt: 80, showInactiveLimit: true }
  const choices = { pollSeconds: [60, 120, 300], warnAt: [70, 80, 90, 95] }
  const original = { panel: { futureOption: 'private-value' }, providers: ['refresh'],
    usageAccounts: [{ id: 'private-account', apiKeyEnv: 'PRIVATE_REF' }], providerKinds: { refresh: 'litellm' } }
  let current = structuredClone(original)
  const entry = { id: 'active' }
  let writes = 0
  const h = createTrackedHost({ config: current, entry, edit: async (target, change) => {
    assert.equal(target, entry)
    current = change(current)
    writes++
  } })
  t.after(h.cleanup)
  const get = async () => (await h.callRoute(panelRoute)).json
  const put = (previous, next) => h.callRoute(panelRoute, { method: 'PUT', headers: panelHeaders,
    body: JSON.stringify({ previous, next }) })
  const expected = { ok: true, values: defaults, defaults, choices, writable: true }
  assert.deepEqual(await get(), expected)
  const before = await h.callRoute(usageRoutes[0])
  assert.deepEqual(before.json.configuredIds, ['refresh'])
  assert.equal(before.json.providers[0].ok, true)
  for (const [key, value] of Object.entries(defaults)) {
    const invalid = { ...defaults, [key]: typeof value === 'boolean' ? 1 : value + 1 }
    assert.equal((await put(defaults, invalid)).status, 400)
    assert.equal((await put(invalid, defaults)).status, 400)
  }
  assert.equal(writes, 0)
  for (const key of Object.keys(defaults)) {
    for (const value of choices[key] || [false]) {
      const next = { ...defaults, [key]: value }
      assert.equal((await put(defaults, next)).status, 200)
      assert.deepEqual(current, { ...original, panel: { ...original.panel, ...next } })
      assert.deepEqual(await get(), { ...expected, values: next })
      const usage = (await h.callRoute(usageRoutes[0])).json
      assert.deepEqual(usage.panel, next)
      assert.deepEqual(usage.configuredIds, before.json.configuredIds)
      assert.deepEqual(usage.providers, [{ ...before.json.providers[0], cached: true }])
      assert.equal((await put(next, defaults)).status, 200)
    }
  }
  assert.deepEqual(await get(), expected)
  assert.deepEqual(h.calls, ['https://first.example/key/info'])
})

test('Host boundaries: cancellation of one tool alias leaves the shared refresh intact', async t => {
  let release
  const reply = new Promise(resolve => { release = resolve })
  let calls = 0
  const h = createTrackedHost({ fetchImpl: async () => {
    calls++
    return reply
  } })
  t.after(h.cleanup)
  const controller = new AbortController()
  const args = { provider: 'refresh', refresh: true }
  const first = h.tools.get('provider_usage').execute(args, { signal: controller.signal })
  const other = h.tools.get('opencode_go_usage').execute(args, {})
  controller.abort()
  const cancelled = await first
  release(jsonResponse({ info: { spend: 4, max_budget: 10 } }))
  const finished = await other
  assert.equal(cancelled.providers[0].ok, false)
  assert.equal(cancelled.providers[0].code, 'ABORTED')
  assert.equal(finished.providers[0].ok, true)
  assert.equal(finished.providers[0].stats.find(s => s.id === 'keySpend').amount, 4)
  assert.equal(calls, 1)
})

test('Host boundaries: both routes keep successful readings alongside a failed provider', async t => {
  const h = createTrackedHost({ fetchImpl: async url => String(url).includes('first.example')
    ? jsonResponse({ info: { spend: 3, max_budget: 20 } }) : jsonResponse({ error: 'Unavailable' }, 503) })
  t.after(h.cleanup)
  for (const route of usageRoutes) {
    const res = await h.callRoute(route, { method: 'POST', headers: panelHeaders })
    assert.equal(res.status, 200)
    assert.equal(res.json.ok, true)
    const [selected, other] = res.json.providers
    assert.equal(selected.id, 'refresh')
    assert.equal(selected.ok, true)
    assert.equal(selected.stats.find(s => s.id === 'keySpend').amount, 3)
    assert.equal(other.id, 'other')
    assert.equal(other.ok, false)
    assert.equal(other.statusCode, 503)
  }
})

test('Host plugin registers tools/commands/routes and serves a multi-provider snapshot', async () => {
  const providers = {
    'opencode-main': {
      displayName: 'OpenCode подписка Main',
      apiKeyEnv: 'OPENCODE_Main_API_KEY',
      baseURL: 'https://opencode.ai/inference/go/openai/v1',
    },
    nanogpt: {
      displayName: 'NanoGPT',
      apiKeyEnv: 'NANOGPT_API_KEY',
      baseURL: 'https://api.nano-gpt.com/api/v1legacy',
    },
    routerai: {
      displayName: 'RouterAI RU',
      apiKeyEnv: 'ROUTERAI_API_KEY',
      baseURL: 'https://routerai.ru/api/v1',
    },
    'local-llm-lan': {
      displayName: 'Local GLM',
      baseURL: 'http://10.0.0.10:8000/v1',
    },
    'local-llm-ssh': {
      displayName: 'Local LLM (SSH)',
      baseURL: 'http://127.0.0.1:18177/v1',
    },
  }
  const refs = {
    OPENCODE_Main_API_KEY: 'sk-oc',
    NANOGPT_API_KEY: 'sk-nano',
    ROUTERAI_API_KEY: 'sk-router',
  }
  const counts = { opencode: 0, opencodeStatus: 0, nano: 0 }
  const fetchImpl = async (url, init) => {
    if (String(url) === 'https://opencode.ai/console/api/go/status') {
      counts.opencodeStatus += 1
      assert.equal(init.headers.Authorization, 'Bearer sk-oc')
      return jsonResponse({ product: 'go-plus', subscriberUserId: 'private-user' })
    }
    if (String(url).includes('/inference/go/v1/usage')) {
      counts.opencode += 1
      assert.equal(init.headers.Authorization, 'Bearer sk-oc')
      return jsonResponse({
        usage: {
          rolling: { status: 'ok', percent: 12, resetsAt: new Date(Date.now() + 3600_000).toISOString() },
          weekly: { status: 'ok', percent: 40, resetsAt: new Date(Date.now() + 2 * 86400_000).toISOString() },
          monthly: { status: 'ok', percent: 20, resetsAt: new Date(Date.now() + 10 * 86400_000).toISOString() },
        },
      })
    }
    if (String(url).includes('nano-gpt.com')) {
      counts.nano += 1
      if (String(url).endsWith('/api/subscription/v1/usage')) {
        return jsonResponse({ active: true, state: 'active', weeklyInputTokens: { percentUsed: 0.1, used: 1, remaining: 9, resetAt: 1798416000000 }, dailyImages: { percentUsed: 0, used: 0, remaining: 100, resetAt: 1798416000000 } })
      }
      if (String(url).endsWith('/api/check-balance')) return jsonResponse({ usd_balance: '2.50', usd_pending_usage: 0 })
      return jsonResponse({ totals: { requests: 7, netCostUsd: 0.25, totalTokens: 12345 } })
    }
    if (String(url).endsWith('/api/v1/credits')) return jsonResponse({ data: { credits: 55.5 } })
    if (String(url).endsWith('/api/v1/key')) return jsonResponse({ data: { usage_monthly: 0.5, limit: 0, disabled: false } })
    if (String(url) === 'http://10.0.0.10:9100/metrics') return jsonResponse(SAMPLE_LOCAL_METRICS)
    throw new Error(`unexpected fetch ${url}`)
  }

  const h = createHostHarness({
    providers,
    refs,
    fetchImpl,
    config: {
      minRefreshGapMs: 0,
      localMetricsUrls: { 'local-llm-ssh': 'http://10.0.0.10:9100/metrics' },
    },
  })
  try {
    assert.ok(h.tools.has('provider_usage'))
    assert.ok(h.tools.has('opencode_go_usage'))
    assert.ok(h.commands.has('provider-usage'))
    assert.ok(h.commands.has('opencode-usage'))
    assert.ok(h.routes.has('/api/provider-usage'))
    assert.ok(h.routes.has('/api/opencode-go-usage'))

    const tool = h.tools.get('provider_usage')
    const out = await tool.execute({}, { signal: new AbortController().signal })
    JSON.stringify(out) // must be lossless JSON
    assert.equal(out.configuredIds.length, 5)
    const byId = Object.fromEntries(out.providers.map((p) => [p.id, p]))
    assert.equal(byId['opencode-main'].ok, true)
    assert.equal(byId['opencode-main'].meters[0].percent, 12)
    assert.equal(byId['opencode-main'].plan, 'Go Plus')
    assert.match(out.summary, /Тариф\/статус: Go Plus/)
    assert.equal(JSON.stringify(out).includes('private-user'), false)
    assert.equal(byId.nanogpt.ok, true)
    assert.equal(byId.nanogpt.balances[0].amount, 2.5)
    assert.equal(byId.routerai.ok, true)
    assert.equal(byId.routerai.balances[0].currency, 'RUB')
    assert.equal(byId['local-llm-lan'].kind, 'local')
    assert.equal(byId['local-llm-lan'].server.name, 'gpu-node-1')
    assert.equal(byId['local-llm-lan'].server.gpus.length, 2)
    assert.equal(byId['local-llm-lan'].server.gpus[0].memoryPercent, 24)
    assert.equal(byId['local-llm-lan'].server.ram.percent, 18)
    // Loopback providers use an explicit localMetricsUrls mapping.
    assert.equal(byId['local-llm-ssh'].kind, 'local')
    assert.equal(byId['local-llm-ssh'].server.gpus[1].temperatureC, 40)
    assert.match(out.summary, /OpenCode подписка Main \(opencode-main\)/)
    assert.match(out.summary, /NanoGPT \(nanogpt\)/)
    assert.match(out.summary, /Локальный сервер:\n  - Сервер: gpu-node-1/)
    assert.equal(out.summary.includes('Local GLM'), false)
    assert.equal(out.summary.includes('Local LLM (SSH)'), false)
    assert.equal((out.summary.match(/Сервер: gpu-node-1/g) || []).length, 1)
    assert.match(out.summary, /GPU 0 · Tesla P40: VRAM 5\.7 \/ 24\.0 GiB \(24%\), нагрузка 0%, 50°C, 49\.5 \/ 125 W/)
    assert.match(out.summary, /RAM: 33\.9 \/ 184\.3 GiB \(18%\)/)
    assert.match(out.summary, /активная модель: example-model-7b-instruct-q4/)
    assert.equal(counts.opencode, 1)
    assert.equal(counts.opencodeStatus, 1)

    // Second read within TTL uses the cache.
    await tool.execute({}, { signal: new AbortController().signal })
    assert.equal(counts.opencode, 1)
    assert.equal(counts.opencodeStatus, 1)

    // Unknown provider filter: no throw, explicit summary.
    const missing = await tool.execute({ provider: 'missing' }, {})
    assert.deepEqual(missing.providers, [])
    assert.match(missing.summary, /не найден/)
    assert.equal(missing.configuredIds.length, 5)

    // Command parsing: refresh bypasses cache; filter limits providers.
    const cmd = h.commands.get('provider-usage')
    const cmdResult = await cmd.handler({ rawInput: 'refresh opencode-main', signal: new AbortController().signal })
    assert.equal(cmdResult.kind, 'success')
    assert.match(cmdResult.text, /OpenCode подписка Main/)
    assert.doesNotMatch(cmdResult.text, /NanoGPT/)
    assert.match(cmdResult.text, /Go Plus/)
    assert.equal(counts.opencode, 2)
    assert.equal(counts.opencodeStatus, 2)

    const alias = h.commands.get('opencode-usage')
    const aliasResult = await alias.handler({ rawInput: 'routerai', signal: new AbortController().signal })
    assert.equal(aliasResult.kind, 'success')
    assert.match(aliasResult.text, /RouterAI RU/)
    const unknownCmd = await cmd.handler({ rawInput: 'nope', signal: new AbortController().signal })
    assert.equal(unknownCmd.kind, 'error')
    assert.match(unknownCmd.text, /не найден/)

    // HTTP route: owner only, same origin, method check, filters, POST refresh.
    const ok = await h.callRoute('/api/provider-usage')
    assert.equal(ok.status, 200)
    assert.equal(ok.headers['cache-control'], 'no-store')
    assert.equal(ok.json.ok, true)
    assert.equal(ok.json.providers.length, 5)

    const denied = await h.callRoute('/api/provider-usage', { peer: { principal: { kind: 'viewer' } } })
    assert.equal(denied.status, 403)
    assert.equal(denied.json.code, 'forbidden')

    const badOrigin = await h.callRoute('/api/provider-usage', {
      headers: { host: '127.0.0.1:52113', origin: 'http://evil.example' },
    })
    assert.equal(badOrigin.status, 403)
    assert.equal(badOrigin.json.code, 'forbidden_origin')

    const goodOrigin = await h.callRoute('/api/provider-usage', {
      headers: { host: '127.0.0.1:52113', origin: 'http://127.0.0.1:52113' },
    })
    assert.equal(goodOrigin.status, 200)

    const badMethod = await h.callRoute('/api/provider-usage', { method: 'DELETE' })
    assert.equal(badMethod.status, 405)
    assert.equal(badMethod.headers.allow, 'GET, POST')

    const filtered = await h.callRoute('/api/provider-usage', { url: '/api/provider-usage?provider=routerai' })
    assert.equal(filtered.status, 200)
    assert.equal(filtered.json.providers.length, 1)
    assert.equal(filtered.json.providers[0].id, 'routerai')

    const beforePost = counts.opencode
    const posted = await h.callRoute('/api/provider-usage', { method: 'POST', url: '/api/provider-usage?provider=opencode-main' })
    assert.equal(posted.status, 200)
    assert.equal(posted.json.providers.length, 1)
    assert.equal(counts.opencode, beforePost + 1)

    // Invalidation: settings, reference, and assistant message events.
    h.emit('settings/document-updated', 'anything', 1)
    await tool.execute({ provider: 'opencode-main' }, {})
    assert.equal(counts.opencode, beforePost + 2)

    h.emit('credentials/reference-updated', 'OPENCODE_Main_API_KEY')
    await tool.execute({ provider: 'opencode-main' }, {})
    assert.equal(counts.opencode, beforePost + 3)

    h.emit('session/event', {}, { type: 'assistant/message', data: { message: { source: { provider: 'opencode-main' } } } })
    await tool.execute({ provider: 'opencode-main' }, {})
    assert.equal(counts.opencode, beforePost + 4)

    const beforeOther = counts.opencode
    h.emit('session/event', {}, { type: 'assistant/message', data: { message: { source: { provider: 'nanogpt' } } } })
    await tool.execute({ provider: 'opencode-main' }, {})
    assert.equal(counts.opencode, beforeOther)
  } finally {
    h.cleanup()
  }
})

test('Host plugin resolves OpenAI Codex OAuth grant, refreshes an expiring token, and calls wham/usage', async () => {
  const oldRecord = {
    kind: 'grant',
    payload: {
      type: 'oauth',
      access: 'old-access',
      refresh: 'old-refresh',
      expires: Date.now() - 5_000,
      accountId: 'acct-1',
    },
  }
  let tokenCalls = 0
  let usageCalls = 0
  const fetchImpl = async (url, init) => {
    if (String(url) === 'https://auth.openai.com/oauth/token') {
      tokenCalls += 1
      assert.equal(init.method, 'POST')
      const body = new URLSearchParams(init.body)
      assert.equal(body.get('grant_type'), 'refresh_token')
      assert.equal(body.get('refresh_token'), 'old-refresh')
      assert.equal(body.get('client_id'), 'app_EMoamEEZ73f0CkXaXp7hrann')
      return jsonResponse({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 })
    }
    if (String(url) === 'https://chatgpt.com/backend-api/wham/usage') {
      usageCalls += 1
      assert.equal(init.headers.Authorization, `Bearer ${tokenCalls > 0 ? 'new-access' : 'old-access'}`)
      assert.equal(init.headers['ChatGPT-Account-Id'], 'acct-1')
      return jsonResponse({
        plan_type: 'pro',
        rate_limit: {
          allowed: true,
          limit_reached: false,
          primary_window: { used_percent: 12.5, limit_window_seconds: 18000, reset_at: Math.floor(Date.now() / 1000) + 3600 },
        },
        credits: { has_credits: true, unlimited: false, balance: '42.5' },
      })
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  const h = createHostHarness({
    providers: { 'openai-codex': { displayName: 'OpenAI подписка' } },
    records: { 'llm-pi-ai/openai-codex': oldRecord },
    fetchImpl,
  })
  try {
    const out = await h.tools.get('provider_usage').execute({ provider: 'openai-codex', refresh: true }, {})
    assert.equal(out.providers[0].ok, true)
    assert.equal(out.providers[0].plan, 'pro')
    assert.equal(out.providers[0].meters[0].labelKey, 'rolling')
    assert.equal(out.providers[0].meters[0].percent, 13)
    assert.equal(out.providers[0].balances[0].amount, 42.5)
    assert.equal(tokenCalls, 1)
    assert.equal(usageCalls, 1)
    const updated = h.getRecord('llm-pi-ai/openai-codex')
    assert.equal(updated.payload.access, 'new-access')
    assert.equal(updated.payload.refresh, 'new-refresh')
    assert.equal(updated.payload.accountId, 'acct-1')
    assert.ok(updated.payload.expires > Date.now() + 3000_000)
    assert.equal(updated.payload.type, 'oauth')
    assert.equal(JSON.stringify(out).includes('new-access'), false)
    assert.equal(JSON.stringify(out).includes('old-refresh'), false)
  } finally {
    h.cleanup()
  }
})

test('Host plugin does not refresh an OpenAI Codex grant with remaining validity and finds scoped record keys', async () => {
  const futureRecord = {
    kind: 'grant',
    payload: {
      type: 'oauth',
      access: 'valid-access',
      refresh: 'valid-refresh',
      expires: Date.now() + 3600_000,
      accountId: 'acct-2',
    },
  }
  let tokenCalls = 0
  const fetchImpl = async (url) => {
    if (String(url) === 'https://auth.openai.com/oauth/token') {
      tokenCalls += 1
      return jsonResponse({ access_token: 'unexpected', refresh_token: 'unexpected', expires_in: 3600 })
    }
    if (String(url) === 'https://chatgpt.com/backend-api/wham/usage') {
      return jsonResponse({
        plan_type: 'plus',
        rate_limit: { allowed: true, limit_reached: false, primary_window: { used_percent: 5, limit_window_seconds: 604800, reset_at: Math.floor(Date.now() / 1000) + 7200 } },
        credits: { has_credits: false },
      })
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  // Record lives under a custom scope containing the provider id.
  const h = createHostHarness({
    providers: { 'openai-codex': { displayName: 'OpenAI подписка' } },
    records: { 'custom-scope/openai-codex': futureRecord },
    fetchImpl,
  })
  try {
    // The exact llm-pi-ai key is absent; listRecords finds the custom grant.
    const out = await h.tools.get('provider_usage').execute({}, { refresh: true })
    assert.equal(out.providers[0].ok, true)
    assert.equal(out.providers[0].plan, 'plus')
    assert.equal(tokenCalls, 0)
    assert.equal(out.providers[0].meters[0].labelKey, 'weekly')
  } finally {
    h.cleanup()
  }
})

test('Host plugin reads Antigravity credentials from cpaAuthDir and ignores null remainingFraction buckets', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-provider-usage-test-'))
  try {
    await fsp.writeFile(path.join(dir, 'antigravity-good.json'), JSON.stringify({
      type: 'antigravity',
      access_token: 'google-token',
      project_id: 'project-abc',
      disabled: false,
      last_refresh: '2026-12-23T12:00:00Z',
      email: 'demo@example.invalid',
    }))
    await fsp.writeFile(path.join(dir, 'antigravity-disabled.json'), JSON.stringify({
      type: 'antigravity', access_token: 'disabled-token', project_id: 'x', disabled: true, last_refresh: '2026-12-23T13:00:00Z',
    }))
    await fsp.writeFile(path.join(dir, 'antigravity-broken.json'), '{not-json')
    let requestBody = null
    const fetchImpl = async (url, init) => {
      if (String(url).includes('retrieveUserQuotaSummary')) {
        assert.equal(init.headers.Authorization, 'Bearer google-token')
        requestBody = JSON.parse(init.body)
        return jsonResponse({
          groups: [
            {
              displayName: 'Group 1',
              buckets: [
                { bucketId: 'w', window: 'weekly', resetTime: '2026-12-29T19:27:13Z', remainingFraction: 0.25 },
                { bucketId: 'unknown', window: '5h', remainingFraction: null },
              ],
            },
            { displayName: 'Group 2', buckets: [{ bucketId: 'd', window: 'daily', remainingFraction: 0 }] },
          ],
        })
      }
      if (String(url).includes('loadCodeAssist')) {
        assert.equal(init.headers.Authorization, 'Bearer google-token')
        assert.deepEqual(JSON.parse(init.body), { metadata: { ideType: 'ANTIGRAVITY' } })
        return jsonResponse({ currentTier: { id: 'free-tier', name: 'Antigravity' }, paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' } })
      }
      if (String(url).includes('retrieveUserQuota')) {
        assert.equal(init.headers.Authorization, 'Bearer google-token')
        requestBody = JSON.parse(init.body)
        return jsonResponse({
          buckets: [
            { modelId: 'gemini-2.5-flash', remainingFraction: 0.95, resetTime: '2026-12-23T16:46:40Z', tokenType: 'WTUS' },
            { modelId: 'gemini-3-flash', remainingFraction: 0.5, resetTime: '2026-12-23T16:46:40Z', tokenType: 'WTUS' },
            { modelId: 'claude-opus-5-5-high', remainingFraction: 1, resetTime: '2026-12-23T17:56:11Z', tokenType: 'WTUS' },
          ],
        })
      }
      throw new Error(`unexpected fetch ${url}`)
    }
    const h = createHostHarness({
      providers: { 'antigravity-cpa': { displayName: 'Antigravity', apiKeyEnv: 'CODEX_LOCAL_GATEWAY_API_KEY', baseURL: 'http://127.0.0.1:8317/v1' } },
      refs: { CODEX_LOCAL_GATEWAY_API_KEY: 'dummy-local-gateway-key' },
      cpaAuthDir: dir,
      fetchImpl,
    })
    try {
      const out = await h.tools.get('provider_usage').execute({ refresh: true }, {})
      assert.deepEqual(requestBody, { project: 'project-abc' })
      const ant = out.providers[0]
      assert.equal(ant.ok, true)
      assert.equal(ant.plan, 'Google AI Pro')
      assert.match(out.summary, /Тариф\/статус: Google AI Pro/)
      assert.equal(ant.meters.length, 4)
      assert.deepEqual(ant.meters.map((m) => [m.group, m.labelKey, m.percent, m.status]), [
        ['Group 1', 'weekly', 75, 'ok'],
        ['Group 2', 'daily', 100, 'rate-limited'],
        [undefined, 'geminiModel', 5, 'ok'],
        [undefined, 'geminiModel', 50, 'ok'],
      ])
      assert.deepEqual(ant.meters.slice(2).map((m) => m.label), ['gemini-2.5-flash', 'gemini-3-flash'])
      assert.match(out.summary, /Модели Gemini \(2\): 50%/)
      assert.equal(out.summary.includes('gemini-2.5-flash'), false)
      assert.equal(JSON.stringify(out).includes('google-token'), false)
    } finally {
      h.cleanup()
    }

    // Empty directory produces a clear missing-credential result, not a hang/crash.
    const emptyDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-provider-usage-empty-'))
    try {
      const h2 = createHostHarness({
        providers: { 'antigravity-cpa': { displayName: 'Antigravity', apiKeyEnv: 'CODEX_LOCAL_GATEWAY_API_KEY', baseURL: 'http://127.0.0.1:8317/v1' } },
        refs: { CODEX_LOCAL_GATEWAY_API_KEY: 'dummy' },
        cpaAuthDir: emptyDir,
        fetchImpl: async () => { throw new Error('must not be called when credentials are missing') },
      })
      try {
        const out2 = await h2.tools.get('provider_usage').execute({}, {})
        assert.equal(out2.providers[0].ok, false)
        assert.equal(out2.providers[0].code, 'MISSING_CREDENTIAL')
        assert.match(out2.summary, /ошибка \[MISSING_CREDENTIAL\]/)
      } finally {
        h2.cleanup()
      }
    } finally {
      await fsp.rm(emptyDir, { recursive: true, force: true })
    }
  } finally {
    await fsp.rm(dir, { recursive: true, force: true })
  }
})

test('Panel preferences validate owner edits, preserve unrelated config and survive reactivation', async () => {
  const path = '/api/provider-usage/preferences'
  const entry = { id: 'usage' }
  let config = { usageAccounts: [{ id: 'private-account' }], panel: { future: 'private-option' } }
  let writes = 0, reject = false
  const editor = { edit: async (ref, change) => {
    assert.equal(ref, entry)
    if (reject) throw new Error('private-diagnostics')
    config = change(config)
    writes++
  } }
  const mount = () => createHostHarness({ config, entry, edit: editor.edit })
  let h = mount()
  try {
    const get = () => h.callRoute(path)
    const first = await get()
    assert.equal(first.json.writable, true)
    assert.doesNotMatch(first.body, /private-/)
    const previous = first.json.values
    assert.deepEqual(previous, first.json.defaults)
    const next = { ...previous, warnAt: 95, pollSeconds: 120, showInactiveLimit: false }
    const headers = { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json' }
    const save = (body = { previous, next }, opts = {}) => h.callRoute(path, { method: 'PUT', headers, body: JSON.stringify(body), ...opts })
    assert.equal((await save(undefined, { peer: { principal: { kind: 'viewer' } } })).status, 403)
    assert.equal((await save(undefined, { headers: { ...headers, origin: 'https://other.test' } })).status, 403)
    assert.equal((await save(undefined, { headers: { host: 'localhost' } })).status, 403)
    assert.equal((await save(undefined, { headers: { ...headers, origin: 'https://localhost' } })).status, 403)
    assert.equal((await save(undefined, { headers: { ...headers, 'sec-fetch-site': 'same-site' } })).status, 403)
    for (const bad of [{ warnAt: '80' }, { pollSeconds: -1 }, { showServers: 1 }, { providers: [] }]) {
      assert.equal((await save({ previous, next: { ...next, ...bad } })).status, 400)
    }
    assert.equal((await save('x'.repeat(5000))).status, 400)
    assert.equal(writes, 0)
    assert.deepEqual((await save()).json.values, next)
    assert.equal((await save()).status, 409)
    assert.equal(writes, 1)
    assert.equal(config.panel.future, 'private-option')
    assert.equal(config.usageAccounts[0].id, 'private-account')
    h.cleanup()
    h = mount()
    assert.deepEqual((await get()).json.values, next)
    reject = true
    const fail = await save({ previous: next, next: previous })
    assert.equal(fail.status, 500)
    assert.doesNotMatch(fail.body, /private-/)
    assert.deepEqual((await get()).json.values, next)
    h.cleanup()
    h = createHostHarness()
    assert.equal((await get()).json.writable, false)
    assert.equal((await save()).status, 403)
  } finally { h.cleanup() }
})

test('Fresh OpenAI credit survives stale costs, disappears on collector failure and recovers', async () => {
  let costs = true, balance = 12
  const h = createHostHarness({
    providers: { 'openai-api': { baseURL: 'https://api.openai.com/v1', apiKeyEnv: 'KEY' } }, refs: { KEY: 'fake' },
    config: { minRefreshGapMs: 0, usageAccounts: [{ id: 'openai-api', creditSource: { url: 'http://localhost/credit', account: 'demo' } }] },
    fetchImpl: async url => {
      if (url.endsWith('/credit')) return jsonResponse({ schema_version: 1, account: 'demo', provider: 'openai', currency: 'USD', at: Math.floor(Date.now() / 1000), balance })
      return costs ? jsonResponse({ data: [{ results: [{ amount: { value: 5 } }] }] }) : jsonResponse({}, 403)
    },
  })
  try {
    const get = async () => (await h.tools.get('provider_usage').execute({ refresh: true }, {})).providers[0]
    assert.equal((await get()).balances[0].amount, 12)
    costs = false; balance = 8
    const fresh = await get()
    assert.equal(fresh.stale, true)
    assert.equal(fresh.statusCode, 403)
    assert.equal(fresh.balances[0]?.amount, 8)
    assert.equal(fresh.stats.find(s => s.id === 'monthlySpend').amount, 5)
    balance = null
    assert.equal((await get()).balances.length, 0)
    costs = true; balance = 6
    assert.equal((await get()).balances[0].amount, 6)
  } finally { h.cleanup() }
})

test('OpenAI API credit source is anonymous, fresh, identity-bound, and independent of spend', async () => {
  const at = Math.floor(Date.now() / 1000)
  const sample = { schema_version: 1, provider: 'openai', currency: 'USD', at, account: 'example', source: 'billing', balance: 0 }
  let data = sample
  const checks = []
  const h = createHostHarness({
    providers: { 'openai-api': { baseURL: 'https://api.openai.com/v1', apiKeyEnv: 'KEY' } },
    refs: { KEY: 'fake' }, config: { minRefreshGapMs: 0, usageAccounts: [{ id: 'openai-api',
      creditSource: { url: 'http://localhost:8099/balance', account: 'example', source: 'billing' } }] },
    fetchImpl: async (url, init) => {
      if (url.endsWith('/balance')) {
        checks.push([new Headers(init.headers).has('authorization'), init.redirect])
        return jsonResponse(data)
      }
      if (url.endsWith('/spend_limit')) return jsonResponse({ object: 'organization.spend_limit', threshold_amount: 40000, enforcement: { status: 'inactive' } })
      return jsonResponse({ data: [{ results: [{ amount: { value: 326.83, currency: 'usd' } }] }] })
    },
  })
  try {
    const get = async () => (await h.tools.get('provider_usage').execute({ refresh: true }, {})).providers[0]
    for (const balance of [0, -0.12, 0.56]) {
      data = { ...sample, balance }
      const item = await get()
      assert.equal(item.balances[0].amount, balance)
      assert.equal(item.meters.length, 0)
      assert.doesNotMatch(JSON.stringify(item), /example|localhost|fake|73\.17/)
    }
    for (const fields of [{ at: at - 1801 }, { at: at + 120 }, { expires: at - 1 }, { balance: null }, { balance: '0' }, { account: 'other' }, { source: 'other' }, { state: 'unknown' }]) {
      data = { ...sample, ...fields }
      const item = await get()
      assert.equal(item.balances.length, 0)
      assert.ok(item.stats.some(s => s.id === 'creditUnavailable'))
      assert.equal(item.stats.find(s => s.id === 'monthlySpend').amount, 326.83)
    }
    assert.equal(checks.length, 11)
    assert.ok(checks.every(([auth, redirect]) => !auth && redirect === 'error'))
  } finally { h.cleanup() }
})

test('Host plugin uses the separate OpenAI Admin key for costs and falls back to the inference key when absent', async () => {
  const provider = { 'openai-api': { displayName: 'OpenAI API', apiKeyEnv: 'OPENAI_API_KEY', baseURL: 'https://api.openai.com/v1' } }
  let seenAuth = null
  const fetchImpl = async (url, init) => {
    seenAuth = init.headers.Authorization
    if (String(url).includes('/organization/costs?')) {
      assert.match(String(url), /^https:\/\/api\.openai\.com\/v1\/organization\/costs\?start_time=\d+&bucket_width=1d&limit=31$/)
      return jsonResponse({ data: [{ results: [{ amount: { value: 1.23, currency: 'usd' } }] }] })
    }
    if (String(url) === 'https://api.openai.com/v1/organization/spend_limit') {
      return jsonResponse({ object: 'organization.spend_limit', threshold_amount: 10000, currency: 'USD', interval: 'month', enforcement: { status: 'enforcing' } })
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  const h = createHostHarness({
    providers: provider,
    refs: { OPENAI_ADMIN_API_KEY: 'sk-admin-readonly', OPENAI_API_KEY: 'sk-regular-inference' },
    fetchImpl,
  })
  try {
    const out = await h.tools.get('provider_usage').execute({ provider: 'openai-api', refresh: true }, {})
    assert.equal(seenAuth, 'Bearer sk-admin-readonly')
    assert.equal(out.providers[0].ok, true)
    assert.deepEqual(out.providers[0].stats, [
      { id: 'spend30d', amount: 1.23, currency: 'USD' },
      { id: 'monthlySpend', amount: 1.23, currency: 'USD' },
      { id: 'monthlyLimit', amount: 100, currency: 'USD' },
      { id: 'monthlyRemaining', amount: 98.77, currency: 'USD' },
    ])
    assert.equal(out.providers[0].meters.length, 1)
    assert.equal(out.providers[0].meters[0].labelKey, 'monthlyLimit')
    assert.equal(out.providers[0].meters[0].percent, 1)
    assert.doesNotMatch(out.summary, /За 30 дней/)
    assert.match(out.summary, /Расход за месяц: \$1\.23/)
    assert.match(out.summary, /Лимит за месяц: \$100\.00/)
    assert.match(out.summary, /До лимита расходов: \$98\.77/)
    // The inference key stays untouched in credentials.
    assert.equal((await h.credentials.resolve('OPENAI_API_KEY')).value, 'sk-regular-inference')
  } finally {
    h.cleanup()
  }

  const denied = createHostHarness({
    providers: provider,
    refs: { OPENAI_API_KEY: 'sk-regular-inference' },
    fetchImpl: async (_url, init) => {
      assert.equal(init.headers.Authorization, 'Bearer sk-regular-inference')
      return jsonResponse({ error: { message: 'Missing scopes: api.usage.read' } }, 403)
    },
  })
  try {
    const out = await denied.tools.get('provider_usage').execute({ provider: 'openai-api', refresh: true }, {})
    assert.equal(out.providers[0].ok, false)
    assert.equal(out.providers[0].code, 'NO_PERMISSION')
    assert.match(out.summary, /api\.usage\.read/)
  } finally {
    denied.cleanup()
  }
})

test('Host plugin returns partial refresh results when one provider hangs and marks the failed provider', async () => {
  let opencodeCalls = 0
  let localCalls = 0
  const fetchImpl = async (url) => {
    if (String(url) === 'https://opencode.ai/console/api/go/status') return jsonResponse({ product: 'go' })
    if (String(url) === 'https://opencode.ai/inference/go/v1/usage') {
      opencodeCalls += 1
      return jsonResponse({
        usage: {
          rolling: { status: 'ok', percent: 10 * opencodeCalls },
          weekly: { status: 'ok', percent: 40 },
          monthly: { status: 'ok', percent: 20 },
        },
      })
    }
    if (String(url) === 'http://10.0.0.10:9100/metrics') {
      localCalls += 1
      return new Promise(() => {}) // deliberately never settles
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  const h = createHostHarness({
    providers: {
      'opencode-main': { displayName: 'OpenCode Main', apiKeyEnv: 'OPENCODE_Main_API_KEY', baseURL: 'https://opencode.ai/inference/go/openai/v1' },
      'local-llm-lan': { displayName: 'Local GLM', baseURL: 'http://10.0.0.10:8000/v1' },
    },
    refs: { OPENCODE_Main_API_KEY: 'sk' },
    config: { timeoutMs: 20, providerDeadlineMs: 80, minRefreshGapMs: 0 },
    fetchImpl,
  })
  try {
    const started = Date.now()
    const out = await h.tools.get('provider_usage').execute({ refresh: true }, {})
    assert.ok(Date.now() - started < 2000, 'hanging provider must not block the tool call')
    assert.equal(opencodeCalls, 1)
    assert.equal(localCalls, 1)
    assert.equal(out.providers.length, 2)
    const byId = Object.fromEntries(out.providers.map((p) => [p.id, p]))
    assert.equal(byId['opencode-main'].ok, true)
    assert.equal(byId['opencode-main'].meters[0].percent, 10)
    assert.equal(byId['local-llm-lan'].ok, false)
    assert.equal(byId['local-llm-lan'].code, 'TIMEOUT')
    assert.match(byId['local-llm-lan'].error, /did not finish within 80 ms/)
    assert.match(out.summary, /OpenCode Main/)
    assert.match(out.summary, /ошибка \[TIMEOUT\]/)
    assert.equal(JSON.stringify(out).includes('sk'), false)

    // HTTP refresh follows the same partial-failure path and still returns 200.
    const route = await h.callRoute('/api/provider-usage', { method: 'POST', url: '/api/provider-usage' })
    assert.equal(route.status, 200)
    assert.equal(route.json.ok, true)
    assert.equal(route.json.providers.length, 2)
    const routed = Object.fromEntries(route.json.providers.map((p) => [p.id, p]))
    assert.equal(routed['opencode-main'].ok, true)
    assert.equal(routed['local-llm-lan'].code, 'TIMEOUT')
  } finally {
    h.cleanup()
  }
})

test('Host tool keeps last successful values marked stale when a later refresh fails, then recovers', async () => {
  let fail = false
  let opencodeCalls = 0
  const fetchImpl = async (url) => {
    if (String(url) === 'https://opencode.ai/console/api/go/status') return jsonResponse({ product: 'go' })
    if (String(url) === 'https://opencode.ai/inference/go/v1/usage') {
      opencodeCalls += 1
      if (fail) return jsonResponse('upstream unavailable', 503)
      return jsonResponse({
        usage: {
          rolling: { status: 'ok', percent: 10 * opencodeCalls },
          weekly: { status: 'ok', percent: 40 },
          monthly: { status: 'ok', percent: 20 },
        },
      })
    }
    if (String(url) === 'http://10.0.0.10:9100/metrics') {
      if (fail) return jsonResponse('metrics down', 503)
      return jsonResponse(SAMPLE_LOCAL_METRICS)
    }
    throw new Error(`unexpected fetch ${url}`)
  }
  const h = createHostHarness({
    providers: {
      'opencode-main': { displayName: 'OpenCode Main', apiKeyEnv: 'OPENCODE_Main_API_KEY', baseURL: 'https://opencode.ai/inference/go/openai/v1' },
      'local-llm-lan': { displayName: 'Local GLM', baseURL: 'http://10.0.0.10:8000/v1' },
    },
    refs: { OPENCODE_Main_API_KEY: 'sk' },
    config: { timeoutMs: 100, providerDeadlineMs: 400, minRefreshGapMs: 0 },
    fetchImpl,
  })
  try {
    const fresh = await h.tools.get('provider_usage').execute({ refresh: true }, {})
    const freshById = Object.fromEntries(fresh.providers.map((p) => [p.id, p]))
    assert.equal(freshById['opencode-main'].ok, true)
    assert.equal(freshById['opencode-main'].stale, undefined)
    assert.equal(freshById['local-llm-lan'].ok, true)
    assert.equal(freshById['local-llm-lan'].stale, undefined)
    assert.equal(freshById['local-llm-lan'].server.gpus.length, 2)

    fail = true
    const stale = await h.tools.get('provider_usage').execute({ refresh: true }, {})
    const staleById = Object.fromEntries(stale.providers.map((p) => [p.id, p]))
    assert.equal(staleById['opencode-main'].ok, true)
    assert.equal(staleById['opencode-main'].stale, true)
    assert.equal(staleById['opencode-main'].staleCode, 'HTTP_ERROR')
    assert.equal(staleById['opencode-main'].meters[0].percent, 10)
    assert.equal(staleById['local-llm-lan'].ok, true)
    assert.equal(staleById['local-llm-lan'].stale, true)
    assert.equal(staleById['local-llm-lan'].staleCode, 'METRICS_UNAVAILABLE')
    assert.equal(staleById['local-llm-lan'].server.gpus[0].memoryPercent, 24)
    assert.match(staleById['local-llm-lan'].error, /HTTP 503/)
    assert.match(stale.summary, /показаны последние успешные данные; обновление не удалось/)
    assert.match(stale.summary, /Сервер: gpu-node-1/)
    assert.equal(JSON.stringify(stale).includes('"stale":true'), true)

    fail = false
    const recovered = await h.tools.get('provider_usage').execute({ refresh: true }, {})
    const recoveredById = Object.fromEntries(recovered.providers.map((p) => [p.id, p]))
    assert.equal(recoveredById['opencode-main'].stale, undefined)
    assert.equal(recoveredById['opencode-main'].meters[0].percent, 30)
    assert.equal(recoveredById['local-llm-lan'].stale, undefined)
    assert.equal(recoveredById['local-llm-lan'].server.gpus[0].memoryPercent, 24)
  } finally {
    h.cleanup()
  }
})

test('Command and tool share localized reports across host locale sources', async () => {
  const cases = [
    [{ locale: 'zh' }, '5 xiǎoshí', 'Wèi zhǎodào'],
    [{ locale: 'zh-CN' }, '5 xiǎoshí', 'Wèi zhǎodào'],
    [{ locale: 'en', config: { locale: ' ZH-Hant-TW ' } }, '5 xiǎoshí', 'Wèi zhǎodào'],
    [{ locale: 'auto', configRows: [{
      entry: { options: { name: '@deepseek-ai/dsh-client-locale' } },
      override: { preference: 'ja-JP' },
    }] }, '5-jikan', 'mitsukarimasen'],
    [{ locale: 'fr-CA' }, '5 heures', 'introuvable'],
    [{ locale: 'de-DE' }, '5 Stunden', 'nicht gefunden'],
    [{ locale: 'pt-BR' }, '5 horas', 'não encontrado'],
    [{ locale: 'es-MX' }, '5 horas', 'No se encontró'],
    [{ locale: 'zhang' }, '5h', 'not found'],
  ]
  for (const [options, rolling, notFound] of cases) {
    const h = createHostHarness({
      ...options,
      providers: { 'opencode-go': { displayName: 'Go', apiKeyEnv: 'K', baseURL: 'https://opencode.ai/inference/go/openai/v1' } },
      refs: { K: 'sk' },
      fetchImpl: async (url) => String(url) === 'https://opencode.ai/console/api/go/status'
        ? jsonResponse({ product: 'go' })
        : jsonResponse({ usage: { rolling: { status: 'ok', percent: 25 } } }),
    })
    try {
      const tool = await h.tools.get('provider_usage').execute({}, {})
      const cmd = h.commands.get('provider-usage')
      const signal = new AbortController().signal
      const result = await cmd.handler({ rawInput: '', signal })
      assert.equal(result.kind, 'success')
      assert.equal(result.text, tool.summary)
      assert.ok(tool.summary.includes(`${rolling}: 25%`), tool.summary)
      assert.equal(tool.providers[0].meters[0].labelKey, 'rolling')
      const missing = await cmd.handler({ rawInput: 'missing-id', signal })
      assert.equal(missing.kind, 'error')
      assert.ok(missing.text.includes(notFound), missing.text)
      assert.match(missing.text, /missing-id.*opencode-go/)
    } finally {
      h.cleanup()
    }
  }
})

test('Host locale follows DSH locale settings (EN and RU) and turn invalidation preserves stale fallback', async () => {
  let fail = false
  let calls = 0
  const fetchImpl = async (url) => {
    if (String(url) === 'https://opencode.ai/console/api/go/status') return jsonResponse({ product: 'go' })
    calls += 1
    if (fail) return jsonResponse('down', 503)
    return jsonResponse({ usage: { rolling: { status: 'ok', percent: 25 }, weekly: null, monthly: null } })
  }
  const h = createHostHarness({
    providers: { 'opencode-go': { displayName: 'OpenCode subscription', apiKeyEnv: 'K', baseURL: 'https://opencode.ai/inference/go/openai/v1' } },
    refs: { K: 'sk' },
    locale: 'en',
    config: { minRefreshGapMs: 0 },
    fetchImpl,
  })
  try {
    const out = await h.tools.get('provider_usage').execute({}, {})
    assert.match(out.summary, /5h: 25%/)
    assert.doesNotMatch(out.summary, /5ч:/)
    const missing = await h.commands.get('provider-usage').handler({ rawInput: 'missing-id', signal: new AbortController().signal })
    assert.equal(missing.kind, 'error')
    assert.match(missing.text, /not found/)

    // Assistant message invalidates cache (forcing a fresh fetch) WITHOUT dropping lastGood stale fallback.
    h.emit('session/event', {}, { type: 'assistant/message', data: { message: { source: { provider: 'opencode-go' } } } })
    fail = true
    const afterTurnFail = await h.tools.get('provider_usage').execute({}, {})
    assert.equal(calls, 2)
    assert.equal(afterTurnFail.providers[0].ok, true)
    assert.equal(afterTurnFail.providers[0].stale, true)
    assert.equal(afterTurnFail.providers[0].meters[0].percent, 25)
    assert.match(afterTurnFail.summary, /showing last successful data; refresh failed/)

    // Credential change DOES clear lastGood so old account data is never shown.
    h.emit('credentials/reference-updated', 'K')
    const afterCredFail = await h.tools.get('provider_usage').execute({}, {})
    assert.equal(afterCredFail.providers[0].ok, false)
    assert.equal(afterCredFail.providers[0].stale, undefined)
  } finally {
    h.cleanup()
  }

  // sameOrigin edge cases: Sec-Fetch-Site, case-insensitive host, default ports, non-http schemes.
  assert.equal(sameOrigin({ headers: { host: '127.0.0.1:52113', origin: 'http://127.0.0.1:52113' } }), true)
  assert.equal(sameOrigin({ headers: { host: 'LOCALHOST:80', origin: 'http://localhost' } }), true)
  assert.equal(sameOrigin({ headers: { host: 'example.com:443', origin: 'https://EXAMPLE.COM' } }), true)
  assert.equal(sameOrigin({ headers: { host: '127.0.0.1:52113', 'sec-fetch-site': 'cross-site' } }), false)
  assert.equal(sameOrigin({ headers: { host: '127.0.0.1:52113', origin: 'null' } }), false)
  assert.equal(sameOrigin({ headers: { host: '127.0.0.1:52113', origin: 'file:///etc/passwd' } }), false)
  assert.deepEqual(parseCommandArgs('  refresh   opencode-go '), { refresh: true, providerId: 'opencode-go' })
})

test('Host plugin falls back to configEditor provider rows when settings.describe is unavailable', async () => {
  const configRows = [{
    entry: { options: { name: '@deepseek-ai/dsh-llm-pi-ai' } },
    inherited: {},
    override: {
      providers: {
        'opencode-main': {
          displayName: 'OpenCode Main',
          apiKeyEnv: 'OPENCODE_Main_API_KEY',
          baseURL: 'https://opencode.ai/inference/go/openai/v1',
        },
      },
    },
  }]
  let fetchCalls = 0
  const fetchImpl = async (url) => {
    if (String(url) === 'https://opencode.ai/console/api/go/status') return jsonResponse({ product: 'go' })
    fetchCalls += 1
    return jsonResponse({ usage: { rolling: { status: 'ok', percent: 1 }, weekly: null, monthly: null } })
  }
  const h = createHostHarness({
    refs: { OPENCODE_Main_API_KEY: 'sk' },
    describeImpl: () => { throw new Error('settings unavailable') },
    configRows,
    fetchImpl,
  })
  try {
    const out = await h.tools.get('provider_usage').execute({}, {})
    assert.equal(out.providers.length, 1)
    assert.equal(out.providers[0].id, 'opencode-main')
    assert.equal(out.providers[0].ok, true)
    assert.equal(fetchCalls, 1)
  } finally {
    h.cleanup()
  }
})

test('Host plugin merges standalone provider rows alongside the settings providers dict', async () => {
  // In real DSH, `provider` on @deepseek-ai/dsh-llm-pi-ai/provider rows is
  // non-volatile, so settings.describe() projects the profile without it.
  // configEditor still carries the raw row, which must not be suppressed by a
  // non-empty main providers dict.
  const configRows = [{
    entry: { options: { name: '@deepseek-ai/dsh-llm-pi-ai/provider' } },
    inherited: {},
    override: {
      provider: 'openai-codex',
      displayName: 'OpenAI subscription row',
    },
  }]
  const fetchImpl = async (url) => {
    if (String(url) === 'https://opencode.ai/console/api/go/status') return jsonResponse({ product: 'go' })
    assert.equal(String(url), 'https://opencode.ai/inference/go/v1/usage')
    return jsonResponse({ usage: { rolling: { status: 'ok', percent: 1 }, weekly: null, monthly: null } })
  }
  const h = createHostHarness({
    providers: {
      'opencode-main': {
        displayName: 'OpenCode Main',
        apiKeyEnv: 'OPENCODE_Main_API_KEY',
        baseURL: 'https://opencode.ai/inference/go/openai/v1',
      },
    },
    refs: { OPENCODE_Main_API_KEY: 'sk-opencode' },
    configRows,
    fetchImpl,
  })
  try {
    const out = await h.tools.get('provider_usage').execute({}, {})
    assert.deepEqual([...out.configuredIds].sort(), ['openai-codex', 'opencode-main'])
    const byId = Object.fromEntries(out.providers.map((p) => [p.id, p]))
    assert.equal(byId['opencode-main'].ok, true)
    assert.equal(byId['openai-codex'].displayName, 'OpenAI subscription row')
    assert.equal(byId['openai-codex'].kind, 'openai-codex')
    // No fabricated baseURL is required for a catalog-backed standalone row.
    assert.equal(byId['openai-codex'].ok, false)
    assert.equal(byId['openai-codex'].code, 'MISSING_CREDENTIAL')
  } finally {
    h.cleanup()
  }
})

test('LiteLLM reports a rejected key alongside server metrics, then recovers the key budget without leaking credentials', async () => {
  const key = 'synthetic-proxy-credential'
  const privateMarker = 'private-upstream-metadata'
  const resetsAt = new Date(Date.now() + 86_400_000).toISOString()
  const origin = 'http://127.0.0.1:18102'
  const metricsUrl = 'http://127.0.0.1:19102/metrics'
  let rejected = true
  const calls = []
  const h = createHostHarness({
    locale: 'en',
    providers: { proxy: { displayName: 'Test gateway', apiKeyEnv: 'PROXY_KEY', baseURL: `${origin}/v1` } },
    refs: { PROXY_KEY: key },
    config: { providerKinds: { proxy: 'litellm' }, localMetricsUrls: { proxy: metricsUrl }, minRefreshGapMs: 0 },
    fetchImpl: async (url, init) => {
      const auth = new Headers(init.headers).get('authorization')
      if (String(url) === metricsUrl && auth === null) {
        calls.push('metrics')
        return jsonResponse(SAMPLE_LOCAL_METRICS)
      }
      if (String(url) !== `${origin}/key/info` || init.method !== 'GET' || auth !== `Bearer ${key}`) {
        calls.push('unexpected request')
        return jsonResponse({}, 400)
      }
      calls.push('key')
      if (rejected) return jsonResponse({ error: { message: `${privateMarker} ${key}` } }, 401)
      return jsonResponse({ info: {
        spend: 1.25, max_budget: 5, budget_reset_at: resetsAt, rpm_limit: 50, tpm_limit: 2000, blocked: false,
        token: key, metadata: { owner: privateMarker },
      } })
    },
  })
  try {
    const tool = h.tools.get('provider_usage')
    const read = async () => {
      const out = await tool.execute({ provider: 'proxy', refresh: true }, {})
      const serialized = JSON.stringify(out)
      assert.equal(serialized.includes(key), false)
      assert.equal(serialized.includes(privateMarker), false)
      assert.deepEqual(calls.splice(0).sort(), ['key', 'metrics'])
      assert.equal(out.providers.length, 1)
      const [item] = out.providers
      assert.equal(item.kind, 'litellm')
      assert.equal(item.server?.name, 'gpu-node-1')
      assert.match(out.summary, /gpu-node-1/)
      assert.doesNotMatch(out.summary, /monthly/i)
      return { item, summary: out.summary }
    }
    const failed = await read()
    assert.equal(failed.item.ok, false)
    assert.equal(failed.item.code, 'UNAUTHORIZED')
    assert.match(failed.summary, /UNAUTHORIZED|HTTP 401/)

    rejected = false
    const { item, summary } = await read()
    assert.equal(item.ok, true)
    assert.equal(item.code, undefined)
    assert.deepEqual(item.meters, [
      { id: 'litellm-budget', labelKey: 'keyBudget', percent: 25, status: 'ok', resetsAt },
    ])
    assert.deepEqual(Object.fromEntries(item.stats.map(({ id, ...value }) => [id, value])), {
      keySpend: { amount: 1.25, currency: 'USD' },
      keyBudget: { amount: 5, currency: 'USD' },
      keyRemaining: { amount: 3.75, currency: 'USD' },
      rpmLimit: { count: 50 },
      tpmLimit: { count: 2000 },
    })
    assert.match(summary, /25%/)
    assert.ok(summary.includes('Key spend: $1.25'))
    assert.ok(summary.includes('Key budget: $5.00'))
    assert.ok(summary.includes('Budget left: $3.75'))
    assert.ok(summary.includes('RPM limit: 50'))
    assert.ok(summary.includes('TPM limit: 2000'))
    assert.doesNotMatch(summary, /UNAUTHORIZED|HTTP 401/)
  } finally {
    h.cleanup()
  }
})

test('Monitor two upstream Go accounts without exposing proxy keys or creating model routes', async () => {
  const proxy = 'https://gateway.example/v1'
  const routes = ['litellm', 'litellm-high']
  const usageAccounts = ['a','b'].map(id => ({ id, kind: 'opencode-go', routes, proxy, apiKeyEnv: `SOURCE_${id.toUpperCase()}` }))
  const calls = []
  const h = createHostHarness({
    providers: Object.fromEntries(routes.map(id => [id, { baseURL: proxy, apiKeyEnv: 'PROXY' }])),
    refs: { SOURCE_A: 'alpha', SOURCE_B: 'beta', PROXY: 'private' }, config: { usageAccounts },
    fetchImpl: async (url, init) => {
      calls.push([new URL(url).hostname, init.headers.Authorization])
      return jsonResponse(url.endsWith('/status')
        ? { product: 'go', termEndsAt: '2030-02-01T12:00:00Z', cancelAtPeriodEnd: true }
        : { usage: { weekly: { percent: 73, resetsAt: '2029-12-01T00:00:00Z' } } })
    },
  })
  try {
    const tool = h.tools.get('provider_usage')
    const read = () => tool.execute({ provider: routes[1] }, {})
    const result = await read()
    assert.deepEqual(result.providers.map(p => p.id), ['a','b'])
    assert.ok(result.providers.every(p => p.renewalStatus === 'cancelled' && p.periodEndsAt === '2030-02-01T12:00:00.000Z'))
    assert.match(result.summary, /Осталось: 27%/)
    assert.match(result.summary, /Автопродление отключено/)
    assert.doesNotMatch(JSON.stringify(result), /private|SOURCE_|alpha|beta|modelCount/)
    assert.ok(calls.every(([host, auth]) => host === 'opencode.ai' && ['Bearer alpha','Bearer beta'].includes(auth)))
    assert.equal(calls.length, 4)
    h.emit('session/event', {}, { type: 'assistant/message', data: { message: { source: { provider: routes[0] } } } })
    await read()
    assert.equal(calls.length, 8)
  } finally { h.cleanup() }
})

test('Balance monitors use fixed endpoints, honor allowlists and never join model routes', async () => {
  const proxy = 'https://proxy.example/team/v1'
  const seen = []
  const h = createHostHarness({
    providers: { litellm: { baseURL: proxy } }, refs: { BALANCE_REF: 'example-value' },
    config: { providers: ['litellm', 'balance'], usageAccounts: ['balance', 'excluded'].map(id => ({
      id, kind: 'routerai', proxy, monitorOnly: true, apiKeyEnv: 'BALANCE_REF', baseURL: 'https://invalid.example',
    })) },
    fetchImpl: async (url, init) => {
      seen.push([new URL(url).hostname, init.headers.Authorization])
      return jsonResponse({ data: { credits: 90, usage: 10 } })
    },
  })
  try {
    const result = await h.tools.get('provider_usage').execute({}, {})
    assert.deepEqual(result.configuredIds, ['litellm', 'balance'])
    assert.equal(result.providers[1].providerIds, undefined)
    assert.ok(seen.length > 0 && seen.every(([host, auth]) => host === 'routerai.ru' && auth === 'Bearer example-value'))
    assert.doesNotMatch(JSON.stringify(result), /example-value|invalid.example/)
  } finally { h.cleanup() }
})

test('Distinct proxy lanes report one Nano account, local metrics and independent balances', async () => {
  const proxy = 'https://gateway.example/v1'
  const lanes = ['one','two'].map(id => ({ id: 'nano', kind: 'nanogpt', apiKeyEnv: 'NANO', routes: [`litellm-${id}`], proxy: `https://gateway.example/${id}/v1` }))
  const sources = ['routerai','openrouter','openai-api'].map(kind => ({ proxy, kind, id: `watch-${kind}`, apiKeyEnv: 'REPORT', monitorOnly: true, baseURL: 'https://invalid.example' }))
  const h = createHostHarness({
    providers: { litellm: { baseURL: proxy }, ...Object.fromEntries(lanes.map(l => [l.routes[0], { baseURL: l.proxy }])) },
    config: { usageAccounts: [...lanes, ...sources, { ...sources[0], id: 'wrong', proxy: 'https://other.example/v1' }] },
    fetchImpl: async () => { throw Error('No credentials') },
  })
  try {
    const read = provider => h.tools.get('provider_usage').execute({ provider }, {})
    const result = await read()
    assert.deepEqual(result.providers.map(p => p.id), ['litellm','nano',...sources.map(s => s.id)])
    for (const lane of lanes) assert.deepEqual((await read(lane.routes[0])).providers.map(p => p.id), ['nano'])
    assert.equal((await read('litellm')).providers.length, 1)
  } finally { h.cleanup() }
})

test('Reporting maps respect the proxy origin and ignore expired payment dates', async () => {
  const proxy = 'https://different.example/v1'
  const h = createHostHarness({
    providers: { litellm: { baseURL: 'https://gateway.example/v1' }, 'openai-codex': {} },
    config: { usageAccounts: [
      { id: 'hidden', kind: 'nanogpt', routes: ['litellm'], proxy, apiKeyEnv: 'TEST_UPSTREAM' },
      { id: 'litellm', nextPaymentAt: '2000-01-01' },
      { id: 'openai-codex', nextPaymentAt: '2099-01-15' },
    ] },
    fetchImpl: async () => { throw Error('Unexpected network request') },
  })
  try {
    const result = await h.tools.get('provider_usage').execute({}, {})
    assert.deepEqual(result.configuredIds, ['litellm', 'openai-codex'])
    assert.equal(result.providers[0].nextPaymentAt, undefined)
    assert.equal(result.providers[1].nextPaymentAt, '2099-01-15')
  } finally { h.cleanup() }
})

test('Host tool groups LiteLLM route aliases and filters by any group member', async () => {
  const key = 'synthetic-proxy-credential'
  const origin = 'http://127.0.0.1:18103'
  const metricsUrl = 'http://127.0.0.1:19103/metrics'
  const calls = []
  const h = createHostHarness({
    locale: 'en',
    providers: {
      'litellm-go-high': { displayName: 'LiteLLM Go High', apiKeyEnv: 'PROXY_KEY', baseURL: `${origin}/v1` },
      'litellm-go-xhigh': { displayName: 'LiteLLM Go XHigh', apiKeyEnv: 'PROXY_KEY', baseURL: `${origin}/v1` },
      'litellm-nano': { displayName: 'LiteLLM Nano', apiKeyEnv: 'NANO_KEY', baseURL: `${origin}/v1` },
    },
    refs: { PROXY_KEY: key, NANO_KEY: 'synthetic-nano-credential' },
    config: {
      localMetricsUrls: {
        'litellm-go-high': metricsUrl,
        'litellm-go-xhigh': metricsUrl,
        'litellm-nano': metricsUrl,
      },
      minRefreshGapMs: 0,
    },
    fetchImpl: async (url, init) => {
      if (String(url) === metricsUrl) {
        calls.push(`metrics:${init.headers.Authorization}`)
        return jsonResponse(SAMPLE_LOCAL_METRICS)
      }
      calls.push(`key:${init.headers.Authorization}`)
      return jsonResponse({ info: { spend: 1, max_budget: 4 } })
    },
  })
  try {
    const tool = h.tools.get('provider_usage')
    const out = await tool.execute({ refresh: true }, {})
    assert.equal(out.providers.length, 2)
    const go = out.providers.find((p) => p.id === 'litellm-go-high')
    assert.deepEqual(go.providerIds, ['litellm-go-high', 'litellm-go-xhigh'])
    assert.deepEqual(out.configuredIds, ['litellm-go-high', 'litellm-go-xhigh', 'litellm-nano'])
    assert.equal(calls.filter((call) => call.startsWith('key:')).length, 2)
    assert.equal(calls.filter((call) => call.startsWith('metrics:')).length, 1)
    assert.equal(calls.find((call) => call.startsWith('metrics:')), 'metrics:undefined')
    assert.equal((out.summary.match(/gpu-node-1/g) || []).length, 1)
    const filtered = await tool.execute({ provider: 'litellm-go-xhigh' }, {})
    assert.equal(filtered.providers.length, 1)
    assert.equal(filtered.providers[0].id, 'litellm-go-high')
    assert.deepEqual(filtered.providers[0].providerIds, ['litellm-go-high', 'litellm-go-xhigh'])
  } finally {
    h.cleanup()
  }
})

test('Host plugin reads OpenRouter credits with the configured management key', async () => {
  const providers = {
    openrouter: { displayName: 'OpenRouter', apiKeyEnv: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },
  }
  const refs = { OPENROUTER_API_KEY: 'sk-or-api', OPENROUTER_MANAGEMENT_API_KEY: 'sk-or-mgmt' }
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push([String(url), init.headers.Authorization])
    if (String(url) === 'https://openrouter.ai/api/v1/credits') return jsonResponse({ data: { total_credits: 20, total_usage: 17.533960975 } })
    if (String(url) === 'https://openrouter.ai/api/v1/key') return jsonResponse({ data: { usage: 90, limit: 10, limit_remaining: 8, limit_reset: 'weekly' } })
    throw new Error('unexpected fetch ' + url)
  }
  const h = createHostHarness({
    providers,
    refs,
    fetchImpl,
    config: { openrouterManagementKeyEnv: 'OPENROUTER_MANAGEMENT_API_KEY', cacheTtlMs: 0, minRefreshGapMs: 0 },
  })
  try {
    const out = await h.tools.get('provider_usage').execute({ provider: 'openrouter' }, {})
    assert.equal(out.providers.length, 1)
    const item = out.providers[0]
    assert.equal(item.kind, 'openrouter')
    assert.equal(item.ok, true)
    assert.equal(item.balances[0].currency, 'USD')
    assert.equal(item.balances[0].amount, 20 - 17.533960975)
    assert.equal(item.meters[0].percent, 20)
    assert.match(out.summary, /OpenRouter \(openrouter\)/)
    assert.match(out.summary, /Куплено кредитов: \$20\.00/)
    assert.match(out.summary, /Израсходовано кредитов: \$17\.53/)
    assert.equal(JSON.stringify(out).includes('sk-or-'), false)
    assert.deepEqual([...calls].sort((a, b) => a[0].localeCompare(b[0])), [
      ['https://openrouter.ai/api/v1/credits', 'Bearer sk-or-mgmt'],
      ['https://openrouter.ai/api/v1/key', 'Bearer sk-or-api'],
    ])
  } finally {
    h.cleanup()
  }
})

test('Disconnecting an NDJSON client stops the pending stream promptly', async () => {
  let fetchSignal = null
  let markStarted
  const fetchStarted = new Promise((resolve) => { markStarted = resolve })
  const h = createHostHarness({
    locale: 'en',
    providers: { only: { displayName: 'Only', baseURL: 'https://only.example/v1', apiKeyEnv: 'ONLY' } },
    refs: { ONLY: 'fixture-secret' },
    fetchImpl: (_url, opts = {}) => {
      fetchSignal = opts.signal
      markStarted()
      return new Promise((_resolve, reject) => {
        const abort = () => {
          const error = new Error('aborted')
          error.name = 'AbortError'
          reject(error)
        }
        if (opts.signal?.aborted) abort()
        else opts.signal?.addEventListener('abort', abort, { once: true })
      })
    },
    config: { providerKinds: { only: 'litellm' }, timeoutMs: 1500, providerDeadlineMs: 2000 },
  })
  try {
    const route = h.routes.get('/api/provider-usage')
    const res = new EventEmitter()
    res.statusCode = 0
    res.writableEnded = false
    res.destroyed = false
    res.headers = {}
    res.chunks = []
    res.setHeader = (name, value) => { res.headers[String(name).toLowerCase()] = value }
    res.flushHeaders = () => {}
    res.write = (chunk) => { res.chunks.push(String(chunk)); return true }
    res.end = (chunk) => { if (chunk) res.chunks.push(String(chunk)); res.writableEnded = true }
    const req = { method: 'GET', url: '/api/provider-usage', headers: { host: '127.0.0.1:52113', accept: 'application/x-ndjson' } }
    const handling = route.handler(req, res, { principal: { kind: 'owner' } })
    await fetchStarted
    assert.equal(res.headers['content-type'], 'application/x-ndjson; charset=utf-8')
    res.destroyed = true
    res.emit('close')
    await Promise.race([
      handling,
      new Promise((_resolve, reject) => setTimeout(() => reject(new Error('stream handler stayed open after client disconnect')), 300)),
    ])
    assert.equal(res.chunks.some(line => line.includes('"type":"meta"')), true)
  } finally {
    h.cleanup()
  }
})
