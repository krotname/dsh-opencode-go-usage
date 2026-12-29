import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'

const CLIENT_CODE = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function createDocument() {
  const listeners = new Map()
  const doc = {
    visibilityState: 'visible',
    activeElement: null,
    head: {
      children: [],
      appendChild(el) { el.parentNode = doc.head; this.children.push(el); return el },
      removeChild(el) { const i = this.children.indexOf(el); if (i >= 0) this.children.splice(i, 1); el.parentNode = null; return el },
    },
    createElement(tag) {
      return {
        tag,
        attrs: {},
        textContent: '',
        parentNode: null,
        setAttribute(name, value) { this.attrs[name] = String(value) },
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn) },
    dispatch(type, event = {}) {
      for (const fn of [...(listeners.get(type) || [])]) fn(event)
    },
    listenerCount(type) { return listeners.get(type)?.size || 0 },
  }
  return doc
}

function flattenChildren(children) {
  const out = []
  for (const child of children) {
    if (Array.isArray(child)) out.push(...flattenChildren(child))
    else if (child === null || child === undefined || child === false || child === true) continue
    else out.push(child)
  }
  return out
}

const FRAGMENT = Symbol('Fragment')

function makeHarness({ response, clock, locale = 'en-US', localeAtSubscribe, navigatorLanguage = locale, innerWidth = 1280, innerHeight = 900, directories } = {}) {
  const document = createDocument()
  const windowListeners = new Map()
  const window = {
    innerWidth,
    innerHeight,
    addEventListener(type, fn) { if (!windowListeners.has(type)) windowListeners.set(type, new Set()); windowListeners.get(type).add(fn) },
    removeEventListener(type, fn) { windowListeners.get(type)?.delete(fn) },
    __ModuleLoader__: null,
  }
  let definition = null
  window.__ModuleLoader__ = { load(def) { definition = def } }

  const fetchCalls = []
  const fetchImpl = async (url, init = {}) => {
    fetchCalls.push({ url, init })
    const value = typeof response === 'function' ? await response(url, init) : response
    if (value && value.__error) {
      return { ok: false, status: value.status || 500, json: async () => ({ ok: false, error: value.error }) }
    }
    return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(value)) }
  }

  const intervals = new Set()
  const timers = new Set()
  const sandbox = {
    window, document, navigator: { language: navigatorLanguage, languages: [navigatorLanguage] }, fetch: fetchImpl,
    console,
    setTimeout(fn, ms) { const t = setTimeout(fn, ms); timers.add(t); return t },
    clearTimeout(t) { timers.delete(t); clearTimeout(t) },
    setInterval(fn, ms) { const t = setInterval(fn, ms); intervals.add(t); return t },
    clearInterval(t) { intervals.delete(t); clearInterval(t) },
    ...clock,
  }
  vm.createContext(sandbox)
  new vm.Script(CLIENT_CODE, { filename: 'dsh-opencode-go-usage/client.js' }).runInContext(sandbox)
  assert.ok(definition, 'client module should register through window.__ModuleLoader__')

  let activeRenderer = null
  const ReactFacade = {
    Fragment: FRAGMENT,
    createElement(type, props, ...children) {
      return { type, props: props || {}, children: flattenChildren(children) }
    },
    useState(initial) { return activeRenderer.useState(initial) },
    useEffect(fn, deps) { return activeRenderer.useEffect(fn, deps) },
    useRef(initial) { return activeRenderer.useRef(initial) },
    useCallback(fn, deps) { return activeRenderer.useCallback(fn, deps) },
    useSyncExternalStore(sub, get, server) { return activeRenderer.useSyncExternalStore(sub, get, server) },
  }

  class Renderer {
    constructor(Component, props) {
      this.Component = Component
      this.props = props
      this.hooks = []
      this.index = 0
      this.pending = []
      this.tree = null
      this.dirty = false
      this.unmounted = false
    }

    hook(kind, init) {
      const i = this.index++
      let slot = this.hooks[i]
      if (!slot || slot.kind !== kind) {
        slot = { kind }
        init(slot)
        this.hooks[i] = slot
      }
      return slot
    }

    useState(initial) {
      return this.hook('state', (slot) => {
        slot.value = typeof initial === 'function' ? initial() : initial
        slot.set = (next) => {
          const value = typeof next === 'function' ? next(slot.value) : next
          if (!Object.is(value, slot.value)) {
            slot.value = value
            this.dirty = true
          }
        }
      }) && [this.hooks[this.index - 1].value, this.hooks[this.index - 1].set]
    }

    useEffect(fn, deps) {
      const slot = this.hook('effect', (s) => { s.deps = undefined; s.cleanup = undefined })
      const changed = !slot.deps || !deps || deps.length !== slot.deps.length || deps.some((d, i) => !Object.is(d, slot.deps[i]))
      if (changed) {
        slot.deps = deps
        this.pending.push(() => {
          if (typeof slot.cleanup === 'function') {
            try { slot.cleanup() } catch { /* ignore */ }
          }
          const prev = activeRenderer
          activeRenderer = this
          try {
            const result = fn()
            slot.cleanup = typeof result === 'function' ? result : undefined
          } finally {
            activeRenderer = prev
          }
        })
      }
    }

    useRef(initial) {
      return this.hook('ref', (slot) => { slot.value = { current: initial } }).value
    }

    useCallback(fn, deps) {
      const slot = this.hook('callback', (s) => { s.deps = undefined; s.fn = fn })
      const changed = !slot.deps || !deps || deps.length !== slot.deps.length || deps.some((d, i) => !Object.is(d, slot.deps[i]))
      if (changed) { slot.deps = deps; slot.fn = fn }
      return slot.fn
    }

    useSyncExternalStore(subscribe, getSnapshot) {
      const value = getSnapshot()
      const slot = this.hook('store', () => {})
      if (slot.subscribe !== subscribe) {
        if (typeof slot.unsubscribe === 'function') {
          try { slot.unsubscribe() } catch { /* ignore */ }
        }
        slot.subscribe = subscribe
        slot.unsubscribe = subscribe(() => { if (!this.unmounted) this.dirty = true })
      }
      return value
    }

    render() {
      this.index = 0
      this.pending = []
      const prev = activeRenderer
      activeRenderer = this
      try {
        this.tree = this.Component(this.props)
        const jobs = this.pending
        this.pending = []
        for (const job of jobs) job()
      } finally {
        activeRenderer = prev
      }
      return this.tree
    }

    unmount() {
      this.unmounted = true
      for (const slot of this.hooks) {
        if (slot.kind === 'effect' && typeof slot.cleanup === 'function') {
          try { slot.cleanup() } catch { /* ignore */ }
        }
        if (slot.kind === 'store' && typeof slot.unsubscribe === 'function') {
          try { slot.unsubscribe() } catch { /* ignore */ }
        }
      }
    }
  }

  const renderers = []
  let activeDirectoryStore = null
  let directoryCurrent = directories?.current || null
  const directoryListeners = new Set()
  const modelDirectories = directories === undefined ? undefined : {
    directoryFor(sessionId) {
      return {
        store: {
          getSnapshot: () => ({ current: directoryCurrent }),
          subscribe(listener) {
            directoryListeners.add(listener)
            return () => directoryListeners.delete(listener)
          },
        },
      }
    },
  }

  const registrations = new Map()
  const disposers = []
  let currentLocale = locale
  const localeListeners = new Set()
  const localeService = {
    getSnapshot: () => ({ active: currentLocale, revision: 0 }),
    getLocale: () => ({ active: currentLocale }),
    subscribe: (listener) => {
      if (localeAtSubscribe) currentLocale = localeAtSubscribe
      localeListeners.add(listener)
      return () => { localeListeners.delete(listener) }
    },
  }
  const ctx = {
    locale: localeService,
    get(name) {
      if (name === 'locale') return localeService
      if (name === 'modelDirectories') return modelDirectories
      return undefined
    },
    effect(callback) {
      const disposer = callback()
      if (typeof disposer === 'function') disposers.push(disposer)
      return () => {}
    },
    slots: {
      inject(_key, callback) { callback() },
      register(meta, component) {
        registrations.set(meta.name, { meta, component })
        return () => registrations.delete(meta.name)
      },
    },
  }

  const client = definition.factory((name) => {
    if (name === 'react') return ReactFacade
    throw new Error(`unexpected require ${name}`)
  })
  client.apply(ctx)

  function evalNode(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return []
    if (typeof node === 'string' || typeof node === 'number') return [{ type: '#text', text: String(node) }]
    if (Array.isArray(node)) return node.flatMap(evalNode)
    if (node.type === FRAGMENT) return node.children.flatMap(evalNode)
    if (typeof node.type === 'function') {
      const props = { ...node.props }
      if (node.children.length > 0) props.children = node.children.length === 1 ? node.children[0] : node.children
      return evalNode(node.type(props))
    }
    if (node.props?.ref && typeof node.props.ref === 'object') {
      node.props.ref.current = {
        role: node.props.role || null,
        tagName: typeof node.type === 'string' ? String(node.type).toUpperCase() : '',
        getBoundingClientRect: () => ({
          left: 20,
          right: 160,
          top: window.innerHeight - 80,
          bottom: window.innerHeight - 60,
          width: 140,
          height: 20,
        }),
        focus(options) {
          document.activeElement = this
          this.lastFocusOptions = options
        },
        querySelectorAll() { return [] },
        contains() { return false },
      }
    }
    return [{ type: node.type, props: node.props, children: node.children.flatMap(evalNode) }]
  }

  function renderTree(renderer) {
    return evalNode(renderer.tree)
  }

  function mount(metaName, props) {
    const entry = registrations.get(metaName)
    assert.ok(entry, `registration ${metaName} should exist`)
    const renderer = new Renderer(entry.component, props)
    renderers.push(renderer)
    renderer.render()
    return renderer
  }

  function setDirectoryProvider(provider) {
    directoryCurrent = provider ? { provider, model: 'm' } : null
    for (const listener of directoryListeners) listener()
  }

  function setLocale(next) {
    currentLocale = next
    for (const listener of [...localeListeners]) listener()
  }

  async function settle(renderer, maxRounds = 16) {
    for (let round = 0; round < maxRounds; round++) {
      await new Promise((resolve) => setImmediate(resolve))
      if (renderer.dirty) {
        renderer.dirty = false
        renderer.render()
        continue
      }
      if (round >= 2) break
    }
  }

  function cleanup() {
    for (const renderer of renderers) renderer.unmount()
    for (const disposer of disposers.reverse()) {
      try { disposer() } catch { /* ignore */ }
    }
    for (const t of intervals) clearInterval(t)
    intervals.clear()
    for (const t of timers) clearTimeout(t)
    timers.clear()
  }

  return {
    mount, renderTree, settle, cleanup, setDirectoryProvider, setLocale, fetchCalls, registrations, document, window,
  }
}

function collectText(elements) {
  const out = []
  const visit = (el) => {
    if (Array.isArray(el)) { el.forEach(visit); return }
    if (!el) return
    if (el.type === '#text') { out.push(el.text); return }
    for (const c of el.children || []) visit(c)
  }
  visit(elements)
  return out.join(' ')
}

function findAll(elements, predicate) {
  const out = []
  const visit = (el) => {
    if (Array.isArray(el)) { el.forEach(visit); return }
    if (!el || typeof el !== 'object') return
    if (el.type !== '#text' && predicate(el)) out.push(el)
    for (const c of el.children || []) visit(c)
  }
  visit(elements)
  return out
}

function byClass(elements, className) {
  return findAll(elements, (el) => String(el.props?.className || '').split(/\s+/).includes(className))
}

function findButton(elements) {
  return findAll(elements, (el) => el.type === 'button' && el.props['aria-haspopup'] === 'dialog')[0]
}

const isoFuture = new Date(Date.now() + 2 * 3600_000).toISOString()

const SAMPLE_SERVER = {
  name: 'gpu-node-1',
  host: '10.0.0.10',
  sampledAt: isoFuture,
  exporterOk: true,
  loadedModels: ['example-model-7b-instruct-q4', 'secondary-model-not-active'],
  ram: { totalBytes: 197930147840, availableBytes: 161492422656, usedBytes: 36437725184, percent: 18 },
  load: { load1: 0.23, load5: 0.29, load15: 0.27 },
  gpus: [
    { index: '0', name: 'Tesla P40', memoryUsedBytes: 6128926720, memoryTotalBytes: 25769803776, memoryPercent: 24, utilizationPercent: 0, temperatureC: 50, powerWatts: 49.51, powerCapWatts: 125 },
    { index: '1', name: 'Tesla P40', memoryUsedBytes: 15354298368, memoryTotalBytes: 25769803776, memoryPercent: 60, utilizationPercent: 7, temperatureC: 40, powerWatts: 51.82, powerCapWatts: 125 },
  ],
}

function makeSnapshot() {
  return {
    ok: true,
    fetchedAt: new Date().toISOString(),
    configuredIds: ['opencode-main', 'nanogpt', 'openai-codex', 'routerai', 'antigravity-cpa', 'openai-api', 'local-llm-ssh', 'local-llm-lan', 'local-llm-alt'],
    providers: [
      {
        id: 'opencode-main', displayName: 'OpenCode подписка Main', kind: 'opencode-go', ok: true, fetchedAt: isoFuture,
        meters: [
          { id: 'rolling', labelKey: 'rolling', percent: 12, status: 'ok', resetsAt: isoFuture },
          { id: 'weekly', labelKey: 'weekly', percent: 40, status: 'ok', resetsAt: isoFuture },
          { id: 'monthly', labelKey: 'monthly', percent: 20, status: 'ok', resetsAt: isoFuture },
        ],
        balances: [], stats: [],
      },
      {
        id: 'nanogpt', displayName: 'NanoGPT', kind: 'nanogpt', ok: true, plan: 'active', fetchedAt: isoFuture,
        meters: [
          { id: 'weeklyInputTokens', labelKey: 'weeklyInputTokens', percent: 0, status: 'ok', resetsAt: isoFuture },
          { id: 'dailyImages', labelKey: 'dailyImages', percent: 0, status: 'ok', resetsAt: isoFuture },
        ],
        balances: [{ id: 'usd', currency: 'USD', amount: 0 }],
        stats: [
          { id: 'spend30d', amount: 0, currency: 'USD' },
          { id: 'requests30d', count: 895 },
          { id: 'tokens30d', count: 116_988_504 },
        ],
      },
      {
        id: 'openai-codex', displayName: 'OpenAI подписка', kind: 'openai-codex', ok: true, plan: 'pro', fetchedAt: isoFuture,
        meters: [{ id: 'codex:primary', labelKey: 'weekly', percent: 100, status: 'rate-limited', resetsAt: isoFuture }],
        balances: [{ id: 'credits', currency: 'credits', amount: 3573.91 }], stats: [],
      },
      {
        id: 'routerai', displayName: 'RouterAI RU', kind: 'routerai', ok: true, fetchedAt: isoFuture,
        meters: [], balances: [{ id: 'rub', currency: 'RUB', amount: 100.21 }],
        stats: [{ id: 'monthlySpend', amount: 0.04, currency: 'RUB' }, { id: 'monthlyLimit', amount: 0, currency: 'RUB' }],
      },
      {
        id: 'antigravity-cpa', displayName: 'Antigravity Gemini (CPA подписка)', kind: 'antigravity', ok: true, fetchedAt: isoFuture,
        meters: [
          { id: 'gemini-weekly', labelKey: 'weekly', group: 'Gemini Models', percent: 80, status: 'ok', resetsAt: isoFuture },
          { id: 'gemini-5h', labelKey: 'rolling', group: 'Gemini Models', percent: 70, status: 'ok', resetsAt: isoFuture },
          { id: '3p-weekly', labelKey: 'weekly', group: 'Claude and GPT models', percent: 50, status: 'ok', resetsAt: isoFuture },
          { id: '3p-5h', labelKey: 'rolling', group: 'Claude and GPT models', percent: 0, status: 'ok', resetsAt: null },
          { id: 'model:gemini-2.5-flash:WTUS', labelKey: 'geminiModel', label: 'gemini-2.5-flash', percent: 5, status: 'ok', resetsAt: isoFuture },
          { id: 'model:gemini-3-flash:WTUS', labelKey: 'geminiModel', label: 'gemini-3-flash', percent: 50, status: 'ok', resetsAt: isoFuture },
        ],
        balances: [], stats: [],
      },
      {
        id: 'openai-api', displayName: 'OpenAI API', kind: 'openai-api', ok: false, code: 'NO_PERMISSION',
        error: 'Missing scopes: api.usage.read', fetchedAt: isoFuture, meters: [], balances: [], stats: [],
      },
      { id: 'local-llm-ssh', displayName: 'Local LLM (SSH)', kind: 'local', ok: true, fetchedAt: isoFuture, server: SAMPLE_SERVER, meters: [], balances: [], stats: [] },
      { id: 'local-llm-lan', displayName: 'Local GLM (вместо Alt)', kind: 'local', ok: true, fetchedAt: isoFuture, server: SAMPLE_SERVER, meters: [], balances: [], stats: [] },
      { id: 'local-llm-alt', displayName: 'Local Alt (LAN)', kind: 'local', ok: true, fetchedAt: isoFuture, server: SAMPLE_SERVER, meters: [], balances: [], stats: [] },
    ],
  }
}

function dockProps({ projection = { lastUsed: null, next: null }, directories } = {}) {
  return {
    sessionId: 'sess-1',
    useProjection: () => projection,
    useSession: (selector) => selector({ running: false }),
    useDocumentPortal: () => null,
  }
}

function liteSnapshot(overrides = {}) {
  const provider = {
    id: 'gateway', displayName: 'LiteLLM', kind: 'litellm', ok: true, fetchedAt: isoFuture,
    server: SAMPLE_SERVER, balances: [],
    meters: [{ id: 'litellm-budget', labelKey: 'keyBudget', percent: 25, status: 'ok', resetsAt: isoFuture }],
    stats: [
      { id: 'keySpend', amount: 2.5, currency: 'USD' },
      { id: 'keyBudget', amount: 10, currency: 'USD' },
      { id: 'keyRemaining', amount: 7.5, currency: 'USD' },
      { id: 'rpmLimit', count: 30 },
      { id: 'tpmLimit', count: 120000 },
    ],
    ...overrides,
  }
  return { ok: true, fetchedAt: isoFuture, configuredIds: [provider.id], providers: [provider] }
}

async function openLiteDock(h) {
  const dock = h.mount('conversation.composer.dock', dockProps({
    projection: { lastUsed: null, next: { provider: 'gateway', model: 'm' } },
  }))
  await h.settle(dock)
  findButton(h.renderTree(dock)).props.onClick()
  await h.settle(dock)
  dock.render()
  await h.settle(dock)
  return dock
}


export { makeHarness, makeSnapshot, liteSnapshot, openLiteDock, byClass, findAll, collectText, findButton, dockProps, isoFuture, SAMPLE_SERVER }
