import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import vm from 'node:vm'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { apply } from '../index.js'
import { formatUsageText } from '../lib/core.js'

const execFileAsync = promisify(execFile)
const ROOT_DIR = fileURLToPath(new URL('..', import.meta.url))
const CLIENT_CODE = fs.readFileSync(path.join(ROOT_DIR, 'client.js'), 'utf8')

function listenServer(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler)
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      resolve({
        server,
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      })
    })
  })
}

function createClientVm({ apiOrigin, locale = 'en-US', clientSource = CLIENT_CODE }) {
  const listeners = new Map()
  const doc = {
    visibilityState: 'visible',
    head: {
      children: [],
      appendChild(el) { el.parentNode = doc.head; this.children.push(el); return el },
      removeChild(el) { const i = this.children.indexOf(el); if (i >= 0) this.children.splice(i, 1); el.parentNode = null; return el },
    },
    createElement(tag) {
      return { tag, attrs: {}, textContent: '', parentNode: null, setAttribute(n, v) { this.attrs[n] = String(v) } }
    },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn) },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
    dispatch(type, ev = {}) { for (const fn of [...(listeners.get(type) || [])]) fn(ev) },
  }
  const winListeners = new Map()
  const window = {
    innerWidth: 1280,
    innerHeight: 860,
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn) },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn) },
    __ModuleLoader__: null,
  }
  let definition = null
  window.__ModuleLoader__ = { load(def) { definition = def } }

  const timers = new Set()
  const intervals = new Set()
  const realFetch = (input, init = {}) => {
    assert.ok(apiOrigin, 'Registration must not request usage')
    const target = typeof input === 'string' && input.startsWith('/') ? `${apiOrigin}${input}` : input
    const headers = { ...(init.headers || {}), origin: apiOrigin }
    return globalThis.fetch(target, { ...init, headers })
  }

  const sandbox = {
    window,
    document: doc,
    navigator: { language: locale, languages: [locale] },
    fetch: realFetch,
    AbortController,
    console,
    TextDecoder,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); timers.add(t); return t },
    clearTimeout(t) { timers.delete(t); clearTimeout(t) },
    setInterval(fn, ms) { const t = setInterval(fn, ms); intervals.add(t); return t },
    clearInterval(t) { intervals.delete(t); clearInterval(t) },
  }
  vm.createContext(sandbox)
  new vm.Script(clientSource, { filename: 'client.js' }).runInContext(sandbox)

  const FRAGMENT = Symbol('Fragment')
  let active = null
  const flatten = (arr) => arr.flatMap((c) => (Array.isArray(c) ? flatten(c) : (c === null || c === undefined || typeof c === 'boolean') ? [] : [c]))
  const ReactFacade = {
    Fragment: FRAGMENT,
    createElement(type, props, ...children) { return { type, props: props || {}, children: flatten(children) } },
    useState(init) { return active.useState(init) },
    useEffect(fn, deps) { return active.useEffect(fn, deps) },
    useRef(init) { return active.useRef(init) },
    useCallback(fn, deps) { return active.useCallback(fn, deps) },
    useSyncExternalStore(sub, get) { return active.useSyncExternalStore(sub, get) },
  }

  class Renderer {
    constructor(Component, props) {
      this.Component = Component; this.props = props; this.hooks = []; this.index = 0
      this.pending = []; this.tree = null; this.dirty = false; this.unmounted = false
    }
    hook(kind, init) {
      const i = this.index++
      if (!this.hooks[i] || this.hooks[i].kind !== kind) { const s = { kind }; init(s); this.hooks[i] = s }
      return this.hooks[i]
    }
    useState(init) {
      const s = this.hook('state', (slot) => {
        slot.value = typeof init === 'function' ? init() : init
        slot.set = (next) => { const v = typeof next === 'function' ? next(slot.value) : next; if (!Object.is(v, slot.value)) { slot.value = v; this.dirty = true } }
      })
      return [s.value, s.set]
    }
    useEffect(fn, deps) {
      const s = this.hook('effect', (slot) => { slot.deps = undefined; slot.cleanup = undefined })
      const changed = !s.deps || !deps || deps.length !== s.deps.length || deps.some((d, i) => !Object.is(d, s.deps[i]))
      if (changed) {
        s.deps = deps
        this.pending.push(() => {
          if (typeof s.cleanup === 'function') s.cleanup()
          const prev = active; active = this
          try { const res = fn(); s.cleanup = typeof res === 'function' ? res : undefined } finally { active = prev }
        })
      }
    }
    useRef(init) { return this.hook('ref', (s) => { s.value = { current: init } }).value }
    useCallback(fn, deps) {
      const s = this.hook('cb', (slot) => { slot.deps = undefined; slot.fn = fn })
      if (!s.deps || !deps || deps.length !== s.deps.length || deps.some((d, i) => !Object.is(d, s.deps[i]))) { s.deps = deps; s.fn = fn }
      return s.fn
    }
    useSyncExternalStore(sub, get) {
      const val = get()
      const s = this.hook('store', () => {})
      if (s.sub !== sub) { if (s.unsub) s.unsub(); s.sub = sub; s.unsub = sub(() => { if (!this.unmounted) this.dirty = true }) }
      return val
    }
    render() {
      this.index = 0; this.pending = []
      const prev = active; active = this
      try {
        this.tree = this.Component(this.props)
        const jobs = this.pending; this.pending = []
        for (const job of jobs) job()
      } finally { active = prev }
      return this.tree
    }
    unmount() {
      this.unmounted = true
      for (const s of this.hooks) {
        if (s.kind === 'effect' && typeof s.cleanup === 'function') s.cleanup()
        if (s.kind === 'store' && typeof s.unsub === 'function') s.unsub()
      }
    }
  }

  let currentLocale = locale
  const locListeners = new Set()
  const localeService = {
    getSnapshot: () => ({ active: currentLocale, revision: 0 }),
    subscribe: (fn) => { locListeners.add(fn); return () => locListeners.delete(fn) },
  }
  const regs = new Map()
  const disposers = []
  const ctx = {
    locale: localeService,
    get: (name) => (name === 'locale' ? localeService : undefined),
    effect: (cb) => { const d = cb(); if (typeof d === 'function') disposers.push(d); return () => {} },
    slots: {
      inject: (name, cb) => {
        const dispose = cb()
        assert.ok(regs.has(name), `Missing registration for ${name}`)
        if (typeof dispose === 'function') disposers.push(dispose)
      },
      register: (meta, comp) => {
        assert.ok(!regs.has(meta.name), `Duplicate slot: ${meta.name}`)
        regs.set(meta.name, comp)
        return () => regs.delete(meta.name)
      },
    },
  }
  definition.factory((name) => { if (name === 'react') return ReactFacade; throw new Error(name) }).apply(ctx)

  const evalNode = (n) => {
    if (n === null || n === undefined || typeof n === 'boolean') return []
    if (typeof n === 'string' || typeof n === 'number') return [{ type: '#text', text: String(n) }]
    if (Array.isArray(n)) return n.flatMap(evalNode)
    if (n.type === FRAGMENT) return n.children.flatMap(evalNode)
    if (typeof n.type === 'function') return evalNode(n.type({ ...n.props, ...(n.children.length ? { children: n.children } : {}) }))
    if (n.props?.ref && typeof n.props.ref === 'object') {
      n.props.ref.current = { getBoundingClientRect: () => ({ left: 20, right: 160, top: 780, bottom: 800, width: 140, height: 20 }), focus() {}, contains() { return false } }
    }
    return [{ type: n.type, props: n.props, children: n.children.flatMap(evalNode) }]
  }
  const collectText = (els) => {
    const out = []
    const walk = (e) => { if (Array.isArray(e)) e.forEach(walk); else if (e?.type === '#text') out.push(e.text); else e?.children?.forEach(walk) }
    walk(els); return out.join(' ')
  }
  const findAll = (els, pred) => {
    const out = []
    const walk = (e) => { if (Array.isArray(e)) e.forEach(walk); else if (e && e.type !== '#text') { if (pred(e)) out.push(e); e.children?.forEach(walk) } }
    walk(els); return out
  }
  const renderers = []
  return {
    pluginId: definition.id,
    slots: regs,
    mount(name, props) { const r = new Renderer(regs.get(name), props); renderers.push(r); r.render(); return r },
    tree: (r) => evalNode(r.tree),
    text: (r) => collectText(evalNode(r.tree)),
    findAll: (r, p) => findAll(evalNode(r.tree), p),
    setLocale(next) { currentLocale = next; for (const fn of locListeners) fn() },
    async waitFor(r, pred, timeoutMs = 4000) {
      const end = Date.now() + timeoutMs
      while (Date.now() < end) {
        if (r.dirty) { r.dirty = false; r.render() }
        const t = collectText(evalNode(r.tree))
        if (pred(t, evalNode(r.tree))) return t
        await new Promise((res) => setTimeout(res, 15))
      }
      throw new Error(`Timed out waiting for client UI condition; last text: ${collectText(evalNode(r.tree)).slice(0, 400)}`)
    },
    cleanup() {
      for (const r of renderers) r.unmount()
      for (const d of disposers.reverse()) d()
      for (const t of timers) clearTimeout(t)
      for (const t of intervals) clearInterval(t)
    },
  }
}

function assertEntryPoints(hostApply, clientSource, manifest) {
  const disposers = []
  const routes = new Map(), tools = new Map(), commands = new Map()
  const registry = (entries, field) => ({
    register(item) {
      const id = item[field]
      assert.ok(!entries.has(id), `Duplicate registration: ${id}`)
      entries.set(id, item)
      return () => entries.delete(id)
    },
  })
  const ctx = {
    webServer: registry(routes, 'path'), tools: registry(tools, 'name'), commands: registry(commands, 'name'),
    get() {},
    on() { return () => {} },
    effect(cb) {
      const dispose = cb()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    inject(names, cb) {
      for (const name of names) assert.ok(ctx[name], name)
      cb(ctx)
    },
  }
  const client = createClientVm({ clientSource })
  try {
    hostApply(ctx)
    for (const path of ['/api/provider-usage', '/api/opencode-go-usage', '/api/provider-usage/preferences']) {
      assert.equal(routes.get(path)?.auth, 'required', path)
      assert.equal(typeof routes.get(path)?.handler, 'function', path)
    }
    for (const name of ['provider_usage', 'opencode_go_usage']) assert.equal(typeof tools.get(name)?.execute, 'function', name)
    for (const name of ['provider-usage', 'opencode-usage']) assert.equal(typeof commands.get(name)?.handler, 'function', name)
    assert.equal(client.pluginId, manifest.name)
    for (const slot of ['conversation.composer.dock', 'settings.models.provider-card', 'settings.section']) {
      assert.equal(typeof client.slots.get(slot), 'function', slot)
    }
  } finally {
    client.cleanup()
    for (const dispose of disposers.reverse()) dispose()
  }
}

test('Linked host and standalone client register both API names, tools, commands and all three slots', async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8'))
  const host = await import(manifest.name)
  const client = createRequire(import.meta.url).resolve(manifest.name + '/client')
  assertEntryPoints(host.apply, await fsp.readFile(client, 'utf8'), manifest)
})

test('End-to-end over real HTTP TCP: Client -> Host -> live upstream stubs, stale-while-error, oversized guard, and recovery', async () => {
  const proxyKey = 'synthetic-loopback-credential'
  const state = {
    proxyHits: 0,
    opencodePercent: 22,
    opencodeMode: 'ok', // 'ok' | '503' | 'oversized'
    metricsMode: 'ok',  // 'ok' | '503' | 'oversized'
    metricsHits: 0,
    openaiSpend: 120.5,
    holdOpenAi: true,
    openAiSettled: false,
  }
  let releaseOpenAi
  const openAiGate = new Promise((resolve) => { releaseOpenAi = resolve })

  const upstream = await listenServer(async (req, res) => {
    if (req.url === '/key/info' && req.method === 'GET') {
      if (req.headers.authorization !== `Bearer ${proxyKey}`) {
        res.writeHead(401); res.end(); return
      }
      state.proxyHits += 1
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ info: {
        spend: state.proxyHits === 1 ? 1 : 1.25, max_budget: 5, budget_reset_at: new Date(Date.now() + 86_400_000).toISOString(),
        rpm_limit: 50, tpm_limit: 2000, blocked: false, token: proxyKey,
      } }))
      return
    }
    if (req.url === '/opencode/usage') {
      if (state.opencodeMode === '503') { res.writeHead(503); res.end('down'); return }
      if (state.opencodeMode === 'oversized') {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end('{"pad":"' + 'x'.repeat(1_200_000) + '"}')
        return
      }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        usage: {
          rolling: { status: 'ok', percent: state.opencodePercent, resetsAt: new Date(Date.now() + 3_600_000).toISOString() },
          weekly: { status: 'ok', percent: 45, resetsAt: new Date(Date.now() + 86_400_000).toISOString() },
          monthly: { status: 'ok', percent: 30, resetsAt: new Date(Date.now() + 10 * 86_400_000).toISOString() },
        },
      }))
      return
    }
    if (req.url.startsWith('/openai/v1/organization/costs')) {
      if (state.holdOpenAi) await openAiGate
      if (res.destroyed) return
      state.openAiSettled = true
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({
        data: [{ start_time: Math.floor(Date.now() / 1000), results: [{ amount: { value: state.openaiSpend, currency: 'usd' } }] }],
      }))
      return
    }
    if (req.url === '/openai/v1/organization/spend_limit') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ object: 'organization.spend_limit', threshold_amount: 40000, currency: 'USD', enforcement: { status: 'enforcing' } }))
      return
    }
    if (req.url === '/metrics') {
      state.metricsHits += 1
      if (state.metricsMode === '503') { res.writeHead(503); res.end('exporter offline'); return }
      if (state.metricsMode === 'oversized') {
        res.writeHead(200, { 'content-type': 'text/plain' })
        res.end('# ' + 'a'.repeat(4_500_000))
        return
      }
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end([
        'node_uname_info{nodename="e2e-gpu-node"} 1',
        'node_memory_MemTotal_bytes 68719476736',
        'node_memory_MemAvailable_bytes 51539607552',
        'node_load1 0.42',
        'node_load5 0.35',
        'node_load15 0.28',
        'DCGM_FI_DEV_FB_USED{gpu="0",modelName="RTX 4090"} 6144',
        'DCGM_FI_DEV_FB_FREE{gpu="0",modelName="RTX 4090"} 18432',
        'DCGM_FI_DEV_GPU_UTIL{gpu="0",modelName="RTX 4090"} 15',
        'DCGM_FI_DEV_GPU_TEMP{gpu="0",modelName="RTX 4090"} 52',
        'DCGM_FI_DEV_POWER_USAGE{gpu="0",modelName="RTX 4090"} 95.5',
        'DCGM_FI_DEV_POWER_MGMT_LIMIT{gpu="0",modelName="RTX 4090"} 450',
      ].join('\n'))
      return
    }
    res.writeHead(404); res.end('not found')
  })

  // Mount real Host plugin and expose its registered routes on a real HTTP server.
  const routes = new Map()
  const disposers = []
  const providers = {
    'opencode-go': { displayName: 'OpenCode subscription', apiKeyEnv: 'OC_KEY', baseURL: 'https://opencode.ai/inference/go/openai/v1' },
    'openai-api': { displayName: 'OpenAI API', apiKeyEnv: 'OA_KEY', baseURL: `${upstream.url}/openai/v1` },
    litellm: { displayName: 'LiteLLM', apiKeyEnv: 'PROXY_KEY', baseURL: `${upstream.url}/v1` },
    'local-a': { displayName: 'Local A', baseURL: 'http://127.0.0.1:18100/v1' },
    'local-b': { displayName: 'Local B', baseURL: 'http://127.0.0.1:18101/v1' },
  }
  const refs = { PROXY_KEY: proxyKey, OC_KEY: 'sk-oc-e2e-secret', OA_KEY: 'sk-oa-e2e-secret', OPENAI_ADMIN_API_KEY: 'sk-admin-e2e-secret' }
  let profile = { unrelated: 1 }
  const hostCtx = {
    fiber: { entry: {} },
    get(name) {
      if (name === 'configEditor') return { edit: async (_entry, change) => { profile = change(profile) } }
      if (name === 'settings') return { describe: () => [{ ns: 'llm-pi-ai', value: { providers } }, { ns: 'locale', value: { preference: 'en' } }] }
      if (name === 'credentials') return { resolve: async (ref) => (refs[ref] ? { value: refs[ref] } : undefined) }
      return undefined
    },
    on() { return () => {} },
    effect(cb) { const d = cb(); if (typeof d === 'function') disposers.push(d) },
    inject(names, cb) {
      cb({
        ...hostCtx,
        webServer: { register: (r) => { routes.set(r.path, r); return () => routes.delete(r.path) } },
        tools: { register: () => () => {} },
        commands: { register: () => () => {} },
      })
    },
  }
  apply(hostCtx, {
    usageUrl: `${upstream.url}/opencode/usage`,
    cacheTtlMs: 60_000,
    minRefreshGapMs: 0,
    timeoutMs: 3_000,
    providerKinds: { 'openai-api': 'openai-api' },
    localMetricsUrls: {
      'local-a': `${upstream.url}/metrics`,
      'local-b': `${upstream.url}/metrics`,
    },
  })

  const hostServer = await listenServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname
    const route = routes.get(pathname)
    if (!route) { res.writeHead(404); res.end('missing'); return }
    const role = req.headers['x-test-role'] || 'owner'
    await route.handler(req, res, { principal: { kind: role } })
  })

  const client = createClientVm({ apiOrigin: hostServer.url, locale: 'en-US' })
  try {
    // Verify real HTTP auth / CORS / method enforcement first.
    const viewerRes = await fetch(`${hostServer.url}/api/provider-usage`, { headers: { 'x-test-role': 'viewer' } })
    assert.equal(viewerRes.status, 403)
    const crossSiteRes = await fetch(`${hostServer.url}/api/provider-usage`, { headers: { 'sec-fetch-site': 'cross-site' } })
    assert.equal(crossSiteRes.status, 403)
    const badMethodRes = await fetch(`${hostServer.url}/api/provider-usage`, { method: 'DELETE' })
    assert.equal(badMethodRes.status, 405)

    // Mount Client composer pill against live Host HTTP server.
    const pill = client.mount('conversation.composer.dock', {
      sessionId: 'e2e-session',
      useProjection: () => ({ lastUsed: { provider: 'opencode-go', model: 'm' }, next: null }),
      useSession: () => false,
      useDocumentPortal: () => null,
    })

    await client.waitFor(pill, (text) => text.includes('5h 78%'))
    assert.equal(state.openAiSettled, false, 'the active pill renders from streaming frames before the slow OpenAI provider resolves')
    state.holdOpenAi = false
    releaseOpenAi()
    // Both local-a and local-b shared 1 metrics HTTP fetch!
    assert.equal(state.metricsHits, 1)
    assert.equal(state.proxyHits, 1)

    // Open popover and verify live rendered data from all upstream stubs.
    const btn = client.findAll(pill, (e) => e.type === 'button' && e.props['aria-haspopup'] === 'dialog')[0]
    btn.props.onClick()
    const popoverText = await client.waitFor(pill, (text) => text.includes('Key spend: $1.25') && text.includes('e2e-gpu-node') && text.includes('Left to limit: $279.50'))
    const proxyResponse = await fetch(`${hostServer.url}/api/provider-usage?provider=litellm`)
    assert.equal(proxyResponse.status, 200)
    const proxySnapshot = await proxyResponse.json()
    assert.equal(JSON.stringify(proxySnapshot).includes(proxyKey), false)
    assert.equal(proxySnapshot.providers.length, 1)
    assert.equal(proxySnapshot.providers[0].kind, 'litellm')
    assert.equal(proxySnapshot.providers[0].meters[0].percent, 25)
    assert.equal(proxySnapshot.providers[0].cached, true)
    assert.equal(state.proxyHits, 2)
    assert.match(popoverText, /Key spend: \$1\.25/)
    assert.match(popoverText, /Budget left: \$3\.75/)
    assert.equal(popoverText.includes(proxyKey), false)
    assert.match(popoverText, /RTX 4090/)
    assert.match(popoverText, /RAM 16 \/ 64 GiB \(25%\)/)
    assert.match(popoverText, /Monthly spend: \$120\.50/)
    assert.match(popoverText, /Monthly limit: \$400\.00/)
    assert.equal(popoverText.includes('sk-oc-e2e-secret'), false)
    assert.equal(popoverText.includes('sk-admin-e2e-secret'), false)

    // Simulate upstream 503 on OpenCode + oversized metrics response -> Refresh -> stale-while-error preserves old values!
    state.opencodeMode = '503'
    state.metricsMode = 'oversized'
    const refreshBtn = client.findAll(pill, (e) => e.type === 'button' && String(e.props.className).includes('ocg-btn'))[0]
    refreshBtn.props.onClick()
    const staleText = await client.waitFor(pill, (text) => text.includes('Showing last successful data'))
    assert.match(staleText, /5h 78%/, 'old OpenCode value must stay visible when stale')
    assert.match(staleText, /RTX 4090/, 'old GPU server data must stay visible when oversized response rejected')
    assert.match(staleText, /Stale/)

    // Oversized JSON response from OpenCode also triggers RESPONSE_TOO_LARGE without crashing.
    state.opencodeMode = 'oversized'
    const rawResp = await fetch(`${hostServer.url}/api/provider-usage?provider=opencode-go`, { method: 'POST' })
    const rawJson = await rawResp.json()
    assert.equal(rawResp.status, 200)
    assert.equal(rawJson.providers[0].stale, true)
    assert.equal(rawJson.providers[0].staleCode, 'RESPONSE_TOO_LARGE')

    // Upstream recovers with updated percent -> Refresh clears stale flag and shows new value.
    state.opencodeMode = 'ok'
    state.metricsMode = 'ok'
    state.opencodePercent = 66
    const refreshBtn2 = client.findAll(pill, (e) => e.type === 'button' && String(e.props.className).includes('ocg-btn'))[0]
    refreshBtn2.props.onClick()
    const recoveredText = await client.waitFor(pill, (text) => text.includes('5h 34%') && !text.includes('Showing last successful data'))
    assert.doesNotMatch(recoveredText, /\bstale\b/)

    // Live locale switch to Russian re-renders immediately.
    client.setLocale('ru')
    const ruText = await client.waitFor(pill, (text) => text.includes('Лимиты провайдеров'))
    assert.match(ruText, /До лимита расходов:/)
    assert.match(ruText, /Сервер · e2e-gpu-node/)
    client.setLocale('ja-JP')
    await client.waitFor(pill, text => text.includes('Purobaidā-betsu no riyō jōkyō'))

    client.setLocale('ru')
    const settings = client.mount('settings.section', {})
    await client.waitFor(settings, text => text.includes('Дополнительные'))
    const servers = client.findAll(settings, el => el.props.name === 'showServers')[0]
    servers.props.onChange({ target: { checked: false } })
    await client.waitFor(settings, () => client.findAll(settings, el => el.props.name === 'showServers')[0].props.checked === false)
    const save = client.findAll(settings, el => String(el.props.className).includes('ocg-save'))[0]
    await save.props.onClick()
    await client.waitFor(settings, text => text.includes('Сохранено'))
    await client.waitFor(pill, text => !text.includes('e2e-gpu-node'))
    const prefUrl = `${hostServer.url}/api/provider-usage/preferences`
    const snapshot = await (await fetch(prefUrl)).json()
    assert.equal(snapshot.values.showServers, false)
    assert.equal(profile.panel.showServers, false)
    assert.equal(profile.unrelated, 1)
  } finally {
    client.cleanup()
    for (const d of disposers.reverse()) d()
    await hostServer.close()
    await upstream.close()
  }
})

test('Packaging E2E: npm pack produces a self-contained, importable, sanitized public bundle', async () => {
  const pkg = JSON.parse(await fsp.readFile(path.join(ROOT_DIR, 'package.json'), 'utf8'))
  assert.notEqual(pkg.private, true, 'public-ready package.json must not have private: true')
  assert.equal(pkg.license, 'MIT')
  assert.ok(pkg.engines?.dsh, 'engines.dsh must be declared')

  // Validate icons & locale resources directly.
  const iconSvg = await fsp.readFile(path.join(ROOT_DIR, 'icon.svg'), 'utf8')
  assert.match(iconSvg, /^<svg\b/)
  assert.ok(Buffer.byteLength(iconSvg, 'utf8') <= 256 * 1024)
  const locales = ['en', 'ru', 'de', 'es', 'fr', 'pt', 'ja', 'zh'].map(id => `locale/${id}.json`)
  for (const locFile of locales) {
    const loc = JSON.parse(await fsp.readFile(path.join(ROOT_DIR, locFile), 'utf8'))
    assert.ok(typeof loc.meta?.title === 'string' && loc.meta.title.length > 0)
    assert.ok(typeof loc.meta?.description === 'string' && loc.meta.description.length > 20)
  }

  // Pack into an isolated temporary directory, inspect packed files, extract, and import from the extracted bundle!
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-usage-pack-e2e-'))
  try {
    const npmCliJs = process.platform === 'win32'
      ? path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
      : null
    const { stdout } = npmCliJs && fs.existsSync(npmCliJs)
      ? await execFileAsync(process.execPath, [npmCliJs, 'pack', '--pack-destination', tmpDir, '--json'], {
          cwd: ROOT_DIR,
          timeout: 30_000,
        })
      : await execFileAsync('npm', ['pack', '--pack-destination', tmpDir, '--json'], {
          cwd: ROOT_DIR,
          timeout: 30_000,
        })
    const packInfo = JSON.parse(stdout)[0]
    const packedPaths = new Set(packInfo.files.map((f) => f.path))
    for (const required of ['package.json', 'index.js', 'client.js', 'lib/core.js', 'cordis.patch.yml', 'icon.svg', ...locales, 'README.md', 'LICENSE']) {
      assert.ok(packedPaths.has(required), `tarball must include ${required}`)
    }
    const ledger = JSON.parse(await fsp.readFile(path.join(ROOT_DIR, 'docs/reversa/coverage.json'), 'utf8'))
    assert.ok(packedPaths.has('docs/reversa/coverage.json'))
    for (const name of Object.keys(ledger)) assert.ok(packedPaths.has(`openspec/specs/${name}/spec.md`))
    for (const forbiddenPrefix of ['test/', 'test-support/', '_reversa_sdd/', '_reversa_bugs/', '.reversa/', 'openspec/changes/', '.git/', '.github/']) {
      for (const p of packedPaths) {
        assert.equal(p.startsWith(forbiddenPrefix), false, `tarball must not ship ${p}`)
      }
    }

    const extractDir = path.join(tmpDir, 'extracted #1')
    await fsp.mkdir(extractDir, { recursive: true })
    const tarPath = path.join(tmpDir, packInfo.filename)
    await execFileAsync('tar', ['-xzf', tarPath, '-C', extractDir], { timeout: 30_000 })

    const unpackedRoot = path.join(extractDir, 'package')
    const mod = await import(pathToFileURL(path.join(unpackedRoot, 'index.js')).href)
    assert.equal(typeof mod.apply, 'function')
    assert.equal(typeof mod.sameOrigin, 'function')
    const core = await import(pathToFileURL(path.join(unpackedRoot, 'lib/core.js')).href)
    assert.equal(typeof core.createUsageService, 'function')
    const manifest = JSON.parse(await fsp.readFile(path.join(unpackedRoot, 'package.json'), 'utf8'))
    assert.equal(manifest.version, pkg.version)
    assert.equal(manifest.engines.dsh, pkg.engines.dsh)
    const clientSource = await fsp.readFile(path.join(unpackedRoot, 'client.js'), 'utf8')
    assertEntryPoints(mod.apply, clientSource, manifest)
    assert.equal(core.USER_AGENT, `deepseek-harness-provider-usage/${manifest.version}`)
    const resolve = createRequire(path.join(unpackedRoot, 'package.json')).resolve
    for (const [entry, file] of [['', 'index.js'], ['/client', 'client.js'], ...locales.map(f => [`/${f}`, f])]) {
      assert.equal(resolve(manifest.name + entry), path.join(unpackedRoot, file))
    }
    for (const file of ['README.md', 'README.ru.md']) {
      const doc = await fsp.readFile(path.join(unpackedRoot, file), 'utf8')
      const local = [...doc.matchAll(/(?:\]\(|src=")(?!https?:|#)([^)"#]+)/g)].map(m => m[1])
      assert.deepEqual(local.filter(p => !packedPaths.has(p)), [], `${file} refers to missing files`)
    }
    for (const rel of locales) {
      const id = path.basename(rel, '.json')
      const empty = { providers: [] }
      assert.equal(core.formatUsageText(empty, { locale: id }), formatUsageText(empty, { locale: id }))
    }

    // Assert no private-network addresses or secret-like API keys exist in the packed files.
    const personalRegex = /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b|oc_sk_[0-9a-f]{12}_[0-9A-Za-z_-]{20,}|sk-(?:admin|proj)-[0-9A-Za-z_-]{20,}/
    for (const rel of packedPaths) {
      const content = await fsp.readFile(path.join(unpackedRoot, rel), 'utf8')
      assert.equal(personalRegex.test(content), false, `packed file ${rel} must not contain private network data or secrets`)
    }
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true })
  }
})
