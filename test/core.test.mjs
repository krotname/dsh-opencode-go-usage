import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_USAGE_URL,
  antigravityPlanName,
  classifyProvider,
  createUsageService,
  discoverProviders,
  fetchProviderUsage,
  formatCountdown,
  formatUsageText,
  isOpenCodeGoProvider,
  isOpenCodeGoUrl,
  normalizeUsagePayload,
  normalizeWindow,
  opencodeGoPlanName,
  parseNodeExporterServerMetrics,
  queryAntigravity,
  queryCodex,
  queryLiteLLM,
  queryLocal,
  queryNanoGpt,
  queryOpenAIApi,
  queryOpenCodeGo,
  queryOpenRouter,
  queryRouterAi,
  resolveLocalMetricsUrl,
  resolveOpenCodeGoStatusUrl,
} from '../lib/core.js'

function jsonResponse(body, status = 200) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    async text() { return text },
  }
}

const lite = { id: 'litellm', kind: 'litellm', displayName: 'LiteLLM', baseURL: 'https://proxy.example/team/v1/', apiKeyEnv: 'LITE' }
const liteMetrics = 'node_memory_MemTotal_bytes 1000\nnode_memory_MemAvailable_bytes 600'
const readKey = (info, options = {}) => queryLiteLLM(lite, {
  apiKey: 'test-token', fetchImpl: async () => jsonResponse({ info }), ...options,
})

test('LiteLLM discovery is explicit and does not assume every local model or port 4000 is a proxy', () => {
  const providers = discoverProviders({
    litellm: lite, 'litellm-team': { baseURL: 'http://proxy.lan:4000/v1' },
    other: { baseURL: 'http://proxy.lan:4000/v1' }, custom: lite,
  }, { providerKinds: { custom: 'litellm' } })
  const byId = Object.fromEntries(providers.map(p => [p.id, p]))
  assert.equal(byId.litellm.kind, 'litellm')
  assert.equal(byId.litellm.metricsUrl, null)
  assert.equal(byId['litellm-team'].metricsUrl, 'http://proxy.lan:9100/metrics')
  assert.equal(byId.other.kind, 'local')
  assert.equal(byId.custom.kind, 'litellm')
  assert.equal(discoverProviders({ litellm: lite }, { providerKinds: { litellm: 'local' } })[0].kind, 'local')
})

test('LiteLLM asks only for the calling key and never returns private key metadata', async () => {
  const calls = []
  const result = await readKey(null, { fetchImpl: async (url, init) => {
    calls.push([url, init.headers.Authorization, init.redirect])
    return jsonResponse({ key: 'test-token', info: { token: 'private', user_id: 'private', metadata: { email: 'private' },
      spend: '1.5', max_budget: '5', rpm_limit: 50, tpm_limit: 1200, budget_reset_at: '2027-01-01T00:00:00Z' } })
  } })
  assert.deepEqual(calls, [['https://proxy.example/team/key/info', 'Bearer test-token', 'error']])
  assert.equal(result.ok, true)
  assert.equal(result.meters[0].percent, 30)
  assert.equal(result.meters[0].resetsAt, '2027-01-01T00:00:00.000Z')
  assert.equal(result.stats.find(s => s.id === 'keyRemaining').amount, 3.5)
  assert.doesNotMatch(JSON.stringify(result), /private|test-token/)
  const report = formatUsageText({ providers: [result] }, { locale: 'en' })
  assert.match(report, /Key spend: \$1\.50/)
  assert.match(report, /TPM limit: 1200/)
  assert.doesNotMatch(report, /monthly/i)
})

test('LiteLLM distinguishes missing values, no cap, zero, near-limit, overage and blocked keys', async () => {
  for (const info of [null, {}, [], { spend: 'NaN', max_budget: -1, tpm_limit: -1 }]) {
    assert.equal((await readKey(info)).code, 'INVALID_RESPONSE')
  }
  const free = await readKey({ spend: 0, max_budget: null, blocked: true })
  assert.deepEqual(free.stats.map(s => s.id), ['keySpend', 'keyUnlimited', 'keyBlocked'])
  const missing = await readKey({ spend: 0 })
  assert.deepEqual(missing.stats.map(s => s.id), ['keySpend'])
  const zero = await readKey({ max_budget: 0 })
  assert.deepEqual(zero.stats.map(s => s.id), ['keyBudget'])
  assert.equal(zero.meters.length, 0)
  assert.equal((await readKey({ spend: 9.999, max_budget: 10 })).meters[0].percent, 99)
  const over = await readKey({ spend: 11, max_budget: 10, budget_reset_at: 'unknown' })
  assert.equal(over.meters[0].status, 'rate-limited')
  assert.equal(over.meters[0].resetsAt, null)
  assert.equal(over.stats.find(s => s.id === 'keyOverage').amount, 1)
})

test('LiteLLM does not send keys to invalid endpoints or include error bodies', async () => {
  let requests = 0
  for (const baseURL of ['http://proxy.example/v1', 'http://10.proxy.example', 'https://proxy.example?x=y', 'https://user@proxy.example', 'not-url']) {
    const result = await queryLiteLLM({ ...lite, baseURL }, { apiKey: 'test-token', fetchImpl: async () => { requests++ } })
    assert.equal(result.code, 'INVALID_URL')
  }
  assert.equal(requests, 0)
  for (const status of [401, 403, 429, 503]) {
    const result = await readKey(null, { fetchImpl: async () => jsonResponse('private test-token', status) })
    assert.equal(result.statusCode, status)
    assert.doesNotMatch(JSON.stringify(result), /private|test-token/)
  }
})

test('LiteLLM coalesces 100 reads and keeps live server data independent of key failures', async () => {
  let keys = 0, metrics = 0, down = false
  const service = createUsageService({
    discover: () => [{ ...lite, metricsUrl: 'http://monitor.lan/metrics' }],
    resolveCredential: async () => 'test-token', config: { minRefreshGapMs: 0 },
    fetchImpl: async (url, init) => {
      if (url.endsWith('/metrics')) {
        metrics++
        assert.equal(init.headers.Authorization, undefined)
        return down ? jsonResponse('', 503) : jsonResponse(liteMetrics.replace('600', '200'))
      }
      keys++
      return down ? jsonResponse({ info: { spend: 2, max_budget: 4 } }) : jsonResponse('private', 403)
    },
  })
  down = true
  const results = await Promise.all(Array.from({ length: 100 }, () => service.getSnapshot()))
  assert.equal(keys, 1)
  assert.equal(metrics, 1)
  assert.equal(results[0].providers[0].meters[0].percent, 50)
  assert.ok(results[0].providers[0].serverError)
  down = false
  const [stale] = (await service.getSnapshot({ refresh: true })).providers
  assert.equal(stale.staleCode, 'FORBIDDEN')
  assert.equal(stale.server.ram.percent, 80)
  assert.equal(stale.serverError, undefined)
  assert.equal(stale.meters[0].percent, 50)
  const missing = await queryLiteLLM({ ...lite, metricsUrl: 'http://monitor.lan/metrics' }, { fetchImpl: async () => jsonResponse(liteMetrics) })
  assert.equal(missing.code, 'MISSING_CREDENTIAL')
  assert.equal(missing.server.ram.percent, 40)
})

test('LiteLLM inference-only routes report a distinct model count, never a fabricated budget', async () => {
  for (const [data, count] of [[[], 0], [[{ id: 'internal-a' }, { id: 'internal-b' }, { id: 'internal-a' }], 2]]) {
    const calls = []
    const item = await readKey(null, { fetchImpl: async (url, init) => {
      calls.push([url, init.headers.Authorization, init.redirect])
      return calls.length === 1 ? jsonResponse('not found', 404) : jsonResponse({ data })
    } })
    assert.deepEqual(calls, ['key/info', 'v1/models'].map(p => [`https://proxy.example/team/${p}`, 'Bearer test-token', 'error']))
    assert.equal(item.ok, true)
    assert.equal(item.meters.length, 0)
    assert.deepEqual(item.stats, [{ id: 'modelCount', count }, { id: 'keyBudgetUnavailable', flag: true }])
    assert.doesNotMatch(JSON.stringify(item), /internal-|test-token/)
    assert.doesNotMatch(formatUsageText({ providers: [item] }, { locale: 'ru' }), /Бюджет ключа недоступен|Доступно моделей/)
  }
  for (const status of [401, 403, 429, 503]) {
    let calls = 0
    await readKey(null, { fetchImpl: async () => { calls++; return jsonResponse('no', status) } })
    assert.equal(calls, 1)
  }
  const malformed = await readKey(null, { fetchImpl: async url => url.endsWith('/key/info')
    ? jsonResponse({}, 404) : jsonResponse({ data: [{}] }) })
  assert.equal(malformed.code, 'INVALID_RESPONSE')
})

test('An explicit local override preserves metrics discovery for custom DNS, unlike a public LiteLLM endpoint', () => {
  const profile = { baseURL: 'https://gpu.corp.example:8000/v1' }
  const providers = discoverProviders({ custom: profile, litellm: profile }, { providerKinds: { custom: 'local' } })
  assert.equal(providers.find(p => p.id === 'custom').metricsUrl, 'http://gpu.corp.example:9100/metrics')
  assert.equal(providers.find(p => p.id === 'litellm').metricsUrl, null)
})

test('LiteLLM preserves previous GPU and RAM readings through simultaneous failures, then recovers', async () => {
  let failed = false
  const service = createUsageService({
    discover: () => [{ ...lite, metricsUrl: 'http://monitor.lan/metrics' }],
    resolveCredential: async () => 'test-token', config: { minRefreshGapMs: 0 },
    fetchImpl: async url => {
      if (failed) return jsonResponse('unavailable', 503)
      if (url.endsWith('/metrics')) return jsonResponse(liteMetrics + '\nblack_gpu_utilization_percent{gpu="0"} 31')
      return jsonResponse({ info: { spend: 2, max_budget: 4 } })
    },
  })
  const read = async () => (await service.getSnapshot({ refresh: true })).providers[0]
  const first = await read()
  assert.equal(first.server.gpus[0].utilizationPercent, 31)
  failed = true
  const stale = await read()
  assert.equal(stale.stale, true)
  assert.equal(stale.statusCode, 503)
  assert.equal(stale.fetchedAt, first.fetchedAt)
  assert.deepEqual(stale.server, first.server)
  assert.ok(stale.serverError)
  assert.deepEqual(stale.stats, first.stats)
  failed = false
  const fresh = await read()
  assert.ok(!fresh.stale && !fresh.serverError)
  assert.equal(fresh.server.ram.percent, 40)
})

test('LiteLLM routes sharing an endpoint and credential collapse into one provider group', async () => {
  const providers = [
    { id: 'litellm-go-high', displayName: 'LiteLLM Go High', kind: 'litellm', apiKeyEnv: 'GO_KEY', baseURL: 'http://proxy.lan:4000/v1', metricsUrl: 'http://proxy.lan:9100/metrics' },
    { id: 'litellm-go-xhigh', displayName: 'LiteLLM Go XHigh', kind: 'litellm', apiKeyEnv: 'GO_KEY', baseURL: 'http://proxy.lan:4000/v1/', metricsUrl: 'http://proxy.lan:9100/metrics' },
    { id: 'litellm-nano', displayName: 'LiteLLM Nano', kind: 'litellm', apiKeyEnv: 'NANO_KEY', baseURL: 'http://proxy.lan:4000/v1', metricsUrl: 'http://proxy.lan:9100/metrics' },
  ]
  const calls = { keys: [], metrics: 0 }
  const service = createUsageService({
    discover: () => providers,
    resolveCredential: async (ref) => ref === 'GO_KEY' ? 'go-test-key' : 'nano-test-key',
    config: { minRefreshGapMs: 0, timeoutMs: 2_000 },
    fetchImpl: async (url, init) => {
      if (String(url).endsWith('/metrics')) {
        calls.metrics += 1
        return jsonResponse(liteMetrics)
      }
      calls.keys.push(init.headers.Authorization)
      return jsonResponse({ info: { spend: 1, max_budget: 4 } })
    },
  })
  const snap = await service.getSnapshot()
  assert.deepEqual(snap.providers.map((p) => p.id), ['litellm-go-high', 'litellm-nano'])
  assert.deepEqual(snap.providers[0].providerIds, ['litellm-go-high', 'litellm-go-xhigh'])
  assert.deepEqual(snap.providers[1].providerIds, ['litellm-nano'])
  assert.deepEqual(snap.configuredIds, ['litellm-go-high', 'litellm-go-xhigh', 'litellm-nano'])
  assert.equal(calls.keys.length, 2)
  assert.equal(calls.metrics, 1)

  const filtered = await service.getSnapshot({ providerId: 'litellm-go-xhigh' })
  assert.equal(filtered.providers.length, 1)
  assert.equal(filtered.providers[0].id, 'litellm-go-high')
  assert.deepEqual(filtered.providers[0].providerIds, ['litellm-go-high', 'litellm-go-xhigh'])
  assert.equal(service.hasProvider('litellm-go-xhigh'), true)

  const report = formatUsageText(snap, { locale: 'en' })
  assert.equal((report.match(/Server: proxy\.lan/g) || []).length, 1)

  const before = calls.keys.length
  service.invalidate('litellm-go-xhigh', { clearStale: true })
  const refreshed = await service.getSnapshot({ providerId: 'litellm-go-xhigh' })
  assert.equal(refreshed.providers[0].ok, true)
  assert.equal(calls.keys.length, before + 1)
})

test('LiteLLM grouping keeps routes with different metrics targets separate', async () => {
  const providers = [
    { id: 'litellm-a', displayName: 'LiteLLM A', kind: 'litellm', apiKeyEnv: 'GO_KEY', baseURL: 'https://proxy.example/v1', metricsUrl: 'http://monitor-a.lan/metrics' },
    { id: 'litellm-b', displayName: 'LiteLLM B', kind: 'litellm', apiKeyEnv: 'GO_KEY', baseURL: 'https://proxy.example/v1', metricsUrl: 'http://monitor-b.lan/metrics' },
  ]
  const service = createUsageService({
    discover: () => providers,
    resolveCredential: async () => 'test-key',
    config: { minRefreshGapMs: 0 },
    fetchImpl: async (url) => String(url).endsWith('/metrics')
      ? jsonResponse(liteMetrics)
      : jsonResponse({ info: { spend: 1, max_budget: 2 } }),
  })
  const snap = await service.getSnapshot()
  assert.deepEqual(snap.providers.map((p) => p.id), ['litellm-a', 'litellm-b'])
  assert.deepEqual(snap.providers[0].providerIds, ['litellm-a'])
  assert.deepEqual(snap.providers[1].providerIds, ['litellm-b'])
})

test('LiteLLM report prefers fresh server readings and marks an all-stale server', () => {
  const GiB = 1024 ** 3
  const server = (percent, sampledAt) => ({
    name: 'proxy.lan', host: 'proxy.lan', sampledAt, loadedModels: [], gpus: [],
    ram: { totalBytes: 100 * GiB, usedBytes: percent * GiB, percent },
  })
  const past = new Date(Date.now() - 3_600_000).toISOString()
  const fresh = new Date().toISOString()
  const provider = (id, overrides = {}) => ({
    id, displayName: id, kind: 'litellm', ok: true, fetchedAt: fresh, meters: [], balances: [],
    stats: [{ id: 'keySpend', amount: 1, currency: 'USD' }], ...overrides,
  })
  const mixed = formatUsageText({
    configuredIds: ['stale', 'fresh'],
    providers: [
      provider('stale', {
        stale: true, staleCode: 'TIMEOUT', error: 'timed out', fetchedAt: past,
        serverError: 'Server metrics unavailable.', server: server(20, past),
      }),
      provider('fresh', { server: server(90, fresh) }),
    ],
  }, { locale: 'en' })
  const mixedServer = mixed.split('\nServer:\n')[1] || ''
  assert.match(mixedServer, /RAM: 90\.0 \/ 100\.0 GiB \(90%\)/)
  assert.doesNotMatch(mixedServer, /\(20%\)|showing last successful data/)

  const allStale = formatUsageText({
    configuredIds: ['stale-a', 'stale-b'],
    providers: [
      provider('stale-a', {
        stale: true, staleCode: 'TIMEOUT', error: 'timed out', fetchedAt: past,
        serverError: 'Server metrics unavailable.', server: server(20, past),
      }),
      provider('stale-b', {
        stale: true, staleCode: 'TIMEOUT', error: 'timed out',
        serverError: 'Server metrics unavailable.', server: server(90, fresh),
      }),
    ],
  }, { locale: 'en' })
  const staleServer = allStale.split('\nServer:\n')[1] || ''
  assert.match(staleServer, /\(90%\)/)
  assert.match(staleServer, /showing last successful data/)
})

test('Near-limit readings do not become exhausted from rounding', () => {
  for (const percent of [99.5, 99.99]) {
    assert.equal(normalizeWindow({ percent }).percent, 99)
    assert.equal(normalizeWindow({ percent }).status, 'ok')
  }
  assert.equal(normalizeWindow({ percent: 100 }).status, 'rate-limited')
  assert.equal(normalizeWindow({ percent: 25, status: 'rate-limited' }).status, 'rate-limited')
})

test('Explicit weekly blocks survive missing percentages, not missing data', () => {
  const resetsAt = '2030-01-07T00:00:00.000Z'
  assert.deepEqual(normalizeWindow({ status: 'rate-limited', resetsAt }), { status: 'rate-limited', percent: 100, resetsAt })
  assert.equal(normalizeWindow({ status: 'ok', percent: null, resetsAt }), null)
  assert.equal(normalizeWindow({ status: 'unknown', resetsAt }), null)
})

test('NanoGPT weekly depletion requires a real allowance and explicit zero remaining', async () => {
  const resetAt = Date.UTC(2030, 0, 7)
  for (const [remaining, limit, percentUsed, expected] of [
    [0, 100, undefined, 100], ['0', 100, 0.99, 100], [null, 100, 0.99, 99],
    ['', 100, undefined, undefined], [0, 0, undefined, undefined], [1, 100, 0.99, 99],
  ]) {
    const result = await queryNanoGpt({ id: 'nano', kind: 'nanogpt' }, { apiKey: 'fake',
      fetchImpl: async url => jsonResponse(url.includes('/subscription/') ? {
        limits: { weeklyInputTokens: limit }, weeklyInputTokens: { remaining, percentUsed, resetAt },
      } : {}),
    })
    assert.equal(result.meters[0]?.percent, expected)
    if (expected === 100) assert.equal(result.meters[0].status, 'rate-limited')
  }
})

test('A failed refresh preserves the reset deadline of the last good weekly reading', async () => {
  let clock = Date.UTC(2030, 0, 7), calls = 0
  const week = clock + 5000
  const service = createUsageService({
    discover: () => [{ id: 'opencode-go', displayName: 'OpenCode Go', kind: 'opencode-go', apiKeyEnv: 'OPENCODE_GO_API_KEY', usageUrl: DEFAULT_USAGE_URL }],
    resolveCredential: async () => 'sk-test-key',
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 1_500 },
    now: () => clock,
    fetchImpl: async () => {
      if (++calls === 2) return jsonResponse({}, 503)
      return jsonResponse({ usage: { weekly: { percent: calls === 1 ? 100 : 0, resetsAt: new Date(week).toISOString() } } })
    },
  })
  await service.getSnapshot()
  clock += 2000
  assert.equal((await service.getSnapshot({ refresh: true })).providers[0].stale, true)
  clock = week
  const recovered = (await service.getSnapshot()).providers[0]
  assert.equal(calls, 3)
  assert.equal(recovered.meters[0].percent, 0)
  assert.ok(!recovered.stale)
})

test('Weekly then monthly reset bypasses a warm cache once per boundary', async () => {
  let clock = Date.UTC(2030, 0, 7), calls = 0
  const week = clock + 500, month = clock + 1000
  const service = createUsageService({
    discover: () => [{ id: 'opencode-go', displayName: 'OpenCode Go', kind: 'opencode-go', apiKeyEnv: 'OPENCODE_GO_API_KEY', usageUrl: DEFAULT_USAGE_URL }],
    resolveCredential: async () => 'sk-test-key',
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 1_500 },
    now: () => clock,
    fetchImpl: async () => {
      calls++
      return jsonResponse({ usage: {
        weekly: { percent: clock < week ? 100 : 0, resetsAt: new Date(week).toISOString() },
        monthly: { percent: 100, resetsAt: new Date(month).toISOString() },
      } })
    },
  })
  const read = async refresh => (await service.getSnapshot({ refresh })).providers[0]
  assert.equal((await read()).meters[0].percent, 100)
  clock = week - 1
  assert.equal((await read()).cached, true)
  clock = week
  await Promise.all([read(), read()])
  assert.equal(calls, 2)
  assert.equal((await read()).meters[0].percent, 0)
  clock = month
  assert.equal((await read(true)).cached, false)
  assert.equal((await read()).cached, true)
  assert.equal(calls, 3)
})

test('Missing quota is not an unused window; NanoGPT renewal is independent of reset', async () => {
  assert.equal(normalizeWindow({ resetsAt: '2028-01-01T00:00:00Z' }), null)
  const provider = { id: 'nano', kind: 'nanogpt' }
  for (const [cancelAtPeriodEnd, status] of [[true,'cancelled'], [false,'scheduled'], [undefined,'unknown']]) {
    const result = await queryNanoGpt(provider, { apiKey: 'fake', fetchImpl: async url => jsonResponse(url.includes('/subscription/') ? {
      state: 'active', providerStatus: 'active', cancelAtPeriodEnd, period: { currentPeriodEnd: '2028-01-07T12:00:00Z' },
      weeklyInputTokens: { percentUsed: 1.1, resetAt: 1798416000000 },
    } : {}) })
    assert.equal(result.periodEndsAt, '2028-01-07T12:00:00.000Z')
    assert.equal(result.renewalStatus, status)
    assert.equal(result.meters[0].percent, 100)
    assert.notEqual(result.meters[0].resetsAt, result.periodEndsAt)
  }
})

test('isOpenCodeGoUrl matches OpenCode Go URLs and rejects non-Go / foreign URLs', () => {
  assert.equal(isOpenCodeGoUrl('https://opencode.ai/inference/go/openai/v1'), true)
  assert.equal(isOpenCodeGoUrl('https://opencode.ai/inference/go'), true)
  assert.equal(isOpenCodeGoUrl('https://opencode.ai/zen/go/v1'), true)
  assert.equal(isOpenCodeGoUrl('https://api.opencode.ai/inference/go/v1'), true)
  assert.equal(isOpenCodeGoUrl('https://opencode.ai/inference/openai/v1'), false)
  assert.equal(isOpenCodeGoUrl('https://evil-opencode.ai/inference/go/v1'), false)
  assert.equal(isOpenCodeGoUrl('https://api.openai.com/v1'), false)
  assert.equal(isOpenCodeGoUrl('not-a-url'), false)
  assert.equal(isOpenCodeGoUrl(''), false)
})

test('classifyProvider identifies every configured provider family', () => {
  assert.equal(classifyProvider('opencode-go', { baseURL: 'https://opencode.ai/inference/go/openai/v1' }), 'opencode-go')
  assert.equal(classifyProvider('opencode-main', { baseURL: 'https://opencode.ai/inference/go/openai/v1' }), 'opencode-go')
  assert.equal(classifyProvider('nanogpt', { baseURL: 'https://api.nano-gpt.com/api/v1legacy' }), 'nanogpt')
  assert.equal(classifyProvider('openai-codex', {}), 'openai-codex')
  assert.equal(classifyProvider('openai-api', { baseURL: 'https://api.openai.com/v1' }), 'openai-api')
  assert.equal(classifyProvider('routerai', { baseURL: 'https://routerai.ru/api/v1' }), 'routerai')
  assert.equal(classifyProvider('openrouter', { baseURL: 'https://openrouter.ai/api/v1' }), 'openrouter')
  assert.equal(classifyProvider('my-openrouter', { baseURL: 'https://openrouter.ai/api/v1' }), 'openrouter')
  assert.equal(classifyProvider('antigravity-cpa', { baseURL: 'http://127.0.0.1:8317/v1' }), 'antigravity')
  assert.equal(classifyProvider('local-llm-ssh', { baseURL: 'http://127.0.0.1:18177/v1' }), 'local')
  assert.equal(classifyProvider('local-llm-lan', { baseURL: 'http://10.0.0.10:8000/v1' }), 'local')
  assert.equal(classifyProvider('weird', { baseURL: 'https://example.com/v1' }), 'unknown')
})

test('discoverProviders returns all configured providers with their kinds', () => {
  const raw = {
    'opencode-go': {
      displayName: 'OpenCode подписка Team',
      apiKeyEnv: 'OPENCODE_GO_API_KEY',
      baseURL: 'https://opencode.ai/inference/go/openai/v1',
    },
    opencode: {
      displayName: 'OpenCode подписка Personal',
      apiKeyEnv: 'OPENCODE_API_KEY',
      baseURL: 'https://opencode.ai/inference/go/openai/v1',
    },
    nanogpt: {
      displayName: 'NanoGPT',
      apiKeyEnv: 'NANOGPT_API_KEY',
      baseURL: 'https://api.nano-gpt.com/api/v1legacy',
    },
    'openai-codex': { displayName: 'OpenAI подписка' },
    'openai-api': { displayName: 'OpenAI API', apiKeyEnv: 'OPENAI_API_KEY', baseURL: 'https://api.openai.com/v1' },
    'local-llm-ssh': { displayName: 'Local LLM (SSH)', baseURL: 'http://127.0.0.1:18177/v1' },
    routerai: { displayName: 'RouterAI RU', apiKeyEnv: 'ROUTERAI_API_KEY', baseURL: 'https://routerai.ru/api/v1' },
    openrouter: { displayName: 'OpenRouter', apiKeyEnv: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1' },
    'antigravity-cpa': { displayName: 'Antigravity Gemini (CPA подписка)', apiKeyEnv: 'CODEX_LOCAL_GATEWAY_API_KEY', baseURL: 'http://127.0.0.1:8317/v1' },
    custom: { displayName: 'Custom provider', apiKeyEnv: 'CUSTOM_KEY', baseURL: 'https://example.com/v1' },
  }
  const found = discoverProviders(raw)
  const byId = Object.fromEntries(found.map((p) => [p.id, p]))
  assert.equal(found.length, 10)
  assert.equal(byId['opencode-go'].kind, 'opencode-go')
  assert.equal(byId['opencode-go'].usageUrl, DEFAULT_USAGE_URL)
  assert.equal(byId['opencode-go'].planUrl, 'https://opencode.ai/console/api/go/status')
  assert.equal(byId.opencode.kind, 'opencode-go')
  assert.equal(byId.opencode.planUrl, 'https://opencode.ai/console/api/go/status')
  assert.equal(byId.nanogpt.kind, 'nanogpt')
  assert.equal(byId['openai-codex'].kind, 'openai-codex')
  assert.equal(byId['openai-codex'].apiKeyEnv, null)
  assert.equal(byId['openai-api'].kind, 'openai-api')
  assert.equal(byId['openai-api'].usageKeyEnv, 'OPENAI_ADMIN_API_KEY')
  assert.equal(byId['local-llm-ssh'].kind, 'local')
  assert.equal(byId['local-llm-ssh'].metricsUrl, null)
  assert.equal(discoverProviders({ 'local-llm-lan': { displayName: 'Local GLM', baseURL: 'http://10.0.0.10:8000/v1' } })[0].metricsUrl, 'http://10.0.0.10:9100/metrics')
  assert.equal(discoverProviders({ 'local-llm-ssh': { displayName: 'Local LLM', baseURL: 'http://127.0.0.1:18177/v1' } }, { localMetricsUrls: { 'local-llm-ssh': 'http://10.0.0.10:9100/metrics' } })[0].metricsUrl, 'http://10.0.0.10:9100/metrics')
  assert.equal(byId.routerai.kind, 'routerai')
  assert.equal(byId.openrouter.kind, 'openrouter')
  assert.equal(byId.openrouter.managementKeyEnv, 'OPENROUTER_MANAGEMENT_API_KEY')
  assert.equal(byId['antigravity-cpa'].kind, 'antigravity')
  assert.equal(byId.custom.kind, 'unknown')
  assert.equal(isOpenCodeGoProvider('opencode-go', {}), true)

  // Plan lookup is derived only for the official OpenCode host, or via an explicit override.
  assert.equal(resolveOpenCodeGoStatusUrl('https://opencode.ai/inference/go/v1/usage'), 'https://opencode.ai/console/api/go/status')
  assert.equal(resolveOpenCodeGoStatusUrl('https://gateway.example/usage'), null)
  assert.equal(resolveOpenCodeGoStatusUrl('https://gateway.example/usage', 'https://gateway.example/status'), 'https://gateway.example/status')
  assert.equal(resolveOpenCodeGoStatusUrl('not-a-url'), null)
  assert.equal(resolveOpenCodeGoStatusUrl('https://opencode.ai/usage', 'file:///etc/passwd'), null)
  const customUsage = discoverProviders({ 'opencode-main': { baseURL: 'https://opencode.ai/inference/go/openai/v1' } }, { usageUrl: 'https://gateway.example/usage' })
  assert.equal(customUsage[0].planUrl, null)
  const explicitUsage = discoverProviders({ 'opencode-main': { baseURL: 'https://opencode.ai/inference/go/openai/v1' } }, {
    usageUrl: 'https://gateway.example/usage', opencodeGoStatusUrl: 'https://gateway.example/status',
  })
  assert.equal(explicitUsage[0].planUrl, 'https://gateway.example/status')

  // Explicit per-provider overrides make custom ids/endpoints usable without code changes.
  const overridden = discoverProviders({
    'my-openai-org': { displayName: 'My OpenAI', apiKeyEnv: 'MY_OPENAI_KEY', baseURL: 'https://api.openai.com/v1' },
    'my-gpu-box': { displayName: 'My GPU box', baseURL: 'http://127.0.0.1:18177/v1' },
    'my-lan-box': { displayName: 'My LAN box', baseURL: 'http://10.0.0.20:8000/v1' },
  }, {
    providerKinds: { 'my-gpu-box': 'local', 'my-lan-box': 'not-a-kind' },
    localMetricsUrls: { 'my-gpu-box': 'http://10.0.0.20:9100/metrics' },
    openaiAdminKeyEnvs: { 'my-openai-org': 'MY_OPENAI_ADMIN_KEY' },
  })
  const overById = Object.fromEntries(overridden.map((p) => [p.id, p]))
  assert.equal(overById['my-openai-org'].kind, 'openai-api')
  assert.equal(overById['my-openai-org'].usageKeyEnv, 'MY_OPENAI_ADMIN_KEY')
  assert.equal(overById['my-gpu-box'].kind, 'local')
  assert.equal(overById['my-gpu-box'].metricsUrl, 'http://10.0.0.20:9100/metrics')
  // Invalid kind override falls back to automatic classification.
  assert.equal(overById['my-lan-box'].kind, 'local')
  assert.equal(overById['my-lan-box'].metricsUrl, 'http://10.0.0.20:9100/metrics')

  const orOverridden = discoverProviders({
    'my-openrouter': { displayName: 'My OpenRouter', baseURL: 'https://openrouter.ai/api/v1' },
  }, { openrouterManagementKeyEnvs: { 'my-openrouter': 'MY_OPENROUTER_MANAGEMENT_KEY' } })
  assert.equal(orOverridden[0].kind, 'openrouter')
  assert.equal(orOverridden[0].managementKeyEnv, 'MY_OPENROUTER_MANAGEMENT_KEY')
  assert.equal(discoverProviders({ 'my-openrouter': { baseURL: 'https://openrouter.ai/api/v1' } }, { openrouterManagementKeyEnv: 'CUSTOM_OPENROUTER_KEY' })[0].managementKeyEnv, 'CUSTOM_OPENROUTER_KEY')
})

test('normalizeUsagePayload validates and clamps percentages and ISO dates', () => {
  const result = normalizeUsagePayload({
    usage: {
      rolling: { status: 'ok', percent: 30, resetsAt: '2026-12-23T01:00:00.000Z' },
      weekly: { status: 'rate-limited', percent: 105, resetsAt: '2026-12-28T00:00:00.000Z' },
      monthly: { status: 'ok', percent: -4, resetsAt: 'invalid-date' },
    },
  })
  assert.deepEqual(result, {
    rolling: { status: 'ok', percent: 30, resetsAt: '2026-12-23T01:00:00.000Z' },
    weekly: { status: 'rate-limited', percent: 100, resetsAt: '2026-12-28T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 0, resetsAt: null },
  })
  assert.throws(() => normalizeUsagePayload({}), /missing the "usage" field/i)
})

test('fetchProviderUsage handles 200, 401, 403 EntitlementError, missing key, malformed JSON, timeout, and secret redaction', async () => {
  const provider = {
    id: 'opencode-go',
    displayName: 'OpenCode Go',
    apiKeyEnv: 'OPENCODE_GO_API_KEY',
    usageUrl: DEFAULT_USAGE_URL,
  }

  const missing = await fetchProviderUsage({ provider, apiKey: '' })
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'MISSING_CREDENTIAL')

  let capturedHeaders = null
  const okRes = await fetchProviderUsage({
    provider,
    apiKey: 'sk-go-secret-1234',
    fetchImpl: async (_url, opts) => {
      capturedHeaders = opts.headers
      return jsonResponse({
        usage: {
          rolling: { status: 'ok', percent: 25, resetsAt: '2026-12-23T01:00:00.000Z' },
          weekly: { status: 'ok', percent: 40, resetsAt: '2026-12-28T00:00:00.000Z' },
          monthly: { status: 'ok', percent: 15, resetsAt: '2027-01-01T00:00:00.000Z' },
        },
      })
    },
  })
  assert.equal(okRes.ok, true)
  assert.equal(okRes.usage.rolling.percent, 25)
  assert.equal(capturedHeaders.Authorization, 'Bearer sk-go-secret-1234')

  const forbidden = await fetchProviderUsage({
    provider,
    apiKey: 'sk-go-secret-1234',
    fetchImpl: async () => jsonResponse({
      type: 'error',
      error: { type: 'EntitlementError', message: 'OpenCode Go subscription required.' },
    }, 403),
  })
  assert.equal(forbidden.ok, false)
  assert.equal(forbidden.statusCode, 403)
  assert.equal(forbidden.code, 'EntitlementError')
  assert.equal(forbidden.error, 'OpenCode Go subscription required.')

  const unauth = await fetchProviderUsage({
    provider,
    apiKey: 'sk-go-secret-1234',
    fetchImpl: async () => jsonResponse('Unauthorized', 401),
  })
  assert.equal(unauth.ok, false)
  assert.equal(unauth.statusCode, 401)
  assert.equal(unauth.code, 'UNAUTHORIZED')

  const badBody = await fetchProviderUsage({
    provider,
    apiKey: 'sk-go-secret-1234',
    fetchImpl: async () => jsonResponse('<html>bad gateway</html>'),
  })
  assert.equal(badBody.ok, false)
  assert.equal(badBody.code, 'INVALID_RESPONSE')

  const netErr = await fetchProviderUsage({
    provider,
    apiKey: 'sk-super-secret-token',
    fetchImpl: async () => { throw new Error('Failed request with token sk-super-secret-token') },
  })
  assert.equal(netErr.ok, false)
  assert.equal(netErr.code, 'NETWORK_ERROR')
  assert.equal(netErr.error.includes('sk-super-secret-token'), false)
  assert.equal(netErr.error.includes('[REDACTED]'), true)

  const timedOut = await fetchProviderUsage({
    provider,
    apiKey: 'sk-go-secret-1234',
    timeoutMs: 25,
    fetchImpl: async (_url, opts) => new Promise((_resolve, reject) => {
      opts.signal.addEventListener('abort', () => reject(opts.signal.reason))
    }),
  })
  assert.equal(timedOut.ok, false)
  assert.equal(timedOut.code, 'TIMEOUT')
})

test('queryOpenCodeGo maps windows into unified meters', async () => {
  const provider = { id: 'opencode-main', displayName: 'OpenCode подписка Main', kind: 'opencode-go', apiKeyEnv: 'OPENCODE_Main_API_KEY', usageUrl: DEFAULT_USAGE_URL }
  const result = await queryOpenCodeGo(provider, {
    apiKey: 'sk-test-key',
    fetchImpl: async () => jsonResponse({
      usage: {
        rolling: { status: 'ok', percent: 13, resetsAt: '2026-12-23T01:00:00.000Z' },
        weekly: { status: 'ok', percent: 91, resetsAt: '2026-12-28T00:00:00.000Z' },
        monthly: { status: 'rate-limited', percent: 100, resetsAt: '2027-01-08T00:00:00.000Z' },
      },
    }),
  })
  assert.equal(result.ok, true)
  assert.equal(result.kind, 'opencode-go')
  assert.deepEqual(result.meters.map((m) => [m.id, m.labelKey, m.percent, m.status]), [
    ['rolling', 'rolling', 13, 'ok'],
    ['weekly', 'weekly', 91, 'ok'],
    ['monthly', 'monthly', 100, 'rate-limited'],
  ])
  assert.equal(result.plan, null)
})

test('OpenCode Go plan lookup distinguishes Go / Go Plus / Go Teams and never breaks quota reporting', async () => {
  assert.equal(opencodeGoPlanName('go'), 'Go')
  assert.equal(opencodeGoPlanName('go-plus'), 'Go Plus')
  assert.equal(opencodeGoPlanName('go_plus'), 'Go Plus')
  assert.equal(opencodeGoPlanName('go-teams'), 'Go Teams')
  assert.equal(opencodeGoPlanName('goplus'), 'Go Plus')
  assert.equal(opencodeGoPlanName('future-plan'), 'future-plan')
  assert.equal(opencodeGoPlanName(''), null)
  assert.equal(opencodeGoPlanName(null), null)

  const usageBody = {
    usage: {
      rolling: { status: 'ok', percent: 13, resetsAt: '2026-12-23T01:00:00.000Z' },
      weekly: { status: 'ok', percent: 91, resetsAt: '2026-12-28T00:00:00.000Z' },
      monthly: { status: 'rate-limited', percent: 100, resetsAt: '2027-01-08T00:00:00.000Z' },
    },
  }
  const provider = {
    id: 'opencode-main', displayName: 'OpenCode подписка Main', kind: 'opencode-go',
    usageUrl: DEFAULT_USAGE_URL, planUrl: 'https://opencode.ai/console/api/go/status',
  }
  const seen = []
  const plus = await queryOpenCodeGo(provider, {
    apiKey: 'oc_sk_test_secret',
    fetchImpl: async (url, init) => {
      seen.push(String(url))
      assert.equal(init.headers.Authorization, 'Bearer oc_sk_test_secret')
      if (String(url).endsWith('/console/api/go/status')) return jsonResponse({ product: 'go-plus', subscriberUserId: 'private-user-id' })
      assert.equal(String(url), DEFAULT_USAGE_URL)
      return jsonResponse(usageBody)
    },
  })
  assert.equal(plus.ok, true)
  assert.equal(plus.plan, 'Go Plus')
  assert.equal(seen.length, 2)
  assert.equal(JSON.stringify(plus).includes('private-user-id'), false)
  const ruText = formatUsageText({ providers: [plus], configuredIds: [provider.id] }, { locale: 'ru' })
  assert.match(ruText, /Тариф\/статус: Go Plus/)
  assert.match(ruText, /Неделя: 91%/)
  const enText = formatUsageText({ providers: [plus], configuredIds: [provider.id] }, { locale: 'en' })
  assert.match(enText, /Plan\/status: Go Plus/)

  for (const [product, expected] of [['go', 'Go'], ['go-teams', 'Go Teams']]) {
    const res = await queryOpenCodeGo(provider, {
      apiKey: 'oc_sk_test_secret',
      fetchImpl: async (url) => jsonResponse(String(url).endsWith('/status') ? { product } : usageBody),
    })
    assert.equal(res.ok, true)
    assert.equal(res.plan, expected)
  }

  // Plan endpoint denied/throwing: quotas still succeed, plan is simply omitted.
  for (const planResponse of [jsonResponse({ error: 'forbidden' }, 403), null]) {
    const res = await queryOpenCodeGo(provider, {
      apiKey: 'oc_sk_test_secret',
      fetchImpl: async (url) => {
        if (String(url).endsWith('/status')) {
          if (planResponse === null) throw new Error('network down with oc_sk_test_secret')
          return planResponse
        }
        return jsonResponse(usageBody)
      },
    })
    assert.equal(res.ok, true)
    assert.equal(res.plan, null)
    assert.equal(res.meters.length, 3)
    assert.equal(JSON.stringify(res).includes('oc_sk_test_secret'), false)
  }

  // Without a planUrl only the usage endpoint is called (legacy/custom gateway).
  let calls = 0
  const noPlan = await queryOpenCodeGo({ ...provider, planUrl: null }, {
    apiKey: 'oc_sk_test_secret',
    fetchImpl: async () => { calls += 1; return jsonResponse(usageBody) },
  })
  assert.equal(noPlan.plan, null)
  assert.equal(calls, 1)
})

test('queryNanoGpt combines subscription quotas, cash balance, and 30-day usage', async () => {
  const provider = {
    id: 'nanogpt', displayName: 'NanoGPT', kind: 'nanogpt', apiKeyEnv: 'NANOGPT_API_KEY',
    baseURL: 'https://api.nano-gpt.com/api/v1legacy',
  }
  let calls = 0
  const fetchImpl = async (url) => {
    calls += 1
    if (url.endsWith('/api/subscription/v1/usage')) {
      return jsonResponse({
        active: true,
        state: 'active',
        limits: { weeklyInputTokens: 60000000, dailyInputTokens: null, dailyImages: 100 },
        weeklyInputTokens: { used: 15000000, remaining: 45000000, percentUsed: 0.25, resetAt: 1798416000000 },
        dailyInputTokens: null,
        dailyImages: { used: 25, remaining: 75, percentUsed: 0.25, resetAt: 1798416000000 },
        routing: { recommendedMode: 'subscription' },
      })
    }
    if (url.endsWith('/api/check-balance')) {
      return jsonResponse({ usd_balance: '1.25', usd_spendable_balance: '1.25', usd_pending_usage: 0.1 })
    }
    if (url.includes('/api/v1/usage')) {
      return jsonResponse({ totals: { requests: 12, costUsd: 0.5, netCostUsd: 0.42, totalTokens: 123456 } })
    }
    throw new Error('unexpected url ' + url)
  }
  const result = await queryNanoGpt(provider, { apiKey: 'sk-nano-test', fetchImpl, now: () => 1700000000000 })
  assert.equal(result.ok, true)
  assert.equal(result.kind, 'nanogpt')
  assert.equal(result.plan, 'active')
  assert.deepEqual(result.meters.map((m) => [m.id, m.labelKey, m.percent, m.status]), [
    ['weeklyInputTokens', 'weeklyInputTokens', 25, 'ok'],
    ['dailyImages', 'dailyImages', 25, 'ok'],
  ])
  assert.deepEqual(result.balances, [{ id: 'usd', currency: 'USD', amount: 1.25 }])
  const stats = Object.fromEntries(result.stats.map((s) => [s.id, s]))
  assert.equal(stats.spend30d.amount, 0.42)
  assert.equal(stats.requests30d.count, 12)
  assert.equal(stats.tokens30d.count, 123456)
  assert.equal(stats.pendingUsd.amount, 0.1)
  assert.equal(calls, 3)
})

test('queryNanoGpt clamps over-limit quotas, skips degraded windows, and tolerates partial failures', async () => {
  const provider = { id: 'nanogpt', displayName: 'NanoGPT', kind: 'nanogpt', apiKeyEnv: 'NANOGPT_API_KEY' }
  const fetchImpl = async (url) => {
    if (url.endsWith('/api/subscription/v1/usage')) {
      return jsonResponse({
        active: true,
        state: 'grace',
        weeklyInputTokens: { used: 120, remaining: 0, percentUsed: 1.2, resetAt: 1798416000000 },
        dailyInputTokens: { used: null, remaining: null, percentUsed: null, resetAt: null, degraded: true },
        dailyImages: { used: 0, remaining: 100, percentUsed: 0, resetAt: 1798416000000 },
      })
    }
    if (url.endsWith('/api/check-balance')) throw new Error('balance down')
    if (url.includes('/api/v1/usage')) return jsonResponse('down', 503)
    throw new Error('unexpected url')
  }
  const result = await queryNanoGpt(provider, { apiKey: 'sk-nano-test', fetchImpl })
  assert.equal(result.ok, true)
  assert.equal(result.plan, 'grace')
  assert.deepEqual(result.meters.map((m) => [m.id, m.percent, m.status]), [
    ['weeklyInputTokens', 100, 'rate-limited'],
    ['dailyImages', 0, 'ok'],
  ])
  assert.deepEqual(result.balances, [])

  const allFail = await queryNanoGpt(provider, { apiKey: 'sk-nano-test', fetchImpl: async () => jsonResponse({ error: { message: 'bad key' } }, 401) })
  assert.equal(allFail.ok, false)
  assert.equal(allFail.statusCode, 401)
  assert.equal(allFail.code, 'UNAUTHORIZED')

  const missing = await queryNanoGpt(provider, { apiKey: '' })
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'MISSING_CREDENTIAL')
})

test('queryCodex maps ChatGPT Codex usage windows, plan, and credits', async () => {
  const provider = { id: 'openai-codex', displayName: 'OpenAI подписка', kind: 'openai-codex' }
  const result = await queryCodex(provider, {
    grant: { accessToken: 'dummy-access', accountId: 'acct-1' },
    now: () => 1700000000000,
    fetchImpl: async (url, opts) => {
      assert.equal(url, 'https://chatgpt.com/backend-api/wham/usage')
      assert.equal(opts.headers.Authorization, 'Bearer dummy-access')
      assert.equal(opts.headers['ChatGPT-Account-Id'], 'acct-1')
      return jsonResponse({
        plan_type: 'pro',
        rate_limit: {
          allowed: false,
          limit_reached: true,
          primary_window: { used_percent: 100, limit_window_seconds: 604800, reset_at: 1798325126 },
          secondary_window: { used_percent: 37, limit_window_seconds: 18000, reset_at: 1798327900 },
        },
        credits: { has_credits: true, unlimited: false, balance: '3573.9076620001', overage_limit_reached: false },
      })
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.plan, 'pro')
  assert.deepEqual(result.meters.map((m) => [m.id, m.labelKey, m.percent, m.status]), [
    ['codex:primary', 'weekly', 100, 'rate-limited'],
    ['codex:secondary', 'rolling', 37, 'ok'],
  ])
  assert.equal(result.meters[0].resetsAt, new Date(1798325126 * 1000).toISOString())
  assert.deepEqual(result.balances, [{ id: 'credits', currency: 'credits', amount: 3573.9076620001, unlimited: false }])

  const missing = await queryCodex(provider, {})
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'MISSING_CREDENTIAL')

  const unauthorized = await queryCodex(provider, {
    grant: { accessToken: 'expired' },
    fetchImpl: async () => jsonResponse({ error: { message: 'Unauthorized' } }, 401),
  })
  assert.equal(unauthorized.ok, false)
  assert.equal(unauthorized.statusCode, 401)
  assert.equal(unauthorized.code, 'UNAUTHORIZED')
})

test('queryRouterAi combines credits balance, monthly spend, and optional cap', async () => {
  const provider = { id: 'routerai', displayName: 'RouterAI RU', kind: 'routerai', apiKeyEnv: 'ROUTERAI_API_KEY', baseURL: 'https://routerai.ru/api/v1' }
  const fetchImpl = async (url) => {
    if (url === 'https://routerai.ru/api/v1/credits') return jsonResponse({ data: { credits: 100.20883362233577 } })
    if (url === 'https://routerai.ru/api/v1/key') {
      return jsonResponse({ data: { usage: 0.1, usage_monthly: 0.044297620159, limit: 0, limit_reset: 'monthly', limit_remaining: -0.044297620159, disabled: false } })
    }
    throw new Error('unexpected url ' + url)
  }
  const result = await queryRouterAi(provider, { apiKey: 'sk-router', fetchImpl })
  assert.equal(result.ok, true)
  assert.equal(result.kind, 'routerai')
  assert.deepEqual(result.balances, [{ id: 'rub', currency: 'RUB', amount: 100.20883362233577 }])
  assert.deepEqual(result.meters, [])
  const stats = Object.fromEntries(result.stats.map((s) => [s.id, s]))
  assert.equal(stats.monthlySpend.amount, 0.044297620159)
  assert.equal(stats.monthlyLimit.amount, 0)

  const cappedFetch = async (url) => {
    if (url.endsWith('/credits')) return jsonResponse({ data: { credits: 10 } })
    return jsonResponse({ data: { usage_monthly: 5, limit: 20, limit_reset: 'monthly', disabled: false } })
  }
  const capped = await queryRouterAi(provider, { apiKey: 'sk-router', fetchImpl: cappedFetch })
  assert.equal(capped.ok, true)
  assert.deepEqual(capped.meters.map((m) => [m.id, m.labelKey, m.percent, m.status]), [
    ['routerai-limit', 'monthlyLimit', 25, 'ok'],
  ])
  assert.equal(capped.stats.some((s) => s.id === 'monthlyLimit'), false)

  const missing = await queryRouterAi(provider, { apiKey: '' })
  assert.equal(missing.code, 'MISSING_CREDENTIAL')
})

test('queryOpenRouter reports account credits and separates the management key from the inference key', async () => {
  const provider = {
    id: 'openrouter', displayName: 'OpenRouter', kind: 'openrouter',
    apiKeyEnv: 'OPENROUTER_API_KEY', managementKeyEnv: 'OPENROUTER_MANAGEMENT_API_KEY',
    baseURL: 'https://openrouter.ai/api/v1',
  }
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push([url, init.headers.Authorization])
    if (url === 'https://openrouter.ai/api/v1/credits') return jsonResponse({ data: { total_credits: 20, total_usage: 17.533960975 } })
    if (url === 'https://openrouter.ai/api/v1/key') return jsonResponse({ data: { usage: 0, limit: null, limit_reset: null } })
    throw new Error('unexpected url ' + url)
  }
  const result = await queryOpenRouter(provider, { apiKey: 'sk-or-api', managementKey: 'sk-or-mgmt', fetchImpl })
  assert.equal(result.ok, true)
  assert.equal(result.kind, 'openrouter')
  assert.equal(result.balances.length, 1)
  assert.equal(result.balances[0].currency, 'USD')
  assert.equal(result.balances[0].amount, 20 - 17.533960975)
  assert.deepEqual(result.stats, [
    { id: 'totalCredits', amount: 20, currency: 'USD' },
    { id: 'totalUsage', amount: 17.533960975, currency: 'USD' },
  ])
  assert.deepEqual(result.meters, [])
  assert.deepEqual(calls.sort(), [
    ['https://openrouter.ai/api/v1/credits', 'Bearer sk-or-mgmt'],
    ['https://openrouter.ai/api/v1/key', 'Bearer sk-or-api'],
  ])

  // OpenRouter accepts the inference key on /credits too, so no separate
  // management key is required.
  calls.length = 0
  const noManagement = await queryOpenRouter(provider, { apiKey: 'sk-or-api', fetchImpl })
  assert.equal(noManagement.ok, true)
  assert.equal(calls.every(([, auth]) => auth === 'Bearer sk-or-api'), true)

  // If a dedicated management key is rejected, fall back to the inference key.
  const fallbackCalls = []
  const fallbackFetch = async (url, init) => {
    fallbackCalls.push([url, init.headers.Authorization])
    if (url.endsWith('/credits')) {
      if (init.headers.Authorization === 'Bearer sk-or-mgmt') return jsonResponse({ error: { message: 'Unauthorized' } }, 401)
      return jsonResponse({ data: { total_credits: 20, total_usage: 17.533960975 } })
    }
    if (url.endsWith('/key')) return jsonResponse({ data: { usage: 0, limit: null } })
    throw new Error('unexpected url ' + url)
  }
  const fallback = await queryOpenRouter(provider, { apiKey: 'sk-or-api', managementKey: 'sk-or-mgmt', fetchImpl: fallbackFetch })
  assert.equal(fallback.ok, true)
  assert.equal(fallbackCalls.filter(([url]) => url.endsWith('/credits')).length, 2)
  assert.equal(fallbackCalls.filter(([url]) => url.endsWith('/key')).length, 1)

  const missing = await queryOpenRouter(provider, { apiKey: '' })
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'MISSING_CREDENTIAL')
})

async function openRouterSnapshot(data) {
  return queryOpenRouter({ id: 'openrouter', kind: 'openrouter', displayName: 'OpenRouter' }, {
    apiKey: 'test-key',
    fetchImpl: async (url) => jsonResponse({ data: url.endsWith('/credits')
      ? { total_credits: 10, total_usage: 11.25 } : data }),
  })
}

test('OpenRouter preserves negative account credit independently of the key cap', async () => {
  const result = await openRouterSnapshot({ limit: null })
  assert.equal(result.balances[0].amount, -1.25)
})

test('OpenRouter honors remaining credit and active windows, not lifetime usage', async () => {
  for (const [data, expected] of [
    [{ limit: 500, limit_reset: 'weekly', limit_remaining: 406.5434, usage: 420.01 }, 19],
    [{ limit_reset: 'daily', usage_daily: 2, usage: 80 }, 20],
    [{ limit_reset: 'weekly', usage_weekly: 4, usage: 80 }, 40],
    [{ limit_reset: 'monthly', usage_monthly: 3, include_byok_in_limit: true, byok_usage_monthly: 2 }, 50],
    [{ limit_remaining: '0', usage: 1 }, 100],
    [{ usage: 2 }, 20],
    [{ limit_reset: 'daily', usage: 50 }, undefined],
    [{}, undefined],
  ]) {
    const result = await openRouterSnapshot({ limit: 10, ...data })
    assert.equal(result.meters[0]?.percent, expected, JSON.stringify(data))
  }
})

test('OpenRouter does not signal exhaustion while credit remains', async () => {
  const result = await openRouterSnapshot({ limit: 10, usage: 9.99, limit_remaining: 0.01 })
  assert.equal(result.meters[0].percent, 99)
  assert.equal(result.meters[0].status, 'ok')
})

test('queryOpenRouter maps a per-key spend cap and reports invalid or unauthorized responses', async () => {
  const provider = {
    id: 'openrouter', displayName: 'OpenRouter', kind: 'openrouter',
    apiKeyEnv: 'OPENROUTER_API_KEY', baseURL: 'https://openrouter.ai/api/v1',
  }
  const cappedFetch = async (url) => {
    if (url.endsWith('/credits')) return jsonResponse({ data: { total_credits: 20, total_usage: 17.5 } })
    return jsonResponse({ data: { usage_monthly: 5, limit: 20, limit_reset: 'monthly' } })
  }
  const capped = await queryOpenRouter(provider, { apiKey: 'sk-or-api', fetchImpl: cappedFetch })
  assert.equal(capped.ok, true)
  assert.deepEqual(capped.meters.map((m) => [m.id, m.labelKey, m.percent, m.status]), [
    ['openrouter-limit', 'monthlyLimit', 25, 'ok'],
  ])

  const dailyFetch = async (url) => {
    if (url.endsWith('/credits')) return jsonResponse({ data: { total_credits: 5, total_usage: 1 } })
    return jsonResponse({ data: { usage_daily: 1, limit: 4, limit_reset: 'daily' } })
  }
  const daily = await queryOpenRouter(provider, { apiKey: 'sk-or-api', fetchImpl: dailyFetch })
  assert.equal(daily.meters[0].labelKey, 'daily')

  const invalid = await queryOpenRouter(provider, { apiKey: 'sk-or-api', fetchImpl: async () => jsonResponse({ data: {} }) })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.code, 'INVALID_RESPONSE')

  const unauthorized = await queryOpenRouter(provider, { apiKey: 'sk-or-api', fetchImpl: async () => jsonResponse({ error: { message: 'Invalid API key' } }, 401) })
  assert.equal(unauthorized.ok, false)
  assert.equal(unauthorized.code, 'UNAUTHORIZED')
  assert.equal(unauthorized.statusCode, 401)
})

test('queryAntigravity converts remainingFraction into used meters, supports groups, and reports missing account', async () => {
  const provider = { id: 'antigravity-cpa', displayName: 'Antigravity Gemini (CPA подписка)', kind: 'antigravity' }
  const account = { accessToken: 'dummy-google-token', projectId: 'proj-123' }
  let capturedBody = null
  const calledUrls = []
  const result = await queryAntigravity(provider, {
    account,
    fetchImpl: async (url, opts) => {
      calledUrls.push(url)
      assert.equal(opts.method, 'POST')
      assert.equal(opts.headers.Authorization, 'Bearer dummy-google-token')
      const parsedBody = JSON.parse(opts.body)
      if (url.endsWith('loadCodeAssist')) {
        assert.deepEqual(parsedBody, { metadata: { ideType: 'ANTIGRAVITY' } })
        return jsonResponse({
          currentTier: { id: 'free-tier', name: 'Antigravity' },
          paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' },
        })
      }
      capturedBody = parsedBody
      if (url.endsWith('retrieveUserQuotaSummary')) {
        return jsonResponse({
          groups: [{
            displayName: 'Claude and GPT models',
            buckets: [
              { bucketId: '3p-weekly', window: 'weekly', resetTime: '2026-12-29T19:27:13Z', remainingFraction: 0.5 },
              { bucketId: '3p-5h', window: '5h', remainingFraction: 1 },
            ],
          }],
        })
      }
      if (url.endsWith('retrieveUserQuota')) {
        return jsonResponse({
          buckets: [
            { modelId: 'claude-opus-5-5-high', tokenType: 'WTUS', remainingFraction: 1, resetTime: '2026-12-23T17:56:11Z' },
            { modelId: 'gemini-2.5-flash', tokenType: 'WTUS', remainingFraction: 0.9498, resetTime: '2026-12-23T16:46:40Z' },
            { modelId: 'gemini-3.8-flash-tiered', tokenType: 'WTUS', remainingFraction: 0.5, resetTime: '2026-12-23T16:46:40Z' },
            { modelId: 'tab_flash_lite_preview', tokenType: 'WTUS', remainingFraction: 1 },
          ],
        })
      }
      throw new Error('unexpected url ' + url)
    },
  })
  assert.deepEqual(capturedBody, { project: 'proj-123' })
  assert.equal(result.ok, true)
  assert.equal(result.plan, 'Google AI Pro')
  assert.deepEqual(calledUrls.sort(), [
    'https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist',
    'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota',
    'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary',
  ])
  assert.deepEqual(result.meters, [
    { id: '3p-weekly', labelKey: 'weekly', group: 'Claude and GPT models', percent: 50, status: 'ok', resetsAt: '2026-12-29T19:27:13.000Z' },
    { id: '3p-5h', labelKey: 'rolling', group: 'Claude and GPT models', percent: 0, status: 'ok', resetsAt: null },
    { id: 'model:gemini-2.5-flash:WTUS', labelKey: 'geminiModel', label: 'gemini-2.5-flash', percent: 5, status: 'ok', resetsAt: '2026-12-23T16:46:40.000Z' },
    { id: 'model:gemini-3.8-flash-tiered:WTUS', labelKey: 'geminiModel', label: 'gemini-3.8-flash-tiered', percent: 50, status: 'ok', resetsAt: '2026-12-23T16:46:40.000Z' },
  ])

  const multi = await queryAntigravity(provider, {
    account,
    fetchImpl: async () => jsonResponse({
      groups: [
        { displayName: 'Group A', buckets: [{ bucketId: 'a1', window: 'weekly', remainingFraction: 0.1 }] },
        { displayName: 'Group B', buckets: [{ bucketId: 'b1', window: '5h', remainingFraction: 0.05 }] },
      ],
    }),
  })
  assert.equal(multi.meters.length, 2)
  assert.equal(multi.meters[0].group, 'Group A')
  assert.equal(multi.meters[0].percent, 90)
  assert.equal(multi.meters[0].status, 'ok')
  assert.equal(multi.meters[1].percent, 95)
  assert.equal(multi.meters[1].status, 'ok')

  const full = await queryAntigravity(provider, {
    account,
    fetchImpl: async () => jsonResponse({ groups: [{ buckets: [{ bucketId: 'x', window: 'weekly', remainingFraction: 0 }] }] }),
  })
  assert.equal(full.meters[0].percent, 100)
  assert.equal(full.meters[0].status, 'rate-limited')

  const missing = await queryAntigravity(provider, {})
  assert.equal(missing.ok, false)
  assert.equal(missing.code, 'MISSING_CREDENTIAL')
})

test('Antigravity Gemini models remain available when only one quota endpoint succeeds', async () => {
  const provider = { id: 'antigravity-cpa', displayName: 'Antigravity', kind: 'antigravity' }
  const account = { accessToken: 'token', projectId: 'proj' }
  const summaryOnly = await queryAntigravity(provider, {
    account,
    fetchImpl: async (url) => {
      if (url.endsWith('retrieveUserQuotaSummary')) return jsonResponse({ groups: [{ displayName: 'GPT', buckets: [{ bucketId: 'w', window: 'weekly', remainingFraction: 0.9 }] }] })
      return jsonResponse({ error: { message: 'model buckets denied' } }, 403)
    },
  })
  assert.equal(summaryOnly.ok, true)
  assert.equal(summaryOnly.meters.length, 1)
  assert.equal(summaryOnly.meters[0].percent, 10)

  const geminiOnly = await queryAntigravity(provider, {
    account,
    fetchImpl: async (url) => {
      if (url.endsWith('retrieveUserQuotaSummary')) return jsonResponse({ error: { message: 'summary down' } }, 503)
      return jsonResponse({ buckets: [{ modelId: 'gemini-3-flash', remainingFraction: 0.8, resetTime: '2026-12-23T17:00:00Z', tokenType: 'WTUS' }] })
    },
  })
  assert.equal(geminiOnly.ok, true)
  assert.equal(geminiOnly.meters.length, 1)
  assert.equal(geminiOnly.meters[0].label, 'gemini-3-flash')
  assert.equal(geminiOnly.meters[0].percent, 20)
  assert.equal(geminiOnly.meters[0].labelKey, 'geminiModel')

  const bothFail = await queryAntigravity(provider, {
    account,
    fetchImpl: async () => jsonResponse({ error: { message: 'nope' } }, 401),
  })
  assert.equal(bothFail.ok, false)
  assert.equal(bothFail.statusCode, 401)
  assert.equal(bothFail.code, 'UNAUTHORIZED')

  const emptyOk = await queryAntigravity(provider, {
    account,
    fetchImpl: async (url) => jsonResponse(url.endsWith('retrieveUserQuotaSummary') ? { groups: [] } : { buckets: [] }),
  })
  assert.equal(emptyOk.ok, false)
  assert.equal(emptyOk.statusCode, 200)
  assert.equal(emptyOk.code, 'INVALID_RESPONSE')
  assert.doesNotMatch(emptyOk.error, /HTTP 200/)
})

test('local metrics parser reads GPU, VRAM, RAM, load and model details; resolveLocalMetricsUrl maps hosts', async () => {
  const sample = [
    '# HELP black_gpu_memory_used_bytes test',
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
    'black_gpu_memory_component_bytes{component="free",gpu="0",name="Tesla P40",uuid="GPU-a"} 0',
    'node_memory_MemTotal_bytes 1.9793014784e+11',
    'node_memory_MemAvailable_bytes 1.61492422656e+11',
    'node_memory_MemFree_bytes 7.753965568e+09',
    'node_load1 0.23',
    'node_load5 0.29',
    'node_load15 0.27',
    'node_uname_info{nodename="gpu-node-1",release="6.8.0"} 1',
    'node_cpu_seconds_total{cpu="0",mode="idle"} 12345',
  ].join('\n')
  const server = parseNodeExporterServerMetrics(sample, { metricsUrl: 'http://10.0.0.10:9100/metrics', nowMs: 1700000000000 })
  assert.equal(server.name, 'gpu-node-1')
  assert.equal(server.host, '10.0.0.10')
  assert.equal(server.exporterOk, true)
  assert.equal(server.loadedModels.length, 1)
  assert.equal(server.loadedModels[0], 'example-model-7b-instruct-q4')
  assert.deepEqual(server.gpus.map((g) => [g.index, g.name, g.memoryUsedBytes, g.memoryTotalBytes, g.memoryPercent, g.utilizationPercent, g.temperatureC]), [
    ['0', 'Tesla P40', 6128926720, 25769803776, 24, 0, 50],
    ['1', 'Tesla P40', 15354298368, 25769803776, 60, 7, 40],
  ])
  assert.equal(server.gpus[0].powerWatts, 49.51)
  assert.equal(server.gpus[0].powerCapWatts, 125)
  assert.equal(server.ram.totalBytes, 197930147840)
  assert.equal(server.ram.availableBytes, 161492422656)
  assert.equal(server.ram.usedBytes, 36437725184)
  assert.equal(server.ram.percent, 18)
  assert.deepEqual(server.load, { load1: 0.23, load5: 0.29, load15: 0.27 })
  assert.equal(server.sampledAt, new Date(1798030496658.9746).toISOString())

  assert.equal(resolveLocalMetricsUrl('local-llm-lan', 'http://10.0.0.10:8000/v1', {}), 'http://10.0.0.10:9100/metrics')
  assert.equal(resolveLocalMetricsUrl('local-llm-ssh', 'http://127.0.0.1:18177/v1', {}), null)
  assert.equal(resolveLocalMetricsUrl('local-llm-ssh', 'http://127.0.0.1:18177/v1', { 'local-llm-ssh': 'http://10.0.0.10:9100/metrics' }), 'http://10.0.0.10:9100/metrics')
  assert.equal(resolveLocalMetricsUrl('local-llm-lan', 'http://10.0.0.10:8000/v1', { 'local-llm-lan': 'http://10.0.0.10:9999/metrics' }), 'http://10.0.0.10:9999/metrics')
  assert.throws(() => parseNodeExporterServerMetrics('# HELP nothing\nnode_cpu_seconds_total 1', { metricsUrl: 'http://host:9100/metrics' }), /neither GPU nor host memory metrics/)

  // Protocol validation rejects unsafe schemes; loopback 127.0.0.2 is excluded from auto-deriving.
  assert.equal(resolveLocalMetricsUrl('x', 'http://127.0.0.2:8000/v1', {}), null)
  assert.equal(resolveLocalMetricsUrl('x', 'http://127.0.0.1:8000/v1', { x: 'file:///etc/passwd' }), null)
  assert.equal(resolveLocalMetricsUrl('x', 'http://127.0.0.1:8000/v1', { x: 'javascript:alert(1)' }), null)
  // TLS on the inference endpoint does not mean TLS on standard node_exporter port 9100.
  assert.equal(resolveLocalMetricsUrl('x', 'https://10.0.0.10:8443/v1', {}), 'http://10.0.0.10:9100/metrics')
  assert.equal(resolveLocalMetricsUrl('x', 'https://10.0.0.10:8443/v1', { x: 'https://10.0.0.10:9443/metrics' }), 'https://10.0.0.10:9443/metrics')

  // CRLF, tab separators, and prototype-pollution labels are parsed safely.
  const crlfMetrics = 'node_memory_MemTotal_bytes\t10737418240\r\nnode_memory_MemAvailable_bytes\t5368709120\r\nblack_gpu_memory_total_bytes{gpu="0",name="GPU \\"A\\"",__proto__="polluted"} 8589934592\r\nblack_gpu_memory_used_bytes{gpu="0"} 2147483648\r\nblack_gpu_utilization_percent{gpu="0"} 150\r\nblack_gpu_temperature_celsius{gpu="0"} -500\r\n'
  const crlfParsed = parseNodeExporterServerMetrics(crlfMetrics, { metricsUrl: 'http://10.0.0.10:9100/metrics' })
  assert.equal(({}).polluted, undefined)
  assert.equal(crlfParsed.ram.percent, 50)
  assert.equal(crlfParsed.gpus[0].name, 'GPU "A"')
  assert.equal(crlfParsed.gpus[0].utilizationPercent, 100)
  assert.equal(crlfParsed.gpus[0].temperatureC, undefined)

  const provider = { id: 'local-llm-lan', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' }
  const ok = await queryLocal(provider, { fetchImpl: async () => jsonResponse(sample) })
  assert.equal(ok.ok, true)
  assert.equal(ok.server.gpus.length, 2)
  const failed = await queryLocal(provider, { fetchImpl: async () => jsonResponse('offline', 503) })
  assert.equal(failed.ok, true)
  assert.equal(failed.serverError.includes('503'), true)
  const noMetrics = await queryLocal({ id: 'local-llm-ssh', kind: 'local' }, {})
  assert.equal(noMetrics.ok, true)
  assert.equal(noMetrics.server, undefined)
  assert.equal(noMetrics.serverError, undefined)

  // Standard nvidia_gpu_exporter metric names.
  const nvidiaText = [
    'nvidia_smi_memory_used_bytes{gpu="0",model="RTX 4090"} 1.5e9',
    'nvidia_smi_memory_total_bytes{gpu="0",model="RTX 4090"} 24e9',
    'nvidia_smi_utilization_gpu_ratio{gpu="0",model="RTX 4090"} 0.25',
    'nvidia_smi_temperature_gpu{gpu="0",model="RTX 4090"} 55',
    'nvidia_smi_power_draw_watts{gpu="0",model="RTX 4090"} 120',
    'nvidia_smi_power_limit_watts{gpu="0",model="RTX 4090"} 450',
    'node_memory_MemTotal_bytes 32e9',
    'node_memory_MemAvailable_bytes 16e9',
    'node_load1 0.5',
    'node_uname_info{nodename="workstation-1"} 1',
  ].join('\n')
  const nvidia = parseNodeExporterServerMetrics(nvidiaText, { metricsUrl: 'http://10.0.0.10:9100/metrics' })
  assert.equal(nvidia.name, 'workstation-1')
  assert.equal(nvidia.ram.percent, 50)
  assert.equal(nvidia.gpus.length, 1)
  assert.deepEqual({
    index: nvidia.gpus[0].index,
    name: nvidia.gpus[0].name,
    memoryPercent: nvidia.gpus[0].memoryPercent,
    utilizationPercent: nvidia.gpus[0].utilizationPercent,
    temperatureC: nvidia.gpus[0].temperatureC,
    powerWatts: nvidia.gpus[0].powerWatts,
    powerCapWatts: nvidia.gpus[0].powerCapWatts,
  }, {
    index: '0', name: 'RTX 4090', memoryPercent: 6, utilizationPercent: 25, temperatureC: 55, powerWatts: 120, powerCapWatts: 450,
  })

  // NVIDIA DCGM exporter uses MiB for framebuffer metrics.
  const dcgmText = [
    'DCGM_FI_DEV_FB_USED{gpu="1",modelName="NVIDIA A100"} 20480',
    'DCGM_FI_DEV_FB_FREE{gpu="1",modelName="NVIDIA A100"} 61440',
    'DCGM_FI_DEV_GPU_UTIL{gpu="1",modelName="NVIDIA A100"} 40',
    'DCGM_FI_DEV_GPU_TEMP{gpu="1",modelName="NVIDIA A100"} 65',
    'DCGM_FI_DEV_POWER_USAGE{gpu="1",modelName="NVIDIA A100"} 250',
    'DCGM_FI_DEV_POWER_MGMT_LIMIT{gpu="1",modelName="NVIDIA A100"} 400',
  ].join('\n')
  const dcgm = parseNodeExporterServerMetrics(dcgmText, { metricsUrl: 'http://10.0.0.10:9400/metrics' })
  assert.equal(dcgm.gpus.length, 1)
  assert.equal(dcgm.gpus[0].index, '1')
  assert.equal(dcgm.gpus[0].name, 'NVIDIA A100')
  assert.equal(dcgm.gpus[0].memoryUsedBytes, 20480 * 1024 * 1024)
  assert.equal(dcgm.gpus[0].memoryTotalBytes, 81920 * 1024 * 1024)
  assert.equal(dcgm.gpus[0].memoryPercent, 25)
  assert.equal(dcgm.gpus[0].utilizationPercent, 40)
  assert.equal(dcgm.gpus[0].temperatureC, 65)
  assert.equal(dcgm.gpus[0].powerWatts, 250)
  assert.equal(dcgm.gpus[0].powerCapWatts, 400)

  // Multiple loaded components are ranked by allocated GPU bytes; only the active (largest) one is displayed.
  const multiModelText = [
    'black_gpu_memory_component_bytes{component="small-model",gpu="0"} 1e9',
    'black_gpu_memory_component_bytes{component="active-model",gpu="0"} 4e9',
    'black_gpu_memory_component_bytes{component="small-model",gpu="1"} 1e9',
    'black_gpu_memory_component_bytes{component="active-model",gpu="1"} 5e9',
    'black_gpu_memory_component_bytes{component="other-model",gpu="0"} 2e9',
    'black_gpu_memory_total_bytes{gpu="0"} 24e9',
    'black_gpu_memory_used_bytes{gpu="0"} 12e9',
    'node_memory_MemTotal_bytes 64e9',
    'node_memory_MemAvailable_bytes 32e9',
    'node_uname_info{nodename="multi-gpu-node"} 1',
  ].join('\n')
  const multi = parseNodeExporterServerMetrics(multiModelText, { metricsUrl: 'http://10.0.0.10:9100/metrics' })
  assert.deepEqual(multi.loadedModels, ['active-model', 'other-model', 'small-model'])
  const localOnly = formatUsageText({
    providers: [{
      id: 'local-a', displayName: 'Local A', kind: 'local', ok: true, server: multi,
      meters: [], balances: [], stats: [],
    }],
    configuredIds: ['local-a'],
  }, { locale: 'en' })
  assert.match(localOnly, /active model: active-model/)
  assert.doesNotMatch(localOnly, /small-model|other-model/)
  const localOnlyRu = formatUsageText({
    providers: [{
      id: 'local-a', displayName: 'Local A', kind: 'local', ok: true, server: multi,
      meters: [], balances: [], stats: [],
    }],
    configuredIds: ['local-a'],
  }, { locale: 'ru' })
  assert.match(localOnlyRu, /активная модель: active-model/)
  assert.doesNotMatch(localOnlyRu, /small-model|other-model/)

  // Unlabeled Prometheus metrics belong to one default GPU, not one GPU per metric line.
  const unlabeled = parseNodeExporterServerMetrics([
    'black_gpu_memory_total_bytes 8e9',
    'black_gpu_memory_used_bytes 2e9',
    'black_gpu_utilization_percent 50',
  ].join('\n'), { metricsUrl: 'http://10.0.0.10:9100/metrics' })
  assert.equal(unlabeled.gpus.length, 1)
  assert.equal(unlabeled.gpus[0].index, '0')
  assert.equal(unlabeled.gpus[0].memoryTotalBytes, 8e9)
  assert.equal(unlabeled.gpus[0].memoryUsedBytes, 2e9)
  assert.equal(unlabeled.gpus[0].memoryPercent, 25)
  assert.equal(unlabeled.gpus[0].utilizationPercent, 50)

  // UUID-only GPU labels keep two GPUs separate and all their metrics grouped correctly.
  const uuidOnly = parseNodeExporterServerMetrics([
    'black_gpu_memory_total_bytes{uuid="GPU-a",name="Tesla P40"} 1e9',
    'black_gpu_memory_used_bytes{uuid="GPU-a",name="Tesla P40"} 5e8',
    'black_gpu_utilization_percent{uuid="GPU-a",name="Tesla P40"} 10',
    'black_gpu_memory_total_bytes{uuid="GPU-b",name="Tesla P40"} 2e9',
    'black_gpu_memory_used_bytes{uuid="GPU-b",name="Tesla P40"} 1.5e9',
    'black_gpu_utilization_percent{uuid="GPU-b",name="Tesla P40"} 20',
  ].join('\n'), { metricsUrl: 'http://10.0.0.10:9100/metrics' })
  assert.equal(uuidOnly.gpus.length, 2)
  assert.deepEqual(uuidOnly.gpus.map((gpu) => [gpu.index, gpu.uuid, gpu.memoryPercent, gpu.utilizationPercent]), [
    ['GPU-a', 'GPU-a', 50, 10],
    ['GPU-b', 'GPU-b', 75, 20],
  ])
})

test('Antigravity summary exposes Gemini weekly and 5h windows without a duplicate standalone Gemini line', async () => {
  const provider = { id: 'antigravity-cpa', displayName: 'Antigravity Gemini (CPA подписка)', kind: 'antigravity' }
  const account = { accessToken: 'token', projectId: 'proj' }
  const result = await queryAntigravity(provider, {
    account,
    userAgent: 'antigravity/hub/2.42.0 custom',
    now: () => Date.parse('2026-12-23T16:20:00Z'),
    fetchImpl: async (url, opts) => {
      assert.equal(opts.headers['User-Agent'], 'antigravity/hub/2.42.0 custom')
      if (url.endsWith('retrieveUserQuotaSummary')) {
        return jsonResponse({
          groups: [
            {
              displayName: 'Gemini Models',
              buckets: [
                { bucketId: 'gemini-weekly', window: 'weekly', resetTime: '2026-12-29T15:04:31Z', remainingFraction: 0.20451646 },
                { bucketId: 'gemini-5h', window: '5h', resetTime: '2026-12-23T16:46:40Z', remainingFraction: 0.3040904 },
              ],
            },
            {
              displayName: 'Claude and GPT models',
              buckets: [
                { bucketId: '3p-weekly', window: 'weekly', resetTime: '2026-12-29T19:27:13Z', remainingFraction: 0.5 },
                { bucketId: '3p-5h', window: '5h', remainingFraction: 1 },
              ],
            },
          ],
        })
      }
      return jsonResponse({ buckets: [{ modelId: 'gemini-3-flash', tokenType: 'WTUS', remainingFraction: 0.3040904, resetTime: '2026-12-23T16:46:40Z' }] })
    },
  })
  assert.equal(result.ok, true)
  assert.equal(result.meters.length, 5) // 4 group windows + 1 per-model detail
  const groupMeters = result.meters.filter((m) => m.labelKey !== 'geminiModel')
  assert.deepEqual(groupMeters.map((m) => [m.group, m.labelKey, m.percent]), [
    ['Gemini Models', 'weekly', 80],
    ['Gemini Models', 'rolling', 70],
    ['Claude and GPT models', 'weekly', 50],
    ['Claude and GPT models', 'rolling', 0],
  ])
  const text = formatUsageText({ providers: [result], configuredIds: ['antigravity-cpa'] }, { locale: 'ru', nowMs: Date.parse('2026-12-23T16:20:00Z') })
  assert.match(text, /Модели Gemini \/ Неделя: 80%/)
  assert.match(text, /Модели Gemini \/ 5ч: 70%/)
  assert.match(text, /Модели Claude и GPT \/ Неделя: 50%/)
  assert.doesNotMatch(text, /Модели Gemini \(1\)/)
  const english = formatUsageText({ providers: [result], configuredIds: ['antigravity-cpa'] }, { locale: 'en', nowMs: Date.parse('2026-12-23T16:20:00Z') })
  assert.match(english, /Gemini models \/ Weekly: 80%/)
  assert.match(english, /Gemini models \/ 5h: 70%/)
  assert.doesNotMatch(english, /Gemini models \(1\)/)
})

test('Antigravity plan labels follow paidTier/currentTier and distinguish Google AI Pro, Plus and Ultra variants', async () => {
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-pro-tier', name: 'Google AI Pro' }, currentTier: { id: 'free-tier', name: 'Antigravity' } }), 'Google AI Pro')
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-ultra-lite-tier', name: 'Google AI Ultra' } }), 'Google AI Ultra 5x')
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-ultra-tier', name: 'Google AI Ultra' } }), 'Google AI Ultra 20x')
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-ultra-tier', name: 'Google AI Ultra 5X' } }), 'Google AI Ultra 5X')
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-plus-tier', name: 'Google AI Plus' } }), 'Google AI Plus')
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-pro-tier', name: '  Google   AI Pro ' } }), 'Google AI Pro')
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-pro-tier' } }), 'Google AI Pro')
  assert.equal(antigravityPlanName({ paidTier: { id: 'g1-ultra-tier' } }), 'Google AI Ultra 20x')
  assert.equal(antigravityPlanName({ currentTier: { id: 'free-tier', name: 'Antigravity' } }), 'Free')
  assert.equal(antigravityPlanName({ currentTier: { id: 'standard-tier', name: 'Gemini Code Assist' } }), 'Paid')
  assert.equal(antigravityPlanName({ currentTier: { id: 'custom-tier', name: 'Custom Plan' } }), 'Custom Plan')
  assert.equal(antigravityPlanName({ paidTier: { id: 'future-tier', name: 'Future Plan' } }), 'Future Plan')
  assert.equal(antigravityPlanName({}), null)
  assert.equal(antigravityPlanName(null), null)

  const provider = { id: 'antigravity-cpa', displayName: 'Antigravity', kind: 'antigravity' }
  const account = { accessToken: 'google-secret-token', projectId: 'proj' }
  const quota = { buckets: [{ modelId: 'gemini-3-flash', tokenType: 'WTUS', remainingFraction: 0.8, resetTime: '2026-12-23T17:00:00Z' }] }
  const baseFetch = async (url) => {
    if (String(url).endsWith('loadCodeAssist')) return jsonResponse({ paidTier: { id: 'g1-ultra-tier', name: 'Google AI Ultra' } })
    if (String(url).endsWith('retrieveUserQuotaSummary')) return jsonResponse({ groups: [{ displayName: 'Gemini Models', buckets: [{ bucketId: 'gemini-weekly', window: 'weekly', remainingFraction: 0.9 }] }] })
    return jsonResponse(quota)
  }
  const result = await queryAntigravity(provider, { account, fetchImpl: baseFetch })
  assert.equal(result.ok, true)
  assert.equal(result.plan, 'Google AI Ultra 20x')
  assert.match(formatUsageText({ providers: [result], configuredIds: [provider.id] }, { locale: 'en' }), /Plan\/status: Google AI Ultra 20x/)

  // Plan failure/denial is optional metadata and must not break quota reporting.
  const withoutPlan = await queryAntigravity(provider, {
    account,
    fetchImpl: async (url) => {
      if (String(url).endsWith('loadCodeAssist')) return jsonResponse({ error: { message: 'denied' } }, 403)
      return baseFetch(url)
    },
  })
  assert.equal(withoutPlan.ok, true)
  assert.equal(withoutPlan.plan, null)
  assert.equal(withoutPlan.meters.length >= 1, true)
  assert.equal(JSON.stringify(withoutPlan).includes('google-secret-token'), false)
})

test('OpenAI API separates a 31-day month from 30 UTC days and rejects partial costs', async () => {
  const now = () => Date.parse('2030-01-31T15:01:00Z')
  const query = has_more => queryOpenAIApi({ id: 'api', kind: 'openai-api' }, { now, apiKey: 'fake',
    fetchImpl: async url => url.endsWith('/spend_limit') ? jsonResponse({}, 404) : jsonResponse({ has_more, data: [1, 2].map(day => ({
      start_time: Date.UTC(2030, 0, day) / 1000, results: [{ amount: { currency: 'usd', value: day } }],
    })) }),
  })
  const result = await query(false)
  assert.deepEqual(result.stats.map(s => [s.id, s.amount]), [['spend30d', 2], ['monthlySpend', 3]])
  assert.equal((await query(true)).code, 'INVALID_RESPONSE')
})

test('OpenAI monthly meter keeps a sub-cent remainder until the enforced limit is reached', async () => {
  const nowMs = Date.parse('2026-12-12T12:00:00Z')
  for (const [amounts, cents, expected, status] of [
    [[9.996], 1000, 99, 'ok'],
    [[10], 1000, 100, 'rate-limited'],
    [[10.004], 1000, 100, 'rate-limited'],
    [[0.1, 0.7], 80, 100, 'rate-limited'],
  ]) {
    const result = await queryOpenAIApi({ id: 'api', kind: 'openai-api' }, {
      apiKey: 'fake', now: () => nowMs,
      fetchImpl: async url => url.endsWith('/spend_limit')
        ? jsonResponse({ object: 'organization.spend_limit', threshold_amount: cents, enforcement: { status: 'enforcing' } })
        : jsonResponse({ data: [{ start_time: nowMs / 1000, results: amounts.map(value => ({ amount: { value, currency: 'usd' } })) }] }),
    })
    assert.equal(result.stats.find(s => s.id === 'monthlySpend').amount, cents / 100)
    assert.equal(result.meters[0].percent, expected)
    assert.equal(result.meters[0].status, status)
    const report = formatUsageText({ providers: [result] }, { locale: 'en', nowMs })
    assert.equal(report.includes('[RATE-LIMITED]'), status === 'rate-limited')
  }
})

test('queryOpenAIApi surfaces 403 missing api.usage.read as NO_PERMISSION', async () => {
  const provider = { id: 'openai-api', displayName: 'OpenAI API', kind: 'openai-api', apiKeyEnv: 'OPENAI_API_KEY', baseURL: 'https://api.openai.com/v1' }
  const denied = await queryOpenAIApi(provider, {
    apiKey: 'sk-krot',
    fetchImpl: async (url) => {
      assert.match(url, /^https:\/\/api\.openai\.com\/v1\/organization\/(costs\?|spend_limit$)/)
      return jsonResponse({ error: { message: 'You have insufficient permissions for this operation. Missing scopes: api.usage.read.' } }, 403)
    },
  })
  assert.equal(denied.ok, false)
  assert.equal(denied.statusCode, 403)
  assert.equal(denied.code, 'NO_PERMISSION')
  assert.match(denied.error, /api\.usage\.read/)

  const nowMs = Date.parse('2026-12-23T18:00:00.000Z')
  let costsUrl = null
  let limitUrl = null
  const allowed = await queryOpenAIApi(provider, {
    apiKey: 'sk-admin',
    now: () => nowMs,
    fetchImpl: async (url) => {
      if (url.includes('/organization/costs?')) {
        costsUrl = url
        return jsonResponse({
          data: [
            { start_time: Date.parse('2026-11-30T00:00:00Z') / 1000, results: [{ amount: { value: 10, currency: 'usd' } }] },
            { start_time: Date.parse('2026-12-01T00:00:00Z') / 1000, results: [{ amount: { value: 50, currency: 'usd' } }] },
            { start_time: Date.parse('2026-12-07T00:00:00Z') / 1000, results: [{ amount: { value: 100, currency: 'usd' } }] },
          ],
        })
      }
      if (url.endsWith('/organization/spend_limit')) {
        limitUrl = url
        return jsonResponse({
          object: 'organization.spend_limit',
          threshold_amount: 40000,
          currency: 'USD',
          interval: 'month',
          enforcement: { status: 'inactive' },
        })
      }
      throw new Error('unexpected fetch ' + url)
    },
  })
  assert.match(costsUrl, /^https:\/\/api\.openai\.com\/v1\/organization\/costs\?start_time=\d+&bucket_width=1d&limit=31$/)
  assert.equal(limitUrl, 'https://api.openai.com/v1/organization/spend_limit')
  assert.equal(allowed.ok, true)
  assert.equal(allowed.statusCode, 200)
  assert.deepEqual(allowed.stats, [
    { id: 'spend30d', amount: 160, currency: 'USD' },
    { id: 'monthlySpend', amount: 150, currency: 'USD' },
    { id: 'spendLimitInactive', flag: true },
  ])
  assert.deepEqual(allowed.meters, [])
  const summaryRu = formatUsageText({ providers: [allowed] }, { locale: 'ru', nowMs })
  assert.match(summaryRu, /Лимит расходов не применяется/)
  assert.doesNotMatch(summaryRu, /250|400|38%/)
  const summaryEn = formatUsageText({ providers: [allowed] }, { locale: 'en', nowMs })
  assert.match(summaryEn, /Spend limit is not enforced/)
  assert.doesNotMatch(summaryEn, /250|400|38%/)


  const over = await queryOpenAIApi(provider, {
    apiKey: 'sk-admin',
    now: () => nowMs,
    fetchImpl: async (url) => {
      if (url.includes('/organization/costs?')) {
        return jsonResponse({ data: [{ results: [{ amount: { value: 500, currency: 'usd' } }] }] })
      }
      return jsonResponse({ object: 'organization.spend_limit', threshold_amount: 40000, enforcement: { status: 'enforcing' } })
    },
  })
  assert.equal(over.ok, true)
  assert.deepEqual(over.stats, [
    { id: 'spend30d', amount: 500, currency: 'USD' },
    { id: 'monthlySpend', amount: 500, currency: 'USD' },
    { id: 'monthlyLimit', amount: 400, currency: 'USD' },
    { id: 'monthlyRemaining', amount: 0, currency: 'USD' },
    { id: 'monthlyOverage', amount: 100, currency: 'USD' },
  ])
  assert.equal(over.meters[0].percent, 100)
  assert.equal(over.meters[0].status, 'rate-limited')

  const noLimit = await queryOpenAIApi(provider, {
    apiKey: 'sk-admin',
    now: () => nowMs,
    fetchImpl: async (url) => {
      if (url.includes('/organization/costs?')) {
        return jsonResponse({ data: [{ results: [{ amount: { value: 1.25 } }, { amount: { value: 0.75 } }] }] })
      }
      return jsonResponse({ error: { message: 'No organization spend limit is configured.' } }, 404)
    },
  })
  assert.equal(noLimit.ok, true)
  assert.deepEqual(noLimit.stats, [
    { id: 'spend30d', amount: 2, currency: 'USD' },
    { id: 'monthlySpend', amount: 2, currency: 'USD' },
  ])
  assert.equal(noLimit.meters.length, 0)

  const missing = await queryOpenAIApi(provider, { apiKey: '' })
  assert.equal(missing.code, 'MISSING_CREDENTIAL')

  // Zero spend on Jan 1 (empty results arrays) still reports $0.00 spend and the configured monthly limit.
  const jan1 = Date.parse('2027-01-01T00:05:00.000Z')
  const zeroMonth = await queryOpenAIApi(provider, {
    apiKey: 'sk-admin',
    now: () => jan1,
    fetchImpl: async (url) => {
      if (url.includes('/organization/costs?')) {
        return jsonResponse({ data: [{ start_time: jan1 / 1000, results: [] }] })
      }
      return jsonResponse({ object: 'organization.spend_limit', threshold_amount: 40000, currency: 'USD', enforcement: { status: 'enforcing' } })
    },
  })
  assert.equal(zeroMonth.ok, true)
  assert.deepEqual(zeroMonth.stats, [
    { id: 'spend30d', amount: 0, currency: 'USD' },
    { id: 'monthlySpend', amount: 0, currency: 'USD' },
    { id: 'monthlyLimit', amount: 400, currency: 'USD' },
    { id: 'monthlyRemaining', amount: 400, currency: 'USD' },
  ])
  assert.equal(zeroMonth.meters[0].percent, 0)

  // On Dec 31, start_time still includes Dec 1 00:00:00Z.
  const dec31 = Date.parse('2026-12-31T23:30:00.000Z')
  let dec31Url = ''
  await queryOpenAIApi(provider, {
    apiKey: 'sk-admin',
    now: () => dec31,
    fetchImpl: async (url) => {
      if (url.includes('/organization/costs?')) {
        dec31Url = url
        return jsonResponse({ data: [] })
      }
      return jsonResponse({}, 404)
    },
  })
  const startMatch = dec31Url.match(/start_time=(\d+)/)
  assert.ok(startMatch)
  assert.ok(Number(startMatch[1]) <= Date.UTC(2026, 11, 1) / 1000, 'Dec 31 query must include Dec 1 UTC')

  // Non-JSON 200 HTML response from costs endpoint must fail with INVALID_RESPONSE.
  const html200 = await queryOpenAIApi(provider, {
    apiKey: 'sk-admin',
    fetchImpl: async () => jsonResponse('<html><body>Sign in</body></html>', 200),
  })
  assert.equal(html200.ok, false)
  assert.equal(html200.code, 'INVALID_RESPONSE')
})

test('Codex flags provider-level rate limits, unlimited credits, and additional windows', async () => {
  const provider = { id: 'openai-codex', displayName: 'OpenAI подписка', kind: 'openai-codex' }
  const result = await queryCodex(provider, {
    grant: { accessToken: 'token' },
    fetchImpl: async () => jsonResponse({
      plan_type: 'team',
      rate_limit: { allowed: false, limit_reached: true, primary_window: null, secondary_window: null },
      additional_rate_limits: {
        'gpt-6.3-astra': {
          name: 'GPT 6.3 Astra',
          rate_limit: { allowed: false, limit_reached: true, primary_window: { used_percent: 100, limit_window_seconds: 2592000, reset_at: 1798325126 } },
        },
      },
      credits: { has_credits: false, unlimited: true, balance: null },
    }),
  })
  assert.equal(result.ok, true)
  assert.equal(result.code, 'RATE_LIMITED')
  assert.equal(result.plan, 'team')
  assert.equal(result.meters.length, 1)
  assert.equal(result.meters[0].labelKey, 'monthly')
  assert.equal(result.meters[0].status, 'rate-limited')
  assert.equal(result.meters[0].group, 'GPT 6.3 Astra')
  assert.deepEqual(result.balances, [{ id: 'credits', currency: 'credits', amount: 0, unlimited: true }])
})

test('RouterAI maps non-monthly cap periods to their matching window labels', async () => {
  const provider = { id: 'routerai', displayName: 'RouterAI', kind: 'routerai', apiKeyEnv: 'ROUTERAI_API_KEY' }
  const fetchImpl = async (url) => {
    if (url.endsWith('/credits')) return jsonResponse({ data: { credits: 1 } })
    return jsonResponse({ data: { usage_monthly: 5, limit: 10, limit_reset: 'week', disabled: false } })
  }
  const result = await queryRouterAi(provider, { apiKey: 'sk', fetchImpl })
  assert.equal(result.meters[0].labelKey, 'weekly')
  assert.equal(result.meters[0].percent, 50)
})

test('createUsageService caches, coalesces concurrent requests, refreshes, and invalidates', async () => {
  let clock = 1_700_000_000_000
  let fetchCalls = 0
  const service = createUsageService({
    discover: () => [{ id: 'opencode-go', displayName: 'OpenCode Go', kind: 'opencode-go', apiKeyEnv: 'OPENCODE_GO_API_KEY', usageUrl: DEFAULT_USAGE_URL }],
    resolveCredential: async () => 'sk-test-key',
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 1_500 },
    now: () => clock,
    fetchImpl: async () => {
      fetchCalls += 1
      await new Promise((r) => setTimeout(r, 15))
      return jsonResponse({
        usage: {
          rolling: { status: 'ok', percent: Math.min(100, fetchCalls * 10), resetsAt: '2026-12-23T01:00:00.000Z' },
          weekly: { status: 'ok', percent: 50, resetsAt: '2026-12-28T00:00:00.000Z' },
          monthly: { status: 'ok', percent: 20, resetsAt: '2027-01-01T00:00:00.000Z' },
        },
      })
    },
  })

  const [a, b] = await Promise.all([service.getSnapshot(), service.getSnapshot()])
  assert.equal(fetchCalls, 1)
  assert.equal(a.providers[0].meters[0].percent, 10)
  assert.equal(b.providers[0].meters[0].percent, 10)

  clock += 10_000
  const c = await service.getSnapshot()
  assert.equal(fetchCalls, 1)
  assert.equal(c.providers[0].cached, true)
  assert.equal(c.fetchedAt, new Date(1_700_000_000_000 + 0).toISOString())

  const d = await service.getSnapshot({ refresh: true })
  assert.equal(fetchCalls, 2)
  assert.equal(d.providers[0].meters[0].percent, 20)
  assert.equal(d.providers[0].cached, false)

  service.invalidate('opencode-go')
  const e = await service.getSnapshot()
  assert.equal(fetchCalls, 3)
  assert.equal(e.providers[0].meters[0].percent, 30)
  assert.equal(service.hasProvider('opencode-go'), true)
  assert.equal(service.hasProvider('missing'), false)

  // Repeated refreshes within the anti-spam gap reuse the cache.
  clock += 10
  const throttled = await service.getSnapshot({ refresh: true })
  assert.equal(fetchCalls, 3)
  assert.equal(throttled.providers[0].cached, true)
  clock += 2_000
  const forced = await service.getSnapshot({ refresh: true })
  assert.equal(fetchCalls, 4)
  assert.equal(forced.providers[0].cached, false)
  assert.equal(forced.providers[0].meters[0].percent, 40)
})

test('createUsageService isolates a hanging provider on refresh, bounds it by deadline, and recovers later', async () => {
  const opencode = { id: 'opencode-main', displayName: 'OpenCode', kind: 'opencode-go', apiKeyEnv: 'OC', usageUrl: DEFAULT_USAGE_URL }
  const black = { id: 'local-llm-lan', displayName: 'Local', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' }
  const badLocal = { id: 'bad-local', displayName: 'Bad Local', kind: 'local', metricsUrl: 'http://10.0.0.99:9100/metrics' }
  let hangMetrics = true
  let metricsCalls = 0
  let opencodeFail = false
  const sample = [
    'black_gpu_memory_total_bytes{gpu="0",name="Tesla P40"} 2.5769803776e+10',
    'black_gpu_memory_used_bytes{gpu="0",name="Tesla P40"} 6.12892672e+09',
    'node_memory_MemTotal_bytes 1.0e11',
    'node_memory_MemAvailable_bytes 8.0e10',
  ].join('\n')
  const service = createUsageService({
    discover: () => [opencode, black, badLocal],
    resolveCredential: async () => 'sk-test',
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 0, timeoutMs: 20, providerDeadlineMs: 80 },
    fetchImpl: async (url) => {
      if (url === DEFAULT_USAGE_URL) {
        if (opencodeFail) return jsonResponse('upstream unavailable', 503)
        return jsonResponse({ usage: { rolling: { status: 'ok', percent: 12 }, weekly: { status: 'ok', percent: 40 }, monthly: { status: 'ok', percent: 20 } } })
      }
      if (String(url).startsWith('http://10.0.0.10:9100/')) {
        metricsCalls += 1
        if (hangMetrics) return new Promise(() => {}) // ignores AbortSignal on purpose
        return jsonResponse(sample)
      }
      return jsonResponse('upstream down', 503)
    },
  })

  const started = Date.now()
  const first = await service.getSnapshot({ refresh: true })
  assert.ok(Date.now() - started < 2000, 'a hanging provider must not block the whole refresh')
  const byId = Object.fromEntries(first.providers.map((p) => [p.id, p]))
  assert.equal(first.providers.length, 3)
  assert.equal(byId['opencode-main'].ok, true)
  assert.equal(byId['opencode-main'].meters[0].percent, 12)
  assert.equal(byId['local-llm-lan'].ok, false)
  assert.equal(byId['local-llm-lan'].code, 'TIMEOUT')
  assert.match(byId['local-llm-lan'].error, /did not finish within 80 ms/)
  assert.equal(byId['bad-local'].ok, true)
  assert.match(byId['bad-local'].serverError, /HTTP 503/)
  assert.equal(metricsCalls, 1)

  // The timed-out in-flight entry was cleared, so the next refresh starts a fresh request and recovers.
  hangMetrics = false
  const second = await service.getSnapshot({ refresh: true })
  const recovered = Object.fromEntries(second.providers.map((p) => [p.id, p]))
  assert.equal(metricsCalls, 2)
  assert.equal(recovered['local-llm-lan'].ok, true)
  assert.equal(recovered['local-llm-lan'].server.gpus[0].memoryPercent, 24)
  assert.equal(recovered['opencode-main'].ok, true)
  assert.equal(recovered['bad-local'].ok, true)
  assert.match(recovered['bad-local'].serverError, /HTTP 503/)

  // A later timeout keeps the last successful local server reading and marks it stale.
  hangMetrics = true
  const staleSnapshot = await service.getSnapshot({ refresh: true })
  const staleById = Object.fromEntries(staleSnapshot.providers.map((p) => [p.id, p]))
  const staleLocalProvider = staleById['local-llm-lan']
  assert.equal(staleLocalProvider.ok, true)
  assert.equal(staleLocalProvider.stale, true)
  assert.equal(staleLocalProvider.staleCode, 'TIMEOUT')
  assert.equal(staleLocalProvider.code, null)
  assert.match(staleLocalProvider.error, /did not finish within 80 ms/)
  assert.equal(staleLocalProvider.server.gpus[0].memoryPercent, 24)
  assert.equal(staleLocalProvider.server.ram.percent, 20)

  // A remote failure also keeps its last good data instead of replacing it with an empty error card.
  opencodeFail = true
  const staleRemote = await service.getSnapshot({ refresh: true })
  const staleRemoteById = Object.fromEntries(staleRemote.providers.map((p) => [p.id, p]))
  const remote = staleRemoteById['opencode-main']
  assert.equal(remote.ok, true)
  assert.equal(remote.stale, true)
  assert.equal(remote.staleCode, 'HTTP_ERROR')
  assert.equal(remote.code, null)
  assert.equal(remote.meters[0].percent, 12)
  assert.match(remote.error, /HTTP 503/)
  assert.equal(remote.statusCode, 503)
  assert.match(formatUsageText(staleRemote, { locale: 'de' }), /HTTP 503/)

  // Recovery clears the stale flag.
  hangMetrics = false
  opencodeFail = false
  const fresh = await service.getSnapshot({ refresh: true })
  const freshById = Object.fromEntries(fresh.providers.map((p) => [p.id, p]))
  assert.equal(freshById['local-llm-lan'].stale, undefined)
  assert.equal(freshById['opencode-main'].stale, undefined)
  assert.equal(freshById['local-llm-lan'].ok, true)
  assert.equal(freshById['opencode-main'].ok, true)

  // Explicit invalidation (config/credential change) must drop the stale-while-error cache.
  service.invalidate('local-llm-lan')
  hangMetrics = true
  const afterInvalidate = await service.getSnapshot({ refresh: true })
  const invalidatedLocal = afterInvalidate.providers.find((p) => p.id === 'local-llm-lan')
  assert.equal(invalidatedLocal.ok, false)
  assert.equal(invalidatedLocal.code, 'TIMEOUT')
  assert.equal(invalidatedLocal.stale, undefined)
})

test('createUsageService dispatches Codex through resolveCodexGrant and reports missing grant', async () => {
  const provider = { id: 'openai-codex', displayName: 'OpenAI подписка', kind: 'openai-codex', apiKeyEnv: null, baseURL: null }
  let grantCalls = 0
  const service = createUsageService({
    discover: () => [provider],
    resolveCredential: async () => undefined,
    resolveCodexGrant: async () => {
      grantCalls += 1
      return { accessToken: 'tok' }
    },
    config: { cacheTtlMs: 60_000 },
    fetchImpl: async () => jsonResponse({
      plan_type: 'pro',
      rate_limit: { primary_window: { used_percent: 25, limit_window_seconds: 604800, reset_at: 1798325126 } },
      credits: { has_credits: true, unlimited: false, balance: '10' },
    }),
  })
  const snap = await service.getSnapshot()
  assert.equal(grantCalls, 1)
  assert.equal(snap.providers[0].ok, true)
  assert.equal(snap.providers[0].plan, 'pro')
  await service.getSnapshot()
  assert.equal(grantCalls, 1)

  const noGrant = createUsageService({
    discover: () => [provider],
    resolveCodexGrant: async () => undefined,
  })
  const missing = await noGrant.getSnapshot()
  assert.equal(missing.providers[0].ok, false)
  assert.equal(missing.providers[0].code, 'MISSING_CREDENTIAL')
})

test('Strict number parsing rejects null/empty/boolean coercion across adapters and fixes past-reset countdown grammar', async () => {
  assert.equal(normalizeWindow({ percent: null, resetsAt: null }), null)
  assert.equal(normalizeWindow({ percent: '', resetsAt: null }), null)
  assert.equal(normalizeWindow({ percent: false, resetsAt: null }), null)

  const codex = await queryCodex({ id: 'openai-codex', displayName: 'Codex', kind: 'openai-codex' }, {
    grant: { accessToken: 'tok' },
    fetchImpl: async () => jsonResponse({
      rate_limit: { primary_window: { used_percent: null, limit_window_seconds: 604800 } },
      credits: { has_credits: true, unlimited: false, balance: '' },
    }),
  })
  assert.equal(codex.ok, false)
  assert.equal(codex.code, 'INVALID_RESPONSE')

  // Past reset time renders "сброс сейчас" / "resets now" (never "сброс через сейчас" or "resets in now").
  const pastSnap = {
    configuredIds: ['opencode-go'],
    providers: [{
      id: 'opencode-go', displayName: 'OpenCode', kind: 'opencode-go', ok: true,
      meters: [{ id: 'rolling', labelKey: 'rolling', percent: 10, status: 'ok', resetsAt: '2026-12-22T19:00:00.000Z' }],
      balances: [], stats: [],
    }],
  }
  const nowMs = Date.parse('2026-12-22T20:00:00.000Z')
  const ruText = formatUsageText(pastSnap, { locale: 'ru', nowMs, timeZone: 'UTC' })
  assert.match(ruText, /\(сброс сейчас, 22\.12, 19:00\)/)
  assert.doesNotMatch(ruText, /сброс через сейчас/)
  const enText = formatUsageText(pastSnap, { locale: 'en', nowMs, timeZone: 'UTC' })
  assert.match(enText, /\(resets now, 12\/22, 19:00\)/)
  assert.doesNotMatch(enText, /resets in now/)

  // Grouped local server in formatUsageText still prints stale warning when local metrics are stale.
  const staleGroupedLocal = {
    configuredIds: ['a', 'b'],
    providers: [
      { id: 'a', displayName: 'Local A', kind: 'local', ok: true, stale: true, staleCode: 'TIMEOUT', error: 'timed out', server: { name: 'node-1', host: '10.0.0.10', gpus: [], loadedModels: [], ram: { totalBytes: 10e9, usedBytes: 2e9, percent: 20 } }, meters: [], balances: [], stats: [] },
      { id: 'b', displayName: 'Local B', kind: 'local', ok: true, stale: true, staleCode: 'TIMEOUT', error: 'timed out', server: { name: 'node-1', host: '10.0.0.10', gpus: [], loadedModels: [], ram: { totalBytes: 10e9, usedBytes: 2e9, percent: 20 } }, meters: [], balances: [], stats: [] },
    ],
  }
  const groupedText = formatUsageText(staleGroupedLocal, { locale: 'en', nowMs })
  assert.match(groupedText, /Local server:\n  - Server: node-1/)
  assert.equal(groupedText.includes('Local A'), false)
  assert.equal(groupedText.includes('Local B'), false)
  assert.match(groupedText, /showing last successful data; refresh failed: timed out/)
})

test('createUsageService coalesces shared local metricsUrl and isolates per-caller cancellation', async () => {
  const sample = 'node_memory_MemTotal_bytes 10737418240\nnode_memory_MemAvailable_bytes 5368709120\n'
  let metricsFetchCount = 0
  const service = createUsageService({
    discover: () => [
      { id: 'local-1', displayName: 'L1', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
      { id: 'local-2', displayName: 'L2', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
      { id: 'local-3', displayName: 'L3', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
    ],
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 0, timeoutMs: 2_000 },
    fetchImpl: async () => {
      metricsFetchCount += 1
      await new Promise((r) => setTimeout(r, 25))
      return jsonResponse(sample)
    },
  })
  const snap = await service.getSnapshot({ refresh: true })
  assert.equal(metricsFetchCount, 1, '3 local providers sharing one metricsUrl must coalesce into 1 HTTP fetch')
  assert.equal(snap.providers.length, 3)
  assert.ok(snap.providers.every((p) => p.ok && p.server?.ram?.percent === 50))

  // Aborting caller A must NOT abort caller B sharing the same in-flight provider fetch.
  let openCodeCalls = 0
  const sharedSvc = createUsageService({
    discover: () => [{ id: 'opencode-go', displayName: 'OC', kind: 'opencode-go', apiKeyEnv: 'K', usageUrl: DEFAULT_USAGE_URL }],
    resolveCredential: async () => 'sk-test',
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 0, timeoutMs: 2_000 },
    fetchImpl: async () => {
      openCodeCalls += 1
      await new Promise((r) => setTimeout(r, 40))
      return jsonResponse({ usage: { rolling: { status: 'ok', percent: 33 }, weekly: null, monthly: null } })
    },
  })
  const ctrlA = new AbortController()
  const pA = sharedSvc.getSnapshot({ refresh: true, signal: ctrlA.signal })
  const pB = sharedSvc.getSnapshot({ refresh: true })
  setTimeout(() => ctrlA.abort(), 5)
  const [resA, resB] = await Promise.all([pA, pB])
  assert.equal(openCodeCalls, 1)
  assert.equal(resA.providers[0].code, 'ABORTED')
  assert.equal(resB.providers[0].ok, true)
  assert.equal(resB.providers[0].meters[0].percent, 33)
})

test('Reports localize regional tags and fall back to English for unsupported languages', () => {
  const snapshot = { providers: [{ id: 'test', ok: true, plan: 'active', meters: [{ labelKey: 'weekly', percent: 12 }] }] }
  for (const [locale, weekly, active] of [
    ['zh-CN', 'Měi zhōu', 'Dìngyuè yǒuxiào'],
    ['zh-Hant', 'Měi zhōu', 'Dìngyuè yǒuxiào'],
    ['ZH_hans_CN', 'Měi zhōu', 'Dìngyuè yǒuxiào'],
    ['ja-JP', 'Shūkan', 'Keiyaku yūkō'],
    ['de-AT', 'Wöchentlich', 'Abo aktiv'],
    ['fr-FR', 'Par semaine', 'Abonnement actif'],
    ['pt-BR', 'Semanal', 'Assinatura ativa'],
    ['es-ES', 'Semanal', 'Suscripción activa'],
    ['ru-RU', 'Неделя', 'подписка активна'],
    ['en-GB', 'Weekly', 'subscription active'],
    ['it', 'Weekly', 'subscription active'],
    ['../zh', 'Weekly', 'subscription active'],
  ]) {
    const summary = formatUsageText(snapshot, { locale })
    assert.ok(summary.includes(`${weekly}: 12%`), summary)
    assert.ok(summary.includes(active), summary)
  }
})

test('Pinyin and romaji cover reset clocks, quotas, local models and failures without Han or kana', () => {
  const nowMs = Date.parse('2026-12-22T20:00:00Z')
  const providers = [
    { id: 'example', ok: true, balances: [{ currency: 'USD', amount: 3 }], meters: [
      { labelKey: 'weekly', group: 'Gemini models', status: 'rate-limited', percent: 100, resetsAt: '2026-12-22T22:15:00Z' },
      { labelKey: 'daily', percent: 5, resetsAt: '2026-12-22T20:00:00Z' },
    ], stats: [{ id: 'monthlySpend', currency: 'USD', amount: 1 }] },
    { id: 'local', kind: 'local', ok: true, server: { name: 'gpu1', loadedModels: ['model-1'] } },
    { id: 'offline', ok: false, code: 'TIMEOUT', error: 'Timed out' },
  ]
  for (const [locale, terms] of [
    ['zh-Hant-TW', ["Yú'é: $3.00", 'Gemini móxíng', '2 h hòu chóngzhì', 'Lìjí chóngzhì',
      'Měi yuè zhīchū: $1.00', 'Běndì fúwùqì', 'Yǐ jiāzài de móxíng: model-1', 'jíshí xiǎngyìng']],
    ['ja', ['Zandaka: $3.00', 'Gemini moderu', 'Ato 2 h de risetto', 'Mamonaku risetto',
      'Gekkan riyōgaku: $1.00', 'Rōkaru sābā', 'Yomikomi-zumi no moderu: model-1', 'ōtō ga arimasen']],
  ]) {
    const text = formatUsageText({ providers }, { locale, nowMs, timeZone: 'UTC' })
    for (const term of terms) assert.ok(text.includes(term), text)
    assert.match(text, /22:15/)
    assert.doesNotMatch(text, /\p{Script=Han}|\p{Script=Katakana}|\p{Script=Hiragana}|Timed out|undefined|\{countdown\}/u)
  }
  assert.equal(formatUsageText({}, { locale: 'zh' }), 'Wèi pèizhì rènhé fúwùshāng.')
  assert.match(formatUsageText({ configuredIds: ['test'] }, { locale: 'zh' }), /Wèi zhǎodào/)
})

test('Countdown uses a single unit and the exact 36-hour boundary in reports', () => {
  const nowMs = Date.UTC(2030, 11, 30, 12)
  const hour = 3_600_000
  const after = ms => new Date(nowMs + ms).toISOString()
  for (const [ms, expected] of [
    [1, '<1h'], [hour - 1, '<1h'], [hour, '1h'], [2.5 * hour - 1, '2h'], [2.5 * hour, '3h'],
    [23 * hour, '23h'], [24 * hour - 1, '24h'], [24 * hour, '1d'], [36 * hour - 1, '1d'],
    [36 * hour, '2d'], [(23 * 24 + 22) * hour, '24d'],
  ]) assert.equal(formatCountdown(after(ms), nowMs, 'en'), expected)
  const report = ms => formatUsageText({ providers: [{ id: 'go', kind: 'opencode-go', ok: true,
    periodEndsAt: after(ms), renewalStatus: 'cancelled', meters: [{ labelKey: 'weekly', percent: 80, resetsAt: after(ms) }],
  }] }, { locale: 'ru', timeZone: 'Europe/Moscow', nowMs })
  assert.match(report(36 * hour - 1), /02:59/)
  assert.doesNotMatch(report(36 * hour), /\d{2}:\d{2}/)
  assert.match(report(36 * hour), /01\.01\.2031/)
  assert.match(report(2.5 * hour), /3ч.*17:30/)
})

test('formatCountdown and formatUsageText format all provider families cleanly', () => {
  const nowMs = Date.parse('2026-12-22T20:00:00.000Z')
  assert.equal(formatCountdown('2026-12-22T22:15:00.000Z', nowMs, 'ru'), '2ч')
  assert.equal(formatCountdown('2026-12-22T22:15:00.000Z', nowMs, 'en'), '2h')
  assert.equal(formatCountdown('2026-12-24T23:00:00.000Z', nowMs, 'ru'), '2д')

  const snapshot = {
    configuredIds: ['opencode-go', 'nanogpt', 'routerai', 'antigravity-cpa', 'openai-codex', 'openai-api', 'local-llm-ssh'],
    providers: [
      {
        id: 'opencode-go', displayName: 'OpenCode подписка Team', kind: 'opencode-go', ok: true,
        meters: [
          { id: 'rolling', labelKey: 'rolling', percent: 30, status: 'ok', resetsAt: '2026-12-22T22:15:00.000Z' },
          { id: 'weekly', labelKey: 'weekly', percent: 100, status: 'rate-limited', resetsAt: '2026-12-28T00:00:00.000Z' },
          { id: 'monthly', labelKey: 'monthly', percent: 50, status: 'ok', resetsAt: '2027-01-01T00:00:00.000Z' },
        ],
        balances: [], stats: [],
      },
      {
        id: 'nanogpt', displayName: 'NanoGPT', kind: 'nanogpt', ok: true, plan: 'active',
        meters: [{ id: 'weeklyInputTokens', labelKey: 'weeklyInputTokens', percent: 25, status: 'ok', resetsAt: null }],
        balances: [{ id: 'usd', currency: 'USD', amount: 1.25 }],
        stats: [
          { id: 'spend30d', amount: 0.42, currency: 'USD' },
          { id: 'requests30d', count: 12 },
          { id: 'tokens30d', count: 123456 },
          { id: 'pendingUsd', amount: 0.1, currency: 'USD' },
        ],
      },
      {
        id: 'routerai', displayName: 'RouterAI RU', kind: 'routerai', ok: true,
        meters: [], balances: [{ id: 'rub', currency: 'RUB', amount: 100.2088 }],
        stats: [{ id: 'monthlySpend', amount: 0.0443, currency: 'RUB' }, { id: 'monthlyLimit', amount: 0, currency: 'RUB' }],
      },
      {
        id: 'openrouter', displayName: 'OpenRouter', kind: 'openrouter', ok: true,
        meters: [{ id: 'openrouter-limit', labelKey: 'monthlyLimit', percent: 25, status: 'ok', resetsAt: null }],
        balances: [{ id: 'openrouter-credits', currency: 'USD', amount: 2.466039025 }],
        stats: [{ id: 'totalCredits', amount: 20, currency: 'USD' }, { id: 'totalUsage', amount: 17.533960975, currency: 'USD' }],
      },
      {
        id: 'antigravity-cpa', displayName: 'Antigravity Gemini (CPA подписка)', kind: 'antigravity', ok: true,
        meters: [
          { id: 'w', labelKey: 'weekly', group: 'Claude and GPT models', percent: 50, status: 'ok', resetsAt: null },
          { id: 'r', labelKey: 'rolling', group: 'Claude and GPT models', percent: 0, status: 'ok', resetsAt: null },
          { id: 'model:gemini-2.5-flash:WTUS', labelKey: 'geminiModel', label: 'gemini-2.5-flash', percent: 8, status: 'ok', resetsAt: '2026-12-23T19:46:40.000Z' },
          { id: 'model:gemini-3-flash:WTUS', labelKey: 'geminiModel', label: 'gemini-3-flash', percent: 8, status: 'ok', resetsAt: '2026-12-23T19:46:40.000Z' },
        ],
        balances: [], stats: [],
      },
      {
        id: 'openai-codex', displayName: 'OpenAI подписка', kind: 'openai-codex', ok: true, plan: 'pro',
        meters: [{ id: 'codex:primary', labelKey: 'weekly', percent: 100, status: 'rate-limited', resetsAt: null }],
        balances: [{ id: 'credits', currency: 'credits', amount: 3573.9076, unlimited: false }],
        stats: [],
      },
      {
        id: 'openai-api', displayName: 'OpenAI API', kind: 'openai-api', ok: false, code: 'NO_PERMISSION',
        error: 'Missing scopes: api.usage.read', meters: [], balances: [], stats: [],
      },
      { id: 'local-llm-ssh', displayName: 'Local LLM (SSH)', kind: 'local', ok: true, meters: [], balances: [], stats: [] },
    ],
  }

  const text = formatUsageText(snapshot, { locale: 'ru', nowMs, timeZone: 'Europe/Moscow' })
  assert.match(text, /OpenCode подписка Team \(opencode-go\)/)
  assert.match(text, /5ч: 30%/)
  assert.match(text, /Неделя: 100% \[ЛИМИТ\]/)
  assert.match(text, /Месяц: 50%/)
  assert.match(text, /NanoGPT \(nanogpt\)/)
  assert.match(text, /Тариф\/статус: подписка активна/)
  assert.match(text, /Баланс: \$1\.25/)
  assert.match(text, /Кредиты: 3573\.91 кред\./)
  assert.match(text, /100\.21 ₽/)
  assert.match(text, /Расход за месяц: 0\.04 ₽/)
  assert.match(text, /Лимит за месяц: без лимита/)
  assert.match(text, /OpenRouter \(openrouter\)/)
  assert.match(text, /Баланс: \$2\.47/)
  assert.match(text, /Куплено кредитов: \$20\.00/)
  assert.match(text, /Израсходовано кредитов: \$17\.53/)
  assert.match(text, /За 30 дней: потрачено \$0\.42, 12 запросов, 123456 токенов/)
  assert.match(text, /Antigravity Gemini \(CPA подписка\) \(antigravity-cpa\)/)
  assert.match(text, /Модели Claude и GPT \/ Неделя: 50%/)
  assert.match(text, /Неделя: 50%/)
  assert.match(text, /5ч: 0%/)
  assert.equal((text.match(/Модели Gemini \(2\): 8%/g) || []).length, 1)
  assert.equal(text.includes('gemini-2.5-flash'), false)
  assert.equal(text.includes('gemini-3-flash'), false)
  assert.match(text, /OpenAI API \(openai-api\):\n  - ошибка \[NO_PERMISSION\] — API-ключ .*api\.usage\.read/)
  assert.match(text, /Local LLM \(SSH\) \(local-llm-ssh\):\n  - локальный сервер — квота не предусмотрена/)
  const english = formatUsageText(snapshot, { locale: 'en', nowMs })
  assert.match(english, /OpenCode подписка Team \(opencode-go\)/)
  assert.match(english, /Antigravity Gemini \(CPA подписка\) \(antigravity-cpa\)/)
  assert.match(english, /Claude and GPT models \/ Weekly: 50%/)
  assert.match(english, /Balance: \$1\.25/)
  assert.match(english, /Credits purchased: \$20\.00/)
  assert.match(english, /Credits used: \$17\.53/)
  assert.match(english, /Weekly: 100% \[RATE-LIMITED\]/)
  assert.equal((english.match(/Gemini models \(2\): 8%/g) || []).length, 1)
})

test('invalidate detaches old in-flight work so new callers use fresh credentials', async () => {
  let currentKey = 'key-A'
  const seenAuth = []
  let resolveFirst = null
  const service = createUsageService({
    discover: () => [{ id: 'opencode-go', displayName: 'OpenCode Main', kind: 'opencode-go', apiKeyEnv: 'OC_KEY', usageUrl: DEFAULT_USAGE_URL }],
    resolveCredential: async () => currentKey,
    config: { cacheTtlMs: 60_000, minRefreshGapMs: 0, timeoutMs: 2_000 },
    fetchImpl: async (_url, init) => {
      seenAuth.push(init.headers.Authorization)
      if (seenAuth.length === 1) {
        return new Promise((resolve) => {
          resolveFirst = () => resolve(jsonResponse({ usage: { rolling: { status: 'ok', percent: 11 }, weekly: null, monthly: null } }))
        })
      }
      return jsonResponse({ usage: { rolling: { status: 'ok', percent: 22 }, weekly: null, monthly: null } })
    },
  })

  const firstCall = service.getSnapshot()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(seenAuth, ['Bearer key-A'])

  // Rotate the credential while the first request is still hanging.
  currentKey = 'key-B'
  service.invalidate('opencode-go')
  const fresh = await service.getSnapshot()
  assert.equal(fresh.providers[0].ok, true)
  assert.equal(fresh.providers[0].meters[0].percent, 22)
  assert.deepEqual(seenAuth, ['Bearer key-A', 'Bearer key-B'])

  // The already-issued caller may finish with its original response, but it
  // must not be handed to callers that started after invalidation.
  resolveFirst()
  const first = await firstCall
  assert.equal(first.providers[0].meters[0].percent, 11)
  const after = await service.getSnapshot()
  assert.equal(after.providers[0].meters[0].percent, 22)
  assert.deepEqual(seenAuth, ['Bearer key-A', 'Bearer key-B'])
})

test('Localized reports do not append English parser failures to local metrics warnings', () => {
  const item = { kind: 'local', id: 'local', ok: true, serverError: 'Prometheus metrics response contains neither GPU nor host memory metrics.' }
  const summary = formatUsageText({ providers: [item] }, { locale: 'fr' })
  assert.doesNotMatch(summary, /contains neither/)
  assert.match(summary, /serveur/i)
})
