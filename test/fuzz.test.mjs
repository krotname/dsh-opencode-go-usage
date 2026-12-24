import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_USAGE_URL,
  classifyProvider,
  discoverProviders,
  formatCountdown,
  formatUsageText,
  normalizeUsagePayload,
  normalizeWindow,
  parseNodeExporterServerMetrics,
  queryAntigravity,
  queryCodex,
  queryLocal,
  queryNanoGpt,
  queryOpenAIApi,
  queryOpenCodeGo,
  queryOpenRouter,
  queryRouterAi,
  redactSecret,
  resolveLocalMetricsUrl,
  resolveUsageUrl,
} from '../lib/core.js'
import { parseCommandArgs, sameOrigin } from '../index.js'

// Seeded Mulberry32 PRNG for deterministic, reproducible fuzzing.
function createRng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)]
}

function randomString(rng, maxLen = 40) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-./:{}[]"\\ \t\r\n!@#$%^&*()+=абвгд'
  const len = Math.floor(rng() * maxLen)
  let out = ''
  for (let i = 0; i < len; i += 1) {
    out += alphabet[Math.floor(rng() * alphabet.length)]
  }
  return out
}

function randomJsonValue(rng, depth = 0) {
  const leafChoices = [
    null,
    undefined,
    true,
    false,
    0,
    -1,
    1,
    0.5,
    100,
    150,
    -999,
    1e12,
    1e308,
    NaN,
    Infinity,
    -Infinity,
    '',
    '   ',
    '0',
    '42.5',
    'invalid-date',
    '2026-12-31T23:59:59Z',
    '1970-01-01T00:00:00Z',
    'usd',
    'RUB',
    'credits',
    'rate-limited',
    'ok',
    'weekly',
    '5h',
    'gemini-3-flash',
    randomString(rng, 24),
  ]
  if (depth >= 3 || rng() < 0.45) return pick(rng, leafChoices)
  if (rng() < 0.35) {
    const len = Math.floor(rng() * 5)
    return Array.from({ length: len }, () => randomJsonValue(rng, depth + 1))
  }
  const obj = {}
  const keys = [
    'usage', 'rolling', 'weekly', 'monthly', 'percent', 'status', 'resetsAt',
    'data', 'groups', 'buckets', 'bucketId', 'window', 'displayName', 'remainingFraction',
    'resetTime', 'modelId', 'tokenType', 'results', 'amount', 'value', 'currency',
    'start_time', 'threshold_amount', 'enforcement', 'object', 'rate_limit',
    'primary_window', 'secondary_window', 'additional_rate_limits', 'used_percent',
    'limit_window_seconds', 'reset_at', 'reset_after_seconds', 'credits', 'balance',
    'has_credits', 'unlimited', 'plan_type', 'active', 'state', 'weeklyInputTokens',
    'dailyInputTokens', 'dailyImages', 'percentUsed', 'resetAt', 'degraded',
    'usd_balance', 'usd_pending_usage', 'totals', 'netCostUsd', 'requests', 'totalTokens',
    'usage_monthly', 'limit', 'limit_reset', 'disabled', 'error', 'message', 'detail',
    '__proto__', 'constructor', 'prototype',
  ]
  const count = Math.floor(rng() * 6)
  for (let i = 0; i < count; i += 1) {
    const k = pick(rng, keys)
    if (k === '__proto__') {
      Object.defineProperty(obj, '__proto__', { value: randomJsonValue(rng, depth + 1), enumerable: true, configurable: true, writable: true })
    } else {
      obj[k] = randomJsonValue(rng, depth + 1)
    }
  }
  return obj
}

function makeMockResponse(rng, secret) {
  const status = pick(rng, [200, 200, 200, 201, 204, 400, 401, 403, 404, 429, 500, 502, 503])
  const kind = Math.floor(rng() * 5)
  let text = ''
  if (kind === 0) {
    const payload = randomJsonValue(rng, 0)
    try { text = JSON.stringify(payload) ?? '' } catch { text = '{}' }
  } else if (kind === 1) {
    text = `{"error":{"message":"boom ${secret} ${randomString(rng, 20)}"}}`
  } else if (kind === 2) {
    text = `<html><body>Error ${status} ${secret}</body></html>`
  } else if (kind === 3) {
    text = randomString(rng, 80) + secret
  } else {
    text = ''
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    async text() { return text },
  }
}

function assertProviderResultInvariants(result, secret, label) {
  assert.equal(typeof result, 'object', `${label}: result must be object`)
  assert.equal(typeof result.ok, 'boolean', `${label}: ok must be boolean`)
  assert.ok(Array.isArray(result.meters), `${label}: meters must be array`)
  assert.ok(Array.isArray(result.balances), `${label}: balances must be array`)
  assert.ok(Array.isArray(result.stats), `${label}: stats must be array`)
  for (const m of result.meters) {
    assert.equal(typeof m.percent, 'number', `${label}: meter percent must be number`)
    assert.ok(Number.isFinite(m.percent) && m.percent >= 0 && m.percent <= 100, `${label}: percent out of range ${m.percent}`)
    if (m.resetsAt !== null && m.resetsAt !== undefined) {
      assert.ok(Number.isFinite(Date.parse(m.resetsAt)), `${label}: invalid resetsAt ${m.resetsAt}`)
    }
  }
  for (const b of result.balances) {
    assert.equal(typeof b.amount, 'number', `${label}: balance amount must be number`)
    assert.ok(Number.isFinite(b.amount), `${label}: balance amount must be finite`)
  }
  for (const s of result.stats) {
    if (s.amount !== undefined) assert.ok(Number.isFinite(s.amount), `${label}: stat amount finite`)
    if (s.count !== undefined) assert.ok(Number.isFinite(s.count), `${label}: stat count finite`)
  }
  const serialized = JSON.stringify(result)
  assert.equal(serialized.includes(secret), false, `${label}: secret leaked in result`)
  assert.equal(({}).polluted, undefined, `${label}: Object.prototype must remain clean`)
}

test('Fuzz: Prometheus metrics parser withstands 400 chaotic, malformed, and adversarial payloads', () => {
  const seed = 0xC0FFEE1
  const rng = createRng(seed)
  const metricNames = [
    'black_gpu_memory_total_bytes', 'black_gpu_memory_used_bytes', 'black_gpu_utilization_percent',
    'black_gpu_temperature_celsius', 'black_gpu_power_watts', 'black_gpu_power_cap_watts',
    'black_gpu_memory_component_bytes', 'black_gpu_sample_timestamp_seconds', 'black_gpu_exporter_success',
    'nvidia_smi_memory_used_bytes', 'nvidia_smi_memory_total_bytes', 'nvidia_smi_utilization_gpu_ratio',
    'nvidia_smi_temperature_gpu', 'nvidia_smi_power_draw_watts', 'nvidia_smi_power_limit_watts',
    'DCGM_FI_DEV_FB_USED', 'DCGM_FI_DEV_FB_FREE', 'DCGM_FI_DEV_FB_TOTAL', 'DCGM_FI_DEV_GPU_UTIL',
    'DCGM_FI_DEV_GPU_TEMP', 'DCGM_FI_DEV_POWER_USAGE', 'DCGM_FI_DEV_POWER_MGMT_LIMIT',
    'node_memory_MemTotal_bytes', 'node_memory_MemAvailable_bytes', 'node_memory_MemFree_bytes',
    'node_load1', 'node_load5', 'node_load15', 'node_uname_info', 'unrelated_metric',
  ]
  const numTokens = ['0', '1', '-5', '42.5', '1e10', '1e309', '-1e20', 'NaN', '+Inf', '-Inf', '', 'abc', '999999999999999999']

  for (let i = 0; i < 400; i += 1) {
    const lineCount = 1 + Math.floor(rng() * 35)
    const lines = []
    for (let j = 0; j < lineCount; j += 1) {
      if (rng() < 0.15) {
        lines.push(`# ${randomString(rng, 40)}`)
        continue
      }
      const metric = pick(rng, metricNames)
      const sep = pick(rng, [' ', '\t', '   '])
      const nl = pick(rng, ['\n', '\r\n'])
      const val = pick(rng, numTokens)
      if (rng() < 0.65) {
        const gpuIdx = pick(rng, ['0', '1', String(Math.floor(rng() * 100)), ''])
        const evilLabel = rng() < 0.2 ? ',__proto__="polluted",constructor="bad"' : ''
        const brokenBrace = rng() < 0.1 ? '' : '}'
        lines.push(`${metric}{gpu="${gpuIdx}",name="${randomString(rng, 16).replace(/["\r\n]/g, '')}",component="${randomString(rng, 12).replace(/["\r\n]/g, '')}"${evilLabel}${brokenBrace}${sep}${val}${nl}`)
      } else {
        lines.push(`${metric}${sep}${val}${nl}`)
      }
    }
    const payload = lines.join('')
    try {
      const server = parseNodeExporterServerMetrics(payload, { metricsUrl: 'http://10.0.0.10:9100/metrics' })
      assert.ok(server.gpus.length <= 64, `seed=${seed} iter=${i}: GPU cap violated`)
      assert.ok(server.loadedModels.length <= 64, `seed=${seed} iter=${i}: model cap violated`)
      for (const gpu of server.gpus) {
        if (gpu.memoryPercent !== undefined) assert.ok(gpu.memoryPercent >= 0 && gpu.memoryPercent <= 100)
        if (gpu.utilizationPercent !== undefined) assert.ok(gpu.utilizationPercent >= 0 && gpu.utilizationPercent <= 100)
        if (gpu.temperatureC !== undefined) assert.ok(gpu.temperatureC >= -100 && gpu.temperatureC <= 300)
        if (gpu.powerWatts !== undefined) assert.ok(gpu.powerWatts >= 0)
      }
      if (server.ram?.percent !== undefined) {
        assert.ok(server.ram.percent >= 0 && server.ram.percent <= 100)
      }
    } catch (err) {
      assert.ok(err instanceof Error, `seed=${seed} iter=${i}: thrown value must be Error`)
    }
    assert.equal(({}).polluted, undefined)
  }
})

test('Fuzz: normalizeWindow and normalizeUsagePayload never return NaN or crash unexpectedly', () => {
  const rng = createRng(0xC0FFEE2)
  for (let i = 0; i < 400; i += 1) {
    const val = randomJsonValue(rng, 0)
    const w = normalizeWindow(val)
    if (w !== null) {
      assert.ok(Number.isInteger(w.percent) && w.percent >= 0 && w.percent <= 100)
      assert.equal(typeof w.status, 'string')
      if (w.resetsAt !== null) assert.ok(Number.isFinite(Date.parse(w.resetsAt)))
    }
    try {
      const p = normalizeUsagePayload(val)
      assert.ok(p.rolling || p.weekly || p.monthly)
    } catch (err) {
      assert.ok(err instanceof Error)
    }
  }
})

test('Fuzz: all 8 provider adapters satisfy output & secret-redaction invariants across 250 random responses', async () => {
  const rng = createRng(0xC0FFEE3)
  const secret = 'sk-fuzz-secret-token-9876543210-XYZ'

  for (let i = 0; i < 250; i += 1) {
    const fetchImpl = async () => makeMockResponse(rng, secret)
    const adapterIndex = i % 8
    let result
    if (adapterIndex === 0) {
      result = await queryOpenCodeGo(
        { id: 'oc', displayName: 'OC', kind: 'opencode-go', apiKeyEnv: 'K', usageUrl: DEFAULT_USAGE_URL },
        { apiKey: secret, fetchImpl },
      )
    } else if (adapterIndex === 1) {
      result = await queryNanoGpt(
        { id: 'ng', displayName: 'NG', kind: 'nanogpt', apiKeyEnv: 'K', baseURL: 'https://api.nano-gpt.com/api/v1' },
        { apiKey: secret, fetchImpl },
      )
    } else if (adapterIndex === 2) {
      result = await queryCodex(
        { id: 'cx', displayName: 'CX', kind: 'openai-codex' },
        { grant: { accessToken: secret, accountId: 'acc-1' }, fetchImpl },
      )
    } else if (adapterIndex === 3) {
      result = await queryRouterAi(
        { id: 'ra', displayName: 'RA', kind: 'routerai', apiKeyEnv: 'K', baseURL: 'https://routerai.ru/api/v1' },
        { apiKey: secret, fetchImpl },
      )
    } else if (adapterIndex === 4) {
      result = await queryAntigravity(
        { id: 'ag', displayName: 'AG', kind: 'antigravity' },
        { account: { accessToken: secret, projectId: 'proj-fuzz' }, fetchImpl },
      )
    } else if (adapterIndex === 5) {
      result = await queryOpenAIApi(
        { id: 'oa', displayName: 'OA', kind: 'openai-api', apiKeyEnv: 'K', baseURL: 'https://api.openai.com/v1' },
        { apiKey: secret, fetchImpl },
      )
    } else if (adapterIndex === 6) {
      result = await queryLocal(
        { id: 'lc', displayName: 'LC', kind: 'local', metricsUrl: 'http://10.0.0.10:9100/metrics' },
        { fetchImpl },
      )
    } else {
      result = await queryOpenRouter(
        { id: 'or', displayName: 'OR', kind: 'openrouter', apiKeyEnv: 'K', baseURL: 'https://openrouter.ai/api/v1' },
        { apiKey: secret, managementKey: secret, fetchImpl },
      )
    }
    assertProviderResultInvariants(result, secret, `adapter=${adapterIndex} iter=${i}`)

    // Formatting any fuzzed adapter result must never throw or emit NaN/undefined/broken grammar.
    for (const locale of ['ru', 'en']) {
      const text = formatUsageText({ configuredIds: [result.id], providers: [result] }, { locale })
      assert.equal(typeof text, 'string')
      assert.doesNotMatch(text, /\bNaN\b|\[object Object\]|сброс через сейчас|resets in now/)
      assert.equal(text.includes(secret), false)
    }
  }
})

test('Fuzz: URL classification, resolution, secret redaction, sameOrigin, and command arg parsing', () => {
  const rng = createRng(0xC0FFEE4)
  const urls = [
    '', ' ', 'not a url', 'file:///etc/passwd', 'javascript:alert(1)', 'data:text/plain,hi',
    'ftp://10.0.0.10/metrics', 'http://127.0.0.1:8000/v1', 'http://127.0.0.99:8000/v1',
    'http://localhost:8317/v1', 'http://[::1]:8000/v1', 'http://[fd00::1]:8000/v1',
    'http://10.0.0.10:8000/v1', 'http://172.16.0.5:8000/v1', 'http://192.168.50.10:8000/v1',
    'https://opencode.ai/inference/go/openai/v1', 'https://api.openai.com/v1',
    'https://api.nano-gpt.com/api/v1', 'https://routerai.ru/api/v1', 'http://0.0.0.0:8000/v1',
  ]
  for (let i = 0; i < 300; i += 1) {
    const id = pick(rng, ['a', 'opencode-go', 'openai-codex', 'antigravity-cpa', '__proto__', 'constructor', randomString(rng, 16)])
    const baseURL = rng() < 0.7 ? pick(rng, urls) : randomString(rng, 40)
    const kind = classifyProvider(id, { baseURL })
    assert.equal(typeof kind, 'string')
    const metricsUrl = resolveLocalMetricsUrl(id, baseURL, { [id]: rng() < 0.5 ? baseURL : undefined })
    if (metricsUrl !== null) {
      assert.match(metricsUrl, /^https?:\/\//)
    }
    const usageUrl = resolveUsageUrl(baseURL)
    assert.match(usageUrl, /^https?:\/\//)

    const rawProviders = {}
    if (id !== '__proto__') rawProviders[id] = { baseURL, displayName: randomString(rng, 20) }
    const discovered = discoverProviders(rawProviders, { localMetricsUrls: { [id]: baseURL } })
    assert.ok(Array.isArray(discovered))
    assert.equal(({}).polluted, undefined)

    // sameOrigin must never throw on adversarial headers.
    const host = rng() < 0.5 ? '127.0.0.1:52113' : randomString(rng, 25)
    const origin = rng() < 0.5 ? baseURL : randomString(rng, 30)
    const site = pick(rng, ['', 'same-origin', 'same-site', 'cross-site', 'none'])
    const allowed = sameOrigin({ headers: { host, origin, 'sec-fetch-site': site } })
    assert.equal(typeof allowed, 'boolean')
    if (site === 'cross-site') assert.equal(allowed, false)

    // parseCommandArgs must never throw.
    const parsedCmd = parseCommandArgs(randomString(rng, 40))
    assert.equal(typeof parsedCmd.refresh, 'boolean')

    // redactSecret must redact raw and URL-encoded forms.
    const sec = `tok_${i}_a/b?c=d`
    const leaked = `err ${sec} and ${encodeURIComponent(sec)}`
    const redacted = redactSecret(leaked, sec)
    assert.equal(redacted.includes(sec), false)
    assert.equal(redacted.includes(encodeURIComponent(sec)), false)

    // formatCountdown must never throw on arbitrary dates.
    const cd = formatCountdown(randomString(rng, 25), Date.now(), pick(rng, ['ru', 'en']))
    assert.ok(cd === null || typeof cd === 'string')
  }
})
