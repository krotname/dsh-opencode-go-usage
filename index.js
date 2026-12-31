/**
 * Multi-provider usage monitor — DSH Host plugin.
 *
 * Monitors every configured `llm-pi-ai` provider: OpenCode Go (all
 * subscriptions), NanoGPT, OpenAI Codex (ChatGPT subscription), RouterAI,
 * OpenRouter, Antigravity via a compatible OAuth gateway, OpenAI API, and local
 * OpenAI-compatible servers (optional Prometheus GPU/RAM metrics).
 *
 * Exposes one shared Host service to four surfaces:
 *   1. Owner-only HTTP API (GET read, POST refresh) for the Client UI slots.
 *   2. Slash commands `/provider-usage` and legacy `/opencode-usage`.
 *   3. Agent tools `provider_usage` and legacy `opencode_go_usage`.
 *   4. Cache invalidation on credential/config changes and after model turns.
 */

import { promises as fsp, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  DEFAULT_CACHE_TTL_MS,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_USAGE_URL,
  USER_AGENT,
  createUsageService,
  discoverProviders,
  usageAccounts,
  formatProviderNotFound,
  formatUsageText,
  reportLanguage,
  redactSecret,
} from './lib/core.js'


export const name = 'opencode-go-usage'
export const inject = []

const API_PATHS = ['/api/provider-usage', '/api/opencode-go-usage']
const CODEX_CREDENTIAL_KEY = 'llm-pi-ai/openai-codex'
const OPENAI_CODEX_OAUTH_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann'
const OPENAI_CODEX_TOKEN_URL = 'https://auth.openai.com/oauth/token'
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function copyOwnSafe(target, source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return
  for (const [key, value] of Object.entries(source)) {
    if (FORBIDDEN_KEYS.has(key)) continue
    target[key] = value
  }
}

function normalizeHostWithProtocol(hostHeader, protocol) {
  const raw = String(hostHeader ?? '').trim().toLowerCase()
  if (!raw) return ''
  if (protocol === 'http:' && raw.endsWith(':80')) return raw.slice(0, -3)
  if (protocol === 'https:' && raw.endsWith(':443')) return raw.slice(0, -4)
  return raw
}

function sendJson(res, status, value) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(value))
}

export function sameOrigin(req) {
  const headers = req?.headers && typeof req.headers === 'object' ? req.headers : {}
  const fetchSite = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].trim().toLowerCase() : ''
  if (fetchSite === 'cross-site') return false
  const origin = headers.origin
  if (!origin) return true
  const host = headers.host
  if (!host) return false
  try {
    const parsed = new URL(origin)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false
    return parsed.host.toLowerCase() === normalizeHostWithProtocol(host, parsed.protocol)
  } catch {
    return false
  }
}

function normalizeLocaleCode(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toLowerCase()
  if (!trimmed || trimmed === 'auto') return null
  return reportLanguage(trimmed)
}

function resolveHostLocale(ctx, config) {
  const explicit = normalizeLocaleCode(config?.locale)
  if (explicit) return explicit

  const settings = ctx.get('settings')
  if (settings && typeof settings.describe === 'function') {
    try {
      const descriptors = settings.describe()
      if (Array.isArray(descriptors)) {
        for (const desc of descriptors) {
          if (desc?.ns === 'locale' && typeof desc.value?.preference === 'string') {
            const loc = normalizeLocaleCode(desc.value.preference)
            if (loc) return loc
          }
        }
      }
    } catch { /* fall through */ }
  }

  const configEditor = ctx.get('configEditor')
  if (configEditor && typeof configEditor.configuration === 'function') {
    try {
      for (const row of configEditor.configuration()) {
        if (row?.entry?.options?.name === '@deepseek-ai/dsh-client-locale') {
          const pref = row.override?.preference ?? row.inherited?.preference
          const loc = normalizeLocaleCode(pref)
          if (loc) return loc
        }
      }
    } catch { /* fall through */ }
  }

  try {
    return reportLanguage(Intl.DateTimeFormat().resolvedOptions().locale)
  } catch { /* default en */ }
  return 'en'
}

function resolvePiAiProviders(ctx) {
  const merged = Object.create(null)

  // 1. Primary path: live settings descriptors (the llm-pi-ai providers dict
  // plus any settings descriptor that still carries a flat provider row).
  let settingsMainLoaded = false
  const settings = ctx.get('settings')
  if (settings && typeof settings.describe === 'function') {
    try {
      const descriptors = settings.describe()
      if (Array.isArray(descriptors)) {
        for (const desc of descriptors) {
          const val = desc?.value
          if (!val || typeof val !== 'object') continue
          if (desc.ns === 'llm-pi-ai' && val.providers && typeof val.providers === 'object') {
            copyOwnSafe(merged, val.providers)
            settingsMainLoaded = true
          } else if (typeof val.provider === 'string' && val.provider.trim() !== '') {
            const providerKey = val.provider.trim()
            if (!FORBIDDEN_KEYS.has(providerKey) && !Object.hasOwn(merged, providerKey)) {
              // Catalog-backed provider rows need no baseURL.
              merged[providerKey] = val
            }
          }
        }
      }
    } catch {
      /* configEditor below remains available */
    }
  }

  // 2. configEditor layers: needed for profiles without settings service AND
  // for standalone @deepseek-ai/dsh-llm-pi-ai/provider rows. Those rows keep
  // `provider` outside volatile settings projections, so they are always
  // collected here even when the main providers dict was already loaded.
  const configEditor = ctx.get('configEditor')
  if (configEditor && typeof configEditor.configuration === 'function') {
    try {
      const rows = configEditor.configuration()
      const editorProviders = Object.create(null)
      const standaloneRows = []
      let hasEditorMain = false
      if (Array.isArray(rows)) {
        for (const row of rows) {
          const mod = row?.entry?.options?.name
          if (mod === '@deepseek-ai/dsh-llm-pi-ai') {
            hasEditorMain = true
            if (row.inherited?.providers && typeof row.inherited.providers === 'object') {
              copyOwnSafe(editorProviders, row.inherited.providers)
            }
            if (row.override?.providers && typeof row.override.providers === 'object') {
              copyOwnSafe(editorProviders, row.override.providers)
            }
          } else if (mod === '@deepseek-ai/dsh-llm-pi-ai/provider') {
            const combined = { ...(row.inherited || {}), ...(row.override || {}) }
            if (typeof combined.provider === 'string' && combined.provider.trim() !== '') {
              const providerKey = combined.provider.trim()
              if (!FORBIDDEN_KEYS.has(providerKey)) standaloneRows.push([providerKey, combined])
            }
          }
        }
      }
      if (hasEditorMain && !settingsMainLoaded) copyOwnSafe(merged, editorProviders)
      for (const [providerKey, value] of standaloneRows) {
        if (!Object.hasOwn(merged, providerKey)) merged[providerKey] = value
      }
    } catch {
      /* fall through to config */
    }
  }
  if (Object.keys(merged).length > 0) return merged

  // 3. Fallback: synced config service if available.
  const configService = ctx.get('config')
  if (configService && typeof configService.resolveConfigByPackage === 'function') {
    try {
      const synced = configService.resolveConfigByPackage('@deepseek-ai/dsh-llm-pi-ai')
      const providersRef = synced?.providers
      if (providersRef && typeof providersRef.get === 'function') {
        const value = providersRef.get()
        if (value && typeof value === 'object') copyOwnSafe(merged, value)
      }
    } catch {
      /* ignore */
    }
  }
  return merged
}

async function resolveApiKey(ctx, ref) {
  if (typeof ref !== 'string') return undefined
  const key = ref.trim()
  if (key === '' || FORBIDDEN_KEYS.has(key)) return undefined
  const credentials = ctx.get('credentials')
  if (credentials && typeof credentials.resolve === 'function') {
    try {
      const resolved = await credentials.resolve(key)
      if (resolved && typeof resolved.value === 'string' && resolved.value.trim() !== '') {
        return resolved.value.trim()
      }
    } catch {
      /* fall back to process environment when the credential store transiently fails */
    }
  }
  const envVal = Object.hasOwn(process.env, key) ? process.env[key] : undefined
  return typeof envVal === 'string' && envVal.trim() !== '' ? envVal.trim() : undefined
}

async function refreshCodexPayload(payload, timeoutMs) {
  const controller = new AbortController()
  const boundedTimeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(60_000, Math.max(50, timeoutMs)) : DEFAULT_TIMEOUT_MS
  const timer = setTimeout(() => controller.abort(), boundedTimeout)
  try {
    const response = await fetch(OPENAI_CODEX_TOKEN_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: payload.refresh,
        client_id: OPENAI_CODEX_OAUTH_CLIENT_ID,
      }).toString(),
      signal: controller.signal,
    })
    const text = await response.text()
    let json = null
    try { json = JSON.parse(text) } catch { json = null }
    if (!response.ok) {
      throw new Error(`OpenAI Codex token refresh failed (HTTP ${response.status}).`)
    }
    if (!json || typeof json.access_token !== 'string' || typeof json.expires_in !== 'number') {
      throw new Error('OpenAI Codex token refresh returned an invalid response.')
    }
    return {
      ...payload,
      type: 'oauth',
      access: json.access_token,
      refresh: typeof json.refresh_token === 'string' && json.refresh_token !== ''
        ? json.refresh_token
        : payload.refresh,
      expires: Date.now() + json.expires_in * 1000,
      ...(typeof json.account_id === 'string' ? { accountId: json.account_id } : {}),
    }
  } catch (error) {
    const msg = redactSecret(error instanceof Error ? error.message : String(error), payload.refresh)
    throw new Error(msg)
  } finally {
    clearTimeout(timer)
  }
}

async function resolveCodexGrant(ctx, timeoutMs) {
  const credentials = ctx.get('credentials')
  if (!credentials || typeof credentials.readRecord !== 'function') return undefined
  let recordKey = CODEX_CREDENTIAL_KEY
  let record
  try {
    record = await credentials.readRecord(recordKey)
    if (!record && typeof credentials.listRecords === 'function') {
      const entries = await credentials.listRecords()
      const hit = Array.isArray(entries)
        ? entries.find((entry) => entry && entry.kind === 'grant' && /(?:^|\/)openai-codex$/.test(String(entry.key)))
        : null
      if (hit) {
        recordKey = hit.key
        record = await credentials.readRecord(recordKey)
      }
    }
  } catch {
    return undefined
  }
  if (!record || record.kind !== 'grant' || !record.payload || record.payload.type !== 'oauth') return undefined
  if (typeof record.payload.access !== 'string' || record.payload.access.trim() === '') return undefined

  let payload = record.payload
  const needsRefresh = !Number.isFinite(payload.expires) || payload.expires <= Date.now() + 60_000
  if (needsRefresh && typeof payload.refresh === 'string' && payload.refresh !== '' && typeof credentials.modifyRecord === 'function') {
    try {
      const updated = await credentials.modifyRecord(recordKey, async (current) => {
        if (!current || current.kind !== 'grant' || !current.payload || current.payload.type !== 'oauth') return undefined
        const cp = current.payload
        if (Number.isFinite(cp.expires) && cp.expires > Date.now() + 60_000) return undefined
        if (typeof cp.refresh !== 'string' || cp.refresh === '') return undefined
        const next = await refreshCodexPayload(cp, timeoutMs)
        return { ...current, payload: next }
      })
      if (updated?.payload?.access) payload = updated.payload
    } catch {
      /* Keep the existing token; the usage request will report 401 if unusable. */
    }
  }
  return {
    accessToken: payload.access,
    accountId: payload.accountId,
    expires: payload.expires,
  }
}

function antigravityAuthDirs(rawConfig) {
  if (typeof rawConfig?.cpaAuthDir === 'string' && rawConfig.cpaAuthDir.trim() !== '') {
    return [rawConfig.cpaAuthDir.trim()]
  }
  const dirs = []
  const localAppData = process.env.LOCALAPPDATA || (process.env.USERPROFILE
    ? path.join(process.env.USERPROFILE, 'AppData', 'Local')
    : null)
  if (localAppData) dirs.push(path.join(localAppData, 'ClaudeSubscriptionGateway', 'auth'))
  try { dirs.push(path.join(os.homedir(), '.cli-proxy-api')) } catch { /* ignore */ }
  if (process.env.CLIPROXY_API_AUTH_DIR) dirs.push(process.env.CLIPROXY_API_AUTH_DIR)
  return [...new Set(dirs)]
}

async function resolveAntigravityAccount(rawConfig) {
  for (const dir of antigravityAuthDirs(rawConfig)) {
    let names
    try {
      names = await fsp.readdir(dir)
    } catch {
      continue
    }
    const candidates = []
    for (const name of names) {
      if (!/^antigravity.*\.json$/i.test(name)) continue
      try {
        const raw = (await fsp.readFile(path.join(dir, name), 'utf8')).replace(/^\uFEFF/, '')
        const obj = JSON.parse(raw)
        if (!obj || typeof obj !== 'object' || obj.disabled === true) continue
        if (typeof obj.type === 'string' && obj.type !== 'antigravity') continue
        if (typeof obj.access_token !== 'string' || obj.access_token.trim() === '') continue
        if (typeof obj.project_id !== 'string' || obj.project_id.trim() === '') continue
        const refreshedAt = Date.parse(obj.last_refresh || obj.expired || '')
        candidates.push({
          name,
          accessToken: obj.access_token.trim(),
          projectId: obj.project_id.trim(),
          email: typeof obj.email === 'string' ? obj.email : undefined,
          refreshedMs: Number.isFinite(refreshedAt) ? refreshedAt : 0,
        })
      } catch {
        /* skip unreadable credential files */
      }
    }
    if (candidates.length === 0) continue
    candidates.sort((a, b) => (b.refreshedMs - a.refreshedMs) || a.name.localeCompare(b.name))
    const chosen = candidates[0]
    return {
      accessToken: chosen.accessToken,
      projectId: chosen.projectId,
      email: chosen.email,
    }
  }
  return undefined
}

function sanitizeServerForOutput(server) {
  const out = {
    name: String(server.name || server.host || 'server'),
    host: String(server.host || ''),
    gpus: [],
    loadedModels: Array.isArray(server.loadedModels)
      ? server.loadedModels.filter((s) => typeof s === 'string')
      : [],
  }
  if (typeof server.sampledAt === 'string' && server.sampledAt !== '') out.sampledAt = server.sampledAt
  if (typeof server.exporterOk === 'boolean') out.exporterOk = server.exporterOk
  if (server.ram && typeof server.ram === 'object') {
    const ram = {}
    for (const key of ['totalBytes', 'availableBytes', 'usedBytes', 'freeBytes', 'percent']) {
      if (Number.isFinite(server.ram[key])) ram[key] = server.ram[key]
    }
    if (Object.keys(ram).length > 0) out.ram = ram
  }
  if (server.load && typeof server.load === 'object') {
    const load = {}
    for (const key of ['load1', 'load5', 'load15']) {
      if (Number.isFinite(server.load[key])) load[key] = server.load[key]
    }
    if (Object.keys(load).length > 0) out.load = load
  }
  out.gpus = (Array.isArray(server.gpus) ? server.gpus : []).map((gpu) => {
    const g = { index: String(gpu.index ?? '0'), name: String(gpu.name || 'GPU') }
    for (const key of ['memoryUsedBytes', 'memoryTotalBytes', 'memoryPercent', 'utilizationPercent', 'temperatureC', 'powerWatts', 'powerCapWatts']) {
      if (Number.isFinite(gpu[key])) g[key] = gpu[key]
    }
    if (typeof gpu.uuid === 'string' && gpu.uuid !== '') g.uuid = gpu.uuid
    return g
  })
  return out
}

/** Build the JSON-schema-safe output of the agent tools from a service snapshot. */
function buildToolOutput(snapshot, { locale = 'en' } = {}) {
  const providers = snapshot.providers.map((item) => {
    const out = {
      id: String(item.id ?? ''),
      displayName: String(item.displayName ?? item.id ?? ''),
      kind: String(item.kind ?? 'unknown'),
      ok: Boolean(item.ok),
      fetchedAt: typeof item.fetchedAt === 'string' && item.fetchedAt !== '' ? item.fetchedAt : new Date().toISOString(),
      meters: (item.meters || []).map((m) => {
        const pct = Number.isFinite(Number(m.percent)) ? Math.max(0, Math.min(100, Number(m.percent))) : 0
        const meter = {
          id: String(m.id ?? 'meter'),
          labelKey: String(m.labelKey || 'custom'),
          percent: pct,
          status: String(m.status || 'ok'),
        }
        if (typeof m.label === 'string' && m.label !== '') meter.label = m.label
        if (typeof m.group === 'string' && m.group !== '') meter.group = m.group
        if (typeof m.resetsAt === 'string' && m.resetsAt !== '') meter.resetsAt = m.resetsAt
        return meter
      }),
      balances: (item.balances || []).filter((b) => b && typeof b.currency === 'string' && b.currency !== '').map((b) => {
        const bal = {
          currency: b.currency,
          amount: Number.isFinite(Number(b.amount)) ? Number(b.amount) : 0,
        }
        if (typeof b.id === 'string' && b.id !== '') bal.id = b.id
        if (b.unlimited === true) bal.unlimited = true
        return bal
      }),
      stats: (item.stats || []).filter((s) => s && typeof s.id === 'string' && s.id !== '').map((s) => {
        const stat = { id: s.id }
        if (Number.isFinite(s.amount)) stat.amount = s.amount
        if (typeof s.currency === 'string') stat.currency = s.currency
        if (Number.isFinite(s.count)) stat.count = s.count
        if (s.flag === true) stat.flag = true
        return stat
      }),
    }
    for (const field of ['nextPaymentAt', 'periodEndsAt', 'renewalStatus']) {
      if (item[field]) out[field] = item[field]
    }
    if (typeof item.cached === 'boolean') out.cached = item.cached
    if (Array.isArray(item.providerIds) && item.providerIds.length > 0) {
      out.providerIds = item.providerIds.filter((id) => typeof id === 'string' && id !== '')
    }
    if (Number.isInteger(item.statusCode)) out.statusCode = item.statusCode
    if (typeof item.code === 'string' && item.code !== '') out.code = item.code
    if (typeof item.error === 'string' && item.error !== '') out.error = item.error
    if (typeof item.plan === 'string' && item.plan !== '') out.plan = item.plan
    if (item.stale === true) out.stale = true
    if (typeof item.staleCode === 'string' && item.staleCode !== '') out.staleCode = item.staleCode
    if (typeof item.serverError === 'string' && item.serverError !== '') out.serverError = item.serverError
    if (item.server && typeof item.server === 'object') out.server = sanitizeServerForOutput(item.server)
    return out
  })

  return {
    fetchedAt: typeof snapshot.fetchedAt === 'string' && snapshot.fetchedAt !== '' ? snapshot.fetchedAt : new Date().toISOString(),
    configuredIds: Array.isArray(snapshot.configuredIds) ? snapshot.configuredIds.map(String) : [],
    providers,
    summary: formatUsageText(snapshot, { locale }),
  }
}

const METER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'labelKey', 'percent', 'status'],
  properties: {
    id: { type: 'string' },
    labelKey: { type: 'string' },
    label: { type: 'string' },
    group: { type: 'string' },
    percent: { type: 'number' },
    status: { type: 'string' },
    resetsAt: { type: 'string' },
  },
}

const BALANCE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['currency', 'amount'],
  properties: {
    id: { type: 'string' },
    currency: { type: 'string' },
    amount: { type: 'number' },
    unlimited: { type: 'boolean' },
  },
}

const STAT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id'],
  properties: {
    id: { type: 'string' },
    amount: { type: 'number' },
    currency: { type: 'string' },
    count: { type: 'number' },
    flag: { type: 'boolean' },
  },
}

const SERVER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'host', 'gpus', 'loadedModels'],
  properties: {
    name: { type: 'string' },
    host: { type: 'string' },
    sampledAt: { type: 'string' },
    exporterOk: { type: 'boolean' },
    loadedModels: { type: 'array', items: { type: 'string' } },
    ram: {
      type: 'object',
      additionalProperties: false,
      properties: {
        totalBytes: { type: 'number' },
        availableBytes: { type: 'number' },
        usedBytes: { type: 'number' },
        freeBytes: { type: 'number' },
        percent: { type: 'number' },
      },
    },
    load: {
      type: 'object',
      additionalProperties: false,
      properties: {
        load1: { type: 'number' },
        load5: { type: 'number' },
        load15: { type: 'number' },
      },
    },
    gpus: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['index', 'name'],
        properties: {
          index: { type: 'string' },
          name: { type: 'string' },
          uuid: { type: 'string' },
          memoryUsedBytes: { type: 'number' },
          memoryTotalBytes: { type: 'number' },
          memoryPercent: { type: 'number' },
          utilizationPercent: { type: 'number' },
          temperatureC: { type: 'number' },
          powerWatts: { type: 'number' },
          powerCapWatts: { type: 'number' },
        },
      },
    },
  },
}

const PROVIDER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'displayName', 'kind', 'ok', 'fetchedAt', 'meters', 'balances', 'stats'],
  properties: {
    id: { type: 'string' },
    displayName: { type: 'string' },
    kind: { type: 'string' },
    ok: { type: 'boolean' },
    cached: { type: 'boolean' },
    providerIds: { type: 'array', items: { type: 'string' } },
    nextPaymentAt: { type: 'string' },
    periodEndsAt: { type: 'string' },
    renewalStatus: { type: 'string' },
    fetchedAt: { type: 'string' },
    statusCode: { type: 'integer' },
    code: { type: 'string' },
    error: { type: 'string' },
    plan: { type: 'string' },
    stale: { type: 'boolean' },
    staleCode: { type: 'string' },
    serverError: { type: 'string' },
    server: SERVER_SCHEMA,
    meters: { type: 'array', items: METER_SCHEMA },
    balances: { type: 'array', items: BALANCE_SCHEMA },
    stats: { type: 'array', items: STAT_SCHEMA },
  },
}

function buildToolDefinition(service, { toolName, description, getLocale }) {
  return {
    name: toolName,
    description,
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        provider: {
          type: 'string',
          description: 'Optional provider id from your llm-pi-ai configuration (for example an OpenCode, NanoGPT, OpenAI Codex, RouterAI, OpenRouter, LiteLLM, Antigravity, OpenAI API or local provider). Omit to query every configured provider.',
        },
        refresh: {
          type: 'boolean',
          description: 'Bypass the 60-second cache and fetch live usage immediately. Defaults to false.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        required: ['fetchedAt', 'configuredIds', 'providers', 'summary'],
        properties: {
          fetchedAt: { type: 'string' },
          configuredIds: { type: 'array', items: { type: 'string' } },
          providers: { type: 'array', items: PROVIDER_SCHEMA },
          summary: { type: 'string' },
        },
      },
      render(_args, value) {
        return [{ type: 'text', text: value.summary }]
      },
    },
    isConcurrencySafe() {
      return true
    },
    async execute(args, exec) {
      const input = args && typeof args === 'object' ? args : {}
      const providerId = typeof input.provider === 'string' && input.provider.trim() !== ''
        ? input.provider.trim()
        : undefined
      const refresh = input.refresh === true
      const snapshot = await service.getSnapshot({
        providerId,
        refresh,
        signal: exec?.signal,
      })
      return buildToolOutput(snapshot, { locale: getLocale() })
    },
  }
}

export function parseCommandArgs(rawInput) {
  const tokens = String(rawInput ?? '').trim().split(/\s+/).filter(Boolean)
  let refresh = false
  let providerId
  for (const token of tokens) {
    const lower = token.toLowerCase()
    if (lower === 'refresh' || lower === '-r' || lower === '--refresh' || lower === 'обновить') {
      refresh = true
    } else if (!providerId) {
      providerId = token
    }
  }
  // In `[refresh] [provider-id]`, the second token can itself name the provider.
  if (!providerId && tokens.length === 2 && tokens[1].toLowerCase() === 'refresh') {
    providerId = tokens[1]
  }
  return { refresh, providerId }
}

function readRecord(value) {
  const out = Object.create(null)
  copyOwnSafe(out, value)
  return out
}

function reportingAccounts(config) {
  if (Array.isArray(config?.usageAccounts)) return config.usageAccounts
  try {
    const file = path.join(os.homedir(), '.config', 'dsh-provider-usage', 'accounts.json')
    const accounts = JSON.parse(readFileSync(file, 'utf8'))
    return Array.isArray(accounts) ? accounts : []
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Provider Usage: invalid or unreadable accounts.json')
    return []
  }
}

const PANEL_DEFAULTS = Object.freeze({
  collapseExhausted: true, showBalances: true, showBilling: true, showServers: true,
  pollSeconds: 60, warnAt: 80, showInactiveLimit: true,
})
const PANEL_CHOICES = { pollSeconds: [60, 120, 300], warnAt: [70, 80, 90, 95] }

// Project only public display fields, never the rest of the profile row.
function panelValues(input, strict = false) {
  if (strict && (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).length !== Object.keys(PANEL_DEFAULTS).length)) return null
  const values = { ...PANEL_DEFAULTS }
  for (const key of Object.keys(values)) {
    const value = input?.[key]
    if (PANEL_CHOICES[key] ? PANEL_CHOICES[key].includes(value) : typeof value === 'boolean') values[key] = value
    else if (strict) return null
  }
  return values
}

async function readPanelEdit(req) {
  if (!/^application\/json[ \t]*(?:;|$)/i.test(req.headers['content-type'] || '')) return null
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += Buffer.byteLength(chunk)
    if (size > 4096) return null
    chunks.push(Buffer.from(chunk))
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  const previous = panelValues(input?.previous, true)
  const next = panelValues(input?.next, true)
  return previous && next ? { previous, next } : null
}

function panelSettings(ctx, rawConfig) {
  let values = panelValues(rawConfig?.panel)
  async function handle(req, res, peer) {
    if (peer?.principal?.kind !== 'owner' || !sameOrigin(req)) return sendJson(res, 403, { ok: false })
    const entry = ctx.fiber?.entry
    const editor = ctx.get('configEditor')
    const writable = entry != null && typeof editor?.edit === 'function'
    const describe = () => sendJson(res, 200, { ok: true, values, defaults: PANEL_DEFAULTS, choices: PANEL_CHOICES, writable })
    if (req.method === 'GET') return describe()
    if (req.method !== 'PUT') {
      res.setHeader('allow', 'GET, PUT')
      return sendJson(res, 405, { ok: false })
    }
    const site = req.headers['sec-fetch-site']
    const protocol = req.socket?.encrypted ? 'https:' : 'http:'
    if (!writable || (site && site !== 'same-origin') || (!req.headers.origin && !site)
      || (req.headers.origin && new URL(req.headers.origin).protocol !== protocol)) {
      return sendJson(res, 403, { ok: false })
    }
    const edit = await readPanelEdit(req).catch(() => null)
    if (!edit) return sendJson(res, 400, { ok: false })
    let conflict = false
    try {
      await editor.edit(entry, current => {
        const existing = panelValues(current.panel)
        if (Object.keys(existing).some(key => existing[key] !== edit.previous[key])) {
          conflict = true
          throw new Error('Panel settings changed')
        }
        return { ...current, panel: { ...readRecord(current.panel), ...edit.next } }
      })
      values = edit.next
      return describe()
    } catch {
      return sendJson(res, conflict ? 409 : 500, { ok: false })
    }
  }
  return { handle, read: () => values }
}

export function apply(ctx, rawConfig = {}) {
  const accounts = reportingAccounts(rawConfig)
  const panel = panelSettings(ctx, rawConfig)
  const config = {
    usageUrl: typeof rawConfig?.usageUrl === 'string' ? rawConfig.usageUrl : DEFAULT_USAGE_URL,
    opencodeGoStatusUrl: typeof rawConfig?.opencodeGoStatusUrl === 'string' ? rawConfig.opencodeGoStatusUrl : undefined,
    cacheTtlMs: Number.isFinite(rawConfig?.cacheTtlMs) ? rawConfig.cacheTtlMs : DEFAULT_CACHE_TTL_MS,
    timeoutMs: Number.isFinite(rawConfig?.timeoutMs) ? rawConfig.timeoutMs : DEFAULT_TIMEOUT_MS,
    minRefreshGapMs: Number.isFinite(rawConfig?.minRefreshGapMs) ? rawConfig.minRefreshGapMs : undefined,
    providerDeadlineMs: Number.isFinite(rawConfig?.providerDeadlineMs) ? rawConfig.providerDeadlineMs : undefined,
    providers: Array.isArray(rawConfig?.providers) ? rawConfig.providers : undefined,
    providerKinds: readRecord(rawConfig?.providerKinds),
    cpaAuthDir: typeof rawConfig?.cpaAuthDir === 'string' ? rawConfig.cpaAuthDir : undefined,
    antigravityUserAgent: typeof rawConfig?.antigravityUserAgent === 'string' && rawConfig.antigravityUserAgent.trim() !== ''
      ? rawConfig.antigravityUserAgent.trim()
      : undefined,
    localMetricsUrls: readRecord(rawConfig?.localMetricsUrls),
    openaiAdminKeyEnv: typeof rawConfig?.openaiAdminKeyEnv === 'string' && rawConfig.openaiAdminKeyEnv.trim() !== ''
      ? rawConfig.openaiAdminKeyEnv.trim()
      : 'OPENAI_ADMIN_API_KEY',
    openaiAdminKeyEnvs: readRecord(rawConfig?.openaiAdminKeyEnvs),
    openrouterManagementKeyEnv: typeof rawConfig?.openrouterManagementKeyEnv === 'string' && rawConfig.openrouterManagementKeyEnv.trim() !== ''
      ? rawConfig.openrouterManagementKeyEnv.trim()
      : undefined,
    openrouterManagementKeyEnvs: readRecord(rawConfig?.openrouterManagementKeyEnvs),
    locale: typeof rawConfig?.locale === 'string' ? rawConfig.locale : undefined,
  }
  const getLocale = () => resolveHostLocale(ctx, config)

  const service = createUsageService({
    discover: () => usageAccounts(discoverProviders(resolvePiAiProviders(ctx), config), accounts, config.providers),
    resolveCredential: (ref) => resolveApiKey(ctx, ref),
    resolveCodexGrant: (provider) => resolveCodexGrant(ctx, config.timeoutMs),
    resolveAntigravityAccount: (provider) => resolveAntigravityAccount(config),
    config,
  })

  // Invalidate cache when provider config or credentials change.
  ctx.effect(() => {
    const invalidateAll = () => { service.invalidate(undefined, { clearStale: true }) }
    const offCred = ctx.on('credentials/reference-updated', invalidateAll)
    const offRecord = ctx.on('credentials/record-updated', invalidateAll)
    const offSettings = ctx.on('settings/document-updated', invalidateAll)
    const offSession = ctx.on('session/event', (_session, event) => {
      if (event?.type !== 'assistant/message') return
      // Real DSH events carry the provider at event.data.message.source;
      // keep the legacy flattened path for older adapters/tests.
      const providerId = event.data?.message?.source?.provider ?? event.data?.source?.provider
      if (typeof providerId === 'string' && service.hasProvider(providerId)) {
        // Force a fresh fetch after the turn while keeping lastGood for stale-while-error.
        service.invalidate(providerId, { clearStale: false })
      }
    })
    return () => {
      offCred()
      offRecord()
      offSettings()
      offSession()
    }
  }, 'opencode-go-usage: cache invalidation listeners')

  // 1. Authenticated owner-only HTTP endpoint for the Client UI.
  ctx.inject(['webServer'], (webCtx) => {
    const handle = async (req, res, peer) => {
      if (peer?.principal?.kind !== 'owner') {
        return sendJson(res, 403, { ok: false, code: 'forbidden', error: 'Owner access required.' })
      }
      if (!sameOrigin(req)) {
        return sendJson(res, 403, { ok: false, code: 'forbidden_origin', error: 'Forbidden origin.' })
      }
      const method = (req.method || 'GET').toUpperCase()
      if (method !== 'GET' && method !== 'POST') {
        res.setHeader('allow', 'GET, POST')
        return sendJson(res, 405, { ok: false, code: 'method_not_allowed', error: 'Method not allowed.' })
      }
      try {
        const url = new URL(req.url || '/api/provider-usage', 'http://localhost')
        const providerId = url.searchParams.get('provider')?.trim() || undefined
        const refresh = method === 'POST' || url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true'
        const accept = String(req.headers?.accept || '').toLowerCase()
        const wantsStream = accept.includes('application/x-ndjson') && typeof res.write === 'function'
        if (wantsStream) {
          res.statusCode = 200
          res.setHeader('content-type', 'application/x-ndjson; charset=utf-8')
          res.setHeader('cache-control', 'no-store, no-transform')
          res.setHeader('x-accel-buffering', 'no')
          if (typeof res.flushHeaders === 'function') res.flushHeaders()
          const controller = new AbortController()
          const onClose = () => {
            // A client disconnect marks the response destroyed before writableEnded.
            if (!res.writableEnded) controller.abort()
          }
          res.on?.('close', onClose)
          const alive = () => !res.writableEnded && !res.destroyed
          const writeFrame = (frame) => {
            if (!alive()) return false
            try {
              res.write(JSON.stringify(frame) + '\n')
              return true
            } catch {
              return false
            }
          }
          const heartbeat = setInterval(() => {
            if (!alive()) return
            try { res.write('\n') } catch { /* client went away */ }
          }, 10_000)
          heartbeat.unref?.()
          try {
            for await (const frame of service.streamSnapshot({ providerId, refresh, signal: controller.signal })) {
              if (!alive()) break
              if (frame.type === 'meta' || frame.type === 'done') {
                writeFrame({ ...frame, ok: true, panel: panel.read() })
              } else {
                writeFrame(frame)
              }
            }
            if (alive()) res.end()
          } catch (error) {
            const rawErr = error instanceof Error ? error.message : String(error)
            if (alive()) {
              writeFrame({ type: 'error', ok: false, code: 'INTERNAL_ERROR', error: rawErr.slice(0, 300) })
              try { res.end() } catch { /* client went away */ }
            }
          } finally {
            clearInterval(heartbeat)
            res.off?.('close', onClose)
          }
          return
        }
        const snapshot = await service.getSnapshot({ providerId, refresh })
        return sendJson(res, 200, { ok: true, ...snapshot, panel: panel.read() })
      } catch (error) {
        const rawErr = error instanceof Error ? error.message : String(error)
        return sendJson(res, 500, {
          ok: false,
          code: 'INTERNAL_ERROR',
          error: rawErr.slice(0, 300),
        })
      }
    }
    webCtx.effect(() => {
      const disposers = API_PATHS.map((routePath) => webCtx.webServer.register({
        kind: 'exact',
        path: routePath,
        auth: 'required',
        handler: handle,
      }))
      disposers.push(webCtx.webServer.register({
        kind: 'exact', path: '/api/provider-usage/preferences', auth: 'required', handler: panel.handle,
      }))
      return () => {
        for (const dispose of disposers) {
          try { dispose() } catch { /* ignore */ }
        }
      }
    }, 'opencode-go-usage: http api')
  })

  // 2. Agent tools: primary multi-provider tool + backward-compatible alias.
  ctx.inject(['tools'], (toolsCtx) => {
    toolsCtx.effect(() => {
      const d1 = toolsCtx.tools.register(buildToolDefinition(service, {
        toolName: 'provider_usage',
        description: 'Read live quota windows, subscription plan labels, balances, monthly spend limits, and optional local GPU/server metrics from every configured llm-pi-ai provider: OpenCode Go (Go / Go Plus / Go Teams), NanoGPT, OpenAI Codex, RouterAI, OpenRouter credits, LiteLLM virtual key spend, budget and rate limits, Antigravity/Cloud Code (Gemini + Claude/GPT windows, Google AI Pro / Ultra tiers), OpenAI API, and local servers.',
        getLocale,
      }))
      const d2 = toolsCtx.tools.register(buildToolDefinition(service, {
        toolName: 'opencode_go_usage',
        description: 'Backward-compatible alias of provider_usage. Reads live usage and balances for configured providers (primarily useful for OpenCode Go subscriptions; supports optional provider filter and refresh).',
        getLocale,
      }))
      return () => {
        try { d1() } catch { /* ignore */ }
        try { d2() } catch { /* ignore */ }
      }
    }, 'opencode-go-usage: agent tools')
  })

  // 3. Human slash commands `/provider-usage` and legacy `/opencode-usage`.
  ctx.inject(['commands'], (cmdCtx) => {
    const registerCommand = (commandName, description) => cmdCtx.commands.register({
      name: commandName,
      description,
      input: { hint: '[refresh] [provider-id]' },
      async handler(invocation) {
        const { refresh, providerId } = parseCommandArgs(invocation.rawInput)
        const locale = getLocale()
        const snapshot = await service.getSnapshot({
          providerId,
          refresh,
          signal: invocation.signal,
        })
        if (providerId && snapshot.providers.length === 0) {
          return {
            kind: 'error',
            text: formatProviderNotFound(providerId, snapshot.configuredIds, locale),
          }
        }
        return {
          kind: 'success',
          text: formatUsageText(snapshot, { locale }),
        }
      },
    })
    cmdCtx.effect(() => {
      const d1 = registerCommand('provider-usage', 'Show usage limits and balances for all configured providers (add "refresh" or a provider id).')
      const d2 = registerCommand('opencode-usage', 'Alias of /provider-usage: show usage limits and balances for OpenCode Go and other configured providers.')
      return () => {
        try { d1() } catch { /* ignore */ }
        try { d2() } catch { /* ignore */ }
      }
    }, 'opencode-go-usage: slash commands')
  })
}
