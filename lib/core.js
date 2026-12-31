/**
 * Core discovery, provider adapters, HTTP polling, caching, and formatting
 * logic for the multi-provider usage monitor.
 *
 * Supported live sources (all official endpoints, no scraping):
 *  - OpenCode Go subscriptions:    GET  https://opencode.ai/inference/go/v1/usage
 *                                  GET  https://opencode.ai/console/api/go/status (plan: Go / Go Plus / Go Teams)
 *  - NanoGPT subscription+cash:    GET  /api/subscription/v1/usage
 *                                  POST /api/check-balance
 *                                  GET  /api/v1/usage
 *  - OpenAI Codex (ChatGPT):       GET  https://chatgpt.com/backend-api/wham/usage
 *  - RouterAI:                     GET  https://routerai.ru/api/v1/credits
 *                                  GET  https://routerai.ru/api/v1/key
 *  - LiteLLM:                      GET  <proxy>/key/info (current key only)
 *  - OpenRouter:                   GET  https://openrouter.ai/api/v1/credits (account balance)
 *                                  GET  https://openrouter.ai/api/v1/key (key limit)
 *  - Antigravity (via local CPA):  POST https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary
 *                                  POST https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota
 *                                  POST https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist (subscription tier)
 *  - OpenAI API:                   GET  https://api.openai.com/v1/organization/costs
 *                                  GET  https://api.openai.com/v1/organization/spend_limit
 *  - Local servers:                optional Prometheus node_exporter / GPU exporter metrics
 *
 * Pure ES module with zero external dependencies so it can be imported both by
 * the DSH Host plugin (`index.js`) and by unit tests (`test/core.test.mjs`).
 */

import { readFileSync } from 'node:fs'

export const DEFAULT_USAGE_URL = 'https://opencode.ai/inference/go/v1/usage'
export const DEFAULT_CACHE_TTL_MS = 60_000
export const DEFAULT_TIMEOUT_MS = 10_000
export const MIN_REFRESH_GAP_MS = 1_500
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
export const USER_AGENT = `deepseek-harness-provider-usage/${version}`

export const OPENCODE_GO_DEFAULT_STATUS_URL = 'https://opencode.ai/console/api/go/status'
export const NANOGPT_DEFAULT_BASE = 'https://api.nano-gpt.com'
export const ROUTERAI_DEFAULT_API_BASE = 'https://routerai.ru/api/v1'
export const OPENROUTER_DEFAULT_API_BASE = 'https://openrouter.ai/api/v1'
export const OPENAI_CODEX_USAGE_URL = 'https://chatgpt.com/backend-api/wham/usage'
export const OPENAI_API_DEFAULT_BASE = 'https://api.openai.com/v1'
export const ANTIGRAVITY_QUOTA_URL = 'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuotaSummary'
export const ANTIGRAVITY_MODEL_QUOTA_URL = 'https://daily-cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota'
export const ANTIGRAVITY_LOAD_CODE_ASSIST_URL = 'https://daily-cloudcode-pa.googleapis.com/v1internal:loadCodeAssist'
export const ANTIGRAVITY_USER_AGENT = 'antigravity/hub/2.42.0 (aidev_client; os_type=windows; arch=amd64; cl=1021296516)'
export const DEFAULT_LOCAL_METRICS_PORT = 9100
export const MAX_JSON_RESPONSE_BYTES = 1_048_576
export const MAX_METRICS_RESPONSE_BYTES = 4_194_304
const MAX_PARSED_GPUS = 64
const MAX_LOADED_MODELS = 64
// Subscription-plan lookups are optional metadata: never let a slow status
// endpoint hold quota reporting hostage for the full provider timeout.
export const PLAN_LOOKUP_TIMEOUT_MS = 2_500
function planLookupTimeoutMs(timeoutMs) {
  return Number.isFinite(timeoutMs) && timeoutMs > 0
    ? Math.min(timeoutMs, PLAN_LOOKUP_TIMEOUT_MS)
    : PLAN_LOOKUP_TIMEOUT_MS
}

/** Short TTL multiplier for known hard failures (permissions, missing keys). */
const FAILURE_TTL_MULTIPLIER = 5

/**
 * Return true when `baseURL` targets OpenCode Go (hostname `opencode.ai` or a
 * subdomain, and a `/go` path segment such as `/inference/go/...` or `/zen/go/...`).
 */
export function isOpenCodeGoUrl(baseURL) {
  if (typeof baseURL !== 'string' || baseURL.trim() === '') return false
  let parsed
  try {
    parsed = new URL(baseURL.trim())
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false
  const host = parsed.hostname.toLowerCase()
  if (host !== 'opencode.ai' && !host.endsWith('.opencode.ai')) return false
  const segments = parsed.pathname.toLowerCase().split('/').filter(Boolean)
  return segments.includes('go')
}

/**
 * Return true when a `llm-pi-ai` provider entry belongs to OpenCode Go.
 */
export function isOpenCodeGoProvider(id, profile) {
  if (!profile || typeof profile !== 'object') return false
  if (isOpenCodeGoUrl(profile.baseURL)) return true
  return id === 'opencode-go'
}

/** True for loopback/private-network URLs (local llama.cpp, tunnels, local gateways). */
function isLocalUrl(baseURL) {
  if (typeof baseURL !== 'string' || baseURL.trim() === '') return false
  let parsed
  try {
    parsed = new URL(baseURL.trim())
  } catch {
    return false
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || host === '::1' || host === '[::1]' || host.endsWith('.local') || host.endsWith('.lan')) return true
  const ipv4 = /^\d+(?:\.\d+){3}$/.test(host)
  if (ipv4 && /^(?:127|10|192\.168)\./.test(host)) return true
  if (ipv4 && /^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  if (/^\[?(?:f[cd][0-9a-f]{2}:|fe80:)/i.test(host)) return true
  if (host === '0.0.0.0') return true
  return false
}

/**
 * Classify a configured `llm-pi-ai` provider into its usage-adapter kind.
 * Known providers are matched by their official endpoint host or route id;
 * local/private servers are marked `local`; anything else is `unknown`.
 */
export function classifyProvider(id, profile) {
  if (!profile || typeof profile !== 'object') return 'unknown'
  const baseURL = typeof profile.baseURL === 'string' ? profile.baseURL.trim() : ''
  let parsed = null
  try {
    parsed = baseURL ? new URL(baseURL) : null
  } catch {
    parsed = null
  }
  const host = parsed ? parsed.hostname.toLowerCase() : ''
  const pathname = parsed ? parsed.pathname.toLowerCase() : ''

  if (isOpenCodeGoProvider(id, profile)) return 'opencode-go'
  if (id === 'openai-codex') return 'openai-codex'
  if (host === 'nano-gpt.com' || host.endsWith('.nano-gpt.com')) return 'nanogpt'
  if (host === 'routerai.ru' || host.endsWith('.routerai.ru')) return 'routerai'
  if (id === 'openrouter' || host === 'openrouter.ai' || host.endsWith('.openrouter.ai')) return 'openrouter'
  if (host === 'api.openai.com' && !id.includes('codex')) return 'openai-api'
  if (
    id === 'antigravity-cpa'
    || (id.toLowerCase().includes('antigravity') && (host === '127.0.0.1' || host === 'localhost'))
  ) return 'antigravity'
  if (/^litellm(?:$|-)/i.test(id)) return 'litellm'
  if (baseURL && isLocalUrl(baseURL)) return 'local'
  // Gateway ports/shape hints even for unusual hostnames.
  if ((host === '127.0.0.1' || host === 'localhost') && pathname.includes('8317')) return 'antigravity'
  return 'unknown'
}

export const PROVIDER_KINDS = Object.freeze([
  'opencode-go',
  'nanogpt',
  'openai-codex',
  'routerai',
  'openrouter',
  'antigravity',
  'openai-api',
  'litellm',
  'local',
  'unknown',
])
const PROVIDER_KIND_SET = new Set(PROVIDER_KINDS)

/**
 * Resolve the usage endpoint URL for an OpenCode Go provider, falling back to
 * the official endpoint.
 */
export function resolveUsageUrl(configUrl) {
  if (typeof configUrl === 'string' && configUrl.trim() !== '') {
    try {
      const parsed = new URL(configUrl.trim())
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return parsed.toString()
      }
    } catch {
      /* fall through to default */
    }
  }
  return DEFAULT_USAGE_URL
}

/**
 * Resolve the optional OpenCode Go subscription-status endpoint (plan lookup).
 * An explicit override wins; otherwise it is only derived for the official
 * opencode.ai host so custom proxies and tests never receive surprise requests.
 */
export function resolveOpenCodeGoStatusUrl(usageUrl, override) {
  if (typeof override === 'string' && override.trim() !== '') {
    return normalizeHttpUrl(override)
  }
  const safeUsage = normalizeHttpUrl(usageUrl)
  if (!safeUsage) return null
  try {
    const parsed = new URL(safeUsage)
    const host = parsed.hostname.toLowerCase()
    if (host === 'opencode.ai' || host === 'www.opencode.ai') {
      return `${parsed.origin}/console/api/go/status`
    }
  } catch { /* fall through */ }
  return null
}

/**
 * Discover configured providers from the synced `llm-pi-ai` providers map and
 * classify each into its adapter kind.
 */
export function discoverProviders(rawProviders, config = {}) {
  if (!rawProviders || typeof rawProviders !== 'object') return []
  const usageUrl = resolveUsageUrl(config.usageUrl)
  const statusUrl = resolveOpenCodeGoStatusUrl(usageUrl, config.opencodeGoStatusUrl)
  const explicitIds = Array.isArray(config.providers) && config.providers.length > 0
    ? new Set(config.providers.filter((v) => typeof v === 'string' && v.trim() !== '').map((v) => v.trim()))
    : null

  const localMetricsMap = config.localMetricsUrls && typeof config.localMetricsUrls === 'object'
    ? config.localMetricsUrls
    : {}
  const kindOverrides = config.providerKinds && typeof config.providerKinds === 'object' && !Array.isArray(config.providerKinds)
    ? config.providerKinds
    : {}
  const adminKeyEnvs = config.openaiAdminKeyEnvs && typeof config.openaiAdminKeyEnvs === 'object' && !Array.isArray(config.openaiAdminKeyEnvs)
    ? config.openaiAdminKeyEnvs
    : {}
  const defaultAdminKeyEnv = typeof config.openaiAdminKeyEnv === 'string' && config.openaiAdminKeyEnv.trim() !== ''
    ? config.openaiAdminKeyEnv.trim()
    : 'OPENAI_ADMIN_API_KEY'
  const openrouterManagementKeyEnvs = config.openrouterManagementKeyEnvs && typeof config.openrouterManagementKeyEnvs === 'object' && !Array.isArray(config.openrouterManagementKeyEnvs)
    ? config.openrouterManagementKeyEnvs
    : {}
  const defaultOpenrouterManagementKeyEnv = typeof config.openrouterManagementKeyEnv === 'string' && config.openrouterManagementKeyEnv.trim() !== ''
    ? config.openrouterManagementKeyEnv.trim()
    : 'OPENROUTER_MANAGEMENT_API_KEY'

  const found = []
  for (const [id, profile] of Object.entries(rawProviders)) {
    if (!profile || typeof profile !== 'object') continue
    if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue
    if (explicitIds && !explicitIds.has(id)) continue
    const forcedKind = Object.hasOwn(kindOverrides, id) && typeof kindOverrides[id] === 'string'
      ? kindOverrides[id].trim()
      : ''
    const kind = PROVIDER_KIND_SET.has(forcedKind) ? forcedKind : classifyProvider(id, profile)
    const baseURL = typeof profile.baseURL === 'string' && profile.baseURL.trim() !== ''
      ? profile.baseURL.trim()
      : null
    const adminKeyEnv = Object.hasOwn(adminKeyEnvs, id) && typeof adminKeyEnvs[id] === 'string' && adminKeyEnvs[id].trim() !== ''
      ? adminKeyEnvs[id].trim()
      : defaultAdminKeyEnv
    const openrouterManagementKeyEnv = Object.hasOwn(openrouterManagementKeyEnvs, id) && typeof openrouterManagementKeyEnvs[id] === 'string' && openrouterManagementKeyEnvs[id].trim() !== ''
      ? openrouterManagementKeyEnvs[id].trim()
      : defaultOpenrouterManagementKeyEnv
    found.push({
      id,
      displayName: typeof profile.displayName === 'string' && profile.displayName.trim() !== ''
        ? profile.displayName.trim()
        : id,
      kind,
      apiKeyEnv: typeof profile.apiKeyEnv === 'string' && profile.apiKeyEnv.trim() !== ''
        ? profile.apiKeyEnv.trim()
        : null,
      baseURL,
      usageUrl: kind === 'opencode-go' ? usageUrl : null,
      planUrl: kind === 'opencode-go' ? statusUrl : null,
      metricsUrl: kind === 'local' || kind === 'litellm'
        ? resolveLocalMetricsUrl(id, kind === 'local' || isLocalUrl(baseURL) ? baseURL : null, localMetricsMap)
        : null,
      usageKeyEnv: kind === 'openai-api' ? adminKeyEnv : null,
      managementKeyEnv: kind === 'openrouter' ? openrouterManagementKeyEnv : null,
    })
  }
  return found
}

function normalizeHttpUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return null
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
  } catch { /* invalid URL */ }
  return null
}

function isLoopbackHost(host) {
  return host === 'localhost'
    || host === '::1'
    || host === '[::1]'
    || host === '0.0.0.0'
    || /^127\./.test(host)
}

/**
 * Pick the Prometheus node_exporter URL for a local provider:
 * explicit per-provider map first, then the same private host on port 9100.
 * Loopback providers (for example an SSH tunnel) require an explicit mapping.
 */
export function resolveLocalMetricsUrl(id, baseURL, localMetricsMap = {}) {
  const explicit = localMetricsMap && typeof localMetricsMap === 'object' && Object.hasOwn(localMetricsMap, id)
    ? localMetricsMap[id]
    : undefined
  if (typeof explicit === 'string' && explicit.trim() !== '') {
    return normalizeHttpUrl(explicit)
  }
  if (typeof baseURL === 'string' && baseURL.trim() !== '') {
    try {
      const parsed = new URL(baseURL.trim())
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
      const host = parsed.hostname.toLowerCase()
      if (!isLoopbackHost(host)) {
        // node_exporter's standard port 9100 is plain HTTP even when the
        // OpenAI-compatible inference endpoint behind the same host uses TLS.
        // HTTPS metrics endpoints remain possible through localMetricsUrls.
        return `http://${host}:${DEFAULT_LOCAL_METRICS_PORT}/metrics`
      }
    } catch { /* ignore */ }
  }
  return null
}

/** Strict finite-number parser: rejects null, booleans, empty strings, arrays, NaN, and Infinity. */
function parseFiniteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (trimmed === '') return null
    const n = Number(trimmed)
    return Number.isFinite(n) ? n : null
  }
  return null
}

// Never turn a positive remainder into an exhausted window by rounding.
function usagePercent(used) {
  return used >= 100 ? 100 : Math.max(0, Math.min(99, Math.round(used)))
}

function roundMoney(value) {
  const rounded = Math.round(value * 100) / 100
  return rounded === 0 ? 0 : rounded
}

/**
 * Normalize one OpenCode Go usage meter window (`rolling`, `weekly`, `monthly`).
 */
export function normalizeWindow(raw) {
  if (!raw || typeof raw !== 'object') return null
  const percentNum = parseFiniteNumber(raw.percent)
  const percent = percentNum !== null
    ? usagePercent(percentNum)
    : null
  const status = typeof raw.status === 'string' && raw.status.trim() !== ''
    ? raw.status.trim()
    : (percent !== null && percent >= 100 ? 'rate-limited' : 'ok')
  let resetsAt = null
  if (typeof raw.resetsAt === 'string' && raw.resetsAt.trim() !== '') {
    const ms = Date.parse(raw.resetsAt)
    if (Number.isFinite(ms)) resetsAt = new Date(ms).toISOString()
  }
  // A blocked window has no usable quota even if the API omits the percentage.
  if (percent === null && status !== 'rate-limited') return null
  return { status, percent: percent ?? 100, resetsAt }
}

/**
 * Validate and normalize the JSON body returned by OpenCode Go usage endpoint.
 */
export function normalizeUsagePayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('OpenCode Go usage response is not a JSON object')
  }
  const usage = payload.usage
  if (!usage || typeof usage !== 'object') {
    throw new Error('OpenCode Go usage response is missing the "usage" field')
  }
  const rolling = normalizeWindow(usage.rolling)
  const weekly = normalizeWindow(usage.weekly)
  const monthly = normalizeWindow(usage.monthly)
  if (!rolling && !weekly && !monthly) {
    throw new Error('OpenCode Go usage response contains no valid limit windows')
  }
  return { rolling, weekly, monthly }
}

/** Remove any accidental occurrences of a bearer secret from error text. */
export function redactSecret(text, secret) {
  let safe = String(text ?? '')
  if (typeof secret === 'string' && secret.length >= 4) {
    const variants = new Set([secret])
    const trimmed = secret.trim()
    if (trimmed.length >= 4) {
      variants.add(trimmed)
      try {
        const encoded = encodeURIComponent(trimmed)
        if (encoded.length >= 4) variants.add(encoded)
      } catch { /* ignore */ }
    }
    for (const variant of variants) {
      if (safe.includes(variant)) safe = safe.split(variant).join('[REDACTED]')
    }
  }
  // Defense-in-depth: also scrub common bearer/API-key token shapes even when
  // an endpoint (such as a misconfigured local proxy) does not receive a secret.
  safe = safe.replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}=*/gi, 'Bearer [REDACTED]')
  safe = safe.replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED]')
  return safe
}

/** Build a combined AbortSignal with a bounded timeout. */
function createTimedSignal(timeoutMs, outerSignal) {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    const err = new Error(`Request timed out after ${timeoutMs} ms`)
    err.name = 'TimeoutError'
    controller.abort(err)
  }, timeoutMs)

  const onOuterAbort = () => {
    controller.abort(outerSignal?.reason ?? new Error('Aborted'))
  }

  if (outerSignal) {
    if (outerSignal.aborted) {
      clearTimeout(timer)
      controller.abort(outerSignal.reason ?? new Error('Aborted'))
    } else {
      outerSignal.addEventListener('abort', onOuterAbort, { once: true })
    }
  }

  return {
    signal: controller.signal,
    cleanup() {
      clearTimeout(timer)
      if (outerSignal) outerSignal.removeEventListener('abort', onOuterAbort)
    },
  }
}

function clampPercent(value) {
  const n = parseFiniteNumber(value)
  if (n === null) return null
  return Math.max(0, Math.min(100, Math.round(n)))
}

function isoFromMs(value) {
  const n = parseFiniteNumber(value)
  if (n === null) return null
  const d = new Date(n)
  return Number.isFinite(d.getTime()) ? d.toISOString() : null
}

function isoFromDateString(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function parseJsonSafe(text) {
  if (typeof text !== 'string' || text.trim() === '') return null
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Read a fetch Response body as UTF-8 text while enforcing a hard byte limit. */
async function readResponseTextBounded(response, maxBytes) {
  const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? maxBytes : MAX_JSON_RESPONSE_BYTES
  const contentLengthHeader = response?.headers && typeof response.headers.get === 'function'
    ? response.headers.get('content-length')
    : null
  const declaredLength = parseFiniteNumber(contentLengthHeader)
  if (declaredLength !== null && declaredLength > limit) {
    try { await response.body?.cancel?.() } catch { /* ignore */ }
    const err = new Error(`Response exceeded ${limit} bytes`)
    err.code = 'RESPONSE_TOO_LARGE'
    throw err
  }
  if (response?.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader()
    const chunks = []
    let total = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value) continue
        const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
        total += chunk.byteLength
        if (total > limit) {
          try { await reader.cancel() } catch { /* ignore */ }
          const err = new Error(`Response exceeded ${limit} bytes`)
          err.code = 'RESPONSE_TOO_LARGE'
          throw err
        }
        chunks.push(chunk)
      }
    } finally {
      try { reader.releaseLock?.() } catch { /* ignore */ }
    }
    const merged = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      merged.set(chunk, offset)
      offset += chunk.byteLength
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(merged)
  }
  const text = await response.text()
  if (typeof text === 'string' && Buffer.byteLength(text, 'utf8') > limit) {
    const err = new Error(`Response exceeded ${limit} bytes`)
    err.code = 'RESPONSE_TOO_LARGE'
    throw err
  }
  return typeof text === 'string' ? text : ''
}

/** Generic JSON HTTP request with timeout, outer-signal support, and no secret leaks. */
async function httpRequest(url, {
  redirect,
  method = 'GET',
  headers = {},
  body,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
  fetchImpl = globalThis.fetch,
  secret,
  maxBytes = MAX_JSON_RESPONSE_BYTES,
} = {}) {
  const safeUrl = normalizeHttpUrl(url)
  if (!safeUrl) {
    return {
      ok: false, status: null, statusText: '', json: null, text: '',
      code: 'INVALID_URL', error: 'Endpoint URL must use http:// or https://.',
    }
  }
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false, status: null, statusText: '', json: null, text: '',
      code: 'FETCH_UNAVAILABLE', error: 'Global fetch is unavailable in this runtime.',
    }
  }
  const boundedTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0
    ? Math.min(60_000, Math.max(50, timeoutMs))
    : DEFAULT_TIMEOUT_MS
  const timed = createTimedSignal(boundedTimeout, signal)
  try {
    const response = await fetchImpl(safeUrl, {
      method,
      ...(redirect ? { redirect } : {}),
      headers,
      ...(body === undefined ? {} : { body }),
      signal: timed.signal,
    })
    const text = await readResponseTextBounded(response, maxBytes)
    return {
      ok: Boolean(response.ok),
      status: response.status,
      statusText: response.statusText || '',
      json: parseJsonSafe(text),
      text,
    }
  } catch (error) {
    if (error?.code === 'RESPONSE_TOO_LARGE') {
      return {
        ok: false, status: null, statusText: '', json: null, text: '',
        code: 'RESPONSE_TOO_LARGE',
        error: redactSecret(error.message, secret),
      }
    }
    const isTimeout = error?.name === 'TimeoutError' || timed.signal.reason?.name === 'TimeoutError'
    const isAbort = !isTimeout && (error?.name === 'AbortError' || Boolean(signal?.aborted))
    const raw = isTimeout
      ? `Request timed out after ${boundedTimeout} ms.`
      : isAbort
        ? 'Request was cancelled.'
        : (error instanceof Error ? error.message : String(error))
    return {
      ok: false, status: null, statusText: '', json: null, text: '',
      code: isTimeout ? 'TIMEOUT' : isAbort ? 'ABORTED' : 'NETWORK_ERROR',
      error: redactSecret(raw, secret),
    }
  } finally {
    timed.cleanup()
  }
}

function apiErrorMessage(json) {
  if (json && typeof json === 'object') {
    const err = json.error
    if (err && typeof err === 'object') {
      if (typeof err.message === 'string' && err.message.trim() !== '') return err.message.trim()
      if (typeof err.code === 'string' && err.code.trim() !== '') return err.code.trim()
    }
    if (typeof err === 'string' && err.trim() !== '') return err.trim()
    if (typeof json.message === 'string' && json.message.trim() !== '') return json.message.trim()
    if (typeof json.detail === 'string' && json.detail.trim() !== '') return json.detail.trim()
    if (Array.isArray(json.detail) && json.detail.length > 0) {
      const first = json.detail[0]
      if (first && typeof first === 'object' && typeof first.msg === 'string') return first.msg
    }
  }
  // Arbitrary JSON and plain bodies are not diagnostics for the public report.
  return ''
}

function statusCodeToErrorCode(status) {
  if (status === 401) return 'UNAUTHORIZED'
  if (status === 403) return 'FORBIDDEN'
  if (status === 429) return 'RATE_LIMITED'
  return 'HTTP_ERROR'
}

function genericHttpErrorMessage(label, status, detail) {
  const suffix = detail ? `: ${detail}` : ''
  return `${label} request failed (HTTP ${status})${suffix}`
}

/**
 * Legacy single-provider OpenCode Go fetcher (kept for backwards compatibility
 * and unit tests). Returns the original `{usage: {rolling,weekly,monthly}}`
 * shape.
 */
export async function fetchProviderUsage({
  provider,
  apiKey,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
  now = () => Date.now(),
}) {
  const fetchedAt = new Date(now()).toISOString()
  const base = {
    id: provider.id,
    displayName: provider.displayName,
    apiKeyEnv: provider.apiKeyEnv,
    usageUrl: provider.usageUrl,
    fetchedAt,
  }

  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!trimmedKey) {
    return {
      ...base,
      ok: false,
      statusCode: null,
      code: 'MISSING_CREDENTIAL',
      error: provider.apiKeyEnv
        ? `API key ${provider.apiKeyEnv} is not configured in DSH credentials.`
        : `No apiKeyEnv configured for provider "${provider.id}".`,
      usage: null,
    }
  }

  if (typeof fetchImpl !== 'function') {
    return {
      ...base,
      ok: false,
      statusCode: null,
      code: 'FETCH_UNAVAILABLE',
      error: 'Global fetch is unavailable in this runtime.',
      usage: null,
    }
  }

  const safeUsageUrl = normalizeHttpUrl(provider.usageUrl)
  if (!safeUsageUrl) {
    return {
      ...base,
      ok: false,
      statusCode: null,
      code: 'INVALID_URL',
      error: 'OpenCode Go usage URL must use http:// or https://.',
      usage: null,
    }
  }

  const boundedTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(60_000, timeoutMs) : DEFAULT_TIMEOUT_MS
  const timed = createTimedSignal(boundedTimeout, signal)

  try {
    const response = await fetchImpl(safeUsageUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      signal: timed.signal,
    })

    const rawText = await readResponseTextBounded(response, MAX_JSON_RESPONSE_BYTES)
    let parsed = null
    if (rawText.trim() !== '') {
      try {
        parsed = JSON.parse(rawText)
      } catch {
        parsed = null
      }
    }

    if (!response.ok) {
      const apiErr = parsed && typeof parsed === 'object' ? parsed.error : null
      const errType = apiErr && typeof apiErr.type === 'string' && apiErr.type.trim() !== ''
        ? apiErr.type.trim()
        : response.status === 401
          ? 'UNAUTHORIZED'
          : response.status === 403
            ? 'FORBIDDEN'
            : response.status === 429
              ? 'RATE_LIMITED'
              : 'HTTP_ERROR'
      const rawMessage = apiErr && typeof apiErr.message === 'string' && apiErr.message.trim() !== ''
        ? apiErr.message.trim()
        : response.status === 401
          ? 'Invalid or expired API key (HTTP 401).'
          : response.status === 403
            ? 'OpenCode Go subscription required or key not covered by Go (HTTP 403).'
            : `HTTP ${response.status} from OpenCode Go usage endpoint.`
      return {
        ...base,
        ok: false,
        statusCode: response.status,
        code: errType,
        error: redactSecret(rawMessage, trimmedKey),
        usage: null,
      }
    }

    try {
      const usage = normalizeUsagePayload(parsed)
      return {
        ...base,
        ok: true,
        statusCode: response.status,
        code: null,
        error: null,
        usage,
      }
    } catch (parseError) {
      return {
        ...base,
        ok: false,
        statusCode: response.status,
        code: 'INVALID_RESPONSE',
        error: redactSecret(parseError instanceof Error ? parseError.message : String(parseError), trimmedKey),
        usage: null,
      }
    }
  } catch (error) {
    if (error?.code === 'RESPONSE_TOO_LARGE') {
      return {
        ...base,
        ok: false,
        statusCode: null,
        code: 'RESPONSE_TOO_LARGE',
        error: redactSecret(error.message, trimmedKey),
        usage: null,
      }
    }
    const isTimeout = error?.name === 'TimeoutError' || timed.signal.reason?.name === 'TimeoutError'
    const isAbort = !isTimeout && (error?.name === 'AbortError' || signal?.aborted)
    const message = isTimeout
      ? `OpenCode Go usage request timed out after ${boundedTimeout} ms.`
      : isAbort
        ? 'OpenCode Go usage request was cancelled.'
        : redactSecret(error instanceof Error ? error.message : String(error), trimmedKey)
    return {
      ...base,
      ok: false,
      statusCode: null,
      code: isTimeout ? 'TIMEOUT' : isAbort ? 'ABORTED' : 'NETWORK_ERROR',
      error: message,
      usage: null,
    }
  } finally {
    timed.cleanup()
  }
}

function baseProviderResult(provider, nowMs) {
  return {
    id: provider.id,
    displayName: provider.displayName,
    kind: provider.kind,
    ok: false,
    cached: false,
    fetchedAt: new Date(nowMs).toISOString(),
    statusCode: null,
    code: null,
    error: null,
    plan: null,
    meters: [],
    balances: [],
    stats: [],
  }
}

/** Convert OpenCode Console's `go` product id into a display plan name. */
export function opencodeGoPlanName(product) {
  if (typeof product !== 'string') return null
  const raw = product.trim()
  if (!raw) return null
  const key = raw.toLowerCase().replace(/[\s_]+/g, '-')
  if (key === 'go') return 'Go'
  if (key === 'go-plus' || key === 'goplus') return 'Go Plus'
  if (key === 'go-teams' || key === 'goteams') return 'Go Teams'
  return raw
}

function subscriptionPeriod(info, end, active) {
  const periodEndsAt = isoFromDateString(end)
  if (!periodEndsAt) return {}
  const renewalStatus = info.nextPeriodPaid === true ? 'prepaid'
    : info.cancelAtPeriodEnd === true || info.access?.cancelAtPeriodEnd === true || info.cancelAt ? 'cancelled'
    : active && info.cancelAtPeriodEnd === false && !info.pausedUntil && !info.renewalStopReason ? 'scheduled' : 'unknown'
  return { periodEndsAt, renewalStatus }
}

async function fetchOpenCodeGoPlan(planUrl, { apiKey, fetchImpl, timeoutMs, signal } = {}) {
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  const safeUrl = normalizeHttpUrl(planUrl)
  if (!trimmedKey || !safeUrl || typeof fetchImpl !== 'function') return null
  try {
    const res = await httpRequest(safeUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${trimmedKey}`,
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      timeoutMs,
      signal,
      fetchImpl,
      secret: trimmedKey,
    })
    if (!res.ok || !res.json || typeof res.json !== 'object') return null
    const info = res.json
    return { plan: opencodeGoPlanName(info.product), ...subscriptionPeriod(info, info.termEndsAt || info.access?.endsAt, Boolean(info.product)) }
  } catch {
    // Plan is a best-effort label: quota reporting must not fail because the
    // Console status endpoint is unavailable or the key lacks its scope.
    return null
  }
}

/** Query OpenCode Go subscription endpoint (3 windows) plus its plan label (Go / Go Plus / Go Teams). */
export async function queryOpenCodeGo(provider, { apiKey, fetchImpl, timeoutMs, signal, now = () => Date.now() } = {}) {
  const nowMs = now()
  const planPromise = provider && typeof provider.planUrl === 'string' && provider.planUrl.trim() !== ''
    ? fetchOpenCodeGoPlan(provider.planUrl, { apiKey, fetchImpl, timeoutMs: planLookupTimeoutMs(timeoutMs), signal })
    : Promise.resolve(null)
  const raw = await fetchProviderUsage({ provider, apiKey, fetchImpl, timeoutMs, signal, now: () => nowMs })
  const result = baseProviderResult(provider, nowMs)
  const plan = await planPromise
  if (plan) Object.assign(result, plan)

  if (!raw.ok || !raw.usage) {
    result.statusCode = raw.statusCode ?? null
    result.code = raw.code ?? 'ERROR'
    result.error = raw.error ?? 'Failed to fetch OpenCode Go usage.'
    return result
  }

  const windows = [
    ['rolling', raw.usage.rolling],
    ['weekly', raw.usage.weekly],
    ['monthly', raw.usage.monthly],
  ]
  for (const [key, windowData] of windows) {
    if (!windowData) continue
    const percent = clampPercent(windowData.percent) ?? 0
    result.meters.push({
      id: key,
      labelKey: key,
      percent,
      status: windowData.status === 'rate-limited' || percent >= 100 ? 'rate-limited' : 'ok',
      resetsAt: windowData.resetsAt ?? null,
    })
  }
  result.ok = result.meters.length > 0
  result.statusCode = raw.statusCode ?? 200
  if (!result.ok) {
    result.code = 'INVALID_RESPONSE'
    result.error = 'OpenCode Go usage response contains no valid meters.'
  }
  return result
}

/** Build the NanoGPT API origin from the configured baseURL or the official host. */
function nanoBaseUrl(provider) {
  if (provider.baseURL) {
    try {
      const parsed = new URL(provider.baseURL)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.origin
    } catch { /* fall through */ }
  }
  return NANOGPT_DEFAULT_BASE
}

/** Query NanoGPT subscription quotas, cash balance, and 30-day usage. */
export async function queryNanoGpt(provider, { apiKey, fetchImpl, timeoutMs, signal, now = () => Date.now() } = {}) {
  const nowMs = now()
  const result = baseProviderResult(provider, nowMs)
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!trimmedKey) {
    result.code = 'MISSING_CREDENTIAL'
    result.error = provider.apiKeyEnv
      ? `API key ${provider.apiKeyEnv} is not configured in DSH credentials.`
      : `No apiKeyEnv configured for provider "${provider.id}".`
    return result
  }

  const base = nanoBaseUrl(provider)
  const headers = {
    Authorization: `Bearer ${trimmedKey}`,
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  }
  const [subRes, balRes, usageRes] = await Promise.all([
    httpRequest(`${base}/api/subscription/v1/usage`, { headers, timeoutMs, signal, fetchImpl, secret: trimmedKey }),
    httpRequest(`${base}/api/check-balance`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: '{}',
      timeoutMs, signal, fetchImpl, secret: trimmedKey,
    }),
    httpRequest(`${base}/api/v1/usage?group_by=day`, { headers, timeoutMs, signal, fetchImpl, secret: trimmedKey }),
  ])

  let parsedAny = false

  // 1. Subscription quotas (weeklyInputTokens, dailyInputTokens). Image quotas are not shown.
  if (subRes.ok && subRes.json && typeof subRes.json === 'object') {
    const sub = subRes.json
    Object.assign(result, subscriptionPeriod(sub, sub.period?.currentPeriodEnd, sub.state === 'active' && sub.providerStatus === 'active'))
    const quotaWindows = [
      ['weeklyInputTokens', 'weeklyInputTokens'],
      ['dailyInputTokens', 'dailyInputTokens'],
    ]
    for (const [id, labelKey] of quotaWindows) {
      const w = sub[id]
      if (!w || typeof w !== 'object') continue
      if (w.degraded === true) continue
      const noTokens = id === 'weeklyInputTokens' && parseFiniteNumber(w.remaining) === 0
        && (parseFiniteNumber(sub.limits?.[id]) > 0 || (sub.limits?.[id] == null && parseFiniteNumber(w.used) > 0))
      const fraction = noTokens ? 1 : parseFiniteNumber(w.percentUsed)
      if (fraction === null) continue
      const percent = usagePercent(fraction * 100)
      result.meters.push({
        id,
        labelKey,
        percent,
        status: fraction >= 1 ? 'rate-limited' : 'ok',
        resetsAt: isoFromMs(w.resetAt),
      })
      parsedAny = true
    }
    if (typeof sub.state === 'string' && sub.state.trim() !== '') {
      result.plan = sub.state.trim()
    } else if (typeof sub.active === 'boolean') {
      result.plan = sub.active ? 'active' : 'inactive'
    }
  }

  // 2. Cash balance.
  if (balRes.ok && balRes.json && typeof balRes.json === 'object') {
    const bal = balRes.json
    const usdBalance = parseFiniteNumber(bal.usd_balance)
    if (usdBalance !== null) {
      result.balances.push({ id: 'usd', currency: 'USD', amount: usdBalance })
      parsedAny = true
    }
    const pending = parseFiniteNumber(bal.usd_pending_usage)
    if (pending !== null && pending > 0) {
      result.stats.push({ id: 'pendingUsd', amount: pending, currency: 'USD' })
    }
  }

  // 3. 30-day aggregate usage.
  if (usageRes.ok && usageRes.json && typeof usageRes.json === 'object') {
    const totals = usageRes.json.totals
    if (totals && typeof totals === 'object') {
      const spend = parseFiniteNumber(totals.netCostUsd ?? totals.costUsd)
      if (spend !== null) {
        result.stats.push({ id: 'spend30d', amount: spend, currency: 'USD' })
        parsedAny = true
      }
      const requests = parseFiniteNumber(totals.requests)
      if (requests !== null) result.stats.push({ id: 'requests30d', count: requests })
      const tokens = parseFiniteNumber(totals.totalTokens)
      if (tokens !== null) result.stats.push({ id: 'tokens30d', count: tokens })
    }
  }

  if (parsedAny) {
    result.ok = true
    result.statusCode = subRes.status ?? balRes.status ?? usageRes.status ?? 200
    return result
  }

  // All sources failed: report the most informative failure.
  const failures = [
    { name: 'subscription', res: subRes },
    { name: 'balance', res: balRes },
    { name: 'usage', res: usageRes },
  ]
  const chosen = failures.find((f) => f.res.status !== null) || failures[0]
  result.statusCode = chosen.res.status ?? null
  result.code = chosen.res.code || statusCodeToErrorCode(chosen.res.status) || 'ERROR'
  const detail = redactSecret(apiErrorMessage(chosen.res.json), trimmedKey)
  result.error = chosen.res.error
    || genericHttpErrorMessage(`NanoGPT ${chosen.name}`, chosen.res.status, detail)
  return result
}

function codexWindowMeter(id, windowData, { nowMs } = {}) {
  if (!windowData || typeof windowData !== 'object') return null
  const used = parseFiniteNumber(windowData.used_percent)
  if (used === null) return null
  const percent = usagePercent(used)
  const seconds = parseFiniteNumber(windowData.limit_window_seconds)
  let labelKey = 'custom'
  let label
  if (seconds === 18000) labelKey = 'rolling'
  else if (seconds === 604800) labelKey = 'weekly'
  else if (seconds === 86400) labelKey = 'daily'
  else if (seconds === 2592000) labelKey = 'monthly'
  else if (seconds !== null && seconds > 0) {
    if (seconds % 86400 === 0) label = `${seconds / 86400}d`
    else if (seconds % 3600 === 0) label = `${seconds / 3600}h`
    else label = `${Math.round(seconds / 60)}m`
  } else {
    label = 'limit'
  }
  let resetsAt = null
  const resetAt = parseFiniteNumber(windowData.reset_at)
  if (resetAt !== null && resetAt > 0) resetsAt = isoFromMs(resetAt * 1000)
  else {
    const resetAfter = parseFiniteNumber(windowData.reset_after_seconds)
    if (resetAfter !== null && resetAfter >= 0) resetsAt = isoFromMs(nowMs + resetAfter * 1000)
  }
  return {
    id,
    labelKey,
    ...(label ? { label } : {}),
    percent,
    status: used >= 100 ? 'rate-limited' : 'ok',
    resetsAt,
  }
}

/** Query OpenAI Codex (ChatGPT subscription) usage endpoint with an OAuth grant. */
export async function queryCodex(provider, {
  grant,
  fetchImpl,
  timeoutMs,
  signal,
  now = () => Date.now(),
} = {}) {
  const nowMs = now()
  const result = baseProviderResult(provider, nowMs)
  if (!grant || typeof grant !== 'object' || typeof grant.accessToken !== 'string' || grant.accessToken.trim() === '') {
    result.code = 'MISSING_CREDENTIAL'
    result.error = 'OpenAI Codex OAuth credential is not configured in DSH credentials.'
    return result
  }

  const headers = {
    Authorization: `Bearer ${grant.accessToken.trim()}`,
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  }
  if (typeof grant.accountId === 'string' && grant.accountId.trim() !== '') {
    headers['ChatGPT-Account-Id'] = grant.accountId.trim()
  }
  const res = await httpRequest(OPENAI_CODEX_USAGE_URL, {
    headers, timeoutMs, signal, fetchImpl, secret: grant.accessToken,
  })

  if (!res.ok) {
    result.statusCode = res.status ?? null
    result.code = res.code || statusCodeToErrorCode(res.status)
    const detail = redactSecret(apiErrorMessage(res.json), grant.accessToken)
    result.error = res.error || genericHttpErrorMessage('OpenAI Codex usage', res.status, detail)
    return result
  }
  if (!res.json || typeof res.json !== 'object') {
    result.statusCode = res.status
    result.code = 'INVALID_RESPONSE'
    result.error = 'OpenAI Codex usage response is not a JSON object.'
    return result
  }

  const payload = res.json
  result.statusCode = res.status
  if (typeof payload.plan_type === 'string' && payload.plan_type.trim() !== '') {
    result.plan = payload.plan_type.trim()
  }

  const rate = payload.rate_limit
  if (rate && typeof rate === 'object') {
    const primary = codexWindowMeter('codex:primary', rate.primary_window, { nowMs })
    if (primary) result.meters.push(primary)
    const secondary = codexWindowMeter('codex:secondary', rate.secondary_window, { nowMs })
    if (secondary) result.meters.push(secondary)

    const additional = payload.additional_rate_limits
    if (additional && typeof additional === 'object') {
      const entries = Array.isArray(additional)
        ? additional.map((entry, idx) => [String(entry?.name ?? idx), entry])
        : Object.entries(additional)
      for (const [name, entry] of entries) {
        if (!entry || typeof entry !== 'object') continue
        const innerLimit = entry.rate_limit && typeof entry.rate_limit === 'object' ? entry.rate_limit : entry
        for (const key of ['primary_window', 'secondary_window']) {
          const meter = codexWindowMeter(`codex:${name}:${key}`, innerLimit[key], { nowMs })
          if (meter) {
            meter.group = String(entry.name ?? name)
            result.meters.push(meter)
          }
        }
      }
    }
    if (rate.limit_reached === true || rate.allowed === false) {
      result.code = 'RATE_LIMITED'
    }
  }

  const credits = payload.credits
  if (credits && typeof credits === 'object') {
    const balanceNum = parseFiniteNumber(credits.balance)
    const unlimited = credits.unlimited === true
    if ((credits.has_credits !== false && balanceNum !== null) || unlimited) {
      result.balances.push({
        id: 'credits',
        currency: 'credits',
        amount: balanceNum !== null ? balanceNum : 0,
        unlimited,
      })
    }
    if (credits.overage_limit_reached === true) result.stats.push({ id: 'overageReached', flag: true })
  }

  if (result.meters.length > 0 || result.balances.length > 0) {
    result.ok = true
  } else {
    result.code = 'INVALID_RESPONSE'
    result.error = 'OpenAI Codex usage response contains no limit windows or credits.'
  }
  return result
}

function routerAiApiBase(provider) {
  if (provider.baseURL) {
    try {
      const parsed = new URL(provider.baseURL)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        let base = parsed.toString().replace(/\/+$/, '')
        if (!/\/api\/v1$/i.test(base)) base = `${parsed.origin}/api/v1`
        return base
      }
    } catch { /* fall through */ }
  }
  return ROUTERAI_DEFAULT_API_BASE
}

/** Query RouterAI balance (`/credits`) and monthly key usage (`/key`). */
export async function queryRouterAi(provider, { apiKey, fetchImpl, timeoutMs, signal, now = () => Date.now() } = {}) {
  const nowMs = now()
  const result = baseProviderResult(provider, nowMs)
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!trimmedKey) {
    result.code = 'MISSING_CREDENTIAL'
    result.error = provider.apiKeyEnv
      ? `API key ${provider.apiKeyEnv} is not configured in DSH credentials.`
      : `No apiKeyEnv configured for provider "${provider.id}".`
    return result
  }

  const apiBase = routerAiApiBase(provider)
  const headers = {
    Authorization: `Bearer ${trimmedKey}`,
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  }
  const [creditsRes, keyRes] = await Promise.all([
    httpRequest(`${apiBase}/credits`, { headers, timeoutMs, signal, fetchImpl, secret: trimmedKey }),
    httpRequest(`${apiBase}/key`, { headers, timeoutMs, signal, fetchImpl, secret: trimmedKey }),
  ])

  let parsedAny = false

  if (creditsRes.ok && creditsRes.json && typeof creditsRes.json === 'object') {
    const credits = parseFiniteNumber(creditsRes.json?.data?.credits)
    if (credits !== null) {
      result.balances.push({ id: 'rub', currency: 'RUB', amount: credits })
      parsedAny = true
    }
  }

  if (keyRes.ok && keyRes.json && typeof keyRes.json === 'object') {
    const data = keyRes.json.data
    if (data && typeof data === 'object') {
      const monthly = parseFiniteNumber(data.usage_monthly)
      if (monthly !== null) {
        result.stats.push({ id: 'monthlySpend', amount: monthly, currency: 'RUB' })
        parsedAny = true
      }
      const limit = parseFiniteNumber(data.limit)
      if (limit !== null) {
        const period = String(data.limit_reset ?? '').trim().toLowerCase()
        const window = ['day', 'daily'].includes(period) ? 'daily'
          : ['week', 'weekly'].includes(period) ? 'weekly'
          : ['', 'month', 'monthly'].includes(period) ? 'monthly' : null
        const usage = window && parseFiniteNumber(data[`usage_${window}`])
        if (limit > 0 && usage !== null && usage >= 0) {
          parsedAny = true
          const percent = usagePercent((usage / limit) * 100)
          const labelKey = window === 'monthly' ? 'monthlyLimit' : window
          result.meters.push({
            id: 'routerai-limit',
            labelKey,
            percent,
            status: percent >= 100 ? 'rate-limited' : 'ok',
            resetsAt: null,
          })
        } else if (limit === 0) {
          result.stats.push({ id: 'monthlyLimit', amount: 0, currency: 'RUB' })
        }
      } else if (data.limit === null) {
        result.stats.push({ id: 'monthlyLimit', amount: 0, currency: 'RUB' })
      }
      if (data.disabled === true) {
        result.plan = 'disabled'
      }
    }
  }

  if (parsedAny) {
    result.ok = true
    result.statusCode = creditsRes.status ?? keyRes.status ?? 200
    return result
  }

  const chosen = creditsRes.status !== null ? creditsRes : keyRes
  result.statusCode = chosen.status ?? null
  result.code = chosen.code || statusCodeToErrorCode(chosen.status) || 'ERROR'
  const detail = redactSecret(apiErrorMessage(chosen.json), trimmedKey)
  result.error = chosen.error || genericHttpErrorMessage('RouterAI', chosen.status, detail)
  return result
}


function openRouterApiBase(provider) {
  if (provider.baseURL) {
    try {
      const parsed = new URL(provider.baseURL)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        let base = parsed.toString().replace(/\/+$/, '')
        if (!/\/api\/v1$/i.test(base)) base = `${parsed.origin}/api/v1`
        return base
      }
    } catch { /* fall through */ }
  }
  return OPENROUTER_DEFAULT_API_BASE
}

function openRouterLimitPercent(data, limit) {
  // The server counts the active reset window and any applicable BYOK spend.
  const remaining = parseFiniteNumber(data.limit_remaining)
  let fraction
  if (remaining !== null) {
    if (remaining <= 0) return 100
    fraction = 1 - remaining / limit
  } else {
    const reset = String(data.limit_reset ?? '').trim().toLowerCase()
    if (reset && !['daily', 'weekly', 'monthly'].includes(reset)) return null
    const field = reset ? `usage_${reset}` : 'usage'
    const usage = parseFiniteNumber(data[field])
    const byok = data.include_byok_in_limit === true ? parseFiniteNumber(data[`byok_${field}`]) : 0
    if (usage === null || byok === null) return null
    if (usage + byok >= limit) return 100
    fraction = (usage + byok) / limit
  }
  // The client treats 100% as blocked, even when status is ok.
  return Math.max(0, Math.min(99, Math.round(fraction * 100)))
}

/**
 * Query an OpenRouter account. `/credits` reports the account-wide purchased and
 * used credit totals (the OpenRouter credits page shows their difference as the
 * remaining balance), while `/key` reports this inference key's optional spend
 * limit. A dedicated management key is used for `/credits` when configured;
 * the inference key remains valid for the same endpoint as a fallback.
 */
export async function queryOpenRouter(provider, {
  apiKey,
  managementKey,
  fetchImpl,
  timeoutMs,
  signal,
  now = () => Date.now(),
} = {}) {
  const nowMs = now()
  const result = baseProviderResult(provider, nowMs)
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!trimmedKey) {
    result.code = 'MISSING_CREDENTIAL'
    result.error = provider.apiKeyEnv
      ? `API key ${provider.apiKeyEnv} is not configured in DSH credentials.`
      : `No apiKeyEnv configured for provider "${provider.id}".`
    return result
  }

  const apiBase = openRouterApiBase(provider)
  const management = typeof managementKey === 'string' ? managementKey.trim() : ''
  const keyHeaders = (secret) => ({
    Authorization: `Bearer ${secret}`,
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  })
  const requestCredits = (secret) => httpRequest(`${apiBase}/credits`, {
    headers: keyHeaders(secret), timeoutMs, signal, fetchImpl, secret,
  })

  let creditsKey = management || trimmedKey
  const [initialCreditsRes, keyRes] = await Promise.all([
    requestCredits(creditsKey),
    httpRequest(`${apiBase}/key`, {
      headers: keyHeaders(trimmedKey), timeoutMs, signal, fetchImpl, secret: trimmedKey,
    }),
  ])
  let creditsRes = initialCreditsRes
  // OpenRouter accepts an inference key on /credits too. If a separately
  // configured management key is rejected, still try the provider's own key.
  if (
    !creditsRes.ok
    && management !== ''
    && management !== trimmedKey
    && (creditsRes.status === 401 || creditsRes.status === 403)
  ) {
    creditsKey = trimmedKey
    creditsRes = await requestCredits(trimmedKey)
  }

  let parsedAny = false
  if (creditsRes.ok && creditsRes.json && typeof creditsRes.json === 'object') {
    const data = creditsRes.json.data
    if (data && typeof data === 'object') {
      const totalCredits = parseFiniteNumber(data.total_credits)
      const totalUsage = parseFiniteNumber(data.total_usage)
      if (totalCredits !== null && totalUsage !== null) {
        result.balances.push({
          id: 'openrouter-credits',
          currency: 'USD',
          amount: totalCredits - totalUsage,
        })
        result.stats.push({ id: 'totalCredits', amount: totalCredits, currency: 'USD' })
        result.stats.push({ id: 'totalUsage', amount: totalUsage, currency: 'USD' })
        parsedAny = true
      }
    }
  }

  if (keyRes.ok && keyRes.json && typeof keyRes.json === 'object') {
    const data = keyRes.json.data
    if (data && typeof data === 'object') {
      const limit = parseFiniteNumber(data.limit)
      const percent = limit !== null && limit > 0 ? openRouterLimitPercent(data, limit) : null
      if (percent !== null) {
        const reset = typeof data.limit_reset === 'string' ? data.limit_reset.toLowerCase() : ''
        const labelKey = reset.includes('day') || reset.includes('daily')
          ? 'daily'
          : reset.includes('week')
            ? 'weekly'
            : reset.includes('month')
              ? 'monthlyLimit'
              : 'limitFallback'
        result.meters.push({
          id: 'openrouter-limit',
          labelKey,
          percent,
          status: percent >= 100 ? 'rate-limited' : 'ok',
          resetsAt: null,
        })
      }
    }
  }

  if (parsedAny) {
    result.ok = true
    result.statusCode = creditsRes.status ?? 200
    return result
  }

  const chosen = !creditsRes.ok ? creditsRes : (!keyRes.ok ? keyRes : creditsRes)
  result.statusCode = chosen.status ?? null
  if (chosen.ok) {
    result.code = 'INVALID_RESPONSE'
    result.error = 'OpenRouter credits response contains no total_credits or total_usage fields.'
    return result
  }
  result.code = chosen.code || statusCodeToErrorCode(chosen.status) || 'ERROR'
  result.error = redactSecret(
    chosen.error || genericHttpErrorMessage('OpenRouter', chosen.status, apiErrorMessage(chosen.json)),
    chosen === creditsRes ? creditsKey : trimmedKey,
  )
  return result
}

const ANTIGRAVITY_TIER_NAMES = Object.freeze({
  'free-tier': 'Free',
  'standard-tier': 'Paid',
  'g1-pro-tier': 'Google AI Pro',
  'g1-ultra-lite-tier': 'Google AI Ultra 5x',
  'g1-ultra-tier': 'Google AI Ultra 20x',
  'g1-plus-tier': 'Google AI Plus',
})

function tierDisplayName(tier, { paid = false } = {}) {
  if (!tier || typeof tier !== 'object') return null
  const id = typeof tier.id === 'string' ? tier.id.trim() : ''
  if (!paid) {
    if (id === 'free-tier') return 'Free'
    if (id === 'standard-tier') return 'Paid'
  }
  const rawName = typeof tier.name === 'string' ? tier.name.trim().replace(/\s+/g, ' ') : ''
  if (rawName) {
    const ultraVariant = id === 'g1-ultra-lite-tier'
      ? '5x'
      : id === 'g1-ultra-tier'
        ? '20x'
        : ''
    if (ultraVariant && /ultra/i.test(rawName) && !/(?:^|[^a-z0-9])(?:5x|20x)(?:$|[^a-z0-9])/i.test(rawName)) {
      return `${rawName} ${ultraVariant}`
    }
    return rawName
  }
  return Object.hasOwn(ANTIGRAVITY_TIER_NAMES, id) ? ANTIGRAVITY_TIER_NAMES[id] : (id || null)
}

/**
 * Extract a subscription label from Google Cloud Code `loadCodeAssist`.
 * Google reports the consumer subscription in `paidTier` (for example
 * "Google AI Pro" or "Google AI Ultra"); sometimes only `currentTier` is set.
 * Ultra shares the display name across variants, so its tier id distinguishes
 * 5x (`g1-ultra-lite-tier`) from 20x (`g1-ultra-tier`).
 */
export function antigravityPlanName(payload) {
  if (!payload || typeof payload !== 'object') return null
  const paid = tierDisplayName(payload.paidTier, { paid: true })
  if (paid) return paid
  return tierDisplayName(payload.currentTier, { paid: false })
}

/** Query Antigravity quotas via Google Cloud Code, using the local CPA gateway's OAuth file. */
export async function queryAntigravity(provider, {
  account,
  fetchImpl,
  timeoutMs,
  signal,
  now = () => Date.now(),
  userAgent,
} = {}) {
  const nowMs = now()
  const result = baseProviderResult(provider, nowMs)
  if (!account || typeof account !== 'object' || typeof account.accessToken !== 'string' || account.accessToken.trim() === '') {
    result.code = 'MISSING_CREDENTIAL'
    result.error = 'Antigravity OAuth credential was not found in the local CPA gateway auth directory.'
    return result
  }
  if (typeof account.projectId !== 'string' || account.projectId.trim() === '') {
    result.code = 'INVALID_CREDENTIAL'
    result.error = 'Antigravity OAuth file has no project_id.'
    return result
  }

  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${account.accessToken.trim()}`,
    Accept: 'application/json',
    'User-Agent': typeof userAgent === 'string' && userAgent.trim() !== '' ? userAgent.trim() : ANTIGRAVITY_USER_AGENT,
  }
  if (typeof account.accountTrack === 'string' && account.accountTrack.trim() !== '') {
    headers['X-Aicode-Account-Track'] = account.accountTrack.trim()
  }
  const requestBody = JSON.stringify({ project: account.projectId.trim() })
  const requestOptions = {
    method: 'POST',
    headers,
    body: requestBody,
    timeoutMs, signal, fetchImpl,
    secret: account.accessToken,
  }
  // Summary gives the Claude/GPT quota groups; per-model buckets include the
  // Gemini models; loadCodeAssist reports the Google AI subscription tier.
  const [res, modelRes, planRes] = await Promise.all([
    httpRequest(ANTIGRAVITY_QUOTA_URL, requestOptions),
    httpRequest(ANTIGRAVITY_MODEL_QUOTA_URL, requestOptions),
    httpRequest(ANTIGRAVITY_LOAD_CODE_ASSIST_URL, {
      ...requestOptions,
      body: JSON.stringify({ metadata: { ideType: 'ANTIGRAVITY' } }),
      timeoutMs: planLookupTimeoutMs(timeoutMs),
    }),
  ])
  if (planRes.ok && planRes.json) {
    const plan = antigravityPlanName(planRes.json)
    if (plan) result.plan = plan
  }

  const summaryMeters = []
  const summaryOk = res.ok && res.json && typeof res.json === 'object'
  if (summaryOk) {
    const groups = Array.isArray(res.json.groups) ? res.json.groups : []
    let index = 0
    for (const group of groups) {
      if (!group || typeof group !== 'object') continue
      const buckets = Array.isArray(group.buckets) ? group.buckets : []
      const groupName = typeof group.displayName === 'string' && group.displayName.trim() !== ''
        ? group.displayName.trim()
        : undefined
      for (const bucket of buckets) {
        index += 1
        if (!bucket || typeof bucket !== 'object') continue
        const fraction = parseFiniteNumber(bucket.remainingFraction)
        if (fraction === null) continue
        const clamped = Math.max(0, Math.min(1, fraction))
        let percent = Math.max(0, Math.min(100, Math.round((1 - clamped) * 100)))
        if (clamped > 0 && percent >= 100) percent = 99
        const windowName = typeof bucket.window === 'string' ? bucket.window.trim().toLowerCase() : ''
        let labelKey = 'custom'
        let label
        if (windowName === '5h' || windowName === '5-hour' || windowName === 'rolling') labelKey = 'rolling'
        else if (windowName === 'weekly' || windowName === 'week') labelKey = 'weekly'
        else if (windowName === 'daily' || windowName === 'day') labelKey = 'daily'
        else if (windowName === 'monthly' || windowName === 'month') labelKey = 'monthly'
        else {
          label = (typeof bucket.displayName === 'string' && bucket.displayName.trim() !== '')
            ? bucket.displayName.trim()
            : (bucket.window || bucket.bucketId || 'limit')
        }
        const meter = {
          id: String(bucket.bucketId || `bucket-${index}`),
          labelKey,
          ...(label ? { label } : {}),
          percent,
          status: clamped <= 0 ? 'rate-limited' : 'ok',
          resetsAt: isoFromDateString(bucket.resetTime),
        }
        if (groupName) meter.group = groupName
        summaryMeters.push(meter)
      }
    }
  }

  const geminiMeters = []
  if (modelRes.ok && modelRes.json && typeof modelRes.json === 'object') {
    const buckets = Array.isArray(modelRes.json.buckets) ? modelRes.json.buckets : []
    const seen = new Set()
    for (const bucket of buckets) {
      if (!bucket || typeof bucket !== 'object') continue
      const modelId = typeof bucket.modelId === 'string' ? bucket.modelId.trim() : ''
      if (!/^gemini/i.test(modelId)) continue
      const fraction = parseFiniteNumber(bucket.remainingFraction)
      if (fraction === null) continue
      const tokenType = typeof bucket.tokenType === 'string' && bucket.tokenType.trim() !== '' ? bucket.tokenType.trim() : ''
      const id = `model:${modelId}${tokenType ? `:${tokenType}` : ''}`
      if (seen.has(id)) continue
      seen.add(id)
      const clamped = Math.max(0, Math.min(1, fraction))
      let percent = Math.max(0, Math.min(100, Math.round((1 - clamped) * 100)))
      if (clamped > 0 && percent >= 100) percent = 99
      geminiMeters.push({
        id,
        labelKey: 'geminiModel',
        label: modelId,
        percent,
        status: clamped <= 0 ? 'rate-limited' : 'ok',
        resetsAt: isoFromDateString(bucket.resetTime),
      })
    }
  }

  result.meters.push(...summaryMeters, ...geminiMeters)

  if (result.meters.length > 0) {
    result.ok = true
    result.statusCode = summaryOk ? res.status : modelRes.status
  } else {
    // Prefer a real endpoint failure when one exists; if both returned 2xx but no
    // usable buckets, report an invalid response rather than a fake HTTP failure.
    const chosen = !res.ok ? res : modelRes
    result.statusCode = chosen.status ?? res.status ?? null
    if (!chosen.ok) {
      result.code = chosen.code || statusCodeToErrorCode(chosen.status) || 'HTTP_ERROR'
      const detail = redactSecret(apiErrorMessage(chosen.json), account.accessToken)
      result.error = chosen.error || genericHttpErrorMessage('Antigravity quota', chosen.status, detail)
    } else {
      result.code = 'INVALID_RESPONSE'
      result.error = 'Antigravity quota response contains no Gemini or group buckets.'
    }
  }
  return result
}

const CREDIT_TTL = 1800

// This is a user-configured reporting endpoint, never an OpenAI auth endpoint.
async function readCredit(source, { fetchImpl, timeoutMs, signal, now }) {
  if (!source || typeof source.account !== 'string' || !source.account.trim()) return null
  try {
    const url = new URL(source.url)
    if (url.username || url.password || url.search || url.hash) return null
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalUrl(url.href))) return null
    const res = await httpRequest(url.href, { fetchImpl, signal, redirect: 'error', timeoutMs: Math.min(timeoutMs, 3500),
      maxBytes: 65536, headers: { Accept: 'application/json' } })
    const data = res.json
    if (!res.ok || data?.schema_version !== 1 || data.provider !== 'openai' || data.account !== source.account
      || data.currency !== 'USD' || !Number.isFinite(data.balance) || !Number.isSafeInteger(data.at)
      || (data.state != null && data.state !== 'live') || (source.source && data.source !== source.source)) return null
    const age = now() / 1000 - data.at
    if (age < -60 || age > CREDIT_TTL || (Number.isFinite(data.expires) && data.expires <= now() / 1000)) return null
    return { amount: data.balance, at: data.at, expires: Number.isFinite(data.expires) ? data.expires : undefined }
  } catch { return null }
}

// Recheck on cache hits and after stale fallback, not just when fetched.
function checkCreditAge(item, nowMs) {
  const at = item.stats.find(s => s.id === 'creditAt')?.count
  const expires = item.stats.find(s => s.id === 'creditExpires')?.count
  if (at === undefined || (nowMs / 1000 - at <= CREDIT_TTL && !(expires <= nowMs / 1000))) return
  item.balances = item.balances.filter(b => b.id !== 'openai-credit')
  item.stats = [...item.stats.filter(s => !['creditAt', 'creditExpires'].includes(s.id)), { id: 'creditUnavailable', flag: true }]
}

// Add finite API amounts at a common decimal scale. Rounding each bucket to
// cents loses real headroom; ordinary binary addition can miss an exact cap.
function costAccumulator() {
  let units = 0n
  let exponent = 0
  return {
    add(value) {
      const [mantissa, power = '0'] = String(value).split('e')
      const [whole, fraction = ''] = mantissa.split('.')
      const scale = Number(power) - fraction.length
      if (scale < exponent) {
        units *= 10n ** BigInt(exponent - scale)
        exponent = scale
      }
      units += BigInt(whole + fraction) * 10n ** BigInt(scale - exponent)
    },
    value() { return Number(`${units}e${exponent}`) },
  }
}

/** Query OpenAI API organization costs (regular API keys usually need api.usage.read admin scope). */
export async function queryOpenAIApi(provider, { apiKey, fetchImpl, timeoutMs, signal, now = () => Date.now() } = {}) {
  const nowMs = now()
  const result = baseProviderResult(provider, nowMs)
  const trimmedKey = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!trimmedKey) {
    result.code = 'MISSING_CREDENTIAL'
    const refName = provider.usageKeyEnv || provider.apiKeyEnv
    result.error = refName
      ? `API key ${refName} is not configured in DSH credentials.`
      : `No apiKeyEnv configured for provider "${provider.id}".`
    return result
  }

  let apiBase = OPENAI_API_DEFAULT_BASE
  if (provider.baseURL) {
    try {
      const parsed = new URL(provider.baseURL)
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        apiBase = parsed.toString().replace(/\/+$/, '')
      }
    } catch { /* default */ }
  }
  const nowDate = new Date(nowMs)
  const monthStartMs = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), 1)
  const nextMonthMs = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth() + 1, 1)
  const day = 86_400_000
  const firstDay = Math.floor(nowMs / day) * day - 29 * day
  const startTime = Math.min(firstDay, monthStartMs) / 1000
  const costsUrl = `${apiBase}/organization/costs?start_time=${startTime}&bucket_width=1d&limit=31`
  const spendLimitUrl = `${apiBase}/organization/spend_limit`
  const headers = {
    Authorization: `Bearer ${trimmedKey}`,
    Accept: 'application/json',
    'User-Agent': USER_AGENT,
  }
  const [res, limitRes] = await Promise.all([
    httpRequest(costsUrl, { headers, timeoutMs, signal, fetchImpl, secret: trimmedKey }),
    httpRequest(spendLimitUrl, { headers, timeoutMs, signal, fetchImpl, secret: trimmedKey }),
  ])

  if (!res.ok) {
    result.statusCode = res.status ?? null
    result.code = res.code || (res.status === 401 ? 'UNAUTHORIZED' : res.status === 403 ? 'NO_PERMISSION' : statusCodeToErrorCode(res.status))
    const detail = redactSecret(apiErrorMessage(res.json), trimmedKey)
    result.error = res.error || genericHttpErrorMessage('OpenAI API organization costs', res.status, detail)
    return result
  }

  result.statusCode = res.status
  if (!res.json || typeof res.json !== 'object' || !Array.isArray(res.json.data)) {
    result.code = 'INVALID_RESPONSE'
    result.error = 'OpenAI API organization costs response is not a valid JSON page.'
    return result
  }
  if (res.json.has_more === true) {
    result.code = 'INVALID_RESPONSE'
    result.error = 'Incomplete organization costs page.'
    return result
  }
  const rollingCost = costAccumulator()
  const monthlyCost = costAccumulator()
  let costCurrency
  const invalidCosts = () => ({ ...result, code: 'INVALID_RESPONSE', error: 'Invalid or inconsistent organization cost rows.' })
  for (const bucket of res.json.data) {
    if (!Array.isArray(bucket?.results)) return invalidCosts()
    const start = parseFiniteNumber(bucket.start_time)
    const inRolling = start === null || start * 1000 >= firstDay
    const inMonth = start === null || start * 1000 >= monthStartMs
    for (const row of bucket.results) {
      const amount = parseFiniteNumber(row?.amount?.value)
      const unit = String(row?.amount?.currency ?? 'USD').trim().toUpperCase()
      if (amount === null || !/^[A-Z]{3}$/.test(unit) || (costCurrency && costCurrency !== unit)) return invalidCosts()
      costCurrency = unit
      if (inRolling) rollingCost.add(amount)
      if (inMonth) monthlyCost.add(amount)
    }
  }
  const totalUsd = rollingCost.value()
  const monthSpendUsd = monthlyCost.value()
  if (!Number.isFinite(totalUsd) || !Number.isFinite(monthSpendUsd)) return invalidCosts()
  const currency = costCurrency || 'USD'
  // Apply monetary precision only to display values, not quota decisions.
  result.stats.push({ id: 'spend30d', amount: roundMoney(totalUsd), currency })
  result.stats.push({ id: 'monthlySpend', amount: roundMoney(monthSpendUsd), currency })

  let limitUsd = null
  let enforcementStatus = null
  let limitCurrency = currency
  if (limitRes.ok && limitRes.json && typeof limitRes.json === 'object' && limitRes.json.object === 'organization.spend_limit') {
    const cents = parseFiniteNumber(limitRes.json.threshold_amount)
    if (cents !== null && cents >= 0) limitUsd = roundMoney(cents / 100)
    if (typeof limitRes.json.currency === 'string' && limitRes.json.currency.trim() !== '') {
      limitCurrency = limitRes.json.currency.trim().toUpperCase()
    }
    if (typeof limitRes.json.enforcement?.status === 'string' && limitRes.json.enforcement.status.trim() !== '') {
      enforcementStatus = limitRes.json.enforcement.status.trim().toLowerCase()
    }
  }
  if (limitUsd !== null && limitUsd > 0 && enforcementStatus === 'enforcing') {
    result.stats.push({ id: 'monthlyLimit', amount: limitUsd, currency: limitCurrency })
    if (limitCurrency === currency) {
      const remaining = roundMoney(Math.max(0, limitUsd - monthSpendUsd))
      result.stats.push({ id: 'monthlyRemaining', amount: remaining, currency: limitCurrency })
      if (monthSpendUsd > limitUsd) {
        result.stats.push({ id: 'monthlyOverage', amount: roundMoney(monthSpendUsd - limitUsd), currency: limitCurrency })
      }
      const percent = usagePercent((monthSpendUsd / limitUsd) * 100)
      result.meters.push({
        id: 'openai-monthly-limit',
        labelKey: 'monthlyLimit',
        percent,
        status: monthSpendUsd >= limitUsd ? 'rate-limited' : 'ok',
        resetsAt: new Date(nextMonthMs).toISOString(),
      })
    }
  } else if (limitUsd !== null && enforcementStatus === 'inactive') {
    result.stats.push({ id: 'spendLimitInactive', flag: true })
  }

  result.ok = true
  result.code = null
  return result
}

const LOCAL_METRIC_NAMES = new Set([
  'black_gpu_exporter_success',
  'black_gpu_sample_timestamp_seconds',
  'black_gpu_memory_total_bytes',
  'black_gpu_memory_used_bytes',
  'black_gpu_utilization_percent',
  'black_gpu_temperature_celsius',
  'black_gpu_power_watts',
  'black_gpu_power_cap_watts',
  'black_gpu_memory_component_bytes',
  'nvidia_smi_memory_used_bytes',
  'nvidia_smi_memory_total_bytes',
  'nvidia_smi_utilization_gpu_ratio',
  'nvidia_smi_temperature_gpu',
  'nvidia_smi_power_draw_watts',
  'nvidia_smi_power_limit_watts',
  'DCGM_FI_DEV_FB_USED',
  'DCGM_FI_DEV_FB_FREE',
  'DCGM_FI_DEV_FB_TOTAL',
  'DCGM_FI_DEV_GPU_UTIL',
  'DCGM_FI_DEV_GPU_TEMP',
  'DCGM_FI_DEV_POWER_USAGE',
  'DCGM_FI_DEV_POWER_MGMT_LIMIT',
  'node_memory_MemTotal_bytes',
  'node_memory_MemAvailable_bytes',
  'node_memory_MemFree_bytes',
  'node_load1',
  'node_load5',
  'node_load15',
  'node_uname_info',
])

function parsePrometheusLabels(raw) {
  const labels = Object.create(null)
  if (!raw) return labels
  const re = /([A-Za-z_][A-Za-z0-9_]*)="((?:\\.|[^"\\])*)"/g
  let match
  while ((match = re.exec(raw)) !== null) {
    const key = match[1]
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue
    labels[key] = match[2].replace(/\\([\\n"])/g, (_, ch) => (ch === 'n' ? '\n' : ch))
  }
  return labels
}

function splitPrometheusLine(line) {
  const brace = line.indexOf('{')
  let name
  let labelsRaw = ''
  let rest
  if (brace === -1) {
    const space = line.search(/\s/)
    if (space <= 0) return null
    name = line.slice(0, space)
    rest = line.slice(space + 1).trim()
  } else {
    name = line.slice(0, brace).trim()
    let quoted = false
    let escaped = false
    let close = -1
    for (let i = brace + 1; i < line.length; i += 1) {
      const ch = line[i]
      if (escaped) { escaped = false; continue }
      if (quoted && ch === '\\') { escaped = true; continue }
      if (ch === '"') { quoted = !quoted; continue }
      if (ch === '}' && !quoted) { close = i; break }
    }
    if (close < 0) return null
    labelsRaw = line.slice(brace + 1, close)
    rest = line.slice(close + 1).trim()
  }
  if (!rest) return null
  const space = rest.search(/\s/)
  const valueText = space === -1 ? rest : rest.slice(0, space)
  const value = parseFiniteNumber(valueText)
  if (value === null) return null
  return { name, labels: parsePrometheusLabels(labelsRaw), value }
}

/**
 * Parse Prometheus node_exporter / GPU exporter output. Supports the custom
 * `black_gpu_*` metrics, NVIDIA DCGM (`DCGM_FI_DEV_*`) and `nvidia_smi_*`
 * exporters, plus standard node_exporter host RAM, load and nodename.
 */
export function parseNodeExporterServerMetrics(text, { metricsUrl = '', nowMs = Date.now() } = {}) {
  if (typeof text !== 'string' || text.trim() === '') {
    throw new Error('node_exporter returned an empty response')
  }
  let host = ''
  try { host = new URL(metricsUrl).hostname } catch { /* optional */ }

  const gpus = new Map()
  const loadedModelBytes = new Map()
  let nodename = null
  let memTotal = null
  let memAvailable = null
  let memFree = null
  let load1 = null
  let load5 = null
  let load15 = null
  let sampleTs = null
  let exporterSuccess = null

  const nonEmptyLabel = (labelsObj, keys) => {
    for (const key of keys) {
      if (!Object.hasOwn(labelsObj, key)) continue
      const value = labelsObj[key]
      if (typeof value === 'string' && value.trim() !== '') return value.trim()
    }
    return null
  }
  const ensureGpu = (labels) => {
    // Identity must be stable across all metric lines of one GPU. Without an
    // index label, use UUID/name, and for completely unlabeled exporters treat
    // every line as the same default GPU instead of inventing a new GPU per metric.
    const explicitIndex = nonEmptyLabel(labels, ['gpu', 'index', 'device'])
    const identity = explicitIndex
      ?? nonEmptyLabel(labels, ['uuid', 'UUID', 'name', 'modelName', 'model'])
      ?? '0'
    const index = String(identity)
    let gpu = gpus.get(index)
    if (!gpu) {
      if (gpus.size >= MAX_PARSED_GPUS) return null
      const name = nonEmptyLabel(labels, ['name', 'modelName', 'model', 'device', 'UUID', 'uuid'])
      gpu = { index, name: name || 'GPU' }
      gpus.set(index, gpu)
    }
    const uuid = nonEmptyLabel(labels, ['uuid', 'UUID'])
    if (uuid) gpu.uuid = uuid
    return gpu
  }

  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    // Cheap prefilter before parsing labels: only a handful of relevant metric names.
    const prefixEnd = line.search(/[\s{]/)
    const metricName = prefixEnd > 0 ? line.slice(0, prefixEnd) : ''
    if (!LOCAL_METRIC_NAMES.has(metricName)) continue
    const parsed = splitPrometheusLine(line)
    if (!parsed) continue
    const { labels, value } = parsed
    const setGpuField = (field, nextValue) => {
      const gpu = ensureGpu(labels)
      if (gpu) gpu[field] = nextValue
    }
    switch (metricName) {
      case 'black_gpu_exporter_success': exporterSuccess = value; break
      case 'black_gpu_sample_timestamp_seconds': if (value > 0) sampleTs = value; break
      case 'black_gpu_memory_total_bytes': if (value >= 0) setGpuField('memoryTotalBytes', value); break
      case 'black_gpu_memory_used_bytes': if (value >= 0) setGpuField('memoryUsedBytes', value); break
      case 'black_gpu_utilization_percent': setGpuField('utilizationPercent', Math.max(0, Math.min(100, value))); break
      case 'black_gpu_temperature_celsius': if (value >= -100 && value <= 300) setGpuField('temperatureC', value); break
      case 'black_gpu_power_watts': if (value >= 0) setGpuField('powerWatts', value); break
      case 'black_gpu_power_cap_watts': if (value >= 0) setGpuField('powerCapWatts', value); break
      case 'black_gpu_memory_component_bytes':
        if (value > 0 && typeof labels.component === 'string' && labels.component.trim() !== '') {
          const component = labels.component.trim()
          if (loadedModelBytes.has(component) || loadedModelBytes.size < MAX_LOADED_MODELS) {
            loadedModelBytes.set(component, (loadedModelBytes.get(component) || 0) + value)
          }
        }
        break
      case 'nvidia_smi_memory_used_bytes': if (value >= 0) setGpuField('memoryUsedBytes', value); break
      case 'nvidia_smi_memory_total_bytes': if (value >= 0) setGpuField('memoryTotalBytes', value); break
      case 'nvidia_smi_utilization_gpu_ratio': setGpuField('utilizationPercent', Math.max(0, Math.min(100, value * 100))); break
      case 'nvidia_smi_temperature_gpu': if (value >= -100 && value <= 300) setGpuField('temperatureC', value); break
      case 'nvidia_smi_power_draw_watts': if (value >= 0) setGpuField('powerWatts', value); break
      case 'nvidia_smi_power_limit_watts': if (value >= 0) setGpuField('powerCapWatts', value); break
      case 'DCGM_FI_DEV_FB_USED': if (value >= 0) setGpuField('_fbUsedMiB', value); break
      case 'DCGM_FI_DEV_FB_FREE': if (value >= 0) setGpuField('_fbFreeMiB', value); break
      case 'DCGM_FI_DEV_FB_TOTAL': if (value >= 0) setGpuField('_fbTotalMiB', value); break
      case 'DCGM_FI_DEV_GPU_UTIL': setGpuField('utilizationPercent', Math.max(0, Math.min(100, value))); break
      case 'DCGM_FI_DEV_GPU_TEMP': if (value >= -100 && value <= 300) setGpuField('temperatureC', value); break
      case 'DCGM_FI_DEV_POWER_USAGE': if (value >= 0) setGpuField('powerWatts', value); break
      case 'DCGM_FI_DEV_POWER_MGMT_LIMIT': if (value >= 0) setGpuField('powerCapWatts', value); break
      case 'node_memory_MemTotal_bytes': if (value > 0) memTotal = value; break
      case 'node_memory_MemAvailable_bytes': if (value >= 0) memAvailable = value; break
      case 'node_memory_MemFree_bytes': if (value >= 0) memFree = value; break
      case 'node_load1': if (value >= 0) load1 = value; break
      case 'node_load5': if (value >= 0) load5 = value; break
      case 'node_load15': if (value >= 0) load15 = value; break
      case 'node_uname_info': if (typeof labels.nodename === 'string' && labels.nodename.trim() !== '') nodename = labels.nodename.trim(); break
      default: break
    }
  }

  const MIB = 1024 * 1024
  const gpuList = [...gpus.values()].map((gpu) => {
    if (!Number.isFinite(gpu.memoryUsedBytes) && Number.isFinite(gpu._fbUsedMiB)) {
      gpu.memoryUsedBytes = gpu._fbUsedMiB * MIB
    }
    if (!Number.isFinite(gpu.memoryTotalBytes)) {
      if (Number.isFinite(gpu._fbTotalMiB)) gpu.memoryTotalBytes = gpu._fbTotalMiB * MIB
      else if (Number.isFinite(gpu._fbUsedMiB) && Number.isFinite(gpu._fbFreeMiB)) {
        gpu.memoryTotalBytes = (gpu._fbUsedMiB + gpu._fbFreeMiB) * MIB
      }
    }
    delete gpu._fbUsedMiB
    delete gpu._fbFreeMiB
    delete gpu._fbTotalMiB
    if (Number.isFinite(gpu.memoryUsedBytes) && Number.isFinite(gpu.memoryTotalBytes) && gpu.memoryTotalBytes > 0) {
      gpu.memoryPercent = Math.max(0, Math.min(100, Math.round((gpu.memoryUsedBytes / gpu.memoryTotalBytes) * 100)))
    }
    return gpu
  }).sort((a, b) => {
    const na = Number(a.index)
    const nb = Number(b.index)
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb
    return String(a.index).localeCompare(String(b.index), undefined, { numeric: true })
  })

  const server = {
    name: nodename || host || 'local server',
    host: host || '',
    gpus: gpuList,
    // Largest GPU allocation first: the first entry is the active/primary model shown in the UI.
    loadedModels: [...loadedModelBytes.entries()]
      .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]))
      .map(([name]) => name),
  }
  if (Number.isFinite(sampleTs) && sampleTs > 0) {
    const sampled = isoFromMs(sampleTs * 1000)
    if (sampled) server.sampledAt = sampled
  }
  if (exporterSuccess !== null) server.exporterOk = exporterSuccess === 1
  if (Number.isFinite(memTotal) && memTotal > 0) {
    const available = Number.isFinite(memAvailable) ? memAvailable : (Number.isFinite(memFree) ? memFree : null)
    const totalBytes = memTotal
    const availableBytes = available !== null ? Math.max(0, available) : null
    const usedBytes = availableBytes !== null ? Math.max(0, totalBytes - availableBytes) : null
    server.ram = {
      totalBytes,
      ...(availableBytes !== null ? { availableBytes, usedBytes, percent: Math.max(0, Math.min(100, Math.round((usedBytes / totalBytes) * 100))) } : {}),
      ...(Number.isFinite(memFree) ? { freeBytes: memFree } : {}),
    }
  }
  const loads = {}
  if (load1 !== null) loads.load1 = load1
  if (load5 !== null) loads.load5 = load5
  if (load15 !== null) loads.load15 = load15
  if (Object.keys(loads).length > 0) server.load = loads

  if (server.gpus.length === 0 && !server.ram) {
    throw new Error('Prometheus metrics response contains neither GPU nor host memory metrics.')
  }
  return server
}

/** Query a local provider's server metrics from node_exporter (no API quota exists locally). */
export async function queryLocal(provider, { fetchImpl, fetchMetrics, timeoutMs, signal, now = () => Date.now() } = {}) {
  const result = baseProviderResult(provider, now())
  result.ok = true
  if (!provider.metricsUrl) return result
  const res = typeof fetchMetrics === 'function'
    ? await fetchMetrics(provider.metricsUrl, { timeoutMs, signal })
    : await httpRequest(provider.metricsUrl, {
        headers: { Accept: 'text/plain, */*', 'User-Agent': USER_AGENT },
        timeoutMs, signal, fetchImpl, maxBytes: MAX_METRICS_RESPONSE_BYTES,
      })
  if (!res.ok || typeof res.text !== 'string' || res.text.trim() === '') {
    result.statusCode = res.status ?? null
    result.code = res.code || 'METRICS_UNAVAILABLE'
    const detail = redactSecret(apiErrorMessage(res.json), '')
    result.serverError = redactSecret(
      res.error || genericHttpErrorMessage('Local metrics', res.status, detail),
      '',
    )
    return result
  }
  try {
    result.server = parseNodeExporterServerMetrics(res.text, { metricsUrl: provider.metricsUrl, nowMs: now() })
    result.statusCode = res.status
  } catch (error) {
    result.statusCode = res.status
    result.code = 'METRICS_UNAVAILABLE'
    result.serverError = error instanceof Error ? error.message : String(error)
  }
  return result
}

// LiteLLM resolves the caller's own virtual key from Authorization. Never put a key
// in a URL or copy the key record (which may include credentials and metadata).
function liteLLMInfoUrl(baseURL) {
  try {
    const url = new URL(baseURL)
    if (url.username || url.password || url.search || url.hash) return null
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalUrl(baseURL))) return null
    const prefix = url.pathname.replace(/\/+$/, '').replace(/\/v1$/i, '')
    url.pathname = `${prefix}/key/info`
    return url.href
  } catch { return null }
}

// Several llm-pi-ai entries can describe the same LiteLLM virtual key (for
// example one entry per reasoning effort). They share one usage reading and
// belong to one card; providerIds keeps filters and settings lookups working.
// A local, explicit reporting map. Only built-in subscription endpoints are allowed.
export function usageAccounts(found, accounts, allowlist) {
  if (!Array.isArray(accounts)) return found
  const byId = new Map(found.map(p => [p.id, p]))
  const replaced = new Set()
  for (const row of accounts) {
    if (!row || typeof row.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/i.test(row.id)) continue
    const existing = byId.get(row.id)
    const payment = typeof row.nextPaymentAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.nextPaymentAt)
      && isoFromDateString(row.nextPaymentAt)?.startsWith(row.nextPaymentAt) ? row.nextPaymentAt : undefined
    // A monitor is bound to a known gateway but never handles model requests.
    // Copy only credential references; destinations come from the built-in adapters.
    if (row.monitorOnly === true) {
      if (Array.isArray(allowlist) && allowlist.length && !allowlist.some(id => typeof id === 'string' && id.trim() === row.id)) continue
      if (existing || !['openrouter', 'routerai', 'openai-api'].includes(row.kind)) continue
      const endpoint = liteLLMInfoUrl(row.proxy)
      if (!endpoint || !found.some(p => p.kind === 'litellm' && liteLLMInfoUrl(p.baseURL) === endpoint)) continue
      const ref = key => typeof key === 'string' && /^[A-Z_][A-Z_0-9]+$/.test(key) ? key : undefined
      const apiKeyEnv = ref(row.apiKeyEnv)
      if (!apiKeyEnv) continue
      byId.set(row.id, { id: row.id, displayName: String(row.displayName || row.id), kind: row.kind, apiKeyEnv,
        managementKeyEnv: row.kind === 'openrouter' ? ref(row.managementKeyEnv) : undefined,
        creditSource: row.kind === 'openai-api' ? row.creditSource : undefined,
        usageKeyEnv: row.kind === 'openai-api' ? ref(row.usageKeyEnv) : undefined })
      continue
    }
    if (!row.routes && existing) {
      if (existing.kind === 'openai-api' && row.creditSource) existing.creditSource = row.creditSource
      if (payment) byId.set(row.id, { ...existing, nextPaymentAt: payment })
      continue
    }
    if (!Array.isArray(row.routes) || !['opencode-go', 'nanogpt', 'local'].includes(row.kind)) continue
    const endpoint = liteLLMInfoUrl(row.proxy)
    if (!endpoint) continue
    const routes = found.filter(p => p.kind === 'litellm' && row.routes.includes(p.id) && liteLLMInfoUrl(p.baseURL) === endpoint)
    if (!routes.length) continue
    if (existing && (existing.kind !== row.kind || (row.kind === 'local' ? existing.metricsUrl !== routes[0].metricsUrl : existing.apiKeyEnv !== row.apiKeyEnv))) continue
    if (row.kind !== 'local' && (typeof row.apiKeyEnv !== 'string' || !/^[A-Z_][A-Z_0-9]+$/.test(row.apiKeyEnv))) continue
    const account = existing || {
      id: row.id, kind: row.kind, displayName: String(row.displayName || row.id),
      ...(row.kind === 'local' ? { metricsUrl: routes[0].metricsUrl } : { apiKeyEnv: row.apiKeyEnv }),
      ...(row.kind === 'opencode-go' ? { usageUrl: DEFAULT_USAGE_URL, planUrl: OPENCODE_GO_DEFAULT_STATUS_URL } : {}),
    }
    const aliases = routes.map(p => p.id)
    byId.set(row.id, { ...account, nextPaymentAt: payment ?? account.nextPaymentAt, providerIds: [...new Set([...(account.providerIds || [row.id]), ...aliases])] })
    for (const alias of aliases) replaced.add(alias)
  }
  return [...byId.values()].filter(p => !replaced.has(p.id))
}

function groupSnapshotProviders(providers) {
  const grouped = []
  const byKey = new Map()
  for (const provider of providers) {
    if (provider.kind !== 'litellm') {
      grouped.push(provider)
      continue
    }
    const infoUrl = liteLLMInfoUrl(provider.baseURL)
    const credential = typeof provider.apiKeyEnv === 'string' ? provider.apiKeyEnv.trim() : ''
    const key = infoUrl && credential ? `${infoUrl}\0${credential}\0${provider.metricsUrl || ''}` : null
    if (!key) {
      grouped.push({ ...provider, providerIds: [provider.id] })
      continue
    }
    const existing = byKey.get(key)
    if (existing) {
      existing.providerIds.push(provider.id)
      continue
    }
    const entry = { ...provider, providerIds: [provider.id] }
    byKey.set(key, entry)
    grouped.push(entry)
  }
  return grouped
}

async function readLiteLLMKey(provider, { apiKey, fetchImpl, timeoutMs, signal, now = () => Date.now() }) {
  const result = baseProviderResult(provider, now())
  const fail = (code, error) => ({ ...result, code, error })
  const url = liteLLMInfoUrl(provider.baseURL)
  if (!url) return fail('INVALID_URL', 'LiteLLM requires HTTPS or local HTTP without URL credentials or query parameters.')
  const key = typeof apiKey === 'string' ? apiKey.trim() : ''
  if (!key) return fail('MISSING_CREDENTIAL', 'LiteLLM virtual key is not configured.')
  const request = (target) => httpRequest(target, {
    headers: { Authorization: `Bearer ${key}`, Accept: 'application/json', 'User-Agent': USER_AGENT },
    redirect: 'error', timeoutMs, signal, fetchImpl, secret: key,
  })
  const response = await request(url)
  result.statusCode = response.status ?? null
  // Inference-only proxies may deliberately hide management routes. A catalog
  // says which models are visible, not what the caller has spent or can afford.
  if (response.status === 404 && !signal?.aborted) {
    const catalog = await request(new URL('../v1/models', url).href)
    result.statusCode = catalog.status ?? null
    if (!catalog.ok) {
      return fail(catalog.code || statusCodeToErrorCode(catalog.status), 'LiteLLM model catalog unavailable.')
    }
    const entries = catalog.json?.data
    if (!Array.isArray(entries)) return fail('INVALID_RESPONSE', 'Invalid LiteLLM model catalog.')
    const ids = new Set(entries.map(m => typeof m?.id === 'string' ? m.id.trim() : '').filter(Boolean))
    if (entries.length && !ids.size) return fail('INVALID_RESPONSE', 'Missing LiteLLM model identifiers.')
    result.stats.push({ id: 'modelCount', count: ids.size }, { id: 'keyBudgetUnavailable', flag: true })
    result.ok = true
    return result
  }
  if (!response.ok) {
    const code = response.code || statusCodeToErrorCode(response.status)
    return fail(code, response.status ? `LiteLLM key info failed (HTTP ${response.status}).` : 'LiteLLM key info unavailable.')
  }
  const info = response.json?.info
  const invalid = () => fail('INVALID_RESPONSE', 'LiteLLM returned no usable key usage fields.')
  if (!info || typeof info !== 'object' || Array.isArray(info)) return invalid()
  const spend = parseFiniteNumber(info.spend)
  const budget = parseFiniteNumber(info.max_budget)
  const money = (id, amount) => result.stats.push({ id, amount, currency: 'USD' })
  if (spend !== null && spend >= 0) money('keySpend', spend)
  if (info.max_budget === null) result.stats.push({ id: 'keyUnlimited', flag: true })
  if (budget !== null && budget >= 0) {
    money('keyBudget', budget)
    if (spend !== null && spend >= 0) {
      money(spend > budget ? 'keyOverage' : 'keyRemaining', Math.abs(budget - spend))
      if (budget > 0) {
        const reached = spend >= budget
        result.meters.push({
          id: 'litellm-budget', labelKey: 'keyBudget',
          percent: reached ? 100 : Math.min(99, Math.round(100 * (spend / budget))),
          status: reached ? 'rate-limited' : 'ok', resetsAt: isoFromDateString(info.budget_reset_at),
        })
      }
    }
  }
  for (const [field, id] of [['rpm_limit', 'rpmLimit'], ['tpm_limit', 'tpmLimit']]) {
    const count = parseFiniteNumber(info[field])
    if (Number.isSafeInteger(count) && count >= 0) result.stats.push({ id, count })
  }
  if (info.blocked === true) result.stats.push({ id: 'keyBlocked', flag: true })
  if (!result.stats.length) return invalid()
  result.ok = true
  return result
}

function withMetrics(key, metrics, expected) {
  if (metrics?.server) return { ...key, server: metrics.server }
  if (metrics?.serverError || (!metrics && expected)) return { ...key, serverError: 'Server metrics unavailable.' }
  return key
}

export async function queryLiteLLM(provider, options = {}) {
  const progress = options.liteProgress || {}
  // Do not serialize the independent exporter behind credential resolution.
  const keyTask = async () => {
    let apiKey = options.apiKey
    if (provider.apiKeyEnv && options.resolveCredential) {
      try { apiKey = await options.resolveCredential(provider.apiKeyEnv) } catch { /* missing key */ }
    }
    progress.key = await readLiteLLMKey(provider, { ...options, apiKey })
  }
  const metricsTask = async () => { progress.metrics = await queryLocal(provider, options) }
  await Promise.all([keyTask(), metricsTask()])
  return withMetrics(progress.key, progress.metrics, provider.metricsUrl)
}

/** Route a classified provider to its adapter. */
export async function queryProvider(provider, {
  resolveCredential,
  resolveCodexGrant,
  resolveAntigravityAccount,
  antigravityUserAgent,
  fetchMetrics,
  liteProgress,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  signal,
  now = () => Date.now(),
} = {}) {
  const common = { fetchImpl, timeoutMs, signal, now }
  try {
    if (provider.kind === 'opencode-go') {
      const apiKey = provider.apiKeyEnv && resolveCredential ? await resolveCredential(provider.apiKeyEnv) : undefined
      return await queryOpenCodeGo(provider, { ...common, apiKey })
    }
    if (provider.kind === 'nanogpt') {
      const apiKey = provider.apiKeyEnv && resolveCredential ? await resolveCredential(provider.apiKeyEnv) : undefined
      return await queryNanoGpt(provider, { ...common, apiKey })
    }
    if (provider.kind === 'openai-codex') {
      const grant = typeof resolveCodexGrant === 'function' ? await resolveCodexGrant(provider) : undefined
      return await queryCodex(provider, { ...common, grant })
    }
    if (provider.kind === 'routerai') {
      const apiKey = provider.apiKeyEnv && resolveCredential ? await resolveCredential(provider.apiKeyEnv) : undefined
      return await queryRouterAi(provider, { ...common, apiKey })
    }
    if (provider.kind === 'openrouter') {
      const apiKey = provider.apiKeyEnv && resolveCredential ? await resolveCredential(provider.apiKeyEnv) : undefined
      const managementKey = provider.managementKeyEnv && resolveCredential
        ? await resolveCredential(provider.managementKeyEnv)
        : undefined
      return await queryOpenRouter(provider, { ...common, apiKey, managementKey })
    }
    if (provider.kind === 'antigravity') {
      const account = typeof resolveAntigravityAccount === 'function' ? await resolveAntigravityAccount(provider) : undefined
      return await queryAntigravity(provider, { ...common, account, userAgent: antigravityUserAgent })
    }
    if (provider.kind === 'openai-api') {
      // Organization usage/costs need an Admin API key with api.usage.read;
      // keep it separate from the regular inference key when both are configured.
      let apiKey = provider.usageKeyEnv && resolveCredential
        ? await resolveCredential(provider.usageKeyEnv)
        : undefined
      if (!apiKey && provider.apiKeyEnv && resolveCredential) {
        apiKey = await resolveCredential(provider.apiKeyEnv)
      }
      const [result, credit] = await Promise.all([
        queryOpenAIApi(provider, { ...common, apiKey }),
        readCredit(provider.creditSource, common),
      ])
      if (credit) {
        result.balances.push({ id: 'openai-credit', currency: 'USD', amount: credit.amount })
        result.stats.push({ id: 'creditAt', count: credit.at })
        if (credit.expires) result.stats.push({ id: 'creditExpires', count: credit.expires })
      } else if (provider.creditSource) {
        result.stats.push({ id: 'creditUnavailable', flag: true })
      }
      return result
    }
    if (provider.kind === 'litellm') {
      return await queryLiteLLM(provider, { ...common, resolveCredential, fetchMetrics, liteProgress })
    }
    if (provider.kind === 'local') return queryLocal(provider, { ...common, fetchMetrics })
    const result = baseProviderResult(provider, now())
    result.ok = true
    result.code = 'UNSUPPORTED_PROVIDER'
    return result
  } catch (error) {
    const result = baseProviderResult(provider, now())
    result.code = 'INTERNAL_ERROR'
    result.error = redactSecret(error instanceof Error ? error.message : String(error), '')
    return result
  }
}

/**
 * Create the cached, request-coalescing usage service shared by Host HTTP
 * routes, the slash command, and the agent tools.
 */
export function createUsageService({
  discover,
  resolveCredential,
  resolveCodexGrant,
  resolveAntigravityAccount,
  fetchImpl = globalThis.fetch,
  config = {},
  now = () => Date.now(),
}) {
  const cacheTtlMs = Number.isFinite(config.cacheTtlMs) && config.cacheTtlMs >= 0
    ? config.cacheTtlMs
    : DEFAULT_CACHE_TTL_MS
  const timeoutMs = Number.isFinite(config.timeoutMs) && config.timeoutMs > 0
    ? config.timeoutMs
    : DEFAULT_TIMEOUT_MS
  const minRefreshGapMs = Number.isFinite(config.minRefreshGapMs) && config.minRefreshGapMs >= 0
    ? config.minRefreshGapMs
    : MIN_REFRESH_GAP_MS
  const providerDeadlineMs = Number.isFinite(config.providerDeadlineMs) && config.providerDeadlineMs > 0
    ? config.providerDeadlineMs
    : Math.min(120_000, Math.max(250, timeoutMs * 2 + 250))

  /** @type {Map<string, { at: number, result: any }>} */
  const cache = new Map()
  /** @type {Map<string, { promise: Promise<any>, metricsUrl?: string, metricsTask?: Promise<any> }>} */
  const inFlight = new Map()
  /** @type {Map<string, any>} Last successful provider payload, used for stale-while-error. */
  const lastGood = new Map()
  /** @type {Map<string, Promise<any>>} Coalesces concurrent fetches for identical local metrics URLs. */
  const metricsInFlight = new Map()

  function cacheKey(provider) {
    return `${provider.id}\0${provider.kind}\0${provider.usageUrl ?? provider.baseURL ?? ''}\0${provider.apiKeyEnv ?? ''}\0${provider.metricsUrl ?? ''}\0${provider.usageKeyEnv ?? ''}\0${provider.managementKeyEnv ?? ''}\0${JSON.stringify(provider.creditSource || null)}`
  }

  function detachMetrics(request) {
    if (request.metricsTask && metricsInFlight.get(request.metricsUrl) === request.metricsTask) {
      metricsInFlight.delete(request.metricsUrl)
    }
  }

  function fetchMetricsCoalesced(metricsUrl, { timeoutMs: reqTimeoutMs }) {
    const existing = metricsInFlight.get(metricsUrl)
    if (existing) return existing
    const task = httpRequest(metricsUrl, {
      headers: { Accept: 'text/plain, */*', 'User-Agent': USER_AGENT },
      timeoutMs: reqTimeoutMs,
      fetchImpl,
      maxBytes: MAX_METRICS_RESPONSE_BYTES,
    }).finally(() => {
      if (metricsInFlight.get(metricsUrl) === task) metricsInFlight.delete(metricsUrl)
    })
    metricsInFlight.set(metricsUrl, task)
    return task
  }

  function providerFailure(provider, code, error) {
    const result = baseProviderResult(provider, now())
    result.code = code
    result.error = error
    return result
  }

  /** Preserve the last successful reading when a later refresh fails (stale-while-error). */
  function staleFallback(provider, result) {
    if (!result || result.stale || result.code === 'ABORTED') return result
    const previous = lastGood.get(cacheKey(provider))
    if (!previous) return result
    const hardFailure = !result.ok
    const localSoftFailure = provider.kind === 'local' && result.ok && Boolean(result.serverError) && !result.server
    if (!hardFailure && !localSoftFailure) return result
    const reason = hardFailure
      ? (result.error || 'Refresh failed')
      : (result.serverError || result.error || 'Server metrics unavailable')
    const code = hardFailure ? (result.code || 'HTTP_ERROR') : (result.code || 'METRICS_UNAVAILABLE')
    return {
      ...previous,
      ok: true,
      cached: false,
      stale: true,
      ...(provider.kind === 'openai-api' && provider.creditSource ? {
        // Reuse costs only. Credit belongs to this refresh, even on a costs error.
        balances: result.balances,
        stats: [
          ...previous.stats.filter(s => !['creditAt', 'creditExpires', 'creditUnavailable'].includes(s.id)),
          ...result.stats.filter(s => ['creditAt', 'creditExpires'].includes(s.id)),
          ...(result.balances.length ? [] : [{ id: 'creditUnavailable', flag: true }]),
        ],
      } : {}),
      ...(provider.kind === 'litellm' ? {
        server: result.server ?? previous.server,
        serverError: result.serverError,
      } : {}),
      staleCode: code,
      statusCode: result.statusCode ?? null,
      error: reason,
    }
  }

  async function readProviderSafely(provider, { refresh = false, signal } = {}) {
    if (signal?.aborted) return providerFailure(provider, 'ABORTED', 'Request was cancelled.')
    let abortListener = null
    let timer = null
    try {
      const work = readOne(provider, { refresh }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error)
        return providerFailure(provider, 'ADAPTER_ERROR', message)
      })
      const deadline = new Promise((resolve) => {
        timer = setTimeout(() => {
          resolve(providerFailure(provider, 'TIMEOUT', `Provider "${provider.id}" did not finish within ${providerDeadlineMs} ms.`))
        }, providerDeadlineMs)
      })
      const races = [work, deadline]
      if (signal) {
        const aborted = new Promise((resolve) => {
          abortListener = () => {
            resolve(providerFailure(provider, 'ABORTED', 'Request was cancelled.'))
          }
          signal.addEventListener('abort', abortListener, { once: true })
          if (signal.aborted) abortListener()
        })
        races.push(aborted)
      }
      const outcome = await Promise.race(races)
      return staleFallback(provider, outcome)
    } finally {
      if (timer !== null) clearTimeout(timer)
      if (signal && abortListener) signal.removeEventListener('abort', abortListener)
    }
  }

  async function readOne(provider, { refresh = false } = {}) {
    const key = cacheKey(provider)
    const currentNow = now()
    const cached = cache.get(key)

    if (cached && currentNow < cached.resetAt) {
      const age = currentNow - cached.at
      const hardFailure = !cached.result.ok && ['NO_PERMISSION', 'UNAUTHORIZED', 'MISSING_CREDENTIAL', 'FORBIDDEN'].includes(cached.result.code)
      const ttl = hardFailure ? Math.max(cacheTtlMs, cacheTtlMs * FAILURE_TTL_MULTIPLIER) : cacheTtlMs
      if (!refresh && age < ttl) {
        return { ...cached.result, cached: true }
      }
      if (refresh && age < minRefreshGapMs) {
        return { ...cached.result, cached: true }
      }
    }

    const existing = inFlight.get(key)
    if (existing) {
      const shared = await existing.promise
      return { ...shared, cached: false }
    }

    const request = { metricsUrl: provider.metricsUrl }
    const liteProgress = {}
    const internalController = new AbortController()
    let internalTimer = null
    request.promise = (async () => {
      try {
        const queryPromise = queryProvider(provider, {
          resolveCredential,
          resolveCodexGrant,
          resolveAntigravityAccount,
          antigravityUserAgent: config.antigravityUserAgent,
          liteProgress,
          fetchMetrics(url, options) {
            request.metricsTask = fetchMetricsCoalesced(url, options)
            return request.metricsTask
          },
          fetchImpl,
          timeoutMs,
          signal: internalController.signal,
          now,
        })
        const deadlinePromise = new Promise((resolve) => {
          internalTimer = setTimeout(() => {
            internalController.abort(new Error('Provider deadline exceeded'))
            detachMetrics(request)
            const failure = providerFailure(provider, 'TIMEOUT', `Provider "${provider.id}" did not finish within ${providerDeadlineMs} ms.`)
            resolve(provider.kind === 'litellm'
              ? withMetrics(liteProgress.key || failure, liteProgress.metrics, provider.metricsUrl)
              : failure)
          }, providerDeadlineMs)
        })
        const result = await Promise.race([queryPromise, deadlinePromise])
        let finalResult = result
        if (result.code !== 'ABORTED' && inFlight.get(key) === request) {
          const usable = result.ok && !result.stale && !(provider.kind === 'local' && result.serverError && !result.server)
          if (usable) {
            lastGood.set(key, result)
          } else {
            if (provider.kind === 'litellm' && result.server && lastGood.has(key)) {
              // Advance server data without changing the age of the last good key.
              lastGood.set(key, { ...lastGood.get(key), server: result.server })
            }
            finalResult = staleFallback(provider, result)
          }
          if (finalResult.code !== 'ABORTED') {
            // A request started before reset may finish after it. Expire only
            // this account and never retry a past deadline on every cache hit.
            let resetAt = Infinity
            // Stale fallback still carries the last confirmed future resets.
            for (const meter of finalResult.meters || []) {
              if (meter.status !== 'rate-limited' && !(meter.percent >= 100)) continue
              const at = Date.parse(meter.resetsAt)
              if (at > currentNow && at < resetAt) resetAt = at
            }
            cache.set(key, { at: now(), resetAt, result: finalResult })
          }
        }
        return finalResult
      } finally {
        if (internalTimer !== null) clearTimeout(internalTimer)
      }
    })()

    inFlight.set(key, request)
    try {
      const result = await request.promise
      return { ...result, cached: false }
    } finally {
      if (inFlight.get(key) === request) inFlight.delete(key)
    }
  }

  function selectSnapshotProviders(providerId) {
    const all = discover()
    const groups = groupSnapshotProviders(all)
    const requestedId = typeof providerId === 'string' ? providerId.trim() : ''
    const selected = requestedId !== ''
      ? groups.filter((p) => (p.providerIds || [p.id]).includes(requestedId))
      : groups
    return { all, selected }
  }

  async function readSnapshotProvider(provider, { refresh = false, signal } = {}) {
    try {
      const result = { ...await readProviderSafely(provider, { refresh, signal }) }
      if (provider.kind === 'openai-api') checkCreditAge(result, now())
      if (provider.nextPaymentAt && provider.nextPaymentAt >= new Date(now()).toLocaleDateString('sv-SE')) result.nextPaymentAt = provider.nextPaymentAt
      return provider.providerIds
        ? { ...result, providerIds: [...provider.providerIds] }
        : result
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const failure = providerFailure(provider, 'ADAPTER_ERROR', message)
      return provider.providerIds ? { ...failure, providerIds: [...provider.providerIds] } : failure
    }
  }

  function buildSnapshot(all, providers) {
    const fetchTimes = providers
      .map((provider) => Date.parse(provider.fetchedAt))
      .filter((value) => Number.isFinite(value))
    const fetchedAt = fetchTimes.length > 0
      ? new Date(Math.max(...fetchTimes)).toISOString()
      : new Date(now()).toISOString()
    return {
      fetchedAt,
      configuredIds: [...new Set(all.flatMap(p => p.providerIds || [p.id]))],
      providers,
    }
  }

  return {
    listConfigured() {
      return discover()
    },

    hasProvider(providerId) {
      if (typeof providerId !== 'string' || providerId === '') return false
      return discover().some(p => p.id === providerId || p.providerIds?.includes(providerId))
    },

    invalidate(providerId, { clearStale = true } = {}) {
      if (typeof providerId !== 'string' || providerId === '') {
        cache.clear()
        // Detach old in-flight work: existing callers still receive their own
        // result, but new callers start a fresh request with current credentials.
        inFlight.clear()
        metricsInFlight.clear()
        if (clearStale) lastGood.clear()
        return
      }
      const ids = new Set([providerId])
      try {
        for (const group of groupSnapshotProviders(discover())) {
          const groupIds = group.providerIds || [group.id]
          if (groupIds.includes(providerId)) {
            for (const id of groupIds) ids.add(id)
          }
        }
      } catch { /* keep the exact-id invalidation below */ }
      const prefixes = [...ids].map((id) => `${id}\0`)
      for (const key of [...cache.keys()]) {
        if (prefixes.some((prefix) => key.startsWith(prefix))) cache.delete(key)
      }
      for (const [key, request] of inFlight) {
        if (prefixes.some((prefix) => key.startsWith(prefix))) {
          detachMetrics(request)
          inFlight.delete(key)
        }
      }
      if (clearStale) {
        for (const key of [...lastGood.keys()]) {
          if (prefixes.some((prefix) => key.startsWith(prefix))) lastGood.delete(key)
        }
      }
    },

    async getSnapshot({ providerId, refresh = false, signal } = {}) {
      const { all, selected } = selectSnapshotProviders(providerId)
      const providers = await Promise.all(
        selected.map((provider) => readSnapshotProvider(provider, { refresh, signal })),
      )
      return buildSnapshot(all, providers)
    },

    async *streamSnapshot({ providerId, refresh = false, signal } = {}) {
      const { all, selected } = selectSnapshotProviders(providerId)
      yield {
        type: 'meta',
        configuredIds: [...new Set(all.flatMap(p => p.providerIds || [p.id]))],
        total: selected.length,
      }
      const tasks = selected.map((provider) => readSnapshotProvider(provider, { refresh, signal }))
      const pending = new Map(tasks.map((task, index) => [index, task.then((provider) => ({ index, provider }))]))
      const ordered = new Array(tasks.length)
      while (pending.size > 0) {
        const { index, provider } = await Promise.race(pending.values())
        pending.delete(index)
        ordered[index] = provider
        yield { type: 'provider', index, provider }
      }
      yield { type: 'done', ...buildSnapshot(all, ordered) }
    },
  }
}

// Share the client dictionaries, keeping report-only strings and the original
// English/Russian command wording separate from the compact UI labels.
const REPORT_TEXT = {
  en: {
    now: 'now', error: 'error', unknownError: 'unknown error', plan: 'Plan/status',
    spent: 'spent', localServer: 'Local server', shortDay: 'd', shortCredits: 'credits',
    missing: 'Provider with the specified id was not found.',
    notFound: 'Provider "{id}" not found.', configured: 'Configured', none: 'none',
    noProviders: 'No providers found in llm-pi-ai configuration.',
    rolling: '5h', weeklyInputTokens: 'Weekly (input tokens)', dailyInputTokens: 'Daily (input tokens)',
    limitFallback: 'limit', rateLimited: 'RATE-LIMITED', unlimited: 'unlimited', requestsShort: 'requests',
    statusActive: 'subscription active', statusInactive: 'subscription inactive', statusDisabled: 'key disabled',
    loadedModel: 'active model', gpuLoad: 'load', serverMetricsUnavailable: 'server metrics unavailable',
    localNoQuota: 'local server — no quota', unknownProvider: 'no usage source configured',
    staleData: 'showing last successful data; refresh failed', overLimit: 'Over spend limit',
    limitNotEnforced: 'Spend limit is not enforced',
  },
  ru: {
    now: 'сейчас', error: 'ошибка', unknownError: 'неизвестная ошибка', plan: 'Тариф/статус',
    spent: 'потрачено', localServer: 'Локальный сервер', shortDay: 'д', shortCredits: 'кред.',
    missing: 'Провайдер с указанным идентификатором не найден.',
    notFound: 'Провайдер «{id}» не найден.', configured: 'Настроены', none: 'нет',
    noProviders: 'Провайдеры не найдены в настройках llm-pi-ai.',
    rolling: '5ч', weeklyInputTokens: 'Неделя (входные токены)', dailyInputTokens: 'День (входные токены)',
    limitFallback: 'лимит', rateLimited: 'ЛИМИТ', unlimited: 'безлимит', requestsShort: 'запросов',
    statusActive: 'подписка активна', statusInactive: 'подписка неактивна', statusDisabled: 'ключ отключён',
    loadedModel: 'активная модель', gpuLoad: 'нагрузка', serverMetricsUnavailable: 'метрики сервера недоступны',
    localNoQuota: 'локальный сервер — квота не предусмотрена', unknownProvider: 'источник статистики не настроен',
    staleData: 'показаны последние успешные данные; обновление не удалось', overLimit: 'Перерасход сверх лимита',
    limitNotEnforced: 'Лимит расходов не применяется',
  },
  zh: {
    now: 'xiànzài', error: 'cuòwù', unknownError: 'wèizhī cuòwù', plan: 'Tàocān/zhuàngtài',
    spent: 'yǐ huāfèi', localServer: 'Běndì fúwùqì', missing: 'Wèi zhǎodào zhǐdìng de fúwùshāng.',
    notFound: 'Wèi zhǎodào fúwùshāng "{id}".', configured: 'Yǐ pèizhì', none: 'wú',
  },
  ja: {
    now: 'ima', error: 'erā', unknownError: 'fumei na erā', plan: 'Puran/jōtai',
    spent: 'shishutsugaku', localServer: 'Rōkaru sābā', missing: 'Shitei sareta purobaidā ga mitsukarimasen.',
    notFound: 'Purobaidā "{id}" ga mitsukarimasen.', configured: 'Settei-zumi', none: 'nashi',
  },
  de: {
    now: 'jetzt', error: 'Fehler', unknownError: 'unbekannter Fehler', plan: 'Tarif/Status',
    spent: 'ausgegeben', localServer: 'Lokaler Server', missing: 'Anbieter mit der angegebenen ID nicht gefunden.',
    notFound: 'Anbieter „{id}“ nicht gefunden.', configured: 'Konfiguriert', none: 'keine',
  },
  fr: {
    now: 'maintenant', error: 'erreur', unknownError: 'erreur inconnue', plan: 'Forfait/statut',
    spent: 'dépenses', localServer: 'Serveur local', missing: 'Aucun fournisseur ne correspond à cet identifiant.',
    notFound: 'Fournisseur « {id} » introuvable.', configured: 'Fournisseurs configurés', none: 'aucun',
  },
  es: {
    now: 'ahora', error: 'error', unknownError: 'error desconocido', plan: 'Plan/estado',
    spent: 'gasto', localServer: 'Servidor local', missing: 'No se encontró el proveedor indicado.',
    notFound: 'No se encontró el proveedor «{id}».', configured: 'Configurados', none: 'ninguno',
  },
  pt: {
    now: 'agora', error: 'erro', unknownError: 'erro desconhecido', plan: 'Plano/status',
    spent: 'gasto', localServer: 'Servidor local', missing: 'O provedor indicado não foi encontrado.',
    notFound: 'Provedor «{id}» não encontrado.', configured: 'Configurados', none: 'nenhum',
  },
}

export function reportLanguage(locale) {
  const [language] = String(locale).trim().toLowerCase().split(/[-_]/)
  return Object.hasOwn(REPORT_TEXT, language) ? language : 'en'
}

const reportDictionaries = new Map()
function reportText(locale) {
  const language = reportLanguage(locale)
  if (!reportDictionaries.has(language)) {
    const file = new URL(`../locale/${language}.json`, import.meta.url)
    const { ui } = JSON.parse(readFileSync(file, 'utf8'))
    reportDictionaries.set(language, { ...ui, ...REPORT_TEXT[language], language })
  }
  return reportDictionaries.get(language)
}

export function formatProviderNotFound(id, configuredIds, locale) {
  const text = reportText(locale)
  const message = text.notFound.replace('{id}', () => id)
  return `${message} ${text.configured}: ${configuredIds.join(', ') || text.none}.`
}

const HOUR_MS = 3_600_000
const CLOCK_WINDOW_MS = 36 * HOUR_MS

/** Format a positive millisecond duration into a compact countdown string. */
export function formatCountdown(resetsAtIso, nowMs = Date.now(), locale = 'ru') {
  if (!resetsAtIso) return null
  const target = Date.parse(resetsAtIso)
  if (!Number.isFinite(target)) return null
  const diffMs = target - nowMs
  const text = reportText(locale)
  if (diffMs <= 0) return text.now
  const space = text.language === 'en' || text.language === 'ru' ? '' : ' '
  const unit = (n, label) => `${n}${space}${label}`
  if (diffMs >= 24 * HOUR_MS) return unit(Math.round(diffMs / (24 * HOUR_MS)), text.shortDay)
  return unit(diffMs < HOUR_MS ? '<1' : Math.round(diffMs / HOUR_MS), text.shortHour)
}

/** Format a timestamp in local (or specified) timezone as concise day/time text. */
export function formatResetClock(resetsAtIso, { locale = 'ru', timeZone, nowMs = Date.now() } = {}) {
  if (!resetsAtIso) return null
  const date = new Date(resetsAtIso)
  if (!Number.isFinite(date.getTime())) return null
  try {
    const opts = {
      month: '2-digit',
      day: '2-digit',
      ...(date.getTime() - nowMs < CLOCK_WINDOW_MS
        ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { year: 'numeric' }),
      ...(timeZone ? { timeZone } : {}),
    }
    // Avoid locale-specific ideographic date separators in transliterated reports.
    const numericLocale = ['zh', 'ja'].includes(reportLanguage(locale)) ? 'sv-SE' : locale
    return new Intl.DateTimeFormat(numericLocale, opts).format(date)
  } catch {
    return resetsAtIso
  }
}

function formatMoneyText(currency, amount) {
  const n = parseFiniteNumber(amount)
  if (n === null) return String(amount ?? '')
  if (currency === 'USD') return `$${n.toFixed(2)}`
  if (currency === 'RUB') return `${n.toFixed(2)} ₽`
  return `${n.toFixed(2)} ${currency || ''}`.trim()
}

function formatBalanceText(balance, text) {
  if (balance.unlimited) return text.unlimited
  if (balance.currency === 'credits') {
    const n = parseFiniteNumber(balance.amount) ?? 0
    return `${n.toFixed(2)} ${text.shortCredits}`
  }
  return formatMoneyText(balance.currency, balance.amount)
}

const METER_KEYS = new Set([
  'rolling', 'weekly', 'monthly', 'daily', 'weeklyInputTokens', 'dailyInputTokens', 'monthlyLimit', 'keyBudget',
])

function meterLabelText(meter, text) {
  const base = METER_KEYS.has(meter.labelKey)
    ? text[meter.labelKey]
    : (meter.label || meter.labelKey || text.limitFallback)
  const group = meter.group ? localizeGroupName(meter.group, text) : ''
  return group ? `${group} / ${base}` : base
}

function formatGiBText(bytes) {
  const n = parseFiniteNumber(bytes)
  if (n === null) return '—'
  return (n / 1024 ** 3).toFixed(1)
}

function formatLoadNumber(value) {
  const n = parseFiniteNumber(value)
  return n !== null ? n.toFixed(2) : '—'
}

function formatLocalServerText(server, text) {
  const lines = []
  const serverName = server.name || server.host || 'server'
  const activeModel = Array.isArray(server.loadedModels) && typeof server.loadedModels[0] === 'string' && server.loadedModels[0].trim() !== ''
    ? server.loadedModels[0].trim()
    : ''
  const modelNote = activeModel
    ? ` · ${text.loadedModel}: ${activeModel}`
    : ''
  lines.push(`  - ${text.server}: ${serverName}${server.host && server.host !== server.name ? ` (${server.host})` : ''}${modelNote}`)
  if (server.ram && Number.isFinite(server.ram.totalBytes)) {
    const used = Number.isFinite(server.ram.usedBytes) ? `${formatGiBText(server.ram.usedBytes)} / ` : ''
    const percent = Number.isFinite(server.ram.percent) ? ` (${server.ram.percent}%)` : ''
    lines.push(`  - RAM: ${used}${formatGiBText(server.ram.totalBytes)} GiB${percent}`)
  }
  if (server.load) {
    lines.push(`  - ${text.loadAverage}: ${formatLoadNumber(server.load.load1)} / ${formatLoadNumber(server.load.load5)} / ${formatLoadNumber(server.load.load15)}`)
  }
  for (const gpu of server.gpus || []) {
    const parts = []
    if (Number.isFinite(gpu.memoryTotalBytes) && Number.isFinite(gpu.memoryUsedBytes)) {
      parts.push(`VRAM ${formatGiBText(gpu.memoryUsedBytes)} / ${formatGiBText(gpu.memoryTotalBytes)} GiB${Number.isFinite(gpu.memoryPercent) ? ` (${gpu.memoryPercent}%)` : ''}`)
    }
    if (Number.isFinite(gpu.utilizationPercent)) parts.push(`${text.gpuLoad} ${Math.round(gpu.utilizationPercent)}%`)
    if (Number.isFinite(gpu.temperatureC)) parts.push(`${Math.round(gpu.temperatureC)}°C`)
    if (Number.isFinite(gpu.powerWatts)) {
      const cap = Number.isFinite(gpu.powerCapWatts) ? ` / ${Math.round(gpu.powerCapWatts)}` : ''
      parts.push(`${gpu.powerWatts.toFixed(1)}${cap} W`)
    }
    lines.push(`  - GPU ${gpu.index} · ${gpu.name || 'GPU'}: ${parts.join(', ')}`)
  }
  return lines
}

function localizeGroupName(rawGroup, text) {
  if (typeof rawGroup !== 'string' || rawGroup.trim() === '') return rawGroup
  const normalized = rawGroup.trim()
  if (/^claude and gpt models$/i.test(normalized)) return text.groupClaudeGpt
  if (/^gemini( models)?$/i.test(normalized)) return text.groupGemini
  return rawGroup
}

function providerTitle(item, locale) {
  const name = item.displayName || item.id
  return item.displayName && item.displayName !== item.id
    ? `${name} (${item.id})`
    : item.id
}

function summarizeGeminiMeters(meters) {
  const list = (Array.isArray(meters) ? meters : []).filter((m) => m && m.labelKey === 'geminiModel')
  if (list.length === 0) return null
  let maxPercent = -1
  let rateLimited = false
  let earliestReset = null
  const models = []
  for (const meter of list) {
    const value = Number(meter.percent)
    const percent = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0
    const reset = typeof meter.resetsAt === 'string' && meter.resetsAt !== '' ? meter.resetsAt : null
    if (meter.status === 'rate-limited' || percent >= 100) rateLimited = true
    if (percent > maxPercent) {
      maxPercent = percent
      earliestReset = null
    }
    if (percent === maxPercent && reset) {
      const ms = Date.parse(reset)
      if (Number.isFinite(ms) && (!earliestReset || ms < earliestReset.ms)) earliestReset = { ms, iso: reset }
    }
    models.push({ label: meter.label || meter.id, percent, resetsAt: reset })
  }
  return {
    count: list.length,
    percent: Math.max(0, maxPercent),
    status: rateLimited ? 'rate-limited' : 'ok',
    resetsAt: earliestReset?.iso || null,
    models,
  }
}

const REPORT_ERRORS = {
  MISSING_CREDENTIAL: 'errorMissingCredential', INVALID_CREDENTIAL: 'errorInvalidCredential',
  NO_PERMISSION: 'errorNoPermission', FORBIDDEN: 'errorForbidden', UNAUTHORIZED: 'errorUnauthorized',
  TIMEOUT: 'errorTimeout', NETWORK_ERROR: 'errorNetwork', INVALID_RESPONSE: 'errorInvalidResponse',
  INVALID_URL: 'errorInvalidUrl', RESPONSE_TOO_LARGE: 'errorResponseTooLarge', RATE_LIMITED: 'errorRateLimited',
  METRICS_UNAVAILABLE: 'serverMetricsUnavailable', INTERNAL_ERROR: 'errorInternal', ADAPTER_ERROR: 'errorInternal',
}

function reportError(item, text, fallback) {
  if (text.language === 'en') return item.error || fallback
  const code = item.staleCode || item.code
  if (code === 'NO_PERMISSION' && item.kind === 'openai-api') return text.errorOpenAiNoUsageScope
  if (code === 'HTTP_ERROR' && Number.isInteger(item.statusCode)) {
    return text.errorHttp.replace('{status}', String(item.statusCode))
  }
  return text[REPORT_ERRORS[code]] || item.error || fallback
}

/** Format one provider's result for slash commands and agent tools. */
function formatProviderText(item, { locale = 'ru', nowMs = Date.now(), timeZone, includeServer = true } = {}) {
  const text = reportText(locale)
  const title = providerTitle(item, locale)

  if (item.kind === 'local') {
    const lines = [`${title}:`]
    if (!item.ok) {
      const codeSuffix = item.code ? ` [${item.code}]` : ''
      lines.push(`  - ${text.error}${codeSuffix} — ${reportError(item, text, text.unknownError)}`)
      return lines.join('\n')
    }
    if (item.server) {
      lines.push(...formatLocalServerText(item.server, text))
    }
    if (item.stale) {
      lines.push(`  - ${text.staleData}: ${reportError(item, text, item.code || '')}`.trim())
    }
    if (item.serverError) {
      const detail = text.language === 'en' ? item.serverError : reportError(item, text, '')
      const suffix = detail && detail !== text.serverMetricsUnavailable ? `: ${detail}` : ''
      lines.push(`  - ${text.serverMetricsUnavailable}${suffix}`)
    }
    if (!item.server && !item.serverError) {
      lines.push(`  - ${text.localNoQuota}`)
    }
    return lines.join('\n')
  }
  if (item.kind === 'unknown') {
    return `${title}:\n  - ${text.unknownProvider}`
  }

  const lines = []
  if (!item.ok) {
    const codeSuffix = item.code ? ` [${item.code}]` : ''
    lines.push(`  - ${text.error}${codeSuffix} — ${reportError(item, text, text.unknownError)}`)
  }
  if (item.stale) {
    lines.push(`  - ${text.staleData}: ${reportError(item, text, item.code || '')}`.trim())
  }
  if (item.plan) {
    const plans = { active: text.statusActive, inactive: text.statusInactive, disabled: text.statusDisabled }
    const planLabel = Object.hasOwn(plans, item.plan) ? plans[item.plan] : item.plan
    lines.push(`  - ${text.plan}: ${planLabel}`)
  }

  if (item.nextPaymentAt) lines.push(`  - ${text.nextPayment}: ${item.nextPaymentAt}`)
  if (item.periodEndsAt) {
    const label = ['cancelled', 'scheduled', 'prepaid'].includes(item.renewalStatus) ? item.renewalStatus : 'periodEnd'
    const end = new Date(item.periodEndsAt)
    const date = new Intl.DateTimeFormat(text.language === 'ru' ? 'ru-RU' : 'en-GB', {
      dateStyle: 'medium', timeZone,
      ...(end.getTime() - nowMs < CLOCK_WINDOW_MS ? { timeStyle: 'short' } : {}),
    }).format(end)
    lines.push(`  - ${text[label]}: ${date}`)
  }
  for (const balance of item.balances || []) {
    const label = balance.currency === 'credits' ? text.credits : text.balance
    lines.push(`  - ${label}: ${formatBalanceText(balance, text)}`)
  }

  const allMeters = Array.isArray(item.meters) ? item.meters : []
  const hasGeminiGroup = allMeters.some((meter) => meter.labelKey !== 'geminiModel'
    && typeof meter.group === 'string' && /gemini/i.test(meter.group))
  const formatResetNote = (resetsAt) => {
    if (!resetsAt) return ''
    const countdown = formatCountdown(resetsAt, nowMs, locale)
    const clock = formatResetClock(resetsAt, { locale, timeZone, nowMs })
    if (!countdown) return clock ? ` (${clock})` : ''
    const note = countdown === text.now
      ? text.resetsNow
      : text.resetsIn.replace('{countdown}', countdown)
    return ` (${note}${clock ? `, ${clock}` : ''})`
  }
  for (const meter of allMeters) {
    if (meter.labelKey === 'geminiModel') continue
    const label = meterLabelText(meter, text)
    const statusTag = meter.status === 'rate-limited' ? ` [${text.rateLimited}]` : ''
    const pct = parseFiniteNumber(meter.percent) ?? 0
    const left = Number.isFinite(meter.percent) ? ` · ${text.quotaLeft}: ${Math.max(0, 100 - pct)}%` : ''
    lines.push(`  - ${label}: ${pct}%${statusTag}${formatResetNote(meter.resetsAt)}${left}`)
  }
  const gemini = hasGeminiGroup ? null : summarizeGeminiMeters(allMeters)
  if (gemini) {
    const label = `${text.geminiModels} (${gemini.count})`
    const statusTag = gemini.status === 'rate-limited' ? ` [${text.rateLimited}]` : ''
    lines.push(`  - ${label}: ${gemini.percent}%${statusTag}${formatResetNote(gemini.resetsAt)}`)
  }

  const stat = Object.fromEntries((item.stats || []).map((s) => [s.id, s]))
  if (stat.creditUnavailable?.flag) lines.push(`  - ${text.balance} · Billing: ${text.loadFailed}`)
  if (stat.creditAt) lines.push(`  - ${text.updatedAt.replace('{time}', formatResetClock(new Date(stat.creditAt.count * 1000).toISOString(), { locale, timeZone }))}`)
  if (item.kind === 'litellm') {
    if (stat.keyBudgetUnavailable?.flag) lines.push(`  - ${text.unknownProvider}`)
    if (stat.keyBlocked?.flag) lines.push(`  - ${text.keyBlocked}`)
    for (const id of ['keySpend', 'keyBudget', 'keyRemaining', 'keyOverage']) {
      if (stat[id]) lines.push(`  - ${text[id]}: ${formatMoneyText(stat[id].currency, stat[id].amount)}`)
    }
    if (stat.keyUnlimited?.flag) lines.push(`  - ${text.keyUnlimited}`)
    for (const id of ['rpmLimit', 'tpmLimit']) {
      if (stat[id]) lines.push(`  - ${text[id]}: ${stat[id].count}`)
    }
    if (includeServer && item.server) lines.push(...formatLocalServerText(item.server, text))
    if (includeServer && item.serverError) lines.push(`  - ${text.serverMetricsUnavailable}`)
  }
  const showSpend30d = Boolean(stat.spend30d && !stat.monthlySpend)
  if (showSpend30d || stat.requests30d || stat.tokens30d) {
    const parts = []
    if (showSpend30d) {
      parts.push(`${text.spent} ${formatMoneyText(stat.spend30d.currency, stat.spend30d.amount)}`)
    }
    if (stat.requests30d && parseFiniteNumber(stat.requests30d.count) !== null) {
      parts.push(`${stat.requests30d.count} ${text.requestsShort}`)
    }
    if (stat.tokens30d && parseFiniteNumber(stat.tokens30d.count) !== null) {
      parts.push(`${stat.tokens30d.count} ${text.tokensShort}`)
    }
    if (parts.length > 0) lines.push(`  - ${text.last30d}: ${parts.join(', ')}`)
  }
  if (stat.monthlySpend) {
    lines.push(`  - ${text.monthlySpend}: ${formatMoneyText(stat.monthlySpend.currency, stat.monthlySpend.amount)}`)
  }
  if (stat.monthlyLimit) {
    const lim = parseFiniteNumber(stat.monthlyLimit.amount) ?? 0
    lines.push(`  - ${text.monthlyLimitLabel}: ${lim > 0 ? formatMoneyText(stat.monthlyLimit.currency, lim) : text.noLimit}`)
  }
  if (stat.totalCredits) {
    lines.push(`  - ${text.totalCredits}: ${formatMoneyText(stat.totalCredits.currency, stat.totalCredits.amount)}`)
  }
  if (stat.totalUsage) {
    lines.push(`  - ${text.totalUsage}: ${formatMoneyText(stat.totalUsage.currency, stat.totalUsage.amount)}`)
  }
  if (stat.monthlyRemaining) {
    lines.push(`  - ${text.remaining}: ${formatMoneyText(stat.monthlyRemaining.currency, stat.monthlyRemaining.amount)}`)
  }
  if (stat.monthlyOverage) {
    lines.push(`  - ${text.overLimit}: ${formatMoneyText(stat.monthlyOverage.currency, stat.monthlyOverage.amount)}`)
  }
  if (stat.spendLimitInactive?.flag) {
    lines.push(`  - ${text.limitNotEnforced}`)
  }
  if (stat.pendingUsd) {
    lines.push(`  - ${text.pending}: ${formatMoneyText(stat.pendingUsd.currency, stat.pendingUsd.amount)}`)
  }
  if (stat.overageReached?.flag) {
    lines.push(`  - ${text.overageReached}`)
  }

  if (lines.length === 0) {
    lines.push(`  - ${text.noDataShort}`)
  }
  return `${title}:\n${lines.join('\n')}`
}

function localServerKey(server) {
  return `${server?.name || ''}|${server?.host || ''}`
}

function serverReadingIsStale(item) {
  if (!item?.server) return true
  if (item.kind === 'local') return Boolean(item.stale)
  return Boolean(item.stale && item.serverError)
}

function preferServerReading(candidate, current) {
  if (!current) return true
  const candidateStale = serverReadingIsStale(candidate)
  const currentStale = serverReadingIsStale(current)
  if (candidateStale !== currentStale) return !candidateStale
  const candidateAt = Date.parse(candidate.server?.sampledAt || candidate.fetchedAt || '')
  const currentAt = Date.parse(current.server?.sampledAt || current.fetchedAt || '')
  return Number.isFinite(candidateAt) && Number.isFinite(currentAt) && candidateAt > currentAt
}

/** Format a complete usage snapshot as readable text for commands and tools. */
export function formatUsageText(snapshot, { locale = 'ru', nowMs = Date.now(), timeZone } = {}) {
  const text = reportText(locale)
  const providers = Array.isArray(snapshot?.providers) ? snapshot.providers : []
  if (providers.length === 0) {
    return snapshot?.configuredIds?.length ? text.missing : text.noProviders
  }
  const blocks = []
  const groupedServers = new Set()
  const liteLLMServers = new Map()
  let liteLLMServerUnavailable = false
  for (const item of providers) {
    if (item.kind === 'local' && item.ok && item.server) {
      const key = localServerKey(item.server)
      if (groupedServers.has(key)) continue
      groupedServers.add(key)
      const group = providers.filter((entry) => entry.kind === 'local' && entry.ok && entry.server && localServerKey(entry.server) === key)
      // Grouped local profiles are not listed by name; the card shows the
      // server identity and only its active (largest-memory) loaded model.
      const title = text.localServer
      const best = group.reduce((current, entry) => preferServerReading(entry, current) ? entry : current)
      const lines = [`${title}:`, ...formatLocalServerText(best.server, text)]
      const staleEntry = best.stale ? best : null
      if (staleEntry) {
        lines.push(`  - ${text.staleData}: ${reportError(staleEntry, text, staleEntry.staleCode || staleEntry.code || '')}`.trim())
      }
      blocks.push(lines.join('\n'))
      continue
    }
    if (item.kind === 'litellm') {
      if (item.server) {
        const key = localServerKey(item.server)
        if (!groupedServers.has(key)) {
          const existing = liteLLMServers.get(key)
          if (!existing || preferServerReading(item, existing.source)) {
            liteLLMServers.set(key, {
              server: item.server,
              source: item,
              stale: serverReadingIsStale(item),
              serverError: Boolean(item.serverError),
            })
          } else if (existing.stale && item.serverError) {
            existing.serverError = true
          }
        }
      } else if (item.serverError) {
        liteLLMServerUnavailable = true
      }
      const onlyCatalog = item.ok && !item.stale && !item.code && !item.plan && !item.nextPaymentAt && !item.periodEndsAt
        && !item.meters?.length && !item.balances?.length && item.stats?.some(s => s.id === 'keyBudgetUnavailable' && s.flag)
        && item.stats.every(s => s.id === 'modelCount' || s.id === 'keyBudgetUnavailable')
      if (!onlyCatalog || providers.length === 1) blocks.push(formatProviderText(item, { locale, nowMs, timeZone, includeServer: false }))
      continue
    }
    blocks.push(formatProviderText(item, { locale, nowMs, timeZone }))
  }
  for (const [key, entry] of liteLLMServers) {
    if (groupedServers.has(key)) continue
    groupedServers.add(key)
    const lines = [`${text.server}:`, ...formatLocalServerText(entry.server, text)]
    if (entry.stale) {
      lines.push(`  - ${text.staleData}: ${reportError(entry.source, text, entry.source.staleCode || entry.source.code || '')}`.trim())
    } else if (entry.serverError) {
      lines.push(`  - ${text.serverMetricsUnavailable}`)
    }
    blocks.push(lines.join('\n'))
  }
  if (liteLLMServerUnavailable) {
    blocks.push(`${text.server}:\n  - ${text.serverMetricsUnavailable}`)
  }
  return blocks.join('\n') || text.unknownProvider
}
