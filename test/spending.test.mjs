import assert from 'node:assert/strict'
import test from 'node:test'
import { createUsageService, formatUsageText, queryLocal, queryOpenAIApi, queryOpenRouter, queryRouterAi } from '../lib/core.js'

const clock = Date.UTC(2031, 0, 20, 12)
const api = { id: 'api', kind: 'openai-api', apiKeyEnv: 'TEST_KEY' }
const response = (value, status = 200) => new Response(JSON.stringify(value), { status })
const limit = { object: 'organization.spend_limit', threshold_amount: 1000, currency: 'usd', enforcement: { status: 'enforcing' } }
const bucket = (...values) => ({ start_time: clock / 1000, results: values.map(value => ({ amount: { value, currency: 'usd' } })) })
const costOptions = (data, cap = limit) => ({ apiKey: 'sample', now: () => clock,
  fetchImpl: async url => response(url.endsWith('/spend_limit') ? cap : { data }),
})

test('Enforced API budgets compare the unrounded month with the actual threshold', async () => {
  for (const [amount, percent, status] of [[0, 0, 'ok'], [9.996, 99, 'ok'], [9.999, 99, 'ok'], [10, 100, 'rate-limited'], [10.01, 100, 'rate-limited']]) {
    const result = await queryOpenAIApi(api, costOptions([bucket(amount)]))
    assert.equal(result.meters[0].percent, percent, String(amount))
    assert.equal(result.meters[0].status, status)
    assert.equal(result.stats.find(s => s.id === 'monthlySpend').amount, Math.round(amount * 100) / 100)
  }
})

test('Cost totals keep exact decimal caps across rows and days without discarding fractional headroom', async () => {
  for (const [data, cents, expected] of [
    [[bucket(...Array(10).fill(0.1))], 100, 100],
    [Array.from({ length: 10 }, (_, i) => ({ ...bucket(0.1), start_time: clock / 1000 - i * 86400 })), 100, 100],
    [[bucket(0.3, 0.3, 0.3)], 90, 100],
    [[bucket(0.3, 0.3, 0.2999)], 90, 99],
    [[bucket(0.2, 0.7, 0.1, -0.0001)], 100, 99],
  ]) {
    const result = await queryOpenAIApi(api, costOptions(data, { ...limit, threshold_amount: cents }))
    assert.equal(result.meters[0].percent, expected)
    assert.equal(result.meters[0].status, expected === 100 ? 'rate-limited' : 'ok')
    assert.equal(result.stats.some(s => s.id === 'monthlyOverage'), false)
  }
})

test('Cost pages distinguish zero, missing amounts and incompatible currencies', async () => {
  for (const data of [[], [bucket()], [bucket(0)]]) {
    const result = await queryOpenAIApi(api, costOptions(data))
    assert.equal(result.stats.find(s => s.id === 'monthlySpend').amount, 0)
  }
  const mixed = bucket(4, 3)
  mixed.results[1].amount.currency = 'eur'
  for (const data of [[null], [{}], [{ results: null }], [bucket(null)], [bucket('')], [bucket(7, 'bad')], [mixed]]) {
    const result = await queryOpenAIApi(api, costOptions(data))
    assert.equal(result.code, 'INVALID_RESPONSE', JSON.stringify(data))
    assert.deepEqual(result.meters, [])
  }
})

test('A malformed cost row cannot overwrite last good spend with a fresh zero', async () => {
  let value = 7
  const service = createUsageService({ discover: () => [api], resolveCredential: async () => 'sample', now: () => clock,
    config: { minRefreshGapMs: 0 }, fetchImpl: async url => costOptions([bucket(value)]).fetchImpl(url) })
  for (const [amount, spend, stale] of [[7, 7, false], [null, 7, true], [8, 8, false]]) {
    value = amount
    const [item] = (await service.getSnapshot({ refresh: true })).providers
    assert.equal(item.stats.find(s => s.id === 'monthlySpend').amount, spend)
    assert.equal(Boolean(item.stale), stale)
    if (stale) assert.equal(item.staleCode, 'INVALID_RESPONSE')
  }
})

test('RouterAI divides by the matching window only and keeps the monthly RUB statistic', async () => {
  for (const [period, field, percent] of [['week', 'weekly', 30], ['weekly', 'weekly', 30], ['day', 'daily', 10], ['daily', 'daily', 10], ['monthly', 'monthlyLimit', 100], ['quarterly', null], ['week', null]]) {
    const data = { limit_reset: period, limit: 10, usage_monthly: 15, usage_daily: 1, usage_weekly: field ? 3 : null }
    const result = await queryRouterAi({ id: 'proxy', kind: 'routerai' }, { apiKey: 'sample',
      fetchImpl: async url => response({ data: url.endsWith('/credits') ? { credits: 0 } : data }),
    })
    assert.equal(result.balances[0].amount, 0)
    assert.equal(result.stats.find(s => s.id === 'monthlySpend').amount, 15)
    assert.equal(result.meters[0]?.labelKey ?? null, field)
    assert.equal(result.meters[0]?.percent, percent)
  }
})

test('Unstructured upstream error bodies never become public report text', async () => {
  for (const query of [queryLocal, queryRouterAi, queryOpenRouter]) {
    for (const body of [{ maintenance: 'internal-detail' }, 'internal-detail']) {
      const result = await query({ id: 'sample', kind: query === queryLocal ? 'local' : 'routerai', metricsUrl: 'http://localhost:9100/metrics' }, {
        apiKey: 'sample', fetchImpl: async () => response(body, 503),
      })
      const summary = formatUsageText({ providers: [result] }, { locale: 'en' })
      assert.doesNotMatch(JSON.stringify(result) + summary, /internal-detail/)
      assert.match(summary, /503/)
    }
  }
})
