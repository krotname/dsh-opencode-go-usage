import test from 'node:test'
import assert from 'node:assert/strict'
import { makeHarness, makeSnapshot, liteSnapshot, openLiteDock, byClass, findAll, collectText } from '../test-support/panel.mjs'

const choices = { pollSeconds: [60, 120, 300], warnAt: [70, 80, 90, 95] }

test('Every polling interval preserves an earlier quota reset and reloads the recovered reading', async () => {
  for (const pollSeconds of choices.pollSeconds) {
    let now = Date.UTC(2030, 0, 1)
    const deadline = now + 1000
    const timers = new Map()
    const intervals = new Map()
    const clock = {
      Date: class extends Date { static now() { return now } },
      setInterval(fn, ms) { intervals.set(fn, ms); return fn },
      clearInterval(fn) { intervals.delete(fn) },
      setTimeout(fn, ms) { timers.set(fn, now + ms); return fn },
      clearTimeout(fn) { timers.delete(fn) },
    }
    const response = () => ({
      ...liteSnapshot({ kind: 'opencode-go', server: null, stats: [], meters: [
        { labelKey: 'weekly', percent: now < deadline ? 100 : 12, resetsAt: new Date(deadline).toISOString() },
      ] }),
      panel: { pollSeconds },
    })
    const h = makeHarness({ clock, response })
    try {
      const dock = await openLiteDock(h)
      const advance = async time => {
        now = time
        for (const [fn, due] of [...timers]) {
          if (due > now) continue
          timers.delete(fn)
          fn()
        }
        await h.settle(dock)
      }
      assert.deepEqual([...intervals.values()].filter(ms => ms >= 60_000), [pollSeconds * 1000])
      await advance(deadline - 1)
      assert.equal(h.fetchCalls.length, 2)
      assert.equal(byClass(h.renderTree(dock), 'ocg-provider-compact').length, 1)
      await advance(deadline)
      assert.deepEqual(h.fetchCalls.map(call => call.init.method), ['GET', 'POST', 'GET'])
      assert.equal(byClass(h.renderTree(dock), 'ocg-provider-compact').length, 0)
      assert.match(collectText(h.renderTree(dock)), /Remaining 88%/)
    } finally { h.cleanup() }
    assert.equal(timers.size + intervals.size, 0)
  }
})

test('Each warning threshold starts at the selected percentage consumed, not one point earlier', async () => {
  for (const warnAt of choices.warnAt) {
    const response = liteSnapshot({
      kind: 'opencode-go', server: null, stats: [],
      meters: [{ labelKey: 'weekly', percent: warnAt - 1 }, { labelKey: 'monthly', percent: warnAt }],
    })
    response.panel = { warnAt }
    const h = makeHarness({ response })
    try {
      const rows = byClass(h.renderTree(await openLiteDock(h)), 'ocg-meter')
      assert.deepEqual(rows.map(row => byClass(row, 'ocg-track')[0].props['aria-valuenow']), [warnAt - 1, warnAt])
      assert.deepEqual(rows.map(row => byClass(row, 'ocg-fill-warn').length), [0, 1], `warnAt=${warnAt}`)
    } finally { h.cleanup() }
  }
})

test('A preference conflict locks the draft until explicit reload adopts the current profile without usage reads', async t => {
  const defaults = { collapseExhausted: true, showBalances: true, showBilling: true, showServers: true,
    pollSeconds: 60, warnAt: 80, showInactiveLimit: true }
  let values = defaults
  const h = makeHarness({ response: (_url, init) => {
    if (init.method === 'PUT') {
      values = { ...defaults, warnAt: 95 }
      return { __error: true, status: 409 }
    }
    return { ok: true, writable: true, values, defaults, choices }
  } })
  t.after(h.cleanup)
  const page = h.mount('settings.section', {})
  const field = name => findAll(h.renderTree(page), el => el.props.name === name)[0].props
  const button = cls => byClass(h.renderTree(page), cls)[0].props
  const calls = () => h.fetchCalls.map(({ url, init }) => [url, init.method || 'GET'])
  const path = '/api/provider-usage/preferences'
  await h.settle(page)
  field('showServers').onChange({ target: { checked: false } })
  await h.settle(page)
  await button('ocg-save').onClick()
  await h.settle(page)
  assert.deepEqual(calls(), [[path, 'GET'], [path, 'PUT']])
  assert.equal(field('showServers').checked, false)
  assert.equal(field('showServers').disabled, true)
  assert.equal(field('warnAt').value, 80)
  assert.equal(button('ocg-save').disabled, true)
  button('ocg-retry').onClick()
  await h.settle(page)
  assert.deepEqual(calls(), [[path, 'GET'], [path, 'PUT'], [path, 'GET']])
  assert.equal(field('showServers').checked, true)
  assert.equal(field('showServers').disabled, false)
  assert.equal(field('warnAt').value, 95)
  assert.equal(button('ocg-save').disabled, true)
  assert.equal(byClass(h.renderTree(page), 'ocg-retry').length, 0)
})

test('Desktop panel exposes sibling headers and balances, quota labels and resets, and a shared GPU grid', async t => {
  const h = makeHarness({ response: makeSnapshot(), innerWidth: 1536, innerHeight: 1200 })
  t.after(h.cleanup)
  const tree = h.renderTree(await openLiteDock(h))
  const direct = (node, cls) => node.children.filter(child => child.props?.className?.split(/\s+/).includes(cls))
  const account = byClass(tree, 'ocg-provider').find(card => collectText(card).includes('NanoGPT'))
  assert.equal(direct(account, 'ocg-provider-head').length, 1)
  assert.equal(direct(account, 'ocg-balances').length, 1)
  const meter = byClass(account, 'ocg-meter')[0]
  for (const cls of ['ocg-meter-row', 'ocg-meter-reset', 'ocg-track']) {
    assert.equal(direct(meter, cls).length, 1, cls)
  }
  const grids = byClass(tree, 'ocg-gpus')
  assert.equal(grids.length, 1)
  assert.equal(direct(grids[0], 'ocg-gpu').length, 2)
  const css = h.document.head.children.find(el => el.tag === 'style').textContent
  assert.match(css, /\.ocg-meter-row\{[^}]*font-size:11\.5px;/)
  assert.match(css, /\.ocg-meter-reset\{[^}]*font-size:11px;/)
})
