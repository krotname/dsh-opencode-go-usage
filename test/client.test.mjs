import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { makeHarness, makeSnapshot, liteSnapshot, openLiteDock, byClass, findAll, collectText, findButton, dockProps, isoFuture, SAMPLE_SERVER } from '../test-support/panel.mjs'

test('Astra and Sol use Codex quota only for subscription aliases', async () => {
  const response = liteSnapshot()
  response.providers = [
    { id: 'litellm-astra', kind: 'litellm', ok: true, displayName: 'Gateway', stats: [{ id: 'keyBudgetUnavailable', flag: true }] },
    { id: 'openai-codex', kind: 'openai-codex', ok: true, meters: [{ labelKey: 'weekly', percent: 43 }],
      balances: [{ id: 'credits', currency: 'credits', amount: 123.456 }] },
  ]
  for (const model of ['gpt-6.3-astra-subscription', 'gpt-6.2-sol-subscription', 'gpt-6.1-sol-subscription', 'gpt-6.3-astra-api', 'gpt-6.2-sol-api', null]) {
    const h = makeHarness({ response })
    try {
      const next = { provider: 'litellm-astra', model }
      const dock = h.mount('conversation.composer.dock', dockProps({ projection: { next } }))
      await h.settle(dock)
      const text = collectText(findButton(h.renderTree(dock)))
      if (model?.endsWith('-subscription')) assert.match(text, /Codex.*Remaining wk 57%.*123\.46/)
      else assert.doesNotMatch(text, /Codex|57%|123\.46/)
    } finally { h.cleanup() }
  }
})

test('Selected model resolves paid Mistral balances and Gemini-only quota instead of proxy subscription', async () => {
  const response = liteSnapshot()
  response.providers = [
    { id: 'litellm-astra', displayName: 'LiteLLM · Astra и Sol · подписка / API', kind: 'litellm', ok: true,
      providerIds: ['litellm-astra', 'litellm-paid-high'], balances: [], meters: [],
      stats: [{ id: 'modelCount', count: 78 }, { id: 'keyBudgetUnavailable', flag: true }] },
    { id: 'openai-codex', displayName: 'OpenAI · Резерв', kind: 'openai-codex', ok: true,
      meters: [{ id: 'codex:primary', labelKey: 'weekly', percent: 43, status: 'ok' }],
      balances: [{ id: 'credits', currency: 'credits', amount: 123.456 }], stats: [] },
    { id: 'openrouter', displayName: 'OpenRouter', kind: 'openrouter', ok: true, meters: [],
      balances: [{ id: 'openrouter-credits', currency: 'USD', amount: 1.8344 }], stats: [] },
    { id: 'routerai', displayName: 'RouterAI', kind: 'routerai', ok: true, meters: [],
      balances: [{ id: 'rub', currency: 'RUB', amount: 135.06 }], stats: [] },
    { id: 'antigravity-cpa', displayName: 'Antigravity Gemini (CPA подписка)', kind: 'antigravity', ok: true,
      plan: 'Google AI Pro', balances: [], stats: [],
      meters: [
        { id: 'gemini-weekly', labelKey: 'weekly', percent: 1, status: 'ok', group: 'Gemini Models' },
        { id: 'gemini-5h', labelKey: 'rolling', percent: 0, status: 'ok', group: 'Gemini Models' },
        { id: '3p-weekly', labelKey: 'weekly', percent: 0, status: 'ok', group: 'Claude and GPT models' },
        { id: 'model:gemini-4-neon-high:WTUS', labelKey: 'geminiModel', label: 'gemini-4-neon-high', percent: 0, status: 'ok' },
      ] },
    { id: 'go-krt6', displayName: 'OpenCode KRT6', kind: 'opencode-go', ok: true,
      providerIds: ['litellm', 'litellm-go-high'], balances: [], stats: [],
      meters: [
        { id: 'rolling', labelKey: 'rolling', percent: 5, status: 'ok' },
        { id: 'weekly', labelKey: 'weekly', percent: 10, status: 'ok' },
        { id: 'monthly', labelKey: 'monthly', percent: 20, status: 'ok' },
      ] },
  ]
  const cases = [
    { provider: 'litellm-paid-high', model: 'openrouter/mistralai/mistral-5-flash', yes: /OpenRouter.*1\.83/, no: /LiteLLM|Astra|Codex/i },
    { provider: 'litellm-paid-high', model: 'routerai/mistralai/mistral-5-flash', yes: /RouterAI.*135[.,]06/, no: /LiteLLM|Astra|Codex/i },
    { provider: 'litellm-go-high', model: 'gemini-4-argon', yes: /Antigravity.*Remaining wk 99% \/ 5h 100%/, no: /Go|Pool|Claude\/GPT|Astra/ },
    { provider: 'antigravity-cpa', model: 'gemini-4-neon', yes: /Antigravity.*Remaining wk 99% \/ 5h 100%/, no: /Claude\/GPT/ },
    { provider: 'litellm-google', model: 'gemini-4-neon', yes: /Antigravity.*Remaining wk 99% \/ 5h 100%/, no: /Claude\/GPT|LiteLLM|RouterAI/ },
    { provider: 'litellm-google', model: 'gemini-helium', yes: /Antigravity.*Remaining wk 99% \/ 5h 100%/, no: /Claude\/GPT|LiteLLM|RouterAI/ },
  ]
  for (const c of cases) {
    const h = makeHarness({ response })
    try {
      const dock = h.mount('conversation.composer.dock', dockProps({ projection: { lastUsed: null, next: { provider: c.provider, model: c.model } } }))
      await h.settle(dock)
      const text = collectText(findButton(h.renderTree(dock)))
      assert.match(text, c.yes, `${c.provider}/${c.model}`)
      assert.doesNotMatch(text, c.no, `${c.provider}/${c.model}`)
    } finally { h.cleanup() }
  }
})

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
    const button = findButton(h.renderTree(renderer))
    assert.doesNotMatch(button.props['aria-label'] + button.props.title, /OpenAI API|cannot read organization usage/)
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
  for (const [mode, pollSeconds] of [['summary', 60], ['summary', 120], ['summary', 300], ['stale', 60], ['hidden', 60]]) {
    let now = Date.UTC(2030, 0, 1)
    const timers = new Map()
    const resetsAt = new Date(now + 500).toISOString()
    const meter = { id: 'quota', labelKey: mode === 'stale' ? 'weekly' : 'geminiModel', percent: 100, resetsAt }
    const item = { id: 'gateway', ok: true, displayName: 'Plan', kind: 'antigravity', meters: [meter] }
    if (mode === 'hidden') item.meters.push({ id: 'group', labelKey: 'weekly', group: 'Gemini', percent: 10 })
    const response = { ...liteSnapshot(), panel: { pollSeconds }, providers: [item] }
    const intervals = new Map()
    const h = makeHarness({ response, clock: {
      setInterval(fn, ms) { intervals.set(fn, ms); return fn }, clearInterval(fn) { intervals.delete(fn) },
      Date: class extends Date { static now() { return now } },
      setTimeout(fn, ms) { timers.set(fn, now + ms); return fn }, clearTimeout(fn) { timers.delete(fn) },
    } })
    try {
      const dock = await openLiteDock(h)
      assert.deepEqual([...intervals.values()].sort((a, b) => a - b), [30_000, pollSeconds * 1000])
      const compact = () => byClass(h.renderTree(dock), 'ocg-provider-compact').length
      assert.equal(compact(), mode === 'hidden' ? 0 : 1)
      if (mode === 'summary') assert.match(collectText(byClass(h.renderTree(dock), 'ocg-compact-line')), /Gemini models.*Remaining 0%.*resets in <1h/)
      if (mode === 'hidden') assert.doesNotMatch(collectText(h.renderTree(dock)), /Limit reached|Remaining 0%/)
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
      if (mode === 'summary') assert.match(collectText(byClass(h.renderTree(dock), 'ocg-meter')), /Gemini models.*Remaining 100%/)
    } finally { h.cleanup() }
    assert.equal(intervals.size, 0)
    assert.equal(timers.size, 0)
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
    assert.match(collectText(byClass(h.renderTree(settings), 'ocg-meter')[1]), /Осталось 0%/)
  } finally { h.cleanup() }
})

test('Shared Go route presents every account, pooled percentage by window, billing status and partial coverage', async () => {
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
  const names = response.providers.map(p => p.displayName)
  response.providers.push({ id: 'local', kind: 'local', ok: true, server: SAMPLE_SERVER },
    { id: 'catalog', kind: 'litellm', ok: true, stats: [{ id: 'modelCount', count: 4321 }, { id: 'keyBudgetUnavailable', flag: true }] })
  const h = makeHarness({ response, clock: { Date: class extends Date { static now() { return Date.UTC(2030, 11, 25) } } } })
  try {
    const dock = await openLiteDock(h)
    const tree = h.renderTree(dock)
    const pill = collectText(findButton(tree))
    assert.match(pill, /Go Pool ×6.*5h 50% \(5\/6\) \/ wk 12% \(5\/6\)/)
    assert.doesNotMatch(pill, /Remaining/) 
    assert.doesNotMatch(pill, /Account|GPU/)
    assert.equal(byClass(tree, 'ocg-dot-warn').length, 1)
    assert.equal(byClass(tree, 'ocg-track').length, 8)
    assert.equal(byClass(tree, 'ocg-provider-compact').length, 1)
    assert.equal(byClass(tree, 'ocg-provider-active').length, 6)
    assert.equal(byClass(tree, 'ocg-server-group').length, 1)
    assert.doesNotMatch(findButton(tree).props.title, /GPU|4321|VRAM|Tesla/)
    for (const account of byClass(tree, 'ocg-provider-active')) assert.doesNotMatch(collectText(account), /GPU|4321|VRAM|Tesla/)
    const card = h.mount('settings.models.provider-card', { provider: { provider: 'alternate' }, configured: true })
    await h.settle(card)
    assert.deepEqual(byClass(h.renderTree(card), 'ocg-provider-name').map(collectText), names)
    assert.doesNotMatch(collectText(h.renderTree(card)), /GPU|4321|VRAM|Tesla/)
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

test('A scheduled poll cannot replace the result of the refresh button', async () => {
  const intervals = new Map()
  let release, calls = 0
  const usage = percent => liteSnapshot({ kind: 'opencode-go', server: null, stats: [], meters: [{ labelKey: 'weekly', percent }] })
  const h = makeHarness({
    clock: { setInterval(fn, ms) { intervals.set(fn, ms); return fn }, clearInterval(fn) { intervals.delete(fn) } },
    response: () => {
      calls++
      if (calls === 3) return new Promise(resolve => { release = () => resolve(usage(99)) })
      return usage(calls === 4 ? 34 : 12)
    },
  })
  try {
    const dock = await openLiteDock(h)
    const [poll] = [...intervals].find(([, ms]) => ms === 60_000)
    poll()
    await h.settle(dock)
    const refresh = byClass(h.renderTree(dock), 'ocg-btn')[0]
    assert.equal(refresh.props.disabled, false)
    refresh.props.onClick()
    await h.settle(dock)
    assert.deepEqual(h.fetchCalls.map(c => c.init.method), ['GET', 'POST', 'GET', 'POST'])
    assert.match(collectText(h.renderTree(dock)), /Remaining 66%/)
    release()
    await h.settle(dock)
    assert.match(collectText(h.renderTree(dock)), /Remaining 66%/)
  } finally { h.cleanup() }
  assert.equal(intervals.size, 0)
})

test('HTTP diagnostics and tooltips switch languages together without another request', async () => {
  const response = { ok: true, providers: [{ id: 'gateway', kind: 'routerai', ok: false, code: 'HTTP_ERROR', statusCode: 503 }] }
  const h = makeHarness({ response, locale: 'en' })
  try {
    const dock = await openLiteDock(h)
    const calls = h.fetchCalls.length
    for (const [tag, id] of [['en', 'en'], ['pt-BR', 'pt'], ['ru', 'ru']]) {
      h.setLocale(tag)
      await h.settle(dock)
      const { ui } = JSON.parse(fs.readFileSync(new URL(`../locale/${id}.json`, import.meta.url), 'utf8'))
      const expected = ui.errorHttp.replace('{status}', '503')
      const tree = h.renderTree(dock)
      const error = byClass(tree, 'ocg-err-text')[0]
      assert.equal(collectText(error), expected)
      assert.equal(error.props.title, expected)
      assert.ok(findButton(tree).props.title.includes(expected))
      assert.equal(h.fetchCalls.length, calls)
    }
  } finally { h.cleanup() }
})

test('Calendar payments never shift with local time and are not inferred from resets or spend', async () => {
  for (const timeZone of ['America/Los_Angeles', 'Pacific/Kiritimati']) {
    const response = liteSnapshot({ kind: 'opencode-go', server: null, nextPaymentAt: '2031-01-01',
      meters: [{ labelKey: 'weekly', percent: 20, resetsAt: '2031-01-02T00:00:00Z' }],
      stats: [{ id: 'monthlySpend', currency: 'USD', amount: 4 }] })
    response.fetchedAt = '2030-12-30T12:25:00Z'
    const intl = { NumberFormat: Intl.NumberFormat, DateTimeFormat: class extends Intl.DateTimeFormat {
      constructor(locale, options) { super(locale, { timeZone, ...options }) }
    } }
    const h = makeHarness({ response, clock: { Intl: intl } })
    try {
      const dock = await openLiteDock(h)
      const clock = () => collectText(byClass(h.renderTree(dock), 'ocg-foot'))
      const updated = clock()
      assert.match(updated, timeZone === 'America/Los_Angeles' ? /04:25/ : /02:25/)
      assert.match(collectText(h.renderTree(dock)), /Next payment: 01\/01\/2031/)
      delete response.providers[0].nextPaymentAt
      byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
      await h.settle(dock)
      const text = collectText(h.renderTree(dock))
      assert.match(text, /Monthly spend: \$4\.00/)
      assert.doesNotMatch(text, /Next payment|Period ends|Expected renewal/)
      assert.equal(clock(), updated)
    } finally { h.cleanup() }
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
    const readings = () => byClass(byClass(h.renderTree(renderer), 'ocg-provider-active')[0], 'ocg-track').map(el => el.props['aria-valuenow'])
    const initialValues = readings()
    assert.deepEqual(initialValues, [12, 40, 20])
    byClass(tree, 'ocg-btn')[0].props.onClick()
    await h.settle(renderer)
    rejectPending(new TypeError('Failed to fetch'))
    await h.settle(renderer)
    tree = h.renderTree(renderer)
    let text = collectText(tree)
    assert.match(text, /Failed to load usage: Could not reach the provider/)
    assert.deepEqual(readings(), initialValues)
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
    assert.deepEqual(readings(), initialValues)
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
    await h.settle(renderer)
    const requests = h.fetchCalls.length
    for (const tag of ['pt-BR', 'de-DE', 'es-MX', 'fr-CA', 'pt_BR', 'ja-JP', 'zh-Hant', 'ru', 'en', 'unknown']) {
      const id = tag === 'unknown' ? 'en' : tag.slice(0, 2)
      const { ui } = JSON.parse(fs.readFileSync(new URL(`../locale/${id}.json`, import.meta.url), 'utf8'))
      h.setLocale(tag)
      await h.settle(renderer)
      const button = findButton(h.renderTree(renderer))
      assert.equal(button.props['aria-label'], `${ui.title}: Go Main ${ui.quotaLeft} 5${ui.shortHour} 88% / ${ui.shortWeek} 60% / ${ui.shortMonth} 80%`, tag)
      assert.ok(button.props.title.includes(ui.weekly), tag)
      assert.equal(h.fetchCalls.length, requests, tag)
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

test('Unresolved selection skips a failing first account without hiding explicit errors', async () => {
  const [go, , , , , api] = makeSnapshot().providers
  for (const providers of [[api, go], [api]]) {
    const h = makeHarness({ directories: {}, response: { ok: true, providers } })
    try {
      const dock = h.mount('conversation.composer.dock', dockProps())
      await h.settle(dock)
      const button = findButton(h.renderTree(dock))
      const label = collectText(button) + button.props['aria-label'] + button.props.title
      assert.doesNotMatch(label, /OpenAI API|cannot read organization usage|Loading/)
      assert.match(label, providers.length > 1 ? /Go Main/ : /Provider usage/)
      h.setDirectoryProvider(api.id)
      await h.settle(dock)
      assert.match(findButton(h.renderTree(dock)).props['aria-label'], /OpenAI API/)
      assert.match(findButton(h.renderTree(dock)).props.title, /cannot read organization usage/)
    } finally { h.cleanup() }
  }
})

test('Model settings mark a blocked quota stale after a snapshot failure and recover', async () => {
  const go = makeSnapshot().providers[0]
  go.meters[1].percent = 100
  let failed = false
  const h = makeHarness({ response: () => failed ? { __error: true, status: 503 } : { ok: true, providers: [go] } })
  try {
    const card = h.mount('settings.models.provider-card', { provider: { provider: go.id }, configured: true })
    await h.settle(card)
    const text = () => collectText(h.renderTree(card))
    assert.match(text(), /Limit reached/)
    for (const shouldFail of [true, false]) {
      failed = shouldFail
      byClass(h.renderTree(card), 'ocg-btn')[0].props.onClick()
      await h.settle(card)
      assert.match(text(), /Remaining 88%/)
      assert.match(text(), /Remaining 0%/)
      assert.match(text(), failed ? /Stale/ : /Limit reached/)
      assert.doesNotMatch(text(), failed ? /Limit reached/ : /Stale|Failed to load/)
    }
  } finally { h.cleanup() }
})

test('Credit expires between five-minute polls in dock and settings without refetching', async () => {
  for (const explicit of [false, true]) {
    let now = Date.UTC(2030, 0, 1)
    const timers = new Map()
    const api = { id: 'gateway', kind: 'openai-api', ok: true, meters: [],
      balances: [{ id: 'openai-credit', currency: 'USD', amount: 9.87 }],
      stats: [{ id: 'monthlySpend', currency: 'USD', amount: 15.51 },
        { id: 'creditAt', count: now / 1000 - (explicit ? 0 : 1799) }] }
    if (explicit) api.stats.push({ id: 'creditExpires', count: now / 1000 + 1 })
    const h = makeHarness({ response: { ok: true, panel: { pollSeconds: 300 }, providers: [api] }, clock: {
      Date: class extends Date { static now() { return now } },
      setTimeout(fn, ms) { timers.set(fn, now + ms); return fn }, clearTimeout(fn) { timers.delete(fn) },
    } })
    try {
      const dock = await openLiteDock(h)
      const card = h.mount('settings.models.provider-card', { provider: { provider: api.id }, configured: true })
      const advance = async ms => {
        now += ms
        for (const [fn, due] of [...timers]) if (due <= now) { timers.delete(fn); fn() }
        await h.settle(dock)
        await h.settle(card)
      }
      const calls = h.fetchCalls.length
      await advance(explicit ? 999 : 1000)
      for (const r of [dock, card]) assert.match(collectText(h.renderTree(r)), /9\.87/)
      await advance(1)
      for (const r of [dock, card]) {
        assert.doesNotMatch(collectText(h.renderTree(r)), /9\.87/)
        assert.match(collectText(h.renderTree(r)), /15\.51/)
      }
      assert.doesNotMatch(findButton(h.renderTree(dock)).props.title, /9\.87/)
      assert.equal(h.fetchCalls.length, calls)
      // A new reading must re-arm expiry, and unmount must cancel this pending timer.
      api.stats.find(s => s.id === 'creditAt').count = Math.floor(now / 1000)
      if (explicit) api.stats.find(s => s.id === 'creditExpires').count = Math.floor(now / 1000) + 30
      byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
      await h.settle(dock)
      assert.match(collectText(h.renderTree(dock)), /9\.87/)
      assert.equal(timers.size, 1)
    } finally { h.cleanup() }
    assert.equal(timers.size, 0)
  }
})

test('Gemini summary takes only the earliest valid reset among tied worst models', async () => {
  const now = Date.UTC(2030, 0, 1)
  const at = hours => new Date(now + hours * 3600_000).toISOString()
  const meter = (percent, resetsAt) => ({ labelKey: 'geminiModel', percent, resetsAt })
  const meters = [meter(100), meter(10, at(1))]
  const h = makeHarness({ response: { ok: true, providers: [{ id: 'gateway', kind: 'antigravity', ok: true, meters }] },
    clock: { Date: class extends Date { static now() { return now } } } })
  try {
    const dock = await openLiteDock(h)
    const summary = () => collectText(byClass(h.renderTree(dock), 'ocg-compact-line'))
    assert.match(summary(), /Gemini models.*Remaining 0%/)
    assert.doesNotMatch(summary(), /resets/)
    meters.splice(0, 1, meter(100, at(5)), meter(100, 'invalid'), meter(100, at(2)))
    byClass(h.renderTree(dock), 'ocg-btn')[0].props.onClick()
    await h.settle(dock)
    assert.match(summary(), /resets in 2h/)
  } finally { h.cleanup() }
})

test('GPU summary counts only complete valid VRAM pairs and preserves real zero', async () => {
  const gib = 1024 ** 3
  const incomplete = [{ memoryTotalBytes: 8 * gib }, { memoryUsedBytes: gib },
    { memoryUsedBytes: null, memoryTotalBytes: 8 * gib }, { memoryUsedBytes: -1, memoryTotalBytes: gib },
    { memoryUsedBytes: 2 * gib, memoryTotalBytes: gib }]
  const zero = { memoryUsedBytes: 0, memoryTotalBytes: 8 * gib }
  for (const [gpus, expected] of [[[incomplete[0]], null], [incomplete, null], [[...incomplete, zero], '0/8'],
    [[zero, { memoryUsedBytes: gib, memoryTotalBytes: 4 * gib }], '1/12']]) {
    const h = makeHarness({ response: { ok: true, providers: [{ id: 'gateway', kind: 'local', ok: true, server: { gpus } }] } })
    try {
      const dock = h.mount('conversation.composer.dock', dockProps({ projection: { next: { provider: 'gateway' } } }))
      await h.settle(dock)
      const button = findButton(h.renderTree(dock))
      for (const text of [collectText(button), button.props.title]) {
        assert.match(text, /GPU/)
        if (expected) assert.ok(text.includes(`VRAM ${expected} GiB`), text)
        else assert.doesNotMatch(text, /VRAM/)
      }
    } finally { h.cleanup() }
  }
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

test('Each general toggle changes only its own display without collecting usage again', async () => {
  const { profile, response } = panelFixture()
  const h = makeHarness({ response })
  try {
    const dock = await openLiteDock(h)
    const page = h.mount('settings.section', {})
    await h.settle(page)
    const visible = () => {
      const tree = h.renderTree(dock)
      return { collapseExhausted: byClass(tree, 'ocg-provider-compact').length > 0,
        showServers: byClass(tree, 'ocg-server-group').length > 0, showBalances: byClass(tree, 'ocg-balances').length > 0,
        showBilling: collectText(tree).includes('2035') }
    }
    const baseline = visible()
    for (const name of Object.keys(baseline)) {
      assert.equal(baseline[name], true, name)
      for (const checked of [false, true]) {
        findAll(h.renderTree(page), el => el.props.name === name)[0].props.onChange({ target: { checked } })
        await h.settle(page)
        await byClass(h.renderTree(page), 'ocg-save')[0].props.onClick()
        await h.settle(page)
        await h.settle(dock)
        assert.deepEqual(profile.values, { ...profile.defaults, [name]: checked })
        assert.deepEqual(visible(), { ...baseline, [name]: checked })
        assert.match(collectText(h.renderTree(dock)), /Remaining 88%/)
      }
    }
    assert.deepEqual(h.fetchCalls.filter(c => !c.url.endsWith('/preferences')).map(c => c.init.method), ['GET', 'POST'])
  } finally { h.cleanup() }
})

test('Hiding the inactive note retains enforced limits, overages and provider errors', async () => {
  const { response, profile } = panelFixture()
  profile.values.showInactiveLimit = false
  const snap = response('/usage', {})
  snap.providers.push({ id: 'error', kind: 'routerai', ok: false, code: 'TIMEOUT' },
    { id: 'active', kind: 'openai-api', ok: true, stats: [{ id: 'monthlyLimit', amount: 75, currency: 'USD' }] },
    liteSnapshot({ stats: [{ id: 'keyOverage', amount: 12, currency: 'USD' }] }).providers[0])
  const h = makeHarness({ response: snap })
  try {
    const dock = await openLiteDock(h)
    const text = collectText(h.renderTree(dock))
    assert.doesNotMatch(text, /Spend limit is not enforced/)
    assert.match(text, /Monthly limit: \$75\.00/)
    assert.match(text, /\$12\.00/)
    assert.match(text, /did not respond in time/)
  } finally { h.cleanup() }
})

test('Provider order stays stable across narrow and wide popovers', async () => {
  const response = makeSnapshot()
  let expected
  for (const innerWidth of [390, 1536]) {
    const h = makeHarness({ response, innerWidth })
    try {
      const dock = await openLiteDock(h)
      const names = byClass(h.renderTree(dock), 'ocg-provider-name').map(collectText)
      assert.ok(names.length >= 6)
      if (expected) assert.deepEqual(names, expected)
      expected = names
    } finally { h.cleanup() }
  }
})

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
    for (const [name, expected] of Object.entries({ pollSeconds: [60, 120, 300], warnAt: [70, 80, 90, 95] })) {
      const select = findAll(cards(), el => el.props.name === name)[0]
      assert.equal(select.props.value, name === 'pollSeconds' ? 60 : 80)
      assert.deepEqual(select.children.map(el => el.props.value), expected)
    }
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
      assert.doesNotMatch(collectText(tree()), /Saved/)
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
    assert.doesNotMatch(`${cardText} ${collectText(button)} ${button.props.title}`, /Left to limit|Left \$|Monthly limit|\$0\.00/)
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
    assert.match(css, /\.ocg-popover\{[^}]*font-size:12px;/)
    assert.match(css, /:has\(>\.ocg-balances\)\{flex-flow:row wrap;align-items:center;/)
    assert.match(css, /\.ocg-popover \.ocg-provider-head\{flex:1 1 auto;/)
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

test('Narrow Fold widths fit the popover, wrap long names and keep touch targets', async () => {
  for (const innerWidth of [360, 390, 412]) {
    const snap = makeSnapshot()
    snap.providers.push({
      id: 'very-long-provider-id-for-narrow-viewport-test',
      displayName: 'VeryLongProviderNameWithoutSpacesForNarrowViewport',
      kind: 'openrouter', ok: true, fetchedAt: isoFuture,
      meters: [{ id: 'weekly', labelKey: 'custom', label: 'WeeklyInputTokensVeryLongLabelWithoutSpaces', percent: 42, status: 'ok', resetsAt: isoFuture }],
      balances: [{ id: 'usd', currency: 'USD', amount: 1234567.89 }], stats: [],
    })
    const h = makeHarness({ response: snap, locale: 'ru-RU', innerWidth, innerHeight: 780, navigatorLanguage: 'ru-RU' })
    try {
      const css = h.document.head.children.find(el => el.tag === 'style').textContent
      assert.match(css, /@media \(max-width:480px\)\{\.ocg-popover\{width:calc\(100vw - 16px\);padding:0 10px 8px;\}\.ocg-head\{margin:0 -10px 6px;padding:8px 10px 6px;\}/)
      assert.match(css, /\.ocg-popover\{[^}]*overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;touch-action:pan-y;-webkit-overflow-scrolling:touch;/)
      assert.match(css, /\.ocg-head\{position:sticky;top:0;z-index:2;/) 
      assert.match(css, /@media \(max-width:480px\)[\s\S]*\.ocg-btn\{min-height:32px;/)
      assert.match(css, /@media \(max-width:480px\)[\s\S]*\.ocg-pill\{min-height:32px;/)
      assert.match(css, /@media \(max-width:480px\)[\s\S]*\.ocg-popover \.ocg-provider:not\(\.ocg-provider-compact\):has\(>\.ocg-balances\)\{flex-flow:column nowrap;/)
      assert.match(css, /@media \(max-width:480px\)[\s\S]*\.ocg-popover \.ocg-gpus\{grid-template-columns:minmax\(0,1fr\);\}/)
      assert.match(css, /\.ocg-provider-name\{flex:0 1 auto;white-space:normal;overflow-wrap:anywhere;word-break:break-all;\}/)
      assert.match(css, /\.ocg-balance\{min-width:0;max-width:100%;flex-wrap:wrap;\}/)
      assert.match(css, /\.ocg-anchor\{max-width:100%;\}/)
      const dock = h.mount('conversation.composer.dock', dockProps({
        projection: { lastUsed: { provider: 'very-long-provider-id-for-narrow-viewport-test', model: 'm' }, next: null },
      }))
      await h.settle(dock)
      const btn = findButton(h.renderTree(dock))
      assert.ok(btn, 'dock pill button must render on narrow viewport')
      btn.props.onClick()
      await h.settle(dock)
      dock.render()
      await h.settle(dock)
      const tree = h.renderTree(dock)
      const text = collectText(tree)
      assert.match(text, /VeryLongProviderNameWithoutSpacesForNarrowViewport/)
      assert.match(text, /WeeklyInputTokensVeryLongLabelWithoutSpaces/)
      const popover = byClass(tree, 'ocg-popover')
      assert.equal(popover.length, 1)
      const width = Number.parseFloat(String(popover[0].props.style.width || ''))
      const left = Number.parseFloat(String(popover[0].props.style.left || ''))
      assert.ok(width <= innerWidth - 24, `popover width ${width} must fit ${innerWidth}px viewport`)
      assert.ok(left >= 12 && left + width <= innerWidth - 12, `popover left/width ${left}/${width} must stay inside ${innerWidth}px viewport`)
      const style = popover[0].props.style
      assert.equal(style.top, undefined, 'narrow popover stays anchored above the composer pill, keeping the pill visible')
      const bottomInset = Number.parseFloat(String(style.bottom))
      const maxHeight = Number.parseFloat(String(style.maxHeight))
      assert.ok(Number.isFinite(bottomInset) && bottomInset >= 80, 'popover bottom keeps clear of the visible pill')
      assert.ok(Number.isFinite(maxHeight) && maxHeight <= 780 - 24, 'popover height must stay within the viewport')
      assert.ok(780 - bottomInset - maxHeight >= 0, 'popover top must not leave the viewport')
    } finally {
      h.cleanup()
    }
  }
})

test('Phone pill shows every pooled window including month and wraps instead of truncating', async () => {
  const response = liteSnapshot()
  response.providers = Array.from({ length: 6 }, (_, i) => ({
    id: 'phone-go-' + i, displayName: 'Go account ' + i, kind: 'opencode-go', providerIds: ['gateway', 'alternate'], ok: true,
    meters: [
      { labelKey: 'rolling', percent: 1.2, resetsAt: isoFuture },
      { labelKey: 'weekly', percent: 31.5, resetsAt: isoFuture },
      { labelKey: 'monthly', percent: 75, resetsAt: isoFuture },
    ],
  }))
  const h = makeHarness({ response, locale: 'ru-RU', navigatorLanguage: 'ru-RU', innerWidth: 360, innerHeight: 840 })
  try {
    const css = h.document.head.children.find(el => el.tag === 'style').textContent
    assert.match(css, /@media \(max-width:480px\)[\s\S]*\.ocg-pill\{[^}]*padding:4px 6px;gap:4px;font-size:11px;white-space:normal;\}/)
    assert.match(css, /\.ocg-pill-label\{white-space:normal;overflow:visible;text-overflow:clip;overflow-wrap:anywhere;line-height:16px;\}/)
    const dock = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: null, next: { provider: 'gateway', model: 'm' } },
    }))
    await h.settle(dock)
    const pill = collectText(findButton(h.renderTree(dock)))
    assert.match(pill, /Go Пул ×6/)
    assert.match(pill, /5ч 98\.8% \/ нед 68\.5% \/ мес 25%/)
    assert.doesNotMatch(pill, /Осталось/)
  } finally {
    h.cleanup()
  }
})

test('Legacy NanoGPT image meters are hidden from the panel and compact pill', async () => {
  const response = makeSnapshot()
  const nano = response.providers.find(p => p.id === 'nanogpt')
  nano.meters.push({ id: 'dailyImages', labelKey: 'dailyImages', percent: 0, status: 'ok', resetsAt: isoFuture })
  const h = makeHarness({ response, locale: 'ru-RU', navigatorLanguage: 'ru-RU', innerWidth: 360, innerHeight: 840 })
  try {
    const dock = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'nanogpt', model: 'm' }, next: null },
    }))
    await h.settle(dock)
    const pill = collectText(findButton(h.renderTree(dock)))
    assert.doesNotMatch(pill, /карт|dailyImages/)
    assert.match(pill, /нед 100%/)
    findButton(h.renderTree(dock)).props.onClick()
    await h.settle(dock)
    dock.render()
    await h.settle(dock)
    const tree = h.renderTree(dock)
    assert.doesNotMatch(collectText(tree), /Изображения сегодня|dailyImages/)
    const nanoCard = byClass(tree, 'ocg-provider').find(card => collectText(card).includes('NanoGPT'))
    assert.ok(nanoCard)
    assert.equal(byClass(nanoCard, 'ocg-meter').some(meter => /dailyImages/.test(String(meter.props?.title || ''))), false)
  } finally {
    h.cleanup()
  }
})

test('Streaming NDJSON renders each provider as soon as its frame arrives', async () => {
  const snapshot = makeSnapshot()
  const first = snapshot.providers.find(p => p.id === 'opencode-main')
  const second = snapshot.providers.find(p => p.id === 'routerai')
  const panel = { collapseExhausted: true, showBalances: true, showBilling: true, showServers: true, pollSeconds: 60, warnAt: 80, showInactiveLimit: true }
  const encoder = new TextEncoder()
  let queue = []
  let waiters = []
  let closed = false
  const reader = {
    read() {
      if (queue.length) return Promise.resolve({ done: false, value: encoder.encode(queue.shift()) })
      if (closed) return Promise.resolve({ done: true, value: undefined })
      return new Promise(resolve => waiters.push(resolve))
    },
    releaseLock() {},
  }
  const response = {
    __response: true, ok: true, status: 200,
    headers: { get: name => name.toLowerCase() === 'content-type' ? 'application/x-ndjson; charset=utf-8' : null },
    body: { getReader: () => reader },
  }
  const stream = {
    push(text) {
      if (waiters.length) waiters.shift()({ done: false, value: encoder.encode(text) })
      else queue.push(text)
    },
    close() {
      closed = true
      while (waiters.length) waiters.shift()({ done: true, value: undefined })
    },
  }
  const h = makeHarness({ response: async () => response, locale: 'en-US', innerWidth: 1280, innerHeight: 900 })
  try {
    const dock = h.mount('conversation.composer.dock', dockProps({
      projection: { lastUsed: { provider: 'opencode-main', model: 'm' }, next: null },
    }))
    const card = h.mount('settings.models.provider-card', { provider: { provider: 'routerai' }, configured: true, keyConfigured: true })
    await h.settle(dock); await h.settle(card)
    stream.push(JSON.stringify({ type: 'meta', configuredIds: snapshot.configuredIds, total: 2, panel }) + '\n')
    await h.settle(dock); await h.settle(card)
    const firstLine = JSON.stringify({ type: 'provider', provider: first }) + '\n'
    const cut = Math.floor(firstLine.length / 2)
    stream.push(firstLine.slice(0, cut))
    await h.settle(dock); dock.render(); await h.settle(dock)
    assert.doesNotMatch(collectText(h.renderTree(dock)), /88%/, 'partial JSON line is buffered until newline')
    stream.push(firstLine.slice(cut))
    await h.settle(dock); dock.render(); await h.settle(dock)
    card.render(); await h.settle(card)
    assert.match(collectText(h.renderTree(dock)), /88%/, 'the first provider is visible before the slow one finishes')
    assert.match(collectText(h.renderTree(card)), /Loading usage…/, 'the pending provider keeps its loading state')
    assert.equal(h.fetchCalls.filter(call => !call.url.endsWith('/preferences')).length, 1)
    stream.push(JSON.stringify({ type: 'provider', provider: second }) + '\n')
    await h.settle(dock); await h.settle(card)
    card.render(); await h.settle(card)
    assert.match(collectText(h.renderTree(card)), /Monthly spend: RUB/, 'the second provider appears as soon as its frame arrives')
    stream.push(JSON.stringify({ type: 'done', ok: true, fetchedAt: snapshot.fetchedAt, configuredIds: snapshot.configuredIds, providers: [first, second], panel }) + '\n')
    const staleAfterDone = { ...first, meters: [{ ...first.meters[0], percent: 99 }, ...first.meters.slice(1)] }
    stream.push(JSON.stringify({ type: 'provider', provider: staleAfterDone }) + '\n')
    stream.close()
    await h.settle(dock); await h.settle(card)
    const finalText = collectText(h.renderTree(dock)) + ' ' + collectText(h.renderTree(card))
    assert.match(finalText, /88%/)
    assert.doesNotMatch(finalText, /5h 1%/, 'frames after done are ignored')
    assert.match(finalText, /Monthly spend: RUB/)
  } finally {
    h.cleanup()
  }
})
