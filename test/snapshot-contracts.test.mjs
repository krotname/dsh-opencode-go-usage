import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { setImmediate as nextTurn } from 'node:timers/promises'
import vm from 'node:vm'
import {
  createUsageService, formatUsageText, queryLiteLLM, queryNanoGpt, usageAccounts,
} from '../lib/core.js'

const gateway = 'https://proxy.example/team/v1'
const exporter = 'http://monitor.lan:9100/metrics'
const metrics = 'node_memory_MemTotal_bytes 10737418240\nnode_memory_MemAvailable_bytes 6442450944'
const json = (data, status = 200) => Response.json(data, { status })
const lite = (id, apiKeyEnv = 'PROXY', baseURL = gateway) => ({
  id, kind: 'litellm', displayName: id, apiKeyEnv, baseURL,
})
const serviceFor = (providers, fetchImpl, options = {}) => createUsageService({
  discover: () => providers, resolveCredential: async ref => `fixture-${ref}`, fetchImpl, ...options,
})
const ids = snapshot => snapshot.providers.map(item => item.id)
const stat = (item, id) => item.stats.find(entry => entry.id === id)
const keyInfo = (info, status = 200) => json({ info }, status)
const keyRead = info => queryLiteLLM(lite('gateway'), {
  apiKey: 'fixture', fetchImpl: async () => keyInfo(info),
})

test('Cancelled Go pool omits payment labels and excludes missing percentages from remaining quota', async () => {
  const routes = [lite('gateway')]
  const accounts = ['first', 'second'].map(id => ({
    id, kind: 'opencode-go', routes: ['gateway'], proxy: gateway, apiKeyEnv: id.toUpperCase(),
  }))
  const calls = []
  const service = serviceFor(usageAccounts(routes, accounts), async (url, init) => {
    const auth = init.headers.Authorization
    calls.push(auth)
    if (url.endsWith('/status')) return json({ product: 'go', cancelAtPeriodEnd: true, termEndsAt: '2035-01-01T00:00:00Z' })
    const weekly = auth.endsWith('FIRST') ? { percent: 73 } : { resetsAt: '2035-01-01T00:00:00Z' }
    return json({ usage: { weekly, rolling: { percent: 50 } } })
  })
  const read = () => service.getSnapshot({ providerId: 'gateway' })
  const snapshot = await read()
  assert.deepEqual(ids(snapshot), ['first', 'second'])
  for (const item of snapshot.providers) {
    assert.equal(item.renewalStatus, 'cancelled')
    assert.ok(item.periodEndsAt)
    assert.equal(item.nextPaymentAt, undefined)
  }
  assert.deepEqual(snapshot.providers[1].meters.map(m => m.id), ['rolling'])
  const report = formatUsageText(snapshot, { locale: 'en' })
  const panel = await openPanel(snapshot)
  assert.match(panel.pill, /wk 27% \(1\/2\)/)
  for (const text of [report, panel.text]) {
    assert.match(text, /Auto-renewal off/)
    assert.match(text, /Remaining:? 27%/)
    assert.doesNotMatch(text, /Next payment|100%/i)
  }
  service.invalidate('gateway')
  await read()
  for (const ref of ['FIRST', 'SECOND']) assert.equal(calls.filter(v => v === `Bearer fixture-${ref}`).length, 4)
})

test('A listed route on an unmapped sibling path cannot use the shared subscription', async () => {
  const routes = ['one', 'two', 'three'].map(id => lite(id, 'KEY', `https://proxy.example/${id}/v1`))
  const mappings = routes.slice(0, 2).map(route => ({
    id: 'shared', kind: 'nanogpt', apiKeyEnv: 'NANO', proxy: route.baseURL, routes: [route.id, 'three'],
  }))
  const providers = usageAccounts(routes, mappings)
  assert.deepEqual(providers.map(p => p.id), ['three', 'shared'])
  assert.deepEqual(providers[1].providerIds, ['shared', 'one', 'two'])
  const service = serviceFor(providers, async () => json({}))
  for (const providerId of ['one', 'two', 'three']) {
    assert.deepEqual(ids(await service.getSnapshot({ providerId })), [providerId === 'three' ? 'three' : 'shared'])
  }
})

test('Excluded and wrong-gateway monitors make no credential or adapter calls', async () => {
  const accounts = ['allowed', 'excluded', 'wrong'].map(id => ({
    id, kind: 'routerai', monitorOnly: true, apiKeyEnv: id.toUpperCase(),
    proxy: id === 'wrong' ? 'https://elsewhere.example/v1' : gateway,
  }))
  const providers = usageAccounts([lite('gateway')], accounts, ['gateway', 'allowed', 'wrong'])
  const refs = [], requests = []
  const service = serviceFor(providers, async (url, init) => {
    requests.push(init.headers.Authorization)
    return url.endsWith('/key/info') ? keyInfo({ spend: 1 }) : json({ data: { credits: 90, usage: 10 } })
  }, { resolveCredential: async ref => { refs.push(ref); return `fixture-${ref}` } })
  const snapshot = await service.getSnapshot()
  assert.deepEqual(ids(snapshot), ['gateway', 'allowed'])
  assert.equal(snapshot.providers[1].providerIds, undefined)
  assert.equal(snapshot.providers[1].ok, true)
  assert.deepEqual(ids(await service.getSnapshot({ providerId: 'gateway' })), ['gateway'])
  assert.deepEqual(refs.sort(), ['ALLOWED', 'PROXY'])
  assert.ok(requests.includes('Bearer fixture-ALLOWED'))
  assert.ok(requests.every(value => ['Bearer fixture-ALLOWED', 'Bearer fixture-PROXY'].includes(value)))
})

const creditUrl = 'https://collector.example/credit'
const clock = Date.UTC(2030, 3, 12, 12)
function creditService(collector, costs = () => json({ data: [{ results: [{ amount: { value: 12, currency: 'usd' } }] }] })) {
  const provider = {
    id: 'openai-api', kind: 'openai-api', apiKeyEnv: 'API', creditSource: { url: creditUrl, account: 'demo' },
  }
  const service = serviceFor([provider], async (url, init) => {
    if (url === creditUrl) return collector(init)
    if (url.endsWith('/spend_limit')) return json({
      object: 'organization.spend_limit', threshold_amount: 5000, enforcement: { status: 'enforcing' },
    })
    return costs()
  }, { now: () => clock, config: { minRefreshGapMs: 0 } })
  return async () => (await service.getSnapshot({ refresh: true })).providers[0]
}
const credit = (balance, age = 0) => json({
  schema_version: 1, account: 'demo', provider: 'openai', currency: 'USD', at: clock / 1000 - age, balance,
})

test('Credit at exactly 1800 seconds coexists with an enforced spend limit', async () => {
  const calls = []
  let age = 1800, value = 0
  const read = creditService(init => {
    calls.push([new Headers(init.headers).has('authorization'), init.redirect])
    return credit(value, age)
  })
  for (value of [0, -1.25]) {
    const item = await read()
    assert.equal(item.balances[0].amount, value)
    assert.equal(item.balances[0].currency, 'USD')
    assert.equal(stat(item, 'monthlySpend').amount, 12)
    assert.equal(stat(item, 'monthlyLimit').amount, 50)
    assert.equal(stat(item, 'monthlyRemaining').amount, 38)
    assert.equal(item.meters[0].percent, 24)
  }
  age++
  assert.deepEqual((await read()).balances, [])
  assert.deepEqual(calls, Array(3).fill([false, 'error']))
})

test('HTTP failure of the credit collector never resurrects a balance during a costs outage', async () => {
  let outage = false, collectorDown = false
  const read = creditService(
    () => collectorDown ? json({}, 503) : credit(outage ? 4 : 9),
    () => outage ? json({}, 503) : json({ data: [{ results: [{ amount: { value: 7 } }] }] }),
  )
  assert.equal((await read()).balances[0].amount, 9)
  outage = true
  const mixed = await read()
  assert.equal(mixed.stale, true)
  assert.equal(mixed.balances[0].amount, 4)
  collectorDown = true
  const failed = await read()
  assert.equal(failed.stale, true)
  assert.deepEqual(failed.balances, [])
  assert.equal(stat(failed, 'creditUnavailable').flag, true)
  assert.equal(stat(failed, 'monthlySpend').amount, 7)
})

test('Filtering one of two independent LiteLLM keys preserves both configured IDs', async () => {
  const calls = []
  const service = serviceFor([lite('a', 'ONE'), lite('b', 'TWO')], async (url, init) => {
    calls.push(init.headers.Authorization)
    return keyInfo({ spend: 1 })
  })
  const snapshot = await service.getSnapshot({ providerId: 'b' })
  assert.deepEqual(ids(snapshot), ['b'])
  assert.deepEqual(snapshot.configuredIds, ['a', 'b'])
  assert.deepEqual(calls, ['Bearer fixture-TWO'])
})

test('Unknown ID on a cold refresh skips credentials and all adapter requests', async () => {
  const calls = []
  const service = serviceFor([{ ...lite('gateway'), metricsUrl: exporter }], async url => {
    calls.push(url)
    return json({})
  }, { resolveCredential: async ref => { calls.push(ref); return 'fixture' } })
  const snapshot = await service.getSnapshot({ providerId: 'absent', refresh: true })
  assert.deepEqual(snapshot.providers, [])
  assert.deepEqual(snapshot.configuredIds, ['gateway'])
  assert.deepEqual(calls, [])
})

test('Invalidating an alias leaves the other completed key group cached and unchanged', async () => {
  const calls = []
  let spend = 1
  const service = serviceFor([lite('a'), lite('alias'), lite('other', 'OTHER')], async (url, init) => {
    calls.push(init.headers.Authorization)
    return keyInfo({ spend })
  })
  const first = await service.getSnapshot()
  service.invalidate('alias')
  spend = 3
  const next = await service.getSnapshot()
  assert.deepEqual(ids(next), ['a', 'other'])
  assert.deepEqual(next.providers[0].providerIds, ['a', 'alias'])
  assert.equal(stat(next.providers[0], 'keySpend').amount, 3)
  assert.deepEqual(next.providers[1], { ...first.providers[1], cached: true })
  assert.deepEqual(calls.sort(), ['Bearer fixture-OTHER', 'Bearer fixture-PROXY', 'Bearer fixture-PROXY'])
})

test('LiteLLM strips only terminal v1 and keeps internal v1 path segments', async () => {
  for (const suffix of ['', '/v1']) {
    const calls = []
    const provider = lite('proxy', 'KEY', `https://proxy.example/v1/team${suffix}`)
    const service = serviceFor([provider], async (url, init) => {
      calls.push([init.method, url, init.headers.Authorization])
      return keyInfo({ spend: 1, token: 'private-marker' })
    })
    const result = await service.getSnapshot()
    assert.equal(result.providers[0].ok, true)
    assert.deepEqual(calls, [['GET', 'https://proxy.example/v1/team/key/info', 'Bearer fixture-KEY']])
    assert.doesNotMatch(JSON.stringify(result), /fixture-KEY|private-marker/)
  }
})

test('LiteLLM refuses non-HTTP schemes and never follows a redirect response', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push([url, init.redirect])
    return Response.redirect('https://other.example/target', 302)
  }
  for (const baseURL of ['ftp://proxy.example/v1', 'ws://localhost/v1']) {
    const item = await queryLiteLLM(lite('proxy', 'KEY', baseURL), { apiKey: 'fixture', fetchImpl })
    assert.equal(item.code, 'INVALID_URL')
  }
  assert.deepEqual(calls, [])
  const item = await queryLiteLLM(lite('proxy'), { apiKey: 'fixture', fetchImpl })
  assert.equal(item.ok, false)
  assert.equal(item.statusCode, 302)
  assert.deepEqual(calls, [['https://proxy.example/team/key/info', 'error']])
})

test('LiteLLM overage reports USD for spend, budget and excess', async () => {
  const item = await keyRead({ spend: 11.5, max_budget: 10, budget_reset_at: '2030-01-01T00:00:00Z' })
  for (const [id, amount] of [['keySpend', 11.5], ['keyBudget', 10], ['keyOverage', 1.5]]) {
    assert.deepEqual(stat(item, id), { id, amount, currency: 'USD' })
  }
  assert.equal(stat(item, 'keyRemaining'), undefined)
  assert.deepEqual(item.meters, [{
    id: 'litellm-budget', labelKey: 'keyBudget', percent: 100, status: 'rate-limited', resetsAt: '2030-01-01T00:00:00.000Z',
  }])
})

test('An explicit null key cap sets the unlimited flag without a meter or remainder', async () => {
  const item = await keyRead({ spend: 3, max_budget: null })
  assert.equal(stat(item, 'keyUnlimited').flag, true)
  assert.equal(stat(item, 'keyRemaining'), undefined)
  assert.deepEqual(item.meters, [])
  assert.equal(stat(await keyRead({ spend: 3 }), 'keyUnlimited'), undefined)
})

test('A blocked LiteLLM key preserves both per-minute counts on the same item', async () => {
  const item = await keyRead({ blocked: true, rpm_limit: 17, tpm_limit: 900 })
  assert.equal(item.ok, true)
  assert.equal(stat(item, 'keyBlocked').flag, true)
  assert.equal(stat(item, 'rpmLimit').count, 17)
  assert.equal(stat(item, 'tpmLimit').count, 900)
})

test('The 404 model fallback uses two authenticated GETs and returns no balances', async () => {
  const calls = []
  const item = await queryLiteLLM(lite('proxy'), {
    apiKey: 'fixture', fetchImpl: async (url, init) => {
      calls.push([init.method, url, init.headers.Authorization])
      return calls.length === 1 ? json({}, 404) : json({ data: [{ id: 'one' }, { id: 'one' }] })
    },
  })
  assert.deepEqual(calls, [
    ['GET', 'https://proxy.example/team/key/info', 'Bearer fixture'],
    ['GET', 'https://proxy.example/team/v1/models', 'Bearer fixture'],
  ])
  assert.deepEqual(item.balances, [])
  assert.deepEqual(item.meters, [])
  assert.deepEqual(item.stats, [{ id: 'modelCount', count: 1 }, { id: 'keyBudgetUnavailable', flag: true }])
})

// Exercise the registered dock with one synthetic snapshot and no browser or live host.
const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
async function openPanel(snapshot) {
  let definition, dock, trigger, cursor
  const state = [], effects = [], cleanup = []
  const events = { addEventListener() {}, removeEventListener() {} }
  const window = { ...events, innerWidth: 1280, innerHeight: 900, __ModuleLoader__: { load(def) { definition = def } } }
  const document = { ...events, createElement: () => ({ setAttribute() {} }), head: { appendChild() {} } }
  const fetch = async () => ({ ok: true, json: async () => structuredClone(snapshot) })
  vm.runInNewContext(clientSource, { window, document, fetch, setTimeout, clearTimeout, setInterval, clearInterval })
  const react = {
    Fragment: Symbol('fragment'),
    createElement(type, props, ...children) {
      if (props?.className === 'ocg-pill') {
        trigger = props
        props.ref.current = { getBoundingClientRect: () => ({ left: 100, top: 800, bottom: 830 }) }
      }
      return { type, props, children }
    },
    useState(initial) {
      const i = cursor++
      if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial
      return [state[i], value => { state[i] = typeof value === 'function' ? value(state[i]) : value }]
    },
    useRef: current => ({ current }),
    useEffect: effect => effects.push(effect),
    useCallback: fn => fn,
    useSyncExternalStore: (_, getSnapshot) => getSnapshot(),
  }
  const ctx = {
    get() {},
    effect(fn) { cleanup.push(fn()) },
    slots: {
      inject(name, fn) { fn() },
      register(meta, component) { if (meta.name === 'conversation.composer.dock') dock = component },
    },
  }
  const render = () => {
    cursor = 0
    const tree = dock({ useProjection: () => ({ next: { provider: 'gateway' } }) })
    for (const effect of effects.splice(0)) ctx.effect(effect)
    return tree
  }
  const text = node => {
    if (Array.isArray(node)) return node.map(text).filter(Boolean).join(' ')
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (typeof node?.type === 'function') {
      const children = node.children.length === 1 ? node.children[0] : node.children
      return text(node.type({ ...node.props, children }))
    }
    return node ? text(node.children) : ''
  }
  try {
    definition.factory(() => react).apply(ctx)
    render()
    trigger.onClick()
    await nextTurn()
    render() // Position the dialog after the trigger is mounted.
    const tree = render()
    assert.equal(trigger['aria-expanded'], true)
    return { text: text(tree.children[1]), pill: text(tree.children[0]) }
  } finally {
    for (const dispose of cleanup.reverse()) dispose?.()
  }
}

const monitored = (id = 'gateway') => ({ ...lite(id, id.toUpperCase()), metricsUrl: exporter })

test('The first LiteLLM panel shows the rejected key alongside live RAM', async () => {
  const service = serviceFor([monitored()], async url => url === exporter ? new Response(metrics) : json({}, 401))
  const snapshot = await service.getSnapshot()
  const item = snapshot.providers[0]
  assert.equal(item.ok, false)
  assert.equal(item.code, 'UNAUTHORIZED')
  assert.equal(item.server.ram.percent, 40)
  const panel = await openPanel(snapshot)
  assert.match(panel.text, /Credential rejected or expired \(HTTP 401\)/)
  assert.match(panel.text, /RAM.*40%/)
})

test('Exporter HTTP failure preserves ok, key statistics and budget meter', async () => {
  const service = serviceFor([monitored()], async url => url === exporter ? json({}, 503) : keyInfo({ spend: 2, max_budget: 8 }))
  const [item] = (await service.getSnapshot()).providers
  assert.equal(item.ok, true)
  assert.ok(item.serverError)
  for (const [id, amount] of [['keySpend', 2], ['keyBudget', 8], ['keyRemaining', 6]]) {
    assert.deepEqual(stat(item, id), { id, amount, currency: 'USD' })
  }
  assert.equal(item.meters[0].percent, 25)
})

test('One shared server leaves both distinct key totals visible in dock and report', async () => {
  const service = serviceFor([monitored('gateway'), monitored('second')], async (url, init) => {
    if (url === exporter) return new Response(metrics)
    return keyInfo({ spend: init.headers.Authorization.endsWith('GATEWAY') ? 1.25 : 3.75, max_budget: 10 })
  })
  const snapshot = await service.getSnapshot()
  const panel = await openPanel(snapshot)
  for (const text of [panel.text, formatUsageText(snapshot, { locale: 'en' })]) {
    assert.equal((text.match(/RAM/g) || []).length, 1)
    assert.match(text, /RAM.*40%/)
    assert.match(text, /Key spend: \$1\.25/)
    assert.match(text, /Key spend: \$3\.75/)
  }
})

test('Combined LiteLLM outage retains meters and recovery clears every failure indicator', async () => {
  let outage = false, spend = 1
  const service = serviceFor([monitored()], async url => {
    if (outage) return json({}, 503)
    return url === exporter ? new Response(metrics) : keyInfo({ spend, max_budget: 4 })
  }, { config: { minRefreshGapMs: 0 } })
  const read = async () => (await service.getSnapshot({ refresh: true })).providers[0]
  const before = await read()
  assert.equal(before.meters[0].percent, 25)
  outage = true
  const stale = await read()
  assert.equal(stale.stale, true)
  assert.equal(stale.staleCode, 'HTTP_ERROR')
  assert.ok(stale.error && stale.serverError)
  assert.deepEqual(stale.meters, before.meters)
  assert.deepEqual(stale.stats, before.stats)
  assert.deepEqual(stale.server, before.server)
  outage = false
  spend = 2
  const restored = await read()
  assert.equal(restored.ok, true)
  assert.equal(restored.statusCode, 200)
  assert.equal(stat(restored, 'keySpend').amount, 2)
  assert.equal(restored.meters[0].percent, 50)
  assert.equal(restored.server.ram.percent, 40)
  for (const field of ['stale', 'staleCode', 'code', 'error', 'serverError']) assert.ok(!restored[field], field)
})

test('Default refresh gap caches at one second and fetches at two seconds from success', async () => {
  let elapsed = 0, calls = 0
  const service = serviceFor([lite('gateway')], async () => keyInfo({ spend: ++calls }), { now: () => clock + elapsed })
  const first = await service.getSnapshot()
  assert.equal(stat(first.providers[0], 'keySpend').amount, 1)
  elapsed = 1000
  const cached = await service.getSnapshot({ refresh: true })
  assert.equal(cached.providers[0].cached, true)
  assert.equal(calls, 1)
  elapsed = 2000
  const fresh = await service.getSnapshot({ refresh: true })
  assert.equal(fresh.providers[0].cached, false)
  assert.equal(calls, 2)
  assert.equal(stat(fresh.providers[0], 'keySpend').amount, 2)
})

test('NanoGPT infers weekly depletion from use and zero remaining without a limit or percentage', async () => {
  for (const weeklyInputTokens of [{ used: 120, remaining: 0 }, { used: 0, remaining: 0 }, { used: 120 }]) {
    const item = await queryNanoGpt({ id: 'nano', kind: 'nanogpt' }, {
      apiKey: 'fixture', fetchImpl: async url => json(url.includes('/subscription/') ? { weeklyInputTokens } : {}),
    })
    const week = item.meters.find(m => m.id === 'weeklyInputTokens')
    if (weeklyInputTokens.used && weeklyInputTokens.remaining === 0) {
      assert.equal(week.percent, 100)
      assert.equal(week.status, 'rate-limited')
    } else {
      assert.equal(week, undefined)
    }
  }
})

test('streamSnapshot emits resolved providers immediately while slower ones continue', async () => {
  const providers = [
    { id: 'fast-go', displayName: 'Fast Go', kind: 'opencode-go', apiKeyEnv: 'FAST', usageUrl: 'https://fast-go.example/usage' },
    { id: 'slow-go', displayName: 'Slow Go', kind: 'opencode-go', apiKeyEnv: 'SLOW', usageUrl: 'https://slow-go.example/usage' },
  ]
  let releaseSlow
  const slowGate = new Promise((resolve) => { releaseSlow = resolve })
  const service = serviceFor(providers, async (url) => {
    if (url.includes('slow-go')) await slowGate
    return json({ usage: { rolling: { percent: url.includes('slow-go') ? 30 : 12, resetsAt: '2035-01-01T00:00:00Z' } } })
  }, { config: { timeoutMs: 2000, providerDeadlineMs: 1500 } })
  const iterator = service.streamSnapshot()[Symbol.asyncIterator]()
  const meta = await iterator.next()
  assert.equal(meta.value.type, 'meta')
  assert.equal(meta.value.total, 2)
  assert.deepEqual(meta.value.configuredIds, ['fast-go', 'slow-go'])
  const first = await iterator.next()
  assert.equal(first.value.type, 'provider')
  assert.equal(first.value.provider.id, 'fast-go')
  assert.equal(first.value.provider.ok, true)
  assert.equal(first.value.provider.meters[0].percent, 12)
  releaseSlow()
  const second = await iterator.next()
  assert.equal(second.value.type, 'provider')
  assert.equal(second.value.provider.id, 'slow-go')
  assert.equal(second.value.provider.meters[0].percent, 30)
  const done = await iterator.next()
  assert.equal(done.value.type, 'done')
  assert.deepEqual(done.value.providers.map(p => p.id), ['fast-go', 'slow-go'])
  assert.equal(done.value.configuredIds.includes('fast-go'), true)
  assert.equal((await iterator.next()).done, true)
})
