import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ANTIGRAVITY_LOAD_CODE_ASSIST_URL, ANTIGRAVITY_MODEL_QUOTA_URL, ANTIGRAVITY_QUOTA_URL,
  formatUsageText, queryAntigravity, queryCodex, queryNanoGpt, queryOpenCodeGo,
} from '../lib/core.js'

const now = () => Date.UTC(2030, 0, 1, 12)
const hour = 3_600_000
const after = hours => new Date(now() + hours * hour).toISOString()
const denied = () => Response.json({}, { status: 503 })

function go(plan, usage = { rolling: { percent: 10 } }) {
  const provider = { id: 'go', kind: 'opencode-go', usageUrl: 'https://go.invalid/usage', planUrl: 'https://go.invalid/status' }
  return queryOpenCodeGo(provider, {
    apiKey: 'fake', now,
    fetchImpl: async url => {
      if (url === provider.usageUrl) return Response.json({ usage })
      if (url === provider.planUrl && plan) return Response.json(plan)
      return denied()
    },
  })
}

test('Go preserves valid windows when the status endpoint fails', async () => {
  const result = await go(null, {
    rolling: { percent: 0 },
    weekly: { percent: 27, resetsAt: '2030-01-01T16:00:00+03:00' },
    monthly: { resetsAt: after(2) },
  })
  assert.equal(result.ok, true)
  assert.equal(result.plan, null)
  assert.deepEqual(result.meters.map(m => [m.id, m.percent, m.resetsAt]), [
    ['rolling', 0, null], ['weekly', 27, after(1)],
  ])
})

test('Go prefers the prepaid term and canonical plan label', async () => {
  const result = await go({
    product: 'GO_PLUS', nextPeriodPaid: true, cancelAtPeriodEnd: true,
    termEndsAt: after(48), access: { endsAt: after(24) },
  })
  assert.equal(result.plan, 'Go Plus')
  assert.equal(result.renewalStatus, 'prepaid')
  assert.equal(result.periodEndsAt, after(48))
})

test('Go classifies renewal signals against the fallback access end', async () => {
  for (const [signals, status] of [
    [{ access: { cancelAtPeriodEnd: true } }, 'cancelled'],
    [{ cancelAtPeriodEnd: false }, 'scheduled'],
    [{ cancelAtPeriodEnd: false, pausedUntil: after(2) }, 'unknown'],
    [{ cancelAtPeriodEnd: false, renewalStopReason: 'stop' }, 'unknown'],
    [{}, 'unknown'],
  ]) {
    const result = await go({ product: 'go', ...signals, access: { endsAt: after(24), ...signals.access } })
    assert.equal(result.periodEndsAt, after(24))
    assert.equal(result.renewalStatus, status)
  }
})

function nano(subscription, cash, totals) {
  return queryNanoGpt({ id: 'nano', kind: 'nanogpt' }, {
    apiKey: 'fake', now,
    fetchImpl: async url => {
      if (url.includes('/subscription/') && subscription) return Response.json(subscription)
      if (url.endsWith('/check-balance') && cash) return Response.json(cash)
      if (url.includes('/usage?') && totals) return Response.json({ totals })
      return denied()
    },
  })
}

test('NanoGPT converts fractions and millisecond resets while omitting image quotas', async () => {
  const result = await nano({
    weeklyInputTokens: { percentUsed: 0.25, resetAt: now() + hour },
    dailyInputTokens: { percentUsed: 0.4, resetAt: now() + 2 * hour },
    dailyImages: { percentUsed: 0.2, resetAt: now() + 3 * hour },
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.meters.map(m => [m.id, m.percent, m.resetsAt]), [
    ['weeklyInputTokens', 25, after(1)], ['dailyInputTokens', 40, after(2)],
  ])
})

test('NanoGPT separates the billing period from the quota reset', async () => {
  for (const [state, providerStatus, expected] of [
    ['active', 'active', 'scheduled'], ['inactive', 'active', 'unknown'], ['active', 'inactive', 'unknown'],
  ]) {
    const result = await nano({
      state, providerStatus, cancelAtPeriodEnd: false, period: { currentPeriodEnd: after(72) },
      weeklyInputTokens: { percentUsed: 0, resetAt: now() + hour },
    })
    assert.equal(result.renewalStatus, expected)
    assert.equal(result.periodEndsAt, after(72))
    assert.equal(result.meters[0].resetsAt, after(1))
  }
})

test('NanoGPT retains zero cash and net cost during subscription failure', async () => {
  for (const [netCostUsd, expected] of [[0, 0], [null, 3]]) {
    const result = await nano(null, { usd_balance: 0, usd_pending_usage: 0.5 }, {
      netCostUsd, costUsd: 3, requests: 2, totalTokens: 120,
    })
    assert.equal(result.ok, true)
    assert.deepEqual(result.balances, [{ id: 'usd', currency: 'USD', amount: 0 }])
    assert.deepEqual(result.stats, [
      { id: 'pendingUsd', amount: 0.5, currency: 'USD' },
      { id: 'spend30d', amount: expected, currency: 'USD' },
      { id: 'requests30d', count: 2 }, { id: 'tokens30d', count: 120 },
    ])
  }
})

function codex(payload) {
  return queryCodex({ id: 'code', kind: 'openai-codex' }, {
    grant: { accessToken: 'fake' }, now, fetchImpl: async () => Response.json(payload),
  })
}

test('Codex resolves absolute and relative resets in seconds', async () => {
  const result = await codex({ rate_limit: {
    primary_window: { used_percent: 15, limit_window_seconds: 18000, reset_at: now() / 1000 + 3600, reset_after_seconds: 60 },
    secondary_window: { used_percent: 21, limit_window_seconds: 604800, reset_after_seconds: 7200 },
  } })
  assert.deepEqual(result.meters.map(m => [m.labelKey, m.percent, m.resetsAt]), [
    ['rolling', 15, after(1)], ['weekly', 21, after(2)],
  ])
})

test('Codex gates additional windows and preserves provider-level denial', async () => {
  const entry = { name: 'Extra', rate_limit: { primary_window: { used_percent: 20 } } }
  for (const additional of [[entry], { Extra: entry }]) {
    const payload = { additional_rate_limits: additional, credits: { balance: 0 } }
    const missing = await codex(payload)
    assert.equal(missing.ok, true)
    assert.deepEqual(missing.meters, [])
    const result = await codex({ ...payload, rate_limit: { allowed: false } })
    assert.equal(result.code, 'RATE_LIMITED')
    assert.deepEqual(result.meters.map(m => [m.group, m.percent, m.status]), [
      ['Extra', 20, 'ok'],
    ])
  }
})

test('Codex keeps credit availability separate from the overage flag', async () => {
  const zero = { id: 'credits', currency: 'credits', amount: 0, unlimited: false }
  for (const [credits, expected] of [
    [{ balance: 0 }, [zero]], [{ balance: null }, []],
    [{ balance: 10, has_credits: false }, []],
    [{ unlimited: true, balance: null }, [{ ...zero, unlimited: true }]],
  ]) {
    const result = await codex({
      rate_limit: { primary_window: { used_percent: 1 } },
      credits: { ...credits, overage_limit_reached: true },
    })
    assert.deepEqual(result.balances, expected)
    assert.deepEqual(result.stats, [{ id: 'overageReached', flag: true }])
  }
})

function antigravity({ groups, buckets, plan }) {
  return queryAntigravity({ id: 'google', displayName: 'Google', kind: 'antigravity' }, {
    account: { accessToken: 'fake', projectId: 'demo' }, now,
    fetchImpl: async url => {
      if (url === ANTIGRAVITY_QUOTA_URL && groups) return Response.json({ groups })
      if (url === ANTIGRAVITY_MODEL_QUOTA_URL && buckets) return Response.json({ buckets })
      if (url === ANTIGRAVITY_LOAD_CODE_ASSIST_URL && plan) return Response.json(plan)
      return denied()
    },
  })
}

test('Antigravity retains group readings without model or plan data', async () => {
  const result = await antigravity({ groups: [{ displayName: 'Group', buckets: [
    { window: '5h', remainingFraction: 0.8, resetTime: after(1) },
    { window: 'weekly', remainingFraction: 0 },
    { window: 'daily', remainingFraction: null },
  ] }] })
  assert.equal(result.ok, true)
  assert.equal(result.plan, null)
  assert.deepEqual(result.meters.map(m => [m.group, m.labelKey, m.percent, m.resetsAt]), [
    ['Group', 'rolling', 20, after(1)], ['Group', 'weekly', 100, null],
  ])
})

test('Antigravity deduplicates Gemini token types and prefers the paid tier', async () => {
  const input = { modelId: 'gemini-a', tokenType: 'input' }
  const result = await antigravity({
    plan: { paidTier: { id: 'g1-ultra-lite-tier', name: 'Google AI Ultra' }, currentTier: { id: 'free-tier' } },
    buckets: [
      { ...input, remainingFraction: null }, { ...input, remainingFraction: 0.75 },
      { ...input, remainingFraction: 0 }, { ...input, tokenType: 'output', remainingFraction: 0.5 },
      { modelId: 'other', remainingFraction: 0 },
    ],
  })
  assert.equal(result.ok, true)
  assert.equal(result.plan, 'Google AI Ultra 5x')
  assert.deepEqual(result.meters.map(m => [m.id, m.percent]), [
    ['model:gemini-a:input', 25], ['model:gemini-a:output', 50],
  ])
})

async function geminiReport(buckets) {
  const provider = await antigravity({ buckets })
  assert.equal(provider.ok, true)
  assert.equal(provider.meters.length, buckets.length)
  return formatUsageText({ providers: [provider] }, {
    locale: 'en', nowMs: now(), timeZone: 'UTC',
  })
}

test('Gemini report never borrows a reset from a healthier model', async () => {
  const blocked = { modelId: 'gemini-a', remainingFraction: 0 }
  const healthy = { modelId: 'gemini-b', remainingFraction: 0.8 }
  const reference = await geminiReport([blocked, healthy])
  assert.match(reference, /Gemini models \(2\): 100% \[RATE-LIMITED\]$/m)
  assert.equal(await geminiReport([blocked, { ...healthy, resetTime: after(1) }]), reference)
})

test('Gemini report selects the earliest known reset among tied maxima', async () => {
  const earlier = { modelId: 'gemini-a', remainingFraction: 0, resetTime: after(2) }
  const later = { modelId: 'gemini-b', remainingFraction: 0, resetTime: after(3) }
  const healthy = { modelId: 'gemini-c', remainingFraction: 0.8, resetTime: after(1) }
  for (const pair of [[earlier, later], [later, earlier]]) {
    const report = await geminiReport([healthy, ...pair])
    assert.match(report, /Gemini models \(3\): 100% \[RATE-LIMITED\] \(resets in 2h,/)
  }
})
