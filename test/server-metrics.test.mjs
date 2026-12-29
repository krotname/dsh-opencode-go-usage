import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatUsageText,
  parseNodeExporterServerMetrics as parse,
  queryLocal,
  resolveLocalMetricsUrl,
} from '../lib/core.js'

const GiB = 1024 ** 3
const metricsUrl = 'https://metrics.example/metrics'
const local = { id: 'local-a', displayName: 'Local A', kind: 'local', metricsUrl }

function read(text, status = 200) {
  return queryLocal(local, { fetchImpl: async () => new Response(text, { status }) })
}

function report(...providers) {
  return formatUsageText({ providers }, { locale: 'en' })
}

function assertUnavailable(item, code) {
  assert.equal(item.ok, true)
  assert.equal(item.code, code)
  assert.match(item.serverError, /\S/)
  assert.equal(item.server, undefined)
  assert.deepEqual([item.meters, item.balances, item.stats], [[], [], []])
}

test('Prometheus separates node identity from the exporter and ignores unrelated samples', () => {
  const server = parse([
    '# HELP node_load1 One minute load',
    'node_uname_info{nodename="compute-7",release="example"} 1',
    'node_cpu_seconds_total{cpu="0",mode="idle"} 123',
    'node_memory_MemTotal_bytes\t2.048e3 1700000000000',
    'node_load1{job="node"} 2.5 1700000000000',
  ].join('\r\n'), { metricsUrl })
  assert.equal(server.host, 'metrics.example')
  assert.equal(server.name, 'compute-7')
  assert.deepEqual(server.ram, { totalBytes: 2048 })
  assert.deepEqual(server.load, { load1: 2.5 })
  assert.deepEqual(server.gpus, [])
})

test('Host RAM prefers available memory even when it is zero', () => {
  for (const [availableBytes, usedBytes, percent] of [[2, 4, 67], [0, 6, 100]]) {
    const { ram } = parse([
      'node_memory_MemTotal_bytes 6',
      'node_memory_MemFree_bytes 1',
      `node_memory_MemAvailable_bytes ${availableBytes}`,
    ].join('\n'))
    assert.deepEqual(ram, { totalBytes: 6, availableBytes, freeBytes: 1, usedBytes, percent })
  }
})

test('Host RAM falls back to free memory and keeps capacity-only readings incomplete', async () => {
  const total = `node_memory_MemTotal_bytes ${4 * GiB}`
  assert.deepEqual(parse(`${total}\nnode_memory_MemFree_bytes ${GiB}`).ram, {
    totalBytes: 4 * GiB, freeBytes: GiB, availableBytes: GiB, usedBytes: 3 * GiB, percent: 75,
  })
  const item = await read(total)
  assert.deepEqual(item.server.ram, { totalBytes: 4 * GiB })
  assert.equal(item.server.load, undefined)
  assert.match(report(item), /RAM: 4\.0 GiB$/m)
})

test('Load averages are not CPU percentages and missing windows do not become zero', async () => {
  const sample = 'node_memory_MemTotal_bytes 1024\nnode_load15 0\nnode_load1 123.5'
  const complete = await read(`${sample}\nnode_load5 4.25`)
  assert.deepEqual(complete.server.load, { load1: 123.5, load5: 4.25, load15: 0 })
  assert.match(report(complete), /Load average: 123\.50 \/ 4\.25 \/ 0\.00$/m)
  for (const extra of ['', 'node_load5 -1', 'node_load5 NaN', 'node_load5 +Inf']) {
    const partial = await read(`${sample}\n${extra}`)
    assert.deepEqual(partial.server.load, { load1: 123.5, load15: 0 })
    assert.match(report(partial), /Load average: 123\.50 \/ — \/ 0\.00$/m)
  }
})

test('GPU indices join mixed samples without merging identical model names', async () => {
  const item = await read([
    'black_gpu_utilization_percent{gpu="10",name="Example"} 0',
    `nvidia_smi_memory_used_bytes{index="2",model="Example",uuid="unit-A"} ${GiB}`,
    `nvidia_smi_memory_total_bytes{index="2"} ${8 * GiB}`,
    'nvidia_smi_utilization_gpu_ratio{index="2"} 0.25',
    'black_gpu_temperature_celsius{gpu="2"} 53',
    'nvidia_smi_power_draw_watts{index="2"} 78.5',
    'nvidia_smi_power_limit_watts{index="2"} 160',
  ].join('\n'))
  assert.deepEqual(item.server.gpus, [
    {
      index: '2', name: 'Example', uuid: 'unit-A', memoryUsedBytes: GiB, memoryTotalBytes: 8 * GiB,
      memoryPercent: 13, utilizationPercent: 25, temperatureC: 53, powerWatts: 78.5, powerCapWatts: 160,
    },
    { index: '10', name: 'Example', utilizationPercent: 0 },
  ])
  assert.match(report(item), /VRAM 1\.0 \/ 8\.0 GiB \(13%\), load 25%, 53°C, 78\.5 \/ 160 W/)
})

test('DCGM converts framebuffer MiB and gives an explicit total precedence', () => {
  const base = 'DCGM_FI_DEV_FB_USED{gpu="3"} 1024\nDCGM_FI_DEV_FB_FREE{gpu="3"} 3072'
  for (const [extra, total, percent] of [['', 4, 25], ['DCGM_FI_DEV_FB_TOTAL{gpu="3"} 5120', 5, 20]]) {
    const { gpus } = parse(`${base}\n${extra}`)
    assert.deepEqual(gpus, [{
      index: '3', name: 'GPU', memoryUsedBytes: GiB, memoryTotalBytes: total * GiB, memoryPercent: percent,
    }])
  }
})

test('Partial GPU samples stay partial through the local adapter and report', async () => {
  const item = await read([
    `black_gpu_memory_total_bytes{gpu="0"} ${8 * GiB}`,
    'black_gpu_memory_used_bytes{gpu="1"} 0',
    'black_gpu_memory_used_bytes{gpu="0"} -1',
    'black_gpu_memory_total_bytes{gpu="1"} NaN',
  ].join('\n'))
  assert.equal(item.ok, true)
  assert.equal(item.serverError, undefined)
  assert.equal(item.server.ram, undefined)
  assert.deepEqual(item.server.gpus, [
    { index: '0', name: 'GPU', memoryTotalBytes: 8 * GiB },
    { index: '1', name: 'GPU', memoryUsedBytes: 0 },
  ])
  assert.doesNotMatch(report(item), /VRAM|RAM:/)
})

test('GPU identity falls back to UUID or one unlabelled device', () => {
  const { gpus } = parse([
    'black_gpu_temperature_celsius{uuid="A"} 50',
    'black_gpu_temperature_celsius{uuid="B"} 40',
    'black_gpu_power_watts{uuid="A"} 12',
    'black_gpu_temperature_celsius 35',
    'black_gpu_power_watts 0',
  ].join('\n'))
  assert.deepEqual(gpus.map(g => [g.index, g.temperatureC, g.powerWatts]), [
    ['0', 35, 0], ['A', 50, 12], ['B', 40, undefined],
  ])
})

test('Model selection sums component bytes across GPUs before ranking', async () => {
  const item = await read([
    'black_gpu_utilization_percent 2',
    'black_gpu_memory_component_bytes{gpu="0",component="small"} 700',
    'black_gpu_memory_component_bytes{gpu="0",component="large"} 400',
    'black_gpu_memory_component_bytes{gpu="1",component="large"} 400',
    'black_gpu_memory_component_bytes{gpu="1",component="empty"} 0',
  ].join('\n'))
  assert.deepEqual(item.server.loadedModels, ['large', 'small'])
  assert.match(report(item), /active model: large/)
  assert.doesNotMatch(report(item), /small|empty/)
})

test('An unmapped loopback provider skips monitoring without an error', async () => {
  const url = resolveLocalMetricsUrl(local.id, 'http://127.0.0.1:8080/v1')
  assert.equal(url, null)
  let calls = 0
  const item = await queryLocal({ ...local, metricsUrl: url }, { fetchImpl: async () => { calls++ } })
  assert.equal(calls, 0)
  assert.equal(item.ok, true)
  assert.equal(item.server, undefined)
  assert.equal(item.serverError, undefined)
  assert.equal(item.code, null)
  assert.deepEqual([item.meters, item.balances, item.stats], [[], [], []])
})

test('Local exporter mapping preserves timestamp and collector status without credentials', async () => {
  const url = resolveLocalMetricsUrl(local.id, 'http://127.0.0.1:8080/v1', { [local.id]: metricsUrl })
  for (const success of [0, 1]) {
    const calls = []
    const item = await queryLocal({ ...local, metricsUrl: url }, {
      fetchImpl: async (target, init) => {
        calls.push([target, init.method, new Headers(init.headers).get('authorization')])
        return new Response([
          'node_memory_MemTotal_bytes 4096',
          'black_gpu_sample_timestamp_seconds 1700000000.5',
          `black_gpu_exporter_success ${success}`,
        ].join('\n'))
      },
    })
    assert.deepEqual(calls, [[metricsUrl, 'GET', null]])
    assert.equal(item.statusCode, 200)
    assert.equal(item.server.name, 'metrics.example')
    assert.equal(item.server.exporterOk, success === 1)
    assert.equal(item.server.sampledAt, '2023-11-14T22:13:20.500Z')
  }
  const { server } = await read('node_memory_MemTotal_bytes 4096')
  assert.equal(server.exporterOk, undefined)
  assert.equal(server.sampledAt, undefined)
})

test('Empty and unusable scrapes fail parsing but not the local provider', async () => {
  for (const text of [
    '', '  ', '# HELP node_load1 Load', 'node_load1 0.5', 'node_cpu_seconds_total 50',
    'node_memory_MemTotal_bytes 0\nnode_memory_MemAvailable_bytes 10',
    'black_gpu_utilization_percent NaN\nblack_gpu_memory_used_bytes -1',
  ]) {
    assert.throws(() => parse(text), /empty response|neither GPU nor host memory metrics/)
    const item = await read(text)
    assertUnavailable(item, 'METRICS_UNAVAILABLE')
    assert.equal(item.statusCode, 200)
  }
})

test('Local monitoring failures retain status or transport code without inventing readings', async () => {
  const unavailable = await read('node_memory_MemTotal_bytes 1024', 503)
  assertUnavailable(unavailable, 'METRICS_UNAVAILABLE')
  assert.equal(unavailable.statusCode, 503)
  for (const [name, code] of [['TypeError', 'NETWORK_ERROR'], ['TimeoutError', 'TIMEOUT']]) {
    const item = await queryLocal(local, {
      fetchImpl: async () => { throw Object.assign(new Error('Exporter offline'), { name }) },
    })
    assertUnavailable(item, code)
    assert.equal(item.statusCode, null)
  }
})

test('Oversized exporter responses are rejected before reading metrics', async () => {
  let reads = 0
  const item = await queryLocal(local, {
    fetchImpl: async () => ({
      ok: true, status: 200, headers: new Headers({ 'content-length': String(4 * 1024 ** 2 + 1) }),
      async text() { reads++; return 'node_memory_MemTotal_bytes 1024' },
    }),
  })
  assert.equal(reads, 0)
  assertUnavailable(item, 'RESPONSE_TOO_LARGE')
})

test('Grouped local reports prefer fresh GPU readings in either order and warn only when all are stale', async () => {
  const stale = {
    ...await read('black_gpu_utilization_percent 42'),
    fetchedAt: '2026-01-01T12:01:00Z', stale: true, staleCode: 'TIMEOUT', error: 'Refresh failed',
  }
  // A newer timestamp on a different model does not make a failed refresh fresh.
  const fresh = {
    ...await read('black_gpu_utilization_percent 87'),
    id: 'local-b', fetchedAt: '2026-01-01T12:00:00Z',
  }
  for (const pair of [[stale, fresh], [fresh, stale]]) {
    const output = report(...pair)
    assert.equal(output.match(/GPU 0 · GPU:/g)?.length, 1)
    assert.match(output, /load 87%/)
    assert.doesNotMatch(output, /42%|showing last successful data/)
  }
  const old = report(stale, { ...stale, id: 'local-b' })
  assert.match(old, /load 42%/)
  assert.equal(old.match(/showing last successful data/g)?.length, 1)
})

test('Matching node names on different hosts do not collapse local readings', async () => {
  const first = await read('node_uname_info{nodename="worker"} 1\nblack_gpu_utilization_percent 42')
  const second = await queryLocal({ ...local, id: 'local-b', metricsUrl: 'https://second.example/metrics' }, {
    fetchImpl: async () => new Response('node_uname_info{nodename="worker"} 1\nblack_gpu_utilization_percent 87'),
  })
  const text = report(first, second)
  assert.equal(text.match(/Local server:/g)?.length, 2)
  assert.match(text, /worker \(metrics\.example\)\n[^\n]*load 42%/)
  assert.match(text, /worker \(second\.example\)\n[^\n]*load 87%/)
})
