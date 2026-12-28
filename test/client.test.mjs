import test from 'node:test'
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

test('Composer pill resolves the active provider from the real {lastUsed,next} projection shape', async () => {
  const h = makeHarness({ response: makeSnapshot() })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'routerai', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /RouterAI/)
    assert.match(text, /100\.21/)
    assert.doesNotMatch(text, /gmail/)
    // Activating a different provider via projection pending state updates the pill immediately.
    renderer.props = dockProps({ projection: { lastUsed: { provider: 'routerai', model: 'm' }, next: { provider: 'opencode-main', model: 'm' } } })
    renderer.render()
    text = collectText(h.renderTree(renderer))
    assert.match(text, /Go Main/)
    assert.match(text, /5h 88% \/ wk 60% \/ mo 80%/)
  } finally {
    h.cleanup()
  }
})

test('Composer pill uses the model-directory store for blank sessions and reacts to selection changes', async () => {
  const directoryState = { current: { provider: 'routerai', model: 'm' } }
  const h = makeHarness({ response: makeSnapshot(), directories: directoryState })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({ projection: { lastUsed: null, next: null } }))
    await h.settle(renderer)
    let text = collectText(h.renderTree(renderer))
    assert.match(text, /RouterAI/)
    assert.doesNotMatch(text, /Go Main/)

    h.setDirectoryProvider('opencode-main')
    renderer.dirty = false
    await h.settle(renderer)
    // setDirectoryProvider notifies the store subscription, which marks the renderer dirty.
    renderer.render()
    await h.settle(renderer)
    text = collectText(h.renderTree(renderer))
    assert.match(text, /Go Main/)
  } finally {
    h.cleanup()
  }
})

test('Composer pill does not choose an unrelated errored provider when no active provider is known', async () => {
  const h = makeHarness({ response: makeSnapshot() })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps())
    await h.settle(renderer)
    const text = collectText(h.renderTree(renderer))
    assert.match(text, /Go Main/)
    assert.doesNotMatch(text, /gmail/)
  } finally {
    h.cleanup()
  }
})

test('Popover shows all providers, highlights the active one, groups local servers, and distinguishes warnings/limits', async () => {
  const h = makeHarness({ response: makeSnapshot() })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'routerai', model: 'm' } },
    }))
    await h.settle(renderer)

    let tree = h.renderTree(renderer)
    let buttons = findAll(tree, (el) => el.type === 'button' && el.props['aria-haspopup'] === 'dialog')
    assert.equal(buttons.length, 1)
    buttons[0].props.onClick()
    await h.settle(renderer)
    // updatePosition runs in an effect after opening; rerender to paint the portal.
    renderer.render()
    await h.settle(renderer)

    tree = h.renderTree(renderer)
    const text = collectText(tree)
    assert.match(text, /Provider usage/)
    assert.match(text, /Refresh/)
    for (const name of ['OpenCode подписка Main', 'NanoGPT', 'OpenAI подписка', 'RouterAI RU', 'Antigravity Gemini (CPA подписка)', 'OpenAI API']) {
      assert.ok(text.includes(name), `popover should include ${name}`)
    }
    // Local profiles sharing the server are represented only by the server card and its active model.
    for (const localName of ['Local LLM (SSH)', 'Local GLM (вместо Alt)', 'Local Alt (LAN)']) {
      assert.equal(text.includes(localName), false, `popover must not list local profile ${localName}`)
    }
    assert.equal(text.includes('Subscription active'), true)
    assert.doesNotMatch(text, /Provider profiles on this server/)
    assert.match(text, /Claude and GPT models · Weekly/)
    assert.equal(text.includes('Local server — no quota'), false)
    assert.equal(findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-provider-active')).length, 1)
    // Local providers sharing one server are merged into ONE server card.
    assert.equal(byClass(tree, 'ocg-server-group').length, 1)
    assert.equal(byClass(tree, 'ocg-local-list').length, 0)
    assert.equal(byClass(tree, 'ocg-local-row').length, 0)
    assert.equal(byClass(tree, 'ocg-server-member').length, 0)
    assert.equal(byClass(tree, 'ocg-server-members').length, 0)
    assert.equal(text.includes('secondary-model-not-active'), false)
    // Gemini exposes both weekly and 5-hour group windows; per-model details stay in the 5h tooltip.
    const geminiWeeklyMeters = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-meter') && collectText(el).includes('Gemini models · Weekly'))
    assert.equal(geminiWeeklyMeters.length, 1)
    assert.match(collectText(geminiWeeklyMeters[0]), /Remaining 20%/)
    const gemini5hMeters = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-meter') && collectText(el).includes('Gemini models · 5-hour'))
    assert.equal(gemini5hMeters.length, 1)
    assert.match(collectText(gemini5hMeters[0]), /Remaining 30%/)
    assert.match(gemini5hMeters[0].props.title, /gemini-2\.5-flash: Remaining 95%/)
    assert.match(gemini5hMeters[0].props.title, /gemini-3-flash: Remaining 50%/)
    assert.equal(text.includes('Gemini models · 2'), false)
    assert.equal(text.includes('gemini-2.5-flash'), false)
    // Server metrics carry semantic color classes and progress bars for RAM and GPUs.
    assert.ok(byClass(tree, 'ocg-track-sm').length >= 3, 'RAM + 2 GPU VRAM progress bars should render')
    assert.ok(byClass(tree, 'ocg-val-ok').length >= 3, 'healthy server metrics should use semantic ok color class')
    // GPU/server panel for the shared local server is rendered once, with every requested metric.
    assert.equal(byClass(tree, 'ocg-server').length, 1)
    assert.equal(byClass(tree, 'ocg-gpu').length, 2)
    assert.match(text, /Server · gpu-node-1/)
    assert.match(text, /Loaded model: example-model-7b-instruct-q4/)
    assert.match(text, /RAM 33\.9 \/ 184\.3 GiB \(18%\)/)
    assert.match(text, /Load average 0\.23 \/ 0\.29 \/ 0\.27/)
    assert.match(text, /GPU 0 · Tesla P40/)
    assert.match(text, /VRAM: 5\.7 \/ 24 GiB \(24%\)/)
    assert.match(text, /Load: 0%/)
    assert.match(text, /Temp: 50°C/)
    assert.match(text, /Power: 49\.5 \/ 125 W/)
    assert.match(text, /GPU 1 · Tesla P40/)
    assert.match(text, /Load: 7%/)
    assert.match(text, /Temp: 40°C/)
    // Missing scopes use warning style; limit reached uses error chip.
    const warnNodes = byClass(tree, 'ocg-warn-text')
    assert.equal(warnNodes.length, 1)
    assert.match(collectText(warnNodes), /api\.usage\.read/)
    assert.equal(byClass(tree, 'ocg-err-text').length, 0)
    assert.ok(findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-chip-err')).length >= 1)
    assert.match(text, /\/provider-usage/)

    // Escape closes the popover through the document listener.
    h.document.dispatch('keydown', { key: 'Escape' })
    renderer.render()
    tree = h.renderTree(renderer)
    assert.equal(findAll(tree, (el) => el.props?.role === 'dialog').length, 0)
  } finally {
    h.cleanup()
  }
})

test('Exhausted providers collapse dynamically and the popover stays inside the viewport height', async () => {
  const snap = makeSnapshot()
  const h = makeHarness({ response: async () => snap, innerWidth: 390, innerHeight: 560 })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)

    let tree = h.renderTree(renderer)
    const compactCards = byClass(tree, 'ocg-provider-compact')
    assert.equal(compactCards.length, 1)
    const compactText = collectText(compactCards[0])
    assert.match(compactText, /OpenAI подписка/)
    assert.match(compactText, /Limit reached/)
    assert.match(compactText, /Weekly: Remaining 0% · resets in /)
    assert.equal(findAll(compactCards[0], (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-meter')).length, 0)
    // Quota is exhausted, but Codex credits still keep the subscription working
    // and must remain visible at a glance in the compact card.
    const compactBalances = findAll(compactCards[0], (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-balances'))
    assert.equal(compactBalances.length, 1)
    assert.match(collectText(compactBalances[0]), /Credits 3,573\.91 cr\./)
    assert.equal(collectText(compactBalances[0]).includes('$'), false)
    assert.match(compactCards[0].props.title, /Credits: 3,573\.91 cr\./)
    assert.equal(compactCards[0].props['data-exhausted'], 'true')

    const popover = byClass(tree, 'ocg-popover')[0]
    const style = popover.props.style
    const maxHeight = Number.parseFloat(String(style.maxHeight || ''))
    assert.ok(maxHeight <= 560 - 24, `popover max height ${maxHeight} must fit viewport`)
    if (style.top) assert.ok(Number.parseFloat(String(style.top)) + maxHeight <= 560 - 12)
    if (style.bottom) assert.ok(Number.parseFloat(String(style.bottom)) + maxHeight <= 560 - 12)

    // Once the quota resets, the same card expands automatically on the next snapshot.
    const codexMeter = snap.providers.find((p) => p.id === 'openai-codex').meters[0]
    codexMeter.percent = 25
    codexMeter.status = 'ok'
    const refreshButton = findAll(tree, (el) => el.type === 'button' && collectText(el) === 'Refresh')[0]
    assert.ok(refreshButton)
    refreshButton.props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    assert.equal(byClass(tree, 'ocg-provider-compact').length, 0)
    const codexCard = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-provider') && collectText(el).includes('OpenAI подписка'))[0]
    assert.ok(codexCard)
    assert.ok(findAll(codexCard, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-meter')).length >= 1)
    assert.match(collectText(codexCard), /Credits/)
  } finally {
    h.cleanup()
  }
})

test('Plan chips distinguish OpenCode Go / Go Plus and Google AI subscription tiers', async () => {
  const snap = makeSnapshot()
  snap.providers.find((p) => p.id === 'opencode-main').plan = 'Go Plus'
  snap.providers.find((p) => p.id === 'antigravity-cpa').plan = 'Google AI Pro'
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    const tree = h.renderTree(renderer)
    const planChipTexts = byClass(tree, 'ocg-chip-muted').map((n) => collectText(n))
    assert.ok(planChipTexts.includes('GO PLUS'), `expected GO PLUS plan chip, got ${planChipTexts.join(', ')}`)
    assert.ok(planChipTexts.includes('GOOGLE AI PRO'), `expected GOOGLE AI PRO plan chip, got ${planChipTexts.join(', ')}`)
    assert.ok(planChipTexts.includes('PRO'), `expected PRO plan chip, got ${planChipTexts.join(', ')}`)
    assert.equal(planChipTexts.includes('Subscription active'), true)
    // Compact exhausted providers keep their plan chip too.
    const compactCodex = byClass(tree, 'ocg-provider-compact').find((n) => collectText(n).includes('OpenAI подписка'))
    assert.ok(compactCodex)
    assert.equal(byClass(compactCodex, 'ocg-chip-muted').some((n) => collectText(n) === 'PRO'), true)

    h.setLocale('ru')
    await h.settle(renderer)
    const ruTree = h.renderTree(renderer)
    const ruPlanChips = byClass(ruTree, 'ocg-chip-muted').map((n) => collectText(n))
    assert.ok(ruPlanChips.includes('GO PLUS'))
    assert.ok(ruPlanChips.includes('GOOGLE AI PRO'))
    assert.ok(ruPlanChips.includes('PRO'))
  } finally {
    h.cleanup()
  }
})

test('Exhausted Codex pill and compact card keep showing remaining credits in both locales', async () => {
  const h = makeHarness({ response: makeSnapshot() })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'openai-codex', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    let button = findButton(tree)
    let text = collectText(tree)
    assert.match(text, /Codex/)
    assert.match(text, /wk 0%/)
    assert.match(text, /Credits 3,573\.91 cr\./)
    assert.match(button.props['aria-label'], /Credits 3,573\.91 cr\./)
    assert.match(button.props.title, /Credits: 3,573\.91 cr\./)

    // Compact card shows the same credit balance in Russian.
    findButton(tree).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    h.setLocale('ru')
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    button = findButton(tree)
    assert.match(collectText(button), /нед 0%/)
    assert.match(collectText(button), /Кредиты 3[\u00A0 ]573,91 кр\./)
    const compact = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-provider-compact'))[0]
    assert.ok(compact)
    const balances = findAll(compact, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-balances'))
    assert.equal(balances.length, 1)
    assert.match(collectText(balances[0]), /Кредиты 3[\u00A0 ]573,91 кр\./)
  } finally {
    h.cleanup()
  }
})

test('Locale is reconciled when it changes between render and subscription', async () => {
  const h = makeHarness({ response: makeSnapshot(), localeAtSubscribe: 'de' })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps())
    await h.settle(renderer)
    assert.match(findButton(h.renderTree(renderer)).props['aria-label'], /^Nutzung nach Anbieter/)
  } finally { h.cleanup() }
})

test('Localized snapshot failure does not leak the English HTTP message', async () => {
  for (const status of [403, 405]) {
    const h = makeHarness({ locale: 'ru', response: { __error: true, status, error: 'Owner access required.' } })
    try {
      const renderer = h.mount('conversation.composer.dock', dockProps())
      await h.settle(renderer)
      findButton(h.renderTree(renderer)).props.onClick()
      await h.settle(renderer)
      const text = collectText(h.renderTree(renderer))
      assert.ok(text.includes(`HTTP ${status}`), text)
      assert.doesNotMatch(text, /Owner access required/)
    } finally { h.cleanup() }
  }
})

test('German token totals and error tooltips match the active language', async () => {
  const response = makeSnapshot()
  response.providers.flatMap(p => p.stats || []).find(s => s.id === 'tokens30d').count = 1_500_000
  const h = makeHarness({ response, locale: 'de' })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps())
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    const tree = h.renderTree(renderer)
    assert.match(collectText(tree), /1,5 M/)
    const warning = byClass(tree, 'ocg-warn-text').find(el => collectText(el).includes('api.usage.read'))
    assert.ok(warning)
    assert.equal(warning.props.title, collectText(warning))
  } finally { h.cleanup() }
})

test('Initial fetch failure is shown in the popover without crashing', async () => {
  const h = makeHarness({ response: { __error: true, status: 500, error: 'boom' } })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps())
    await h.settle(renderer)
    let text = collectText(h.renderTree(renderer))
    assert.match(text, /Provider usage !/)
    const btn = findAll(h.renderTree(renderer), (el) => el.type === 'button' && el.props['aria-haspopup'] === 'dialog')[0]
    btn.props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    text = collectText(h.renderTree(renderer))
    assert.match(text, /Failed to load usage: boom/)
  } finally {
    h.cleanup()
  }
})

test('Provider settings card renders provider-specific content and local/no-permission states', async () => {
  const h = makeHarness({ response: makeSnapshot() })
  try {
    const routerCard = h.mount('settings.models.provider-card', {
      provider: { provider: 'routerai' }, configured: true, keyConfigured: true,
    })
    await h.settle(routerCard)
    let tree = h.renderTree(routerCard)
    let text = collectText(tree)
    assert.match(text, /Limits and balance/)
    assert.match(text, /Balance/)
    assert.match(text, /100\.21/)
    assert.match(text, /Monthly spend/)
    assert.match(text, /100\.21|0\.04/)
    assert.equal(byClass(tree, 'ocg-card').length, 1)
    assert.equal(byClass(tree, 'ocg-btn').length, 1)

    const nanoCard = h.mount('settings.models.provider-card', {
      provider: { provider: 'nanogpt' }, configured: true, keyConfigured: true,
    })
    await h.settle(nanoCard)
    tree = h.renderTree(nanoCard)
    const nanoText = collectText(tree)
    assert.match(nanoText, /Subscription active/)
    assert.equal(findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-chip') && collectText([el]) === 'active').length, 0)

    const apiCard = h.mount('settings.models.provider-card', {
      provider: { provider: 'openai-api' }, configured: true, keyConfigured: true,
    })
    await h.settle(apiCard)
    tree = h.renderTree(apiCard)
    assert.equal(byClass(tree, 'ocg-warn-text').length, 1)
    assert.match(collectText(tree), /api\.usage\.read/)

    const localCard = h.mount('settings.models.provider-card', {
      provider: { provider: 'local-llm-lan' }, configured: true, keyConfigured: false,
    })
    await h.settle(localCard)
    tree = h.renderTree(localCard)
    assert.equal(byClass(tree, 'ocg-card').length, 1)
    assert.equal(byClass(tree, 'ocg-card-muted').length, 0)
    const localText = collectText(tree)
    assert.match(localText, /Server/)
    assert.match(localText, /Tesla P40/)
    assert.match(localText, /184\.3 GiB/)
    assert.match(localText, /50°C/)
    assert.match(localText, /example-model-7b-instruct-q4/)
    assert.equal(localText.includes('secondary-model-not-active'), false)

    // A local provider without a metrics source still uses the old muted notice.
    const noMetricsSnapshot = makeSnapshot()
    for (const p of noMetricsSnapshot.providers) {
      if (p.kind === 'local') delete p.server
    }
    const hNoMetrics = makeHarness({ response: noMetricsSnapshot })
    try {
      const noMetricsCard = hNoMetrics.mount('settings.models.provider-card', {
        provider: { provider: 'local-llm-lan' }, configured: true, keyConfigured: false,
      })
      await hNoMetrics.settle(noMetricsCard)
      tree = hNoMetrics.renderTree(noMetricsCard)
      assert.equal(byClass(tree, 'ocg-card-muted').length, 1)
      assert.match(collectText(tree), /Local server — no quota/)
      assert.equal(byClass(tree, 'ocg-card').length, 0)
    } finally {
      hNoMetrics.cleanup()
    }

    // Dormant/unconfigured rows must render nothing.
    const hidden = h.mount('settings.models.provider-card', {
      provider: { provider: 'routerai' }, configured: false, keyConfigured: false,
    })
    await h.settle(hidden)
    assert.equal(collectText(h.renderTree(hidden)).trim(), '')

    // Rate-limited settings card must render exactly ONE Limit reached chip (no duplicate in title).
    const codexCard = h.mount('settings.models.provider-card', {
      provider: { provider: 'openai-codex' }, configured: true, keyConfigured: true,
    })
    await h.settle(codexCard)
    tree = h.renderTree(codexCard)
    const limitChips = byClass(tree, 'ocg-chip-err').filter((el) => collectText([el]) === 'Limit reached')
    assert.equal(limitChips.length, 1, 'rate-limited settings card must not duplicate Limit reached chip')
  } finally {
    h.cleanup()
  }
})

test('Stats-only OpenAI API and Gemini-only Antigravity states still summarize in the pill and tooltip', async () => {
  const snap = makeSnapshot()
  const openai = snap.providers.find((p) => p.id === 'openai-api')
  openai.ok = true
  openai.code = null
  openai.error = null
  openai.stats = [{ id: 'spend30d', amount: 326.83, currency: 'USD' }]
  const ant = snap.providers.find((p) => p.id === 'antigravity-cpa')
  ant.meters = ant.meters.filter((m) => m.labelKey === 'geminiModel')
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'openai-api', model: 'm' } },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /OpenAI API/)
    assert.match(text, /326\.83/)
    assert.doesNotMatch(text, /no data/)
    const button = findAll(tree, (el) => el.type === 'button' && el.props['aria-haspopup'] === 'dialog')[0]
    assert.match(button.props.title, /Last 30 days: \$326\.83/)

    renderer.props = dockProps({ projection: { lastUsed: null, next: { provider: 'antigravity-cpa', model: 'm' } } })
    renderer.render()
    tree = h.renderTree(renderer)
    text = collectText(tree)
    assert.match(text, /Antigravity/)
    assert.match(text, /2 Gemini · Remaining 50%/)
    const button2 = findAll(tree, (el) => el.type === 'button' && el.props['aria-haspopup'] === 'dialog')[0]
    assert.match(button2.props.title, /Gemini models: 2 · Remaining 50%/)
  } finally {
    h.cleanup()
  }
})

test('OpenAI API shows confirmed credit independently of an inactive budget in both languages', async () => {
  const snap = makeSnapshot()
  const openai = snap.providers.find((p) => p.id === 'openai-api')
  openai.ok = true
  openai.code = null
  openai.error = null
  openai.meters = [{
    id: 'openai-monthly-limit', labelKey: 'monthlyLimit', percent: 82, status: 'ok', resetsAt: isoFuture,
  }]
  openai.stats = [
    { id: 'spend30d', amount: 326.83, currency: 'USD' },
    { id: 'monthlySpend', amount: 326.83, currency: 'USD' },
    { id: 'monthlyLimit', amount: 400, currency: 'USD' },
    { id: 'monthlyRemaining', amount: 73.17, currency: 'USD' },
    { id: 'spendLimitInactive', flag: true },
  ]
  openai.stale = true
  openai.staleCode = 'NO_PERMISSION'
  openai.balances = [{ id: 'openai-credit', amount: 0.56, currency: 'USD' }]
  openai.stats.push({ id: 'creditAt', count: Math.floor(Date.now() / 1000) })
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'openai-api', model: 'm' } },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /OpenAI API/)
    assert.match(text, /Balance \$0\.56/)
    const button = findButton(tree)
    assert.match(button.props.title, /Balance: \$0\.56/)
    assert.doesNotMatch(button.props.title, /73\.17|Remaining 18%/)
    button.props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    const card = () => byClass(h.renderTree(renderer), 'ocg-provider').find(n => collectText(n).includes('OpenAI API'))
    assert.match(collectText(card()), /Balance.*0\.56.*Monthly spend: \$326\.83/)
    assert.doesNotMatch(collectText(card()), /73\.17|High usage|18%|400\.00/)
    assert.equal(byClass(card(), 'ocg-meter').length, 0)
    h.setLocale('ru')
    await h.settle(renderer)
    assert.match(collectText(card()), /Баланс.*0,56.*Расход за месяц: 326,83/)
    assert.doesNotMatch(collectText(card()), /73,17|Высокий расход|18%/)
    openai.balances[0].amount = -2.75
    byClass(h.renderTree(renderer), 'ocg-btn')[0].props.onClick()
    await h.settle(renderer)
    assert.match(collectText(card()), /Баланс.*[-−]2,75.*Расход за месяц: 326,83/)
  } finally { h.cleanup() }
})

test('Stale provider data stays visible with hollow dot, stale chip, and localized warning', async () => {
  const snap = makeSnapshot()
  const opencode = snap.providers.find((p) => p.id === 'opencode-main')
  opencode.stale = true
  opencode.staleCode = 'TIMEOUT'
  opencode.error = 'Provider "opencode-main" did not finish within 80 ms.'
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /5h 88%/)
    assert.equal(byClass(tree, 'ocg-dot-stale').length, 1)
    assert.equal(byClass(tree, 'ocg-dot-warn').length, 0)
    let button = findButton(tree)
    assert.match(button.props.title, /OpenCode подписка Main: .*5-hour: Remaining 88%.*\(Stale\)/)

    button.props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    text = collectText(tree)
    assert.match(text, /5h 88%/)
    assert.match(text, /Showing last successful data: The provider did not respond in time\./)
    assert.equal(byClass(tree, 'ocg-chip-warn').some((n) => collectText(n) === 'Stale'), true)
    assert.equal(byClass(tree, 'ocg-err-text').length, 0)
    assert.equal(byClass(tree, 'ocg-popover')[0].props['aria-busy'], false)
    assert.equal(findButton(tree).props['aria-controls'], 'ocg-usage-popover-sess-1')
    assert.equal(byClass(tree, 'ocg-popover')[0].props.id, 'ocg-usage-popover-sess-1')

    h.setLocale('ru')
    await h.settle(renderer)
    text = collectText(h.renderTree(renderer))
    assert.match(text, /Показаны последние успешные данные: Провайдер не ответил вовремя\./)
    assert.match(text, /Устарело/)
  } finally {
    h.cleanup()
  }
})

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

test('Catalog-only routes have no empty cards; budgets and failures remain visible', async () => {
  const response = liteSnapshot({ meters: [], stats: [{ id: 'modelCount', count: 8 }, { id: 'keyBudgetUnavailable', flag: true }] })
  response.providers.push({ ...response.providers[0], id: 'paid', displayName: 'Paid', stats: [{ id: 'keySpend', amount: 0, currency: 'USD' }] },
    { ...response.providers[0], id: 'failed', displayName: 'Failed', ok: false, code: 'TIMEOUT' })
  const h = makeHarness({ response })
  try {
    const tree = h.renderTree(await openLiteDock(h))
    assert.equal(byClass(tree, 'ocg-server-group').length, 1)
    assert.equal(byClass(tree, 'ocg-provider').length, 3)
    assert.match(collectText(tree), /Paid.*Key spend.*Failed/)
    assert.doesNotMatch(collectText(tree), /no data|Available models/i)
  } finally { h.cleanup() }
})

test('Inference-only LiteLLM shows no fabricated usage and leaves GPUs in a separate card', async () => {
  const h = makeHarness({ response: liteSnapshot({ meters: [], stats: [] }) })
  try {
    const tree = h.renderTree(await openLiteDock(h))
    assert.match(collectText(findButton(tree)), /no data/)
    assert.doesNotMatch(collectText(findButton(tree)) + findButton(tree).props.title, /GPU|VRAM/)
    assert.equal(byClass(tree, 'ocg-server-group').length, 1)
    assert.equal(byClass(tree, 'ocg-gpu').length, 2)
    assert.doesNotMatch(collectText(tree), /No key budget cap|Key spend/)
  } finally { h.cleanup() }
})

test('LiteLLM shows key budget, reset, rate caps with GPUs only in the dock server card', async () => {
  const h = makeHarness({ response: liteSnapshot(), innerWidth: 390 })
  try {
    const dock = await openLiteDock(h)
    const card = h.mount('settings.models.provider-card', { provider: { provider: 'gateway' }, configured: true, keyConfigured: true })
    await h.settle(card)
    const button = findButton(h.renderTree(dock))
    assert.match(collectText(button), /LiteLLM.*Left \$7\.50/)
    assert.match(button.props.title, /Key budget: Remaining 75%/)
    for (const view of [dock, card]) {
      const tree = h.renderTree(view)
      const text = collectText(tree)
      assert.match(text, /Key spend: \$2\.50/)
      assert.match(text, /Key budget: \$10\.00/)
      assert.match(text, /Budget left: \$7\.50/)
      assert.match(text, /RPM limit: 30.*TPM limit: 120,000/)
      assert.doesNotMatch(text, /monthly|keyBudget|no quota/i)
      assert.match(collectText(byClass(tree, 'ocg-meter')), /Key budget.*Remaining 75%.*resets in/)
      assert.equal(byClass(tree, 'ocg-gpu').length, view === dock ? 2 : 0)
    }
    h.setLocale('ru')
    await h.settle(dock)
    const ru = h.renderTree(dock)
    assert.match(collectText(findButton(ru)), /До лимита 7,50/)
    assert.match(collectText(ru), /Бюджет ключа.*Расход по ключу.*Остаток бюджета.*Лимит RPM.*Лимит TPM/)
  } finally {
    h.cleanup()
  }
})

test('Exhausted LiteLLM keys keep the server and overage visible', async () => {
  const response = liteSnapshot({
    meters: [{ id: 'litellm-budget', labelKey: 'keyBudget', percent: 100, status: 'rate-limited' }],
    stats: [{ id: 'keyOverage', amount: 1.25, currency: 'USD' }],
  })
  const h = makeHarness({ response })
  try {
    const tree = h.renderTree(await openLiteDock(h))
    assert.match(collectText(findButton(tree)), /Over limit \$1\.25/)
    assert.match(collectText(byClass(tree, 'ocg-stat-danger')), /Budget overage: \$1\.25/)
    assert.equal(byClass(tree, 'ocg-provider-compact').length, 0)
    assert.equal(byClass(tree, 'ocg-gpu').length, 2)
  } finally {
    h.cleanup()
  }
})

test('LiteLLM keeps key and server failures independent through refresh and recovery', async () => {
  let response = liteSnapshot()
  const h = makeHarness({ response: () => response })
  try {
    const dock = await openLiteDock(h)
    const card = h.mount('settings.models.provider-card', { provider: { provider: 'gateway' }, configured: true, keyConfigured: false })
    await h.settle(card)
    const refresh = async (overrides) => {
      response = liteSnapshot({ meters: [], stats: [], ...overrides })
      byClass(h.renderTree(card), 'ocg-btn')[0].props.onClick()
      await h.settle(card)
      await h.settle(dock)
      return h.renderTree(dock)
    }
    let tree = await refresh({ ok: false, code: 'NO_PERMISSION', error: 'internal detail' })
    assert.match(findButton(tree).props.title, /lacks permission/)
    for (const view of [tree, h.renderTree(card)]) {
      assert.match(collectText(view), /lacks permission/)
      assert.doesNotMatch(collectText(view), /internal detail|Key spend|Budget left|no quota/)
      assert.equal(byClass(view, 'ocg-gpu').length, view === tree ? 2 : 0)
    }
    tree = await refresh({ server: undefined, serverError: 'internal detail', stats: [
      { id: 'keySpend', amount: 0, currency: 'USD' }, { id: 'keyUnlimited', flag: true },
    ] })
    assert.match(collectText(findButton(tree)), /Key spend \$0\.00/)
    assert.match(collectText(tree), /No key budget cap.*Server metrics unavailable/)
    assert.doesNotMatch(collectText(tree), /internal detail|lacks permission|GPU/)
    assert.equal(byClass(tree, 'ocg-dot-warn').length, 1)
    tree = await refresh({ stats: [{ id: 'keyBlocked', flag: true }, { id: 'keyUnlimited', flag: true }] })
    assert.match(collectText(findButton(tree)), /Key blocked/)
    assert.equal(byClass(tree, 'ocg-dot-err').length, 1)
    assert.match(collectText(byClass(tree, 'ocg-stat-danger')), /Key blocked/)
    assert.doesNotMatch(collectText(tree), /Server metrics unavailable/)
    tree = await refresh({ stats: [{ id: 'keyRemaining', amount: null, currency: 'USD' }, { id: 'keyUnlimited', flag: true }] })
    assert.match(collectText(findButton(tree)), /No key budget cap/)
    assert.doesNotMatch(collectText(tree), /Key blocked|Budget left|\$0\.00/)
    assert.equal(byClass(tree, 'ocg-dot-err').length, 0)
  } finally {
    h.cleanup()
  }
})

test('A local exporter listed first cannot hide a pooled subscription in settings', async () => {
  const response = liteSnapshot()
  response.providers = [
    { id: 'node', kind: 'local', providerIds: ['gateway'], ok: true, serverError: 'offline' },
    { id: 'sub', kind: 'opencode-go', displayName: 'Subscription A', providerIds: ['gateway'], ok: true,
      meters: [{ id: 'weekly', labelKey: 'weekly', percent: 25 }] },
  ]
  const h = makeHarness({ response })
  try {
    const card = h.mount('settings.models.provider-card', { provider: { provider: 'gateway' }, configured: true, keyConfigured: true })
    await h.settle(card)
    assert.match(collectText(h.renderTree(card)), /Server metrics unavailable.*Subscription A.*Remaining 75%/)
  } finally { h.cleanup() }
})

test('Weekly reset automatically expands the active account but keeps an exhausted month compact', async () => {
  let now = Date.UTC(2030, 0, 6, 23, 59, 59)
  const week = now + 1000, month = now + 3000
  const timers = new Map()
  const response = () => ({ ...liteSnapshot(), providers: [false, true].map((both, i) => ({
    id: `go-${i}`, kind: 'opencode-go', displayName: `Plan ${i}`, ok: true, providerIds: i ? [] : ['gateway'],
    meters: ['rolling', 'weekly', 'monthly'].map((key, j) => ({
      id: key, labelKey: key, percent: (j === 1 && now < week) || (j === 2 && both && now < month) ? 100 : 10,
      resetsAt: new Date(j === 1 ? week : month).toISOString(),
    })),
  })) })
  const h = makeHarness({ response, clock: {
    Date: class extends Date { static now() { return now } },
    setTimeout(fn, ms) { timers.set(fn, now + ms); return fn }, clearTimeout(fn) { timers.delete(fn) },
  } })
  try {
    const dock = await openLiteDock(h)
    const cards = () => byClass(h.renderTree(dock), 'ocg-provider-compact').map(card => collectText(card))
    const advance = async at => {
      now = at
      for (const [fn, due] of [...timers]) if (due <= now) { timers.delete(fn); fn() }
      await h.settle(dock)
    }
    assert.equal(cards().length, 2)
    assert.match(cards()[0], /Plan 0.*Active.*Weekly/)
    assert.doesNotMatch(cards()[0], /Monthly|5-hour/)
    assert.match(cards()[1], /Weekly.*Monthly/)
    await advance(week - 1)
    assert.equal(cards().length, 2)
    await advance(week)
    assert.equal(cards().length, 1)
    assert.match(cards()[0], /Plan 1.*Monthly/)
    assert.doesNotMatch(cards()[0], /Weekly/)
    await advance(month)
    assert.deepEqual(cards(), [])
    assert.equal(byClass(h.renderTree(dock), 'ocg-track').length, 6)
    assert.deepEqual(h.fetchCalls.map(call => call.init.method), ['GET', 'POST', 'GET', 'GET'])
  } finally { h.cleanup() }
  assert.equal(timers.size, 0)
})

test('A hidden weekly reset waits for visibility and never assumes recovery or loops', async () => {
  let now = Date.UTC(2030, 0, 1)
  const timers = new Map()
  const meter = { id: 'weekly', labelKey: 'weekly', percent: 100, resetsAt: new Date(now + 500).toISOString() }
  const response = { ...liteSnapshot(), providers: [
    { id: 'gateway', ok: true, kind: 'opencode-go', displayName: 'Plan', meters: [meter] },
  ] }
  const h = makeHarness({ response, clock: {
    Date: class extends Date { static now() { return now } },
    setTimeout(fn, ms) { timers.set(fn, now + ms); return fn }, clearTimeout(fn) { timers.delete(fn) },
  } })
  try {
    const dock = await openLiteDock(h)
    const before = h.fetchCalls.length
    assert.equal([...timers.values()].filter(due => due === now + 500).length, 1)
    h.document.visibilityState = 'hidden'
    now += 500
    for (const [fn, due] of [...timers]) if (due <= now) { timers.delete(fn); fn() }
    assert.equal(h.fetchCalls.length, before)
    h.document.visibilityState = 'visible'
    h.document.dispatch('visibilitychange')
    await h.settle(dock)
    assert.equal(h.fetchCalls.length, before + 1)
    assert.equal(byClass(h.renderTree(dock), 'ocg-provider-compact').length, 1)
    assert.equal(timers.size, 0)
    meter.resetsAt = new Date(now + 1000).toISOString()
    byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
    await h.settle(dock)
    assert.equal(timers.size, 1)
    dock.unmount()
    assert.equal(timers.size, 0)
  } finally { h.cleanup() }
})

test('Reset timing follows a stale week or visible Gemini summary, not hidden buckets', async () => {
  for (const mode of ['summary', 'stale', 'hidden']) {
    let now = Date.UTC(2030, 0, 1)
    const timers = new Map()
    const resetsAt = new Date(now + 500).toISOString()
    const meter = { id: 'quota', labelKey: mode === 'stale' ? 'weekly' : 'geminiModel', percent: 100, resetsAt }
    const item = { id: 'gateway', ok: true, displayName: 'Plan', kind: 'antigravity', meters: [meter] }
    if (mode === 'hidden') item.meters.push({ id: 'group', labelKey: 'weekly', group: 'Gemini', percent: 10 })
    const response = { ...liteSnapshot(), providers: [item] }
    const h = makeHarness({ response, clock: {
      Date: class extends Date { static now() { return now } },
      setTimeout(fn, ms) { timers.set(fn, now + ms); return fn }, clearTimeout(fn) { timers.delete(fn) },
    } })
    try {
      const dock = await openLiteDock(h)
      const compact = () => byClass(h.renderTree(dock), 'ocg-provider-compact').length
      assert.equal(compact(), mode === 'hidden' ? 0 : 1)
      if (mode === 'stale') {
        item.stale = true
        byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
        await h.settle(dock)
        assert.equal(compact(), 0)
      }
      const before = h.fetchCalls.length
      item.stale = false
      meter.percent = 0
      now += 500
      for (const [fn, due] of [...timers]) if (due <= now) { timers.delete(fn); fn() }
      await h.settle(dock)
      assert.equal(h.fetchCalls.length - before, mode === 'hidden' ? 0 : 1, mode)
      assert.equal(compact(), 0)
    } finally { h.cleanup() }
  }
})

test('Dated pool collapses five of six accounts and expands after reset, including a direct account', async () => {
  const response = liteSnapshot()
  response.providers = Array.from({ length: 6 }, (_, i) => ({
    id: `account-${i}`, displayName: `Go ${i}`, kind: 'opencode-go', ok: true,
    providerIds: i === 5 ? undefined : ['gateway'], periodEndsAt: '2031-01-26T12:00:00Z', renewalStatus: 'cancelled',
    meters: ['rolling', 'weekly', 'monthly'].map((key, j) => ({ id: key, labelKey: key,
      percent: i && j === (i === 5 ? 2 : 1) ? 100 : 20, resetsAt: '2031-01-05T00:00:00Z' })),
  }))
  const h = makeHarness({ response, innerWidth: 390 })
  try {
    const dock = await openLiteDock(h)
    let tree = h.renderTree(dock)
    const compact = byClass(tree, 'ocg-provider-compact')
    assert.equal(compact.length, 5)
    assert.equal(byClass(tree, 'ocg-track').length, 3)
    for (const card of compact) {
      assert.match(collectText(card), /Remaining 0%.*2031.*Auto-renewal off.*2031/)
      assert.doesNotMatch(collectText(card), /Remaining 80%|no data/)
      assert.equal(byClass(card, 'ocg-meter').length, 0)
    }
    assert.match(collectText(compact[4]), /Monthly/)
    response.providers[1].meters[1].percent = 1
    Object.assign(response.providers[2], { stale: true, staleCode: 'TIMEOUT' })
    byClass(tree, 'ocg-btn')[0].props.onClick()
    await h.settle(dock)
    tree = h.renderTree(dock)
    assert.equal(byClass(tree, 'ocg-provider-compact').length, 3)
    const stale = byClass(tree, 'ocg-provider').find(n => collectText(n).includes('Go 2'))
    assert.match(collectText(stale), /Stale/)
    assert.doesNotMatch(collectText(stale), /Limit reached/)
  } finally { h.cleanup() }
})

test('The 36-hour clock appears on a tick without fetching or releasing a blocked quota', async () => {
  let now = Date.UTC(2032, 5, 1)
  const intervals = new Map()
  const response = liteSnapshot({ kind: 'opencode-go', stats: [], server: null, meters: [
    { labelKey: 'weekly', percent: 100, resetsAt: new Date(now + 36 * 3_600_000).toISOString() },
  ] })
  const h = makeHarness({ response, clock: {
    Date: class extends Date { static now() { return now } },
    setInterval(fn, ms) { intervals.set(ms, fn); return ms }, clearInterval(ms) { intervals.delete(ms) },
  } })
  try {
    const dock = await openLiteDock(h)
    const compact = () => collectText(byClass(h.renderTree(dock), 'ocg-provider-compact'))
    const count = h.fetchCalls.length
    assert.match(compact(), /resets in 2d/)
    assert.doesNotMatch(compact(), /\d\d:\d\d/)
    now += 30_000
    intervals.get(30_000)()
    await h.settle(dock)
    assert.match(compact(), /resets in 1d .*\d\d:\d\d/)
    assert.equal(h.fetchCalls.length, count)
  } finally { h.cleanup() }
})

test('Only nearby resets and subscription timestamps show a clock in cards and settings', async () => {
  const now = Date.UTC(2030, 11, 30, 12)
  const hour = 3_600_000
  const after = ms => new Date(now + ms).toISOString()
  const response = liteSnapshot({ kind: 'opencode-go', server: null, stats: [],
    nextPaymentAt: '2031-01-01', periodEndsAt: after(36 * hour), renewalStatus: 'cancelled',
    meters: [2.6 * hour, 36 * hour - 1, (23 * 24 + 22) * hour].map((ms, i) => ({
      labelKey: ['rolling', 'weekly', 'monthly'][i], percent: 20, resetsAt: after(ms),
    })),
  })
  const h = makeHarness({ response, locale: 'ru', clock: { Date: class extends Date { static now() { return now } } } })
  try {
    const dock = await openLiteDock(h)
    const settings = h.mount('settings.models.provider-card', { provider: { provider: 'gateway' }, configured: true })
    await h.settle(settings)
    const dateOnly = new Intl.DateTimeFormat('ru-RU', { year: 'numeric', month: '2-digit', day: '2-digit' })
    for (const view of [dock, settings]) {
      const labels = byClass(h.renderTree(view), 'ocg-meter-reset').map(collectText)
      assert.match(labels[0], /сброс через 3ч · .*\d\d:\d\d/)
      assert.match(labels[1], /сброс через 1дн · .*\d\d:\d\d/)
      assert.equal(labels[2], `сброс через 24дн · ${dateOnly.format(new Date(response.providers[0].meters[2].resetsAt))}`)
      assert.match(labels[3], /01\.01\.2031/)
      assert.doesNotMatch(labels[3], /\d\d:\d\d/)
    }
    const item = response.providers[0]
    item.meters[2].percent = 100
    item.meters[2].resetsAt = after(36 * hour)
    item.periodEndsAt = after(36 * hour - 1)
    byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
    await h.settle(dock)
    const card = byClass(h.renderTree(dock), 'ocg-provider-compact')[0]
    assert.match(collectText(card), /сброс через 2дн · /)
    assert.doesNotMatch(collectText(byClass(card, 'ocg-compact-line')), /\d\d:\d\d/)
    assert.match(collectText(byClass(card, 'ocg-meter-reset')), /\d\d:\d\d/)
  } finally { h.cleanup() }
})

test('Usage bars grow left to right while labels retain remaining quota in the dock and settings', async () => {
  const response = makeSnapshot()
  const account = response.providers[0]
  account.id = 'gateway'
  response.providers = [account]
  response.configuredIds = [account.id]
  const used = [0, 31, 62]
  account.meters.forEach((meter, i) => { meter.percent = used[i] })
  const h = makeHarness({ response, locale: 'ru', innerWidth: 1536, innerHeight: 1680 })
  try {
    const dock = await openLiteDock(h)
    const settings = h.mount('settings.models.provider-card', { provider: { provider: 'gateway' }, configured: true })
    await h.settle(settings)
    for (const renderer of [dock, settings]) {
      const rows = byClass(h.renderTree(renderer), 'ocg-meter')
      assert.equal(rows.length, 3)
      for (const [i, row] of rows.entries()) {
        const track = byClass(row, 'ocg-track')[0]
        assert.equal(track.props['aria-valuenow'], used[i])
        assert.equal(byClass(row, 'ocg-fill')[0].props.style.width, `${used[i]}%`)
        assert.ok(collectText(row).includes(`Осталось ${100 - used[i]}%`))
      }
    }
    const panel = byClass(h.renderTree(dock), 'ocg-popover')[0]
    assert.ok(Number.parseFloat(panel.props.style.width) >= 480)
    account.meters[1].percent = 100
    byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
    await h.settle(dock)
    await h.settle(settings)
    assert.equal(byClass(h.renderTree(dock), 'ocg-provider-compact').length, 1)
    const full = byClass(h.renderTree(settings), 'ocg-track')[1]
    assert.equal(full.props['aria-valuenow'], 100)
    assert.equal(byClass(full, 'ocg-fill-err')[0].props.style.width, '100%')
  } finally { h.cleanup() }
})

test('Shared Go route presents every account, range by window, billing status and partial coverage', async () => {
  const response = liteSnapshot()
  response.providers = Array.from({ length: 6 }, (_, i) => ({
    id: `go-${i}`, displayName: `Account ${i}`, kind: 'opencode-go', providerIds: ['gateway', 'alternate'],
    ok: i !== 5, code: i === 5 ? 'NO_PERMISSION' : undefined,
    meters: [
      { labelKey: 'rolling', percent: i * 25, resetsAt: '2031-01-05T09:30:00Z' },
      { labelKey: 'weekly', percent: 90 - i },
    ],
    nextPaymentAt: i === 0 ? '2031-01-01' : undefined,
    periodEndsAt: i > 0 && i < 5 ? '2031-01-04T12:00:00Z' : undefined,
    renewalStatus: ['unknown', 'cancelled', 'scheduled', 'prepaid', 'unknown'][i],
  }))
  const h = makeHarness({ response, clock: { Date: class extends Date { static now() { return Date.UTC(2030, 11, 25) } } } })
  try {
    const dock = await openLiteDock(h)
    const tree = h.renderTree(dock)
    const pill = collectText(findButton(tree))
    assert.match(pill, /Go Pool ×6.*Remaining 5h 0–100% \(5\/6\) \/ wk 10–14% \(5\/6\)/)
    assert.doesNotMatch(pill, /Account|GPU/)
    assert.equal(byClass(tree, 'ocg-dot-warn').length, 1)
    assert.equal(byClass(tree, 'ocg-track').length, 8)
    assert.equal(byClass(tree, 'ocg-provider-compact').length, 1)
    assert.equal(byClass(tree, 'ocg-provider-active').length, 6)
    const card = h.mount('settings.models.provider-card', { provider: { provider: 'alternate' }, configured: true })
    await h.settle(card)
    for (const root of [tree, h.renderTree(card)]) {
      const text = collectText(root)
      assert.match(text, /Next payment: 01\/01\/2031/)
      assert.match(text, /Auto-renewal off.*Expected renewal.*Next period paid.*Period ends/)
      assert.match(text, /lacks permission/)
      assert.doesNotMatch(text, /Next payment: no data/)
      const localDay = new Intl.DateTimeFormat('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' })
        .format(new Date(response.providers[0].meters[0].resetsAt))
      assert.ok(text.includes(`resets in 11d · ${localDay}`))
      assert.ok(!text.includes(`${localDay}, `))
      const track = byClass(root, 'ocg-track')[1]
      assert.equal(track.props['aria-valuenow'], 90)
      assert.equal(track.props['aria-label'], 'Weekly')
      assert.equal(track.props['aria-valuetext'], '90% · Remaining 10%')
      assert.equal(byClass(track, 'ocg-fill-warn')[0].props.style.width, '90%')
    }
  } finally { h.cleanup() }
})

test('LiteLLM aliases share one server card while any route stays active and configurable', async () => {
  const base = liteSnapshot().providers[0]
  const snapshot = {
    ok: true,
    fetchedAt: isoFuture,
    configuredIds: ['litellm-go-high', 'litellm-go-xhigh', 'litellm-nano'],
    providers: [
      { ...base, id: 'litellm-go-high', displayName: 'LiteLLM Go High', providerIds: ['litellm-go-high', 'litellm-go-xhigh'] },
      {
        ...base,
        id: 'litellm-nano',
        displayName: 'LiteLLM Nano',
        providerIds: ['litellm-nano'],
        meters: [],
        stats: [{ id: 'keySpend', amount: 1, currency: 'USD' }, { id: 'keyUnlimited', flag: true }, { id: 'rpmLimit', count: 2 }],
      },
    ],
  }
  const h = makeHarness({ response: snapshot })
  try {
    const dock = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'litellm-go-xhigh', model: 'm' } },
    }))
    await h.settle(dock)
    findButton(h.renderTree(dock)).props.onClick()
    await h.settle(dock)
    dock.render()
    await h.settle(dock)
    const tree = h.renderTree(dock)
    assert.equal(byClass(tree, 'ocg-server-group').length, 1)
    assert.equal(byClass(tree, 'ocg-gpu').length, 2)
    const cards = byClass(tree, 'ocg-provider').filter((node) => !String(node.props.className).includes('ocg-server-group'))
    assert.equal(cards.length, 2)
    const active = byClass(tree, 'ocg-provider-active')
    assert.equal(active.some((node) => String(node.props.className).includes('ocg-server-group')), false)
    assert.match(collectText(active), /LiteLLM Go High/)

    const card = h.mount('settings.models.provider-card', {
      provider: { provider: 'litellm-go-xhigh' }, configured: true, keyConfigured: true,
    })
    await h.settle(card)
    const cardTree = h.renderTree(card)
    assert.match(collectText(cardTree), /Key spend: \$2\.50/)
    assert.equal(byClass(cardTree, 'ocg-gpu').length, 0)
  } finally {
    h.cleanup()
  }
})

test('Shared LiteLLM server card prefers fresh metrics and marks stale only when all readings are stale', async () => {
  const base = liteSnapshot().providers[0]
  const past = new Date(Date.now() - 3_600_000).toISOString()
  const serverWithRam = (percent, sampledAt) => ({
    ...SAMPLE_SERVER,
    sampledAt,
    ram: {
      ...SAMPLE_SERVER.ram,
      usedBytes: Math.round(SAMPLE_SERVER.ram.totalBytes * percent / 100),
      percent,
    },
  })
  const provider = (id, overrides) => ({
    ...base, id, displayName: id, providerIds: [id], ...overrides,
  })
  const openPopover = async (response) => {
    const h = makeHarness({ response })
    const dock = h.mount('conversation.composer.dock', dockProps())
    await h.settle(dock)
    findButton(h.renderTree(dock)).props.onClick()
    await h.settle(dock)
    dock.render()
    await h.settle(dock)
    return { h, tree: h.renderTree(dock) }
  }
  const mixed = await openPopover({
    ok: true, fetchedAt: isoFuture, configuredIds: ['litellm-a', 'litellm-b'],
    providers: [
      provider('litellm-a', {
        stale: true, staleCode: 'TIMEOUT', error: 'timed out', fetchedAt: past,
        serverError: 'Server metrics unavailable.', server: serverWithRam(20, past),
      }),
      provider('litellm-b', { server: serverWithRam(90, isoFuture) }),
    ],
  })
  try {
    const text = collectText(byClass(mixed.tree, 'ocg-server-group'))
    assert.match(text, /RAM.*90%/)
    assert.doesNotMatch(text, /\(20%\)|Showing last successful data/)
  } finally {
    mixed.h.cleanup()
  }

  const allStale = await openPopover({
    ok: true, fetchedAt: isoFuture, configuredIds: ['litellm-a', 'litellm-b'],
    providers: [
      provider('litellm-a', {
        stale: true, staleCode: 'TIMEOUT', error: 'timed out', fetchedAt: past,
        serverError: 'Server metrics unavailable.', server: serverWithRam(20, past),
      }),
      provider('litellm-b', {
        stale: true, staleCode: 'TIMEOUT', error: 'timed out', fetchedAt: isoFuture,
        serverError: 'Server metrics unavailable.', server: serverWithRam(90, isoFuture),
      }),
    ],
  })
  try {
    const text = collectText(byClass(allStale.tree, 'ocg-server-group'))
    assert.match(text, /RAM.*90%/)
    assert.match(text, /Showing last successful data/)
  } finally {
    allStale.h.cleanup()
  }
})

test('Local provider deadline error is shown as timeout, not as a quota-free server', async () => {
  const snap = makeSnapshot()
  const local = snap.providers.find((p) => p.id === 'local-llm-lan')
  local.ok = false
  local.code = 'TIMEOUT'
  local.error = 'Provider "local-llm-lan" did not finish within 80 ms.'
  delete local.server
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'local-llm-lan', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /Local GLM/)
    assert.match(text, /no data/)
    assert.equal(byClass(tree, 'ocg-dot-err').length, 1)
    const button = findButton(tree)
    assert.match(button.props.title, /did not respond in time/)

    const card = h.mount('settings.models.provider-card', {
      provider: { provider: 'local-llm-lan' }, configured: true, keyConfigured: false,
    })
    await h.settle(card)
    tree = h.renderTree(card)
    text = collectText(tree)
    assert.match(text, /The provider did not respond in time/)
    assert.doesNotMatch(text, /Local server — no quota/)
  } finally {
    h.cleanup()
  }
})

test('Stale poll response does not overwrite a newer manual refresh', async () => {
  const snapshotA = makeSnapshot()
  snapshotA.providers[0].meters[0].percent = 12
  const snapshotB = makeSnapshot()
  snapshotB.providers[0].meters[0].percent = 77
  let resolveFirst = null
  let calls = 0
  const response = () => {
    calls += 1
    if (calls === 1) {
      return new Promise((resolve) => { resolveFirst = () => resolve(snapshotA) })
    }
    return Promise.resolve(snapshotB)
  }
  const h = makeHarness({ response })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(calls, 1)
    assert.equal(typeof resolveFirst, 'function')

    // Opening the pill starts a forced POST refresh (call 2) while the first GET is still pending.
    const btn = findAll(h.renderTree(renderer), (el) => el.type === 'button' && el.props['aria-haspopup'] === 'dialog')[0]
    btn.props.onClick()
    await h.settle(renderer)
    let text = collectText(h.renderTree(renderer))
    assert.match(text, /5h 23%/)

    resolveFirst()
    await h.settle(renderer)
    text = collectText(h.renderTree(renderer))
    assert.match(text, /5h 23%/)
    assert.doesNotMatch(text, /5h 88%/)
  } finally {
    h.cleanup()
  }
})

test('Manual refresh shows partial provider timeout without losing healthy providers or locking the spinner', async () => {
  const initial = makeSnapshot()
  initial.providers.find((p) => p.id === 'opencode-main').meters[0].percent = 12
  const partial = makeSnapshot()
  partial.providers.find((p) => p.id === 'opencode-main').meters[0].percent = 64
  const nano = partial.providers.find((p) => p.id === 'nanogpt')
  nano.ok = false
  nano.code = 'TIMEOUT'
  nano.error = 'Request timed out after 10000 ms.'
  nano.plan = null
  nano.meters = []
  nano.balances = []
  nano.stats = []
  let calls = 0
  let resolveRefresh = null
  const response = () => {
    calls += 1
    if (calls <= 2) return initial
    return new Promise((resolve) => { resolveRefresh = () => resolve(partial) })
  }
  const h = makeHarness({ response })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    assert.match(collectText(h.renderTree(renderer)), /5h 88%/)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    assert.equal(calls, 2)

    let tree = h.renderTree(renderer)
    let refreshBtn = byClass(tree, 'ocg-btn')[0]
    assert.ok(refreshBtn)
    assert.equal(refreshBtn.props.disabled, false)
    refreshBtn.props.onClick()
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /Refreshing…/)
    assert.equal(byClass(tree, 'ocg-btn')[0].props.disabled, true)
    assert.match(text, /5h 88%/, 'old data stays visible while a refresh is pending')

    resolveRefresh()
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    text = collectText(tree)
    assert.match(text, /5h 36%/)
    assert.match(text, /The provider did not respond in time/)
    assert.doesNotMatch(text, /Refreshing…/)
    refreshBtn = byClass(tree, 'ocg-btn')[0]
    assert.equal(refreshBtn.props.disabled, false)
    assert.equal(collectText([refreshBtn]), 'Refresh')
  } finally {
    h.cleanup()
  }
})

test('Failed and timed-out refresh requests clear the spinner, keep old data, and can be retried', async () => {
  const initial = makeSnapshot()
  let calls = 0
  let rejectPending = null
  const response = () => {
    calls += 1
    if (calls <= 2) return initial
    return new Promise((_resolve, reject) => { rejectPending = reject })
  }
  const h = makeHarness({ response })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)

    let tree = h.renderTree(renderer)
    byClass(tree, 'ocg-btn')[0].props.onClick()
    await h.settle(renderer)
    rejectPending(new TypeError('Failed to fetch'))
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /Failed to load usage: Could not reach the provider/)
    assert.match(text, /OpenCode подписка Main/)
    assert.doesNotMatch(text, /Refreshing…/)
    assert.equal(byClass(tree, 'ocg-btn')[0].props.disabled, false)

    byClass(tree, 'ocg-btn')[0].props.onClick()
    await h.settle(renderer)
    const timeoutError = new Error('timeout')
    timeoutError.name = 'TimeoutError'
    rejectPending(timeoutError)
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    text = collectText(tree)
    assert.match(text, /Failed to load usage: The provider did not respond in time/)
    assert.equal(byClass(tree, 'ocg-provider-compact').length, 0)
    assert.doesNotMatch(text, /Limit reached/)
    assert.match(text, /OpenCode подписка Main/)
    assert.doesNotMatch(text, /Refreshing…/)
    assert.equal(byClass(tree, 'ocg-btn')[0].props.disabled, false)
    assert.equal(collectText([byClass(tree, 'ocg-btn')[0]]), 'Refresh')
  } finally {
    h.cleanup()
  }
})

test('Mobile viewport renders grouped local server once and Gemini weekly/5h windows', async () => {
  const h = makeHarness({ response: makeSnapshot(), innerWidth: 390, innerHeight: 780 })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'local-llm-ssh', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    const tree = h.renderTree(renderer)
    const text = collectText(tree)
    assert.match(text, /Gemini models · Weekly/)
    assert.match(text, /Gemini models · 5-hour/)
    assert.equal(byClass(tree, 'ocg-meter').filter((m) => collectText(m).includes('Gemini models · Weekly')).length, 1)
    assert.equal(byClass(tree, 'ocg-meter').filter((m) => collectText(m).includes('Gemini models · 5-hour')).length, 1)
    assert.doesNotMatch(text, /Gemini models · 2/)
    assert.equal(byClass(tree, 'ocg-server-group').length, 1)
    assert.equal(byClass(tree, 'ocg-server').length, 1)
    assert.equal(byClass(tree, 'ocg-server-member').length, 0)
    const popoverText = collectText(byClass(tree, 'ocg-popover')[0])
    assert.equal(popoverText.includes('Local GLM'), false)
    assert.equal(popoverText.includes('Local LLM'), false)
    assert.equal(popoverText.includes('Local Alt'), false)
    assert.equal(popoverText.includes('secondary-model-not-active'), false)
    assert.equal(byClass(tree, 'ocg-gpu').length, 2)
    assert.match(text, /RAM 33\.9 \/ 184\.3 GiB \(18%\)/)
    assert.match(text, /VRAM: 5\.7 \/ 24 GiB \(24%\)/)
    assert.match(text, /Temp: 50°C/)
    assert.match(text, /Power: 49\.5 \/ 125 W/)
    // The active local provider is still marked on the single server card, and that card comes first on mobile.
    assert.equal(byClass(tree, 'ocg-provider-active').length, 1)
    const list = byClass(tree, 'ocg-list')[0]
    const firstCard = list.children.find((child) => child && typeof child === 'object')
    assert.ok(firstCard && String(firstCard.props?.className || '').includes('ocg-server-group'), 'active local server card should be first in the popover')
    const popover = byClass(tree, 'ocg-popover')[0]
    const width = Number.parseFloat(String(popover.props.style.width || ''))
    assert.ok(width <= 390 - 24, `mobile popover width ${width} must fit viewport`)
  } finally {
    h.cleanup()
  }
})

test('Live DSH language changes update accessible labels across all bundled locales', async () => {
  const h = makeHarness({ response: makeSnapshot(), locale: 'en', navigatorLanguage: 'ru' })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    for (const tag of ['de-DE', 'es-MX', 'fr-CA', 'pt_BR', 'ja-JP', 'zh-Hant', 'ru', 'en', 'unknown']) {
      const id = tag === 'unknown' ? 'en' : tag.slice(0, 2)
      const { ui } = JSON.parse(fs.readFileSync(new URL(`../locale/${id}.json`, import.meta.url), 'utf8'))
      h.setLocale(tag)
      await h.settle(renderer)
      const button = findButton(h.renderTree(renderer))
      assert.equal(button.props['aria-label'], `${ui.title}: Go Main ${ui.quotaLeft} 5${ui.shortHour} 88% / ${ui.shortWeek} 60% / ${ui.shortMonth} 80%`, tag)
      assert.ok(button.props.title.includes(ui.weekly), tag)
    }
  } finally {
    h.cleanup()
  }
})

test('Locale follows ctx.locale active snapshot even when browser language differs and switches live', async () => {
  const h = makeHarness({ response: makeSnapshot(), locale: 'ru-RU', navigatorLanguage: 'en-US' })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let button = findButton(h.renderTree(renderer))
    assert.equal(button.props['aria-label'], 'Лимиты провайдеров: Go Main Осталось 5ч 88% / нед 60% / мес 80%')
    assert.match(button.props.title, /OpenCode подписка Main: 5 часов: Осталось 88% \/ Неделя: Осталось 60% \/ Месяц: Осталось 80%/)

    h.setLocale('en')
    await h.settle(renderer)
    button = findButton(h.renderTree(renderer))
    assert.equal(button.props['aria-label'], 'Provider usage: Go Main Remaining 5h 88% / wk 60% / mo 80%')
    assert.match(button.props.title, /OpenCode подписка Main: 5-hour: Remaining 88% \/ Weekly: Remaining 60% \/ Monthly: Remaining 80%/)

    h.setLocale('ru')
    await h.settle(renderer)
    button = findButton(h.renderTree(renderer))
    assert.equal(button.props['aria-label'], 'Лимиты провайдеров: Go Main Осталось 5ч 88% / нед 60% / мес 80%')
    assert.match(button.props.title, /OpenCode подписка Main/)
  } finally {
    h.cleanup()
  }
})

test('Multi-group Antigravity pill labels each group and invalid reset date never shows resets now', async () => {
  const snap = makeSnapshot()
  snap.providers.find((p) => p.id === 'opencode-main').meters[0].resetsAt = 'not-a-valid-date'
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'antigravity-cpa', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let text = collectText(h.renderTree(renderer))
    assert.match(text, /Antigravity/)
    assert.match(text, /Gemini wk 20% 5h 30% \/ Claude\/GPT wk 50% 5h 100%/)

    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    text = collectText(h.renderTree(renderer))
    assert.doesNotMatch(text, /resets now/, 'invalid resetsAt string must not falsely render resets now')
  } finally {
    h.cleanup()
  }
})

test('Russian locale, local active provider, and narrow viewport clamping', async () => {
  const h = makeHarness({ response: makeSnapshot(), locale: 'ru-RU', innerWidth: 300, innerHeight: 600 })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'local-llm-lan', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /Local GLM/)
    assert.match(text, /2×GPU 7% · VRAM 20\/48 ГиБ/)
    assert.doesNotMatch(text, /локально/)
    const btn = findAll(tree, (el) => el.type === 'button' && el.props['aria-haspopup'] === 'dialog')[0]
    btn.props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    text = collectText(tree)
    assert.match(text, /Лимиты провайдеров/)
    assert.match(text, /Подписка активна/)
    assert.match(text, /Модели Gemini · Неделя/)
    assert.match(text, /Модели Gemini · 5 часов/)
    assert.match(text, /Модели Claude и GPT · Неделя/)
    assert.doesNotMatch(text, /Профили провайдеров на этом сервере/)
    assert.doesNotMatch(text, /Claude and GPT models/)
    assert.doesNotMatch(text, /gemini-2\.5-flash/)
    assert.doesNotMatch(text, /Модели Gemini · 2/)
    const gemini5hRow = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-meter') && collectText(el).includes('Модели Gemini · 5 часов'))
    assert.equal(gemini5hRow.length, 1)
    assert.match(gemini5hRow[0].props.title, /gemini-2\.5-flash: Осталось 95%/)
    assert.match(text, /Сервер · gpu-node-1/)
    assert.equal(byClass(tree, 'ocg-server-member').length, 0)
    for (const localName of ['Local LLM (SSH)', 'Local GLM (вместо Alt)', 'Local Alt (LAN)']) {
      assert.equal(text.includes(localName), false, `popover must not list local profile ${localName}`)
    }
    assert.equal(text.includes('secondary-model-not-active'), false)
    assert.equal(byClass(tree, 'ocg-server-group').length, 1)
    assert.match(text, /Видеопамять:/)
    assert.match(text, /Нагрузка:/)
    assert.match(text, /Темп\.:/)
    assert.match(text, /Средняя нагрузка/)
    assert.match(text, /API-ключ не имеет права читать статистику организации/)
    const popover = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-popover'))
    assert.equal(popover.length, 1)
    const style = popover[0].props.style
    const width = Number.parseFloat(String(style.width || ''))
    const left = Number.parseFloat(String(style.left || ''))
    assert.ok(width <= 300 - 24, `popover width ${width} must fit narrow viewport`)
    assert.ok(left >= 12 && left + width <= 300 - 12, `popover left/width ${left}/${width} must stay inside viewport`)
    assert.ok(Number.parseFloat(String(style.maxHeight || '')) <= 600 - 24)
  } finally {
    h.cleanup()
  }
})

test('A failed refresh drops credit from both pill and panel, not monthly spend', async () => {
  const snap = makeSnapshot()
  const api = snap.providers.find(p => p.id === 'openai-api')
  Object.assign(api, { ok: true, code: null, balances: [{ id: 'openai-credit', amount: 9.87, currency: 'USD' }],
    stats: [{ id: 'creditAt', count: Math.floor(Date.now() / 1000) }, { id: 'monthlySpend', amount: 15.51, currency: 'USD' }] })
  let fail = false
  const h = makeHarness({ response: () => fail ? { __error: true, status: 503 } : snap })
  try {
    const r = h.mount('conversation.composer.dock', dockProps({ projection: { next: { provider: 'openai-api' } } }))
    await h.settle(r)
    assert.match(collectText(h.renderTree(r)), /9\.87/)
    fail = true
    findButton(h.renderTree(r)).props.onClick()
    await h.settle(r)
    r.render()
    await h.settle(r)
    const tree = h.renderTree(r)
    assert.doesNotMatch(collectText(tree) + findButton(tree).props.title, /9\.87/)
    assert.match(collectText(tree), /15\.51/)
  } finally { h.cleanup() }
})

function panelFixture() {
  const defaults = { collapseExhausted: true, showBalances: true, showBilling: true, showServers: true,
    pollSeconds: 60, warnAt: 80, showInactiveLimit: true }
  const choices = { pollSeconds: [60, 120, 300], warnAt: [70, 80, 90, 95] }
  const profile = { ok: true, defaults, choices, values: { ...defaults }, writable: true }
  const snap = makeSnapshot()
  const go = snap.providers[0]
  go.periodEndsAt = '2035-06-30T12:00:00Z'
  go.renewalStatus = 'cancelled'
  const api = snap.providers.find(p => p.kind === 'openai-api')
  Object.assign(api, { ok: true, code: null, error: null, stats: [{ id: 'spendLimitInactive', flag: true }] })
  const response = (url, init) => {
    if (!url.endsWith('/preferences')) return { ...snap, panel: profile.values }
    if (init.method === 'PUT') {
      if (profile.fail) return { __error: true, status: profile.fail }
      const { next, previous } = JSON.parse(init.body)
      assert.deepEqual(previous, profile.values)
      profile.values = next
    }
    return profile
  }
  return { profile, response }
}

test('General and advanced preferences are shared by the popover and Settings without saving drafts', async () => {
  const { profile, response } = panelFixture()
  const h = makeHarness({ response, locale: 'ru' })
  try {
    const dock = await openLiteDock(h)
    const cards = () => h.renderTree(dock)
    const settings = () => byClass(cards(), 'ocg-settings-toggle')[0].props.onClick()
    assert.equal(h.registrations.get('settings.section').meta.label(), 'Лимиты провайдеров')
    assert.match(collectText(cards()), /Лимит расходов не применяется/)
    assert.equal(byClass(cards(), 'ocg-provider-compact').length, 1)
    assert.ok(byClass(cards(), 'ocg-server-group').length)
    assert.ok(byClass(cards(), 'ocg-balances').length)
    assert.ok(byClass(cards(), 'ocg-fill-warn').length)
    assert.match(collectText(cards()), /2035/)
    settings(); await h.settle(dock)
    assert.match(collectText(cards()), /Основные.*Дополнительные.*Сохранить/)
    const change = (name, value) => findAll(cards(), el => el.props.name === name)[0].props.onChange({ target: { checked: value, value } })
    change('showServers', false); await h.settle(dock)
    settings(); await h.settle(dock)
    assert.ok(byClass(cards(), 'ocg-server-group').length)
    settings(); await h.settle(dock)
    for (const key of Object.keys(profile.values)) {
      change(key, key === 'pollSeconds' ? 300 : key === 'warnAt' ? 95 : false)
      await h.settle(dock)
    }
    assert.equal(profile.values.showServers, true)
    await byClass(cards(), 'ocg-save')[0].props.onClick(); await h.settle(dock)
    assert.match(collectText(cards()), /Сохранено/)
    settings(); await h.settle(dock)
    for (const name of ['ocg-provider-compact', 'ocg-server-group', 'ocg-balances', 'ocg-fill-warn']) {
      assert.equal(byClass(cards(), name).length, 0, name)
    }
    assert.doesNotMatch(collectText(cards()), /Лимит расходов не применяется|2035/)
    const page = h.mount('settings.section', {})
    await h.settle(page)
    const tree = () => h.renderTree(page)
    assert.equal(findAll(tree(), el => el.props.name === 'pollSeconds')[0].props.value, 300)
    byClass(tree(), 'ocg-defaults')[0].props.onClick(); await h.settle(page)
    await byClass(tree(), 'ocg-save')[0].props.onClick(); await h.settle(page); await h.settle(dock)
    assert.deepEqual(profile.values, profile.defaults)
    assert.ok(byClass(cards(), 'ocg-server-group').length)
    assert.equal(byClass(cards(), 'ocg-provider-compact').length, 1)
    assert.equal(h.fetchCalls.filter(c => !c.url.endsWith('/preferences')).length, 2)
  } finally { h.cleanup() }
})

test('Intentionally hidden balances do not become missing data, including a zero balance', async () => {
  const response = liteSnapshot({ kind: 'routerai', displayName: 'Wallet', meters: [], stats: [], server: null,
    balances: [{ currency: 'RUB', amount: 0 }] })
  response.panel = { showBalances: false }
  const h = makeHarness({ response, locale: 'ru' })
  try {
    const dock = await openLiteDock(h)
    const card = () => collectText(byClass(h.renderTree(dock), 'ocg-provider')[0])
    assert.match(card(), /Данные скрыты в настройках/)
    assert.doesNotMatch(card(), /Нет данных|0,00/)
    response.providers[0].balances = []
    byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
    await h.settle(dock)
    assert.match(card(), /Нет данных/)
  } finally { h.cleanup() }
})

test('Settings distinguish a hidden local server from an unconfigured provider', async () => {
  const response = makeSnapshot()
  response.providers = response.providers.filter(p => p.kind === 'local').slice(0, 1)
  response.panel = { showServers: false }
  const h = makeHarness({ response, locale: 'ru', innerWidth: 320 })
  try {
    const dock = await openLiteDock(h)
    const tree = h.renderTree(dock)
    assert.match(collectText(tree), /Серверы скрыты в настройках/)
    assert.doesNotMatch(collectText(tree), /Источник статистики не настроен/)
    assert.equal(byClass(tree, 'ocg-settings-toggle').length, 1)
  } finally { h.cleanup() }
})

test('A committed save still updates the panel if the only editor closes before the response', async () => {
  const { response } = panelFixture()
  let release
  const h = makeHarness({ response: (url, init) => {
    const result = response(url, init)
    if (init.method !== 'PUT') return result
    return new Promise(resolve => { release = () => resolve(result) })
  } })
  try {
    const dock = await openLiteDock(h)
    const page = h.mount('settings.section', {})
    await h.settle(page)
    findAll(h.renderTree(page), el => el.props.name === 'showServers')[0].props.onChange({ target: { checked: false } })
    await h.settle(page)
    const pending = byClass(h.renderTree(page), 'ocg-save')[0].props.onClick()
    page.unmount()
    release()
    await pending
    await h.settle(dock)
    assert.equal(byClass(h.renderTree(dock), 'ocg-server-group').length, 0)
  } finally { h.cleanup() }
})

test('A delayed save from a closed or concurrent editor cannot undo a newer save', async () => {
  for (const closeFirst of [true, false]) {
    const { profile, response } = panelFixture()
    let release
    const h = makeHarness({ response: (url, init) => {
      const result = response(url, init)
      if (init.method !== 'PUT' || release) return result
      const first = JSON.parse(JSON.stringify(result))
      return new Promise(resolve => { release = () => resolve(first) })
    } })
    try {
      const dock = await openLiteDock(h)
      const edit = async (page, checked) => {
        await h.settle(page)
        const input = findAll(h.renderTree(page), el => el.props.name === 'showServers')[0]
        assert.equal(input.props.checked, !checked)
        input.props.onChange({ target: { checked } })
        await h.settle(page)
        return byClass(h.renderTree(page), 'ocg-save')[0]
      }
      const first = h.mount('settings.section', {})
      const pending = (await edit(first, false)).props.onClick()
      assert.equal(profile.values.showServers, false)
      if (closeFirst) first.unmount()
      const second = h.mount('settings.section', {})
      await (await edit(second, true)).props.onClick()
      release()
      await pending
      await h.settle(dock)
      assert.equal(profile.values.showServers, true)
      assert.equal(byClass(h.renderTree(dock), 'ocg-server-group').length, 1)
    } finally { h.cleanup() }
  }
})

test('A late usage response cannot roll back a saved panel or leave the previous poll running', async () => {
  const { response } = panelFixture()
  let release
  const intervals = new Map()
  const h = makeHarness({
    clock: { setInterval(fn, ms) { intervals.set(fn, ms); return fn }, clearInterval(fn) { intervals.delete(fn) } },
    response: (url, init) => {
      const result = response(url, init)
      if (init.method === 'POST') return new Promise(resolve => { release = () => resolve(result) })
      return result
    },
  })
  try {
    const dock = await openLiteDock(h)
    assert.ok([...intervals.values()].includes(60000))
    const page = h.mount('settings.section', {})
    await h.settle(page)
    for (const [name, value] of [['pollSeconds', '300'], ['showServers', false]]) {
      const field = findAll(h.renderTree(page), el => el.props.name === name)[0]
      field.props.onChange({ target: { value, checked: value } })
      await h.settle(page)
    }
    await byClass(h.renderTree(page), 'ocg-save')[0].props.onClick()
    release()
    await h.settle(dock)
    assert.equal(byClass(h.renderTree(dock), 'ocg-server-group').length, 0)
    assert.deepEqual([...intervals.values()].sort((a,b) => a - b), [30000, 300000])
  } finally { h.cleanup() }
  assert.equal(intervals.size, 0)
})

test('Conflicting and failed preference writes retain drafts; read-only profiles cannot save', async () => {
  const { profile, response } = panelFixture()
  const h = makeHarness({ response })
  try {
    const page = h.mount('settings.section', {})
    const tree = () => h.renderTree(page)
    const toggle = () => findAll(tree(), el => el.props.name === 'showServers')[0]
    await h.settle(page)
    toggle().props.onChange({ target: { checked: false } }); await h.settle(page)
    for (const status of [500, 409]) {
      profile.fail = status
      await byClass(tree(), 'ocg-save')[0].props.onClick(); await h.settle(page)
      assert.equal(toggle().props.checked, false)
      assert.equal(profile.values.showServers, true)
      assert.match(collectText(tree()), status === 409 ? /changed elsewhere/ : /Could not save/)
    }
    profile.writable = false
    byClass(tree(), 'ocg-retry')[0].props.onClick(); await h.settle(page)
    assert.equal(toggle().props.disabled, true)
    assert.equal(byClass(tree(), 'ocg-save').length, 0)
  } finally { h.cleanup() }
})

test('Unenforced OpenAI spend limit at 100% stays expanded with a neutral note instead of false Limit reached', async () => {
  const snap = makeSnapshot()
  const api = snap.providers.find((p) => p.id === 'openai-api')
  api.ok = true
  api.code = null
  api.error = null
  api.meters = [{ id: 'openai-monthly-limit', labelKey: 'monthlyLimit', percent: 100, status: 'ok', resetsAt: isoFuture }]
  api.stats = [
    { id: 'spend30d', amount: 500, currency: 'USD' },
    { id: 'monthlySpend', amount: 500, currency: 'USD' },
    { id: 'monthlyLimit', amount: 400, currency: 'USD' },
    { id: 'monthlyRemaining', amount: 0, currency: 'USD' },
    { id: 'monthlyOverage', amount: 100, currency: 'USD' },
    { id: 'spendLimitInactive', flag: true },
  ]
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'openai-api', model: 'm' } },
    }))
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    assert.equal(byClass(tree, 'ocg-dot-warn').length, 0)
    assert.equal(byClass(tree, 'ocg-dot-err').length, 0)
    const button = findButton(tree)
    assert.doesNotMatch(button.props.title, /Over limit: \$100\.00/)
    assert.match(button.props.title, /Spend limit is not enforced/)
    findButton(tree).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    assert.equal(byClass(tree, 'ocg-provider-compact').some((card) => collectText(card).includes('OpenAI API')), false)
    const apiCard = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-provider') && collectText(el).includes('OpenAI API'))[0]
    assert.ok(apiCard)
    const cardText = collectText(apiCard)
    assert.doesNotMatch(cardText, /High usage|Limit reached|Over limit/ )
    assert.match(cardText, /Spend limit is not enforced/)
    const note = byClass(apiCard, 'ocg-stat').find(el => collectText(el).includes('Spend limit is not enforced'))
    assert.equal(note.props.className, 'ocg-stat')
    assert.equal(byClass(apiCard, 'ocg-meter').length, 0)
    assert.equal(byClass(apiCard, 'ocg-fill-err').length, 0)
  } finally {
    h.cleanup()
  }
})

test('Hidden exhausted Gemini per-model bucket does not collapse a visibly healthy Antigravity card', async () => {
  const snap = makeSnapshot()
  const ant = snap.providers.find((p) => p.id === 'antigravity-cpa')
  const hiddenModel = ant.meters.find((m) => m.labelKey === 'geminiModel')
  hiddenModel.percent = 100
  hiddenModel.status = 'rate-limited'
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'routerai', model: 'm' } },
    }))
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    const tree = h.renderTree(renderer)
    const compact = byClass(tree, 'ocg-provider-compact')
    assert.equal(compact.length, 1, 'only the truly exhausted OpenAI Codex card is compact')
    assert.equal(collectText(compact[0]).includes('Antigravity'), false)
    const antCard = findAll(tree, (el) => String(el.props?.className || '').split(/\s+/).includes('ocg-provider') && collectText(el).includes('Antigravity Gemini'))[0]
    assert.ok(antCard)
    assert.equal(String(antCard.props.className).includes('ocg-provider-compact'), false)
    assert.equal(byClass(antCard, 'ocg-chip-err').length, 0)
    assert.equal(byClass(antCard, 'ocg-meter').length >= 4, true)
  } finally {
    h.cleanup()
  }
})

test('Very short viewport never forces the popover outside the visible area', async () => {
  const h = makeHarness({ response: makeSnapshot(), innerWidth: 390, innerHeight: 240 })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    const tree = h.renderTree(renderer)
    const popover = byClass(tree, 'ocg-popover')[0]
    assert.ok(popover)
    const style = popover.props.style
    const vh = 240
    const maxHeight = Number.parseFloat(String(style.maxHeight || ''))
    assert.ok(Number.isFinite(maxHeight) && maxHeight > 0)
    let top
    let bottomEdge
    if (style.top !== undefined) {
      top = Number.parseFloat(String(style.top))
      bottomEdge = top + maxHeight
    } else {
      const bottom = Number.parseFloat(String(style.bottom))
      bottomEdge = vh - bottom
      top = bottomEdge - maxHeight
    }
    assert.ok(top >= 0, `popover top ${top} must not be clipped above the viewport`)
    assert.ok(bottomEdge <= vh, `popover bottom ${bottomEdge} must stay inside viewport height ${vh}`)
    assert.ok(bottomEdge - top <= 240 - 24 + 0.001, `popover height ${bottomEdge - top} must fit within the small viewport`)
  } finally {
    h.cleanup()
  }
})

test('Credits-only Codex pill preserves fractional credit balances', async () => {
  const cases = [
    { amount: 0.4, expected: /0\.4 cr\./, unexpected: /\b0 cr\./ },
    { amount: 3573.91, expected: /3,573\.91 cr\./, unexpected: /\b3,574 cr\./ },
  ]
  for (const { amount, expected, unexpected } of cases) {
    const snap = makeSnapshot()
    const codex = snap.providers.find((p) => p.id === 'openai-codex')
    codex.meters = []
    codex.code = 'RATE_LIMITED'
    codex.balances = [{ id: 'credits', currency: 'credits', amount }]
    const h = makeHarness({ response: snap })
    try {
      const renderer = h.mount('conversation.composer.dock', dockProps({
        projection: { lastUsed: { provider: 'openai-codex', model: 'm' }, next: null },
      }))
      await h.settle(renderer)
      const text = collectText(h.renderTree(renderer))
      assert.match(text, expected)
      assert.doesNotMatch(text, unexpected)
    } finally {
      h.cleanup()
    }
  }
})

test('RATE_LIMITED without an exhausted visible window never invents a limiting window', async () => {
  const snap = makeSnapshot()
  const codex = snap.providers.find((p) => p.id === 'openai-codex')
  codex.code = 'RATE_LIMITED'
  codex.meters = [{ id: 'codex:primary', labelKey: 'rolling', percent: 60, status: 'ok', resetsAt: isoFuture }]
  const h = makeHarness({ response: snap })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'routerai', model: 'm' } },
    }))
    await h.settle(renderer)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    const tree = h.renderTree(renderer)
    const compact = byClass(tree, 'ocg-provider-compact').find((card) => collectText(card).includes('OpenAI подписка'))
    assert.ok(compact)
    const compactText = collectText(compact)
    assert.match(compactText, /Limit reached/)
    assert.match(compactText, /Credits 3,573\.91 cr\./)
    assert.doesNotMatch(compactText, /60%|5-hour|Weekly/)
    assert.equal(byClass(compact, 'ocg-compact-line').length, 0)
  } finally {
    h.cleanup()
  }
})

test('Opening popover focuses the dialog, traps Tab and Escape restores trigger focus', async () => {
  const h = makeHarness({ response: makeSnapshot() })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps())
    await h.settle(renderer)
    let tree = h.renderTree(renderer)
    findButton(tree).props.onClick()
    renderer.render()
    renderer.render()
    tree = h.renderTree(renderer)
    const trigger = findButton(tree).props.ref.current
    const popover = byClass(tree, 'ocg-popover')[0]
    assert.ok(popover)
    assert.equal(popover.props.tabIndex, -1)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const panel = popover.props.ref.current
    assert.equal(h.document.activeElement, panel)
    assert.equal(h.document.activeElement.role, 'dialog')

    const first = { name: 'first', focus() { h.document.activeElement = this } }
    const last = { name: 'last', focus() { h.document.activeElement = this } }
    panel.contains = (el) => el === panel || el === first || el === last
    panel.querySelectorAll = () => [first, last]
    let prevented = false
    h.document.activeElement = last
    h.document.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault() { prevented = true } })
    assert.equal(prevented, true)
    assert.equal(h.document.activeElement, first)
    prevented = false
    h.document.activeElement = first
    h.document.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault() { prevented = true } })
    assert.equal(prevented, true)
    assert.equal(h.document.activeElement, last)
    prevented = false
    h.document.activeElement = panel
    h.document.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault() { prevented = true } })
    assert.equal(prevented, true)
    assert.equal(h.document.activeElement, last)

    h.document.dispatch('keydown', { key: 'Escape' })
    assert.equal(h.document.activeElement, trigger)
  } finally {
    h.cleanup()
  }
})

test('OpenRouter pill and popover show credits balance and account totals', async () => {
  const snap = makeSnapshot()
  snap.configuredIds = ['openrouter']
  snap.providers = [{
    id: 'openrouter', displayName: 'OpenRouter', kind: 'openrouter', ok: true, fetchedAt: isoFuture,
    meters: [], balances: [{ id: 'openrouter-credits', currency: 'USD', amount: 2.466039025 }],
    stats: [{ id: 'totalCredits', amount: 20, currency: 'USD' }, { id: 'totalUsage', amount: 17.533960975, currency: 'USD' }],
  }]
  const h = makeHarness({ response: snap, locale: 'ru-RU' })
  try {
    const renderer = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'openrouter', model: 'm' }, next: null },
    }))
    await h.settle(renderer)
    let text = collectText(h.renderTree(renderer))
    assert.match(text, /OpenRouter/)
    findButton(h.renderTree(renderer)).props.onClick()
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    text = collectText(h.renderTree(renderer))
    assert.match(text, /Куплено кредитов:/)
    assert.match(text, /Израсходовано кредитов:/)
    h.setLocale('en')
    await h.settle(renderer)
    renderer.render()
    await h.settle(renderer)
    text = collectText(h.renderTree(renderer))
    assert.match(text, /OpenRouter/)
    assert.match(text, /\$2\.47/)
    assert.match(text, /Credits purchased: \$20\.00/)
    assert.match(text, /Credits used: \$17\.53/)
  } finally {
    h.cleanup()
  }
})

test('Popover keeps provider spacing compact, lets resets wrap and scrolls on overflow', () => {
  const h = makeHarness({ response: makeSnapshot() })
  try {
    const css = h.document.head.children.find(el => el.tag === 'style').textContent
    assert.match(css, /\.ocg-popover\{[^}]*overflow-y:auto;/)
    assert.match(css, /\.ocg-list\{[^}]*gap:[1-3]px;/)
    assert.match(css, /\.ocg-provider\{[^}]*gap:[1-3]px;padding:[1-4]px /)
    assert.match(css, /\.ocg-track\{[^}]*direction:ltr;/)
    assert.match(css, /\.ocg-popover \.ocg-gpus\{[^}]*grid-template-columns:repeat\(auto-fit,/)
    assert.match(css, /\.ocg-popover \.ocg-meter\{[^}]*flex-flow:row wrap;/)
    assert.match(css, /\.ocg-popover \.ocg-meter>\.ocg-track\{[^}]*order:1;flex:0 0 100%;/)
    assert.match(css, /\.ocg-popover \.ocg-gpu\{[^}]*padding:3px 8px;gap:2px;/)
  } finally {
    h.cleanup()
  }
})
