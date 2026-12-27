import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { createParcelService } from '../lib/index.js'
import { STATUS_LABELS, classifyStatus } from '../lib/providers.js'

const API = '/dsh-parcel-radar/api'

async function call(service, method, endpoint, body) {
  const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body), 'utf8')])
  req.method = method
  req.url = API + endpoint
  const res = {
    statusCode: 200,
    headers: {},
    writeHead(code, headers) {
      this.statusCode = code
      this.headers = headers || {}
    },
    end(chunk) {
      this.body = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || '')
    },
  }
  await service.handle(req, res, { connection: { requestRejection: () => undefined } })
  const json = res.body ? JSON.parse(res.body) : null
  return { code: res.statusCode, json }
}

async function waitFor(check, label = 'condition') {
  const deadline = Date.now() + 2500
  while (Date.now() < deadline) {
    if (check()) return
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error(`timed out waiting for ${label}`)
}

async function addAndWait(service, number) {
  const { code, json } = await call(service, 'POST', '/add', { numbers: number })
  assert.equal(code, 200)
  assert.equal(json.result.added.length, 1)
  const id = json.parcels[0].id
  await waitFor(() => {
    const p = service.publicState().parcels.find((item) => item.id === id)
    return p && !p.checking && p.lastCheckedAt
  }, 'initial lookup')
  return id
}

function assertNoInfo(parcel) {
  assert.equal(parcel.status, 'no_info')
  assert.equal(parcel.statusLabel, '暂无物流信息')
  assert.deepEqual(parcel.nodes, [])
  assert.equal(parcel.latestText, '')
  assert.equal(parcel.latestTime, '')
  assert.equal(parcel.note, '')
  assert.equal(parcel.lastSuccessAt, null)
}

test('no usable trace clears the previous trace and never invents a status', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'parcel-radar-test-'))
  let result = {
    provider: 'test-provider',
    providerLabel: '测试来源',
    carrierName: '顺丰速运',
    carrierCode: 'shunfeng',
    status: 'in_transit',
    statusLabel: '运输中',
    nodes: [{ time: '2026-12-27 09:00:00', text: '真实的首条测试轨迹' }],
  }
  let calls = 0
  const service = createParcelService({ dataDir: dir, lookup: async () => { calls++; return result } })
  try {
    const id = await addAndWait(service, 'SFTEST000001')
    assert.equal(calls, 1)
    assert.equal(service.publicState().parcels[0].latestText, '真实的首条测试轨迹')

    // Simulate a provider response with a status but zero usable scans.
    // Even contradictory metadata must collapse to the honest empty state.
    result = {
      provider: 'kuaidi100',
      providerLabel: '快递100',
      carrierName: '',
      carrierCode: '',
      status: 'delivered',
      statusLabel: '已签收',
      nodes: [],
      note: '可能刚发货还没揽收',
    }
    await call(service, 'POST', '/refresh', { id })
    await waitFor(() => service.publicState().parcels[0].status === 'no_info' && !service.publicState().parcels[0].checking, 'empty result')
    const empty = service.publicState().parcels[0]
    assertNoInfo(empty)
    assert.equal(empty.provider, '')
    assert.equal(empty.providerLabel, '')
    assert.equal(empty.error, '')
    // A failed lookup must not erase the carrier we already know.
    assert.equal(empty.carrierName, '顺丰速运')
    assert.equal(empty.carrierCode, 'shunfeng')
    const savedEmpty = JSON.parse(await readFile(join(dir, 'parcels.json'), 'utf8'))
    assertNoInfo(savedEmpty.parcels[0])
    assert.equal(JSON.stringify(savedEmpty).includes('真实的首条测试轨迹'), false)
    assert.equal(JSON.stringify(savedEmpty).includes('可能刚发货'), false)

    // A later real response restores normal display.
    result = {
      ...result,
      status: 'delivered',
      statusLabel: '已签收',
      nodes: [{ time: '2026-12-27 12:00:00', text: '快件已由【鼓楼营业点】派送，请保持电话畅通' }],
      note: '',
    }
    await call(service, 'POST', '/refresh', { id })
    await waitFor(() => service.publicState().parcels[0].status === 'out_for_delivery' && !service.publicState().parcels[0].checking, 'recovery')
    const recovered = service.publicState().parcels[0]
    assert.equal(recovered.latestText, '快件已由【鼓楼营业点】派送，请保持电话畅通')
    assert.equal(recovered.status, 'out_for_delivery')
    assert.equal(recovered.statusLabel, '派送中')
    assert.equal(recovered.error, '')
    assert.ok(recovered.lastSuccessAt)
  } finally {
    service.stop()
    await rm(dir, { recursive: true, force: true })
  }
})

test('network failure drops the old trace and reports a failure reason with no-info state', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'parcel-radar-test-'))
  let fail = false
  const service = createParcelService({
    dataDir: dir,
    lookup: async () => {
      if (fail) throw new Error('供应商暂时不可用')
      return {
        provider: 'test-provider',
        providerLabel: '测试来源',
        carrierName: '中通快递',
        carrierCode: 'zhongtong',
        status: 'in_transit',
        statusLabel: '运输中',
        nodes: [{ time: '2026-12-27 08:00:00', text: '旧的成功结果' }],
      }
    },
  })
  try {
    const id = await addAndWait(service, 'ZTTEST000002')
    assert.equal(service.publicState().parcels[0].latestText, '旧的成功结果')
    fail = true
    await call(service, 'POST', '/refresh', { id })
    await waitFor(() => service.publicState().parcels[0].status === 'no_info' && !service.publicState().parcels[0].checking, 'failed refresh')
    const failed = service.publicState().parcels[0]
    assertNoInfo(failed)
    assert.equal(failed.error, '供应商暂时不可用')
    assert.equal(failed.provider, '')
    assert.equal(failed.providerLabel, '')
    const saved = JSON.parse(await readFile(join(dir, 'parcels.json'), 'utf8'))
    assertNoInfo(saved.parcels[0])
    assert.equal(JSON.stringify(saved).includes('旧的成功结果'), false)
  } finally {
    service.stop()
    await rm(dir, { recursive: true, force: true })
  }
})

test('legacy failed snapshots normalize to no-info while real traces with unknown progress stay visible', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'parcel-radar-test-'))
  const base = {
    id: 'x',
    trackingNumber: 'TEST000003',
    nickname: '',
    requestedCarrier: '',
    carrierName: '测试快递',
    carrierCode: 'test',
    provider: 'test-provider',
    providerLabel: '测试来源',
    addedAt: '2026-12-27T00:00:00.000Z',
    updatedAt: '2026-12-27T00:00:00.000Z',
    lastCheckedAt: '2026-12-27T00:00:00.000Z',
    lastSuccessAt: '2026-12-27T00:00:00.000Z',
    statusChangedAt: null,
  }
  const raw = {
    version: 1,
    settings: { autoRefresh: false, intervalMinutes: 10, redactSensitive: false },
    lastSweepAt: null,
    lastSweepFinishedAt: null,
    parcels: [
      {
        ...base,
        id: 'stale-error',
        trackingNumber: 'STALE0000001',
        carrierName: '未识别快递公司',
        carrierCode: 'shunfeng',
        status: 'in_transit',
        statusLabel: '运输中',
        nodes: [{ time: '2026-12-26 10:00:00', text: '过期的旧轨迹' }],
        latestText: '过期的旧轨迹',
        latestTime: '2026-12-26 10:00:00',
        note: '',
        error: 'HTTP 502',
      },
      {
        ...base,
        id: 'real-unknown',
        trackingNumber: 'REAL00000002',
        status: 'unknown',
        statusLabel: '已下单',
        nodes: [{ time: '2026-12-27 09:30:00', text: '等待干线运输' }],
        latestText: '等待干线运输',
        latestTime: '2026-12-27 09:30:00',
        note: '',
        error: '',
      },
      {
        ...base,
        id: 'conflicting-state',
        trackingNumber: 'REAL00000004',
        status: 'delivered',
        statusLabel: '已签收',
        nodes: [{ time: '2026-12-27 09:40:00', text: '快件已由【鼓楼营业点】派送，请保持电话畅通' }],
        latestText: '快件已由【鼓楼营业点】派送，请保持电话畅通',
        latestTime: '2026-12-27 09:40:00',
        note: '',
        error: '',
      },
      {
        ...base,
        id: 'empty-unknown',
        trackingNumber: 'EMPTY0000003',
        status: 'unknown',
        statusLabel: '暂无轨迹',
        nodes: [],
        latestText: '',
        latestTime: '',
        note: '可能还没揽收',
        error: '',
      },
    ],
  }
  await writeFile(join(dir, 'parcels.json'), JSON.stringify(raw), 'utf8')
  const service = createParcelService({ dataDir: dir, lookup: async () => { throw new Error('should not query during load') } })
  try {
    await service.load()
    const parcels = service.publicState().parcels
    const stale = parcels.find((p) => p.id === 'stale-error')
    assertNoInfo(stale)
    assert.equal(stale.error, 'HTTP 502')
    assert.equal(stale.provider, '')
    assert.equal(stale.providerLabel, '')
    assert.equal(stale.carrierName, '顺丰速运')
    assert.equal(stale.carrierCode, 'shunfeng')

    const realUnknown = parcels.find((p) => p.id === 'real-unknown')
    assert.equal(realUnknown.status, 'unknown')
    assert.equal(realUnknown.statusLabel, '已下单')
    assert.equal(realUnknown.nodes.length, 1)
    assert.equal(realUnknown.latestText, '等待干线运输')
    assert.ok(realUnknown.lastSuccessAt)

    const conflicting = parcels.find((p) => p.id === 'conflicting-state')
    assert.equal(conflicting.status, 'out_for_delivery')
    assert.equal(conflicting.statusLabel, '派送中')
    assert.equal(conflicting.latestText, '快件已由【鼓楼营业点】派送，请保持电话畅通')

    const empty = parcels.find((p) => p.id === 'empty-unknown')
    assertNoInfo(empty)
    assert.equal(JSON.stringify(parcels).includes('可能还没揽收'), false)
  } finally {
    service.stop()
    await rm(dir, { recursive: true, force: true })
  }
})

test('delivery wording is not mislabeled as signed for, while explicit signed-for remains delivered', () => {
  assert.equal(classifyStatus('', '快件已由【鼓楼营业点】派送，请保持电话畅通'), 'out_for_delivery')
  assert.equal(classifyStatus('', '快件已签收，感谢使用顺丰速运'), 'delivered')
  assert.equal(STATUS_LABELS.no_info, '暂无物流信息')
  assert.equal(STATUS_LABELS.unknown, '状态未知')
})
