/**
 * 快递雷达 · DSH host plugin.
 *
 * Owns the local parcel store, keyless provider polling and the authenticated
 * HTTP API consumed by ./client.js. All data stays on this machine; provider
 * requests carry only the tracking number (plus an optional carrier code).
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import {
  CARRIER_OPTIONS,
  STATUS_LABELS,
  classifyStatus,
  lookupParcel,
} from './providers.js'

export const name = 'dsh-parcel-radar'
export const inject = ['connection', 'webServer']

export const ROUTE_PREFIX = '/dsh-parcel-radar/api'
export const DEFAULT_DATA_DIR = resolve(
  process.env.DSH_HOME || join(homedir(), '.dsh'),
  'storages',
  'parcel-radar',
)
const STORE_VERSION = 1
const MAX_PARCELS = 120
const ALLOWED_INTERVALS = [5, 10, 15, 30, 60]
const BODY_LIMIT = 128 * 1024

export function resolveDataDir(value) {
  const configured = typeof value === 'string' ? value.trim() : ''
  return configured ? resolve(configured) : DEFAULT_DATA_DIR
}

function isoNow() {
  return new Date().toISOString()
}

function freshState() {
  return {
    version: STORE_VERSION,
    settings: {
      autoRefresh: true,
      intervalMinutes: 10,
      redactSensitive: false,
    },
    lastSweepAt: null,
    lastSweepFinishedAt: null,
    parcels: [],
  }
}

function normalizeStoredParcel(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.trackingNumber !== 'string') return null
  const nodes = Array.isArray(raw.nodes)
    ? raw.nodes
        .filter((n) => n && typeof n === 'object' && n.text)
        .map((n) => ({
          time: typeof n.time === 'string' ? n.time : '',
          text: String(n.text),
          ...(n.location ? { location: String(n.location) } : {}),
        }))
    : []
  const rawError = typeof raw.error === 'string' ? raw.error : ''
  const rawCarrierName = typeof raw.carrierName === 'string' ? raw.carrierName.trim() : ''
  const carrierCode = typeof raw.carrierCode === 'string' ? raw.carrierCode : ''
  const requestedCarrier = typeof raw.requestedCarrier === 'string' ? raw.requestedCarrier : ''
  const knownCarrier = CARRIER_OPTIONS.find(
    (c) => c.code.toLowerCase() === carrierCode.toLowerCase() || c.code === requestedCarrier,
  )
  const carrierName = knownCarrier && ['', '快递', '待识别', '未识别快递公司', '等待识别快递公司'].includes(rawCarrierName)
    ? knownCarrier.name
    : rawCarrierName
  // A failed refresh has no trustworthy current trace. Do not carry a stale
  // snapshot forward as if it were still current.
  const hasTrace = nodes.length > 0 && !rawError.trim()
  const storedLabel = typeof raw.statusLabel === 'string' ? raw.statusLabel.trim() : ''
  let status = raw.status in STATUS_LABELS ? raw.status : 'unknown'
  let statusLabel = storedLabel || STATUS_LABELS[status]
  if (!hasTrace) {
    status = 'no_info'
    statusLabel = STATUS_LABELS.no_info
  } else {
    // The latest real scan is the source of truth. Older versions could
    // persist a numeric provider state that contradicted the displayed label
    // or event text (e.g. "已签收" beside "正在派送"). Re-derive both here.
    const fromText = classifyStatus('', nodes[0].text)
    const fromLabel = classifyStatus('', storedLabel)
    if (fromText !== 'unknown') status = fromText
    else if (fromLabel !== 'unknown') status = fromLabel
    if (status === 'unknown') {
      if (!storedLabel || ['暂无轨迹', '暂无物流轨迹', '暂无物流信息'].includes(storedLabel)) statusLabel = STATUS_LABELS.unknown
    } else if (fromLabel !== status) {
      statusLabel = STATUS_LABELS[status]
    }
  }
  const p = {
    id: typeof raw.id === 'string' ? raw.id : randomUUID(),
    trackingNumber: raw.trackingNumber.trim().toUpperCase(),
    nickname: typeof raw.nickname === 'string' ? raw.nickname.slice(0, 80) : '',
    requestedCarrier,
    carrierName,
    carrierCode,
    provider: hasTrace && typeof raw.provider === 'string' ? raw.provider : '',
    providerLabel: hasTrace && typeof raw.providerLabel === 'string' ? raw.providerLabel : '',
    status,
    statusLabel,
    nodes: hasTrace ? nodes : [],
    latestText: hasTrace ? (typeof raw.latestText === 'string' ? raw.latestText : nodes[0].text) : '',
    latestTime: hasTrace ? (typeof raw.latestTime === 'string' ? raw.latestTime : nodes[0].time) : '',
    note: hasTrace && typeof raw.note === 'string' ? raw.note : '',
    error: rawError,
    addedAt: typeof raw.addedAt === 'string' ? raw.addedAt : isoNow(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : isoNow(),
    lastCheckedAt: typeof raw.lastCheckedAt === 'string' ? raw.lastCheckedAt : null,
    lastSuccessAt: hasTrace && typeof raw.lastSuccessAt === 'string' ? raw.lastSuccessAt : null,
    statusChangedAt: typeof raw.statusChangedAt === 'string' ? raw.statusChangedAt : null,
  }
  return p
}

export function createParcelService(options = {}) {
  const dataDir = resolveDataDir(options.dataDir)
  const storeFile = join(dataDir, 'parcels.json')
  const lookup = typeof options.lookup === 'function' ? options.lookup : lookupParcel
  let state = freshState()
  let loaded = null
  let saveChain = Promise.resolve()
  let timer = null
  let stopped = false
  let workChain = Promise.resolve()
  const checking = new Set()
  const queued = new Set()

  function normalizeState(raw) {
    const base = freshState()
    if (!raw || typeof raw !== 'object') return base
    const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {}
    const interval = Number(s.intervalMinutes)
    base.settings.autoRefresh = typeof s.autoRefresh === 'boolean' ? s.autoRefresh : true
    base.settings.intervalMinutes = ALLOWED_INTERVALS.includes(interval) ? interval : 10
    base.settings.redactSensitive = typeof s.redactSensitive === 'boolean' ? s.redactSensitive : false
    base.lastSweepAt = typeof raw.lastSweepAt === 'string' ? raw.lastSweepAt : null
    base.lastSweepFinishedAt = typeof raw.lastSweepFinishedAt === 'string' ? raw.lastSweepFinishedAt : null
    base.parcels = Array.isArray(raw.parcels) ? raw.parcels.map(normalizeStoredParcel).filter(Boolean) : []
    return base
  }

  async function load() {
    if (loaded) return loaded
    loaded = (async () => {
      try {
        await mkdir(dataDir, { recursive: true })
        const raw = await readFile(storeFile, 'utf8')
        state = normalizeState(JSON.parse(raw))
      } catch (error) {
        if (error && error.code === 'ENOENT') state = freshState()
        else {
          console.warn('[dsh-parcel-radar] store could not be read; starting fresh:', error && error.message)
          state = freshState()
        }
      }
      return state
    })()
    return loaded
  }

  function persist() {
    const snapshot = JSON.stringify(state, null, 2)
    saveChain = saveChain
      .catch(() => {})
      .then(async () => {
        await mkdir(dataDir, { recursive: true })
        const tmp = `${storeFile}.${process.pid}.tmp`
        await writeFile(tmp, snapshot, 'utf8')
        await rename(tmp, storeFile)
      })
      .catch((error) => {
        console.error('[dsh-parcel-radar] failed to save store:', error)
      })
    return saveChain
  }

  function schedule() {
    if (timer) clearInterval(timer)
    timer = null
    if (stopped || !state.settings.autoRefresh) return
    const ms = state.settings.intervalMinutes * 60_000
    timer = setInterval(() => {
      queueActiveRefresh({ force: false }).catch((error) =>
        console.warn('[dsh-parcel-radar] scheduled refresh failed:', error),
      )
    }, ms)
    timer.unref?.()
  }

  function activeIds() {
    return state.parcels.filter((p) => p.status !== 'delivered').map((p) => p.id)
  }

  function queueActiveRefresh({ force }) {
    if (stopped) return Promise.resolve()
    state.lastSweepAt = isoNow()
    const ids = activeIds()
    if (ids.length === 0) {
      state.lastSweepFinishedAt = isoNow()
      return persist()
    }
    enqueue(ids, { force })
    return persist()
  }

  async function refreshOne(id, { force = false } = {}) {
    const parcel = state.parcels.find((p) => p.id === id)
    if (!parcel || checking.has(id)) return
    if (!force && parcel.status === 'delivered') return
    checking.add(id)
    const previousStatus = parcel.status
    const started = Date.now()
    try {
      const result = await lookup(parcel.trackingNumber, {
        carrierCode: parcel.requestedCarrier || '',
      })
      // The user may have deleted this parcel while the request was in flight.
      if (!state.parcels.includes(parcel)) return
      const previousLatest = parcel.latestText
      const now = isoNow()
      if (result.carrierName) parcel.carrierName = result.carrierName
      if (result.carrierCode) parcel.carrierCode = result.carrierCode
      const nodes = Array.isArray(result.nodes)
        ? result.nodes.filter((node) => node && typeof node.text === 'string' && node.text.trim())
        : []
      if (nodes.length === 0) {
        // No usable scan was returned. Discard every old or partial display
        // field and persist an explicit, honest no-information state.
        parcel.provider = ''
        parcel.providerLabel = ''
        parcel.status = 'no_info'
        parcel.statusLabel = STATUS_LABELS.no_info
        parcel.nodes = []
        parcel.latestTime = ''
        parcel.latestText = ''
        parcel.note = ''
        parcel.error = ''
        parcel.lastSuccessAt = null
      } else {
        parcel.provider = result.provider || ''
        parcel.providerLabel = result.providerLabel || ''
        // Trust the actual latest scan over a generic/numeric provider state
        // or a conflicting summary label.
        const resultLabel = result.statusLabel || result.carrierStatus || ''
        const fromText = classifyStatus('', nodes[0].text)
        const fromLabel = classifyStatus('', resultLabel)
        const fromResult = result.status && result.status !== 'no_info' ? result.status : 'unknown'
        parcel.status = fromText !== 'unknown' ? fromText : fromLabel !== 'unknown' ? fromLabel : fromResult
        parcel.statusLabel = parcel.status === 'unknown'
          ? (resultLabel || STATUS_LABELS.unknown)
          : fromLabel === parcel.status
            ? (resultLabel || STATUS_LABELS[parcel.status])
            : STATUS_LABELS[parcel.status]
        parcel.nodes = nodes
        parcel.latestTime = nodes[0].time || ''
        parcel.latestText = nodes[0].text || ''
        parcel.note = result.note || ''
        parcel.error = ''
        parcel.lastSuccessAt = now
      }
      parcel.lastCheckedAt = now
      if (
        (previousStatus !== parcel.status && previousStatus !== 'unknown') ||
        (nodes.length > 0 && previousLatest && parcel.latestText && previousLatest !== parcel.latestText)
      ) {
        parcel.statusChangedAt = now
      }
      parcel.updatedAt = now
    } catch (error) {
      if (!state.parcels.includes(parcel)) return
      const now = isoNow()
      parcel.error = error instanceof Error ? error.message : String(error)
      parcel.provider = ''
      parcel.providerLabel = ''
      parcel.status = 'no_info'
      parcel.statusLabel = STATUS_LABELS.no_info
      parcel.nodes = []
      parcel.latestTime = ''
      parcel.latestText = ''
      parcel.note = ''
      parcel.lastSuccessAt = null
      parcel.lastCheckedAt = now
      parcel.updatedAt = now
      if (previousStatus !== parcel.status && previousStatus !== 'unknown') parcel.statusChangedAt = now
    } finally {
      checking.delete(id)
      if (state.parcels.includes(parcel)) await persist()
    }
    // Keep the call site readable for timing-sensitive debugging.
    void started
  }

  function enqueue(ids, { force = false } = {}) {
    for (const id of ids) {
      if (checking.has(id) || queued.has(id)) continue
      if (!force && state.parcels.find((p) => p.id === id)?.status === 'delivered') continue
      queued.add(id)
      workChain = workChain
        .catch(() => {})
        .then(async () => {
          queued.delete(id)
          if (stopped) return
          await refreshOne(id, { force })
          state.lastSweepFinishedAt = isoNow()
        })
        .catch((error) => console.warn('[dsh-parcel-radar] refresh queue error:', error))
    }
    return workChain
  }

  function publicState() {
    return {
      ok: true,
      parcels: state.parcels.map((p) => ({ ...p, checking: checking.has(p.id) || queued.has(p.id) })),
      settings: { ...state.settings },
      lastSweepAt: state.lastSweepAt,
      lastSweepFinishedAt: state.lastSweepFinishedAt,
      meta: {
        version: '0.3.1',
        providers: ['菜鸟', '快递100'],
        carriers: CARRIER_OPTIONS,
        intervals: ALLOWED_INTERVALS,
        dataDir,
      },
    }
  }

  async function addParcels(inputNumbers, requestedCarrier = '') {
    const raw = Array.isArray(inputNumbers) ? inputNumbers.join('\n') : String(inputNumbers || '')
    const tokens = raw
      .split(/[\s,，、;；]+/u)
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean)
    const added = []
    const skipped = []
    const invalid = []
    for (const token of [...new Set(tokens)]) {
      if (!/^[A-Z0-9-]{6,32}$/.test(token)) {
        invalid.push(token)
        continue
      }
      if (state.parcels.some((p) => p.trackingNumber === token)) {
        skipped.push({ trackingNumber: token, reason: '已在追踪列表中' })
        continue
      }
      if (state.parcels.length >= MAX_PARCELS) {
        throw new Error(`最多同时追踪 ${MAX_PARCELS} 个包裹，请先删除已签收的包裹。`)
      }
      const now = isoNow()
      const parcel = {
        id: randomUUID(),
        trackingNumber: token,
        nickname: '',
        requestedCarrier: typeof requestedCarrier === 'string' ? requestedCarrier : '',
        carrierName: '',
        carrierCode: '',
        provider: '',
        providerLabel: '',
        status: 'unknown',
        statusLabel: '正在查询',
        nodes: [],
        latestText: '',
        latestTime: '',
        note: '',
        error: '',
        addedAt: now,
        updatedAt: now,
        lastCheckedAt: null,
        lastSuccessAt: null,
        statusChangedAt: null,
      }
      state.parcels.push(parcel)
      added.push(parcel)
    }
    if (added.length > 0 || invalid.length > 0 || skipped.length > 0) await persist()
    if (added.length > 0) {
      state.lastSweepAt = isoNow()
      enqueue(added.map((p) => p.id), { force: true })
    }
    return { added: added.map((p) => p.trackingNumber), skipped, invalid }
  }

  function requireParcel(id) {
    const parcel = state.parcels.find((p) => p.id === id)
    if (!parcel) throw new Error('找不到这个包裹，可能已经删除。')
    return parcel
  }

  async function removeParcel(id) {
    const index = state.parcels.findIndex((p) => p.id === id)
    if (index < 0) return false
    state.parcels.splice(index, 1)
    // If a request is still in flight its result will be ignored (see refreshOne).
    queued.delete(id)
    await persist()
    return true
  }

  async function updateParcel(body) {
    const parcel = requireParcel(String(body.id || ''))
    let needsRefresh = false
    if (typeof body.nickname === 'string') parcel.nickname = body.nickname.trim().slice(0, 80)
    if (typeof body.requestedCarrier === 'string') {
      const code = body.requestedCarrier.trim()
      if (code !== '' && !CARRIER_OPTIONS.some((c) => c.code === code)) throw new Error('不支持的快递公司代码')
      if (code !== parcel.requestedCarrier) {
        parcel.requestedCarrier = code
        needsRefresh = true
      }
    }
    parcel.updatedAt = isoNow()
    await persist()
    if (needsRefresh) enqueue([parcel.id], { force: true })
    return parcel
  }

  async function updateSettings(body) {
    const next = { ...state.settings }
    if (typeof body.autoRefresh === 'boolean') next.autoRefresh = body.autoRefresh
    if (typeof body.redactSensitive === 'boolean') next.redactSensitive = body.redactSensitive
    if (body.intervalMinutes !== undefined) {
      const interval = Number(body.intervalMinutes)
      if (!ALLOWED_INTERVALS.includes(interval)) throw new Error('自动刷新间隔仅支持 5、10、15、30、60 分钟')
      next.intervalMinutes = interval
    }
    const refreshBehaviorChanged = next.autoRefresh !== state.settings.autoRefresh || next.intervalMinutes !== state.settings.intervalMinutes
    state.settings = next
    await persist()
    if (refreshBehaviorChanged) {
      schedule()
      if (next.autoRefresh) {
        // Make a freshly enabled monitor give prompt feedback for stale items.
        const stale = state.parcels
          .filter((p) => p.status !== 'delivered')
          .filter((p) => !p.lastCheckedAt || Date.now() - new Date(p.lastCheckedAt).getTime() > next.intervalMinutes * 60_000)
          .map((p) => p.id)
        if (stale.length > 0) queueActiveRefresh({ force: false })
      }
    }
    return state.settings
  }

  function json(res, code, value) {
    const body = JSON.stringify(value)
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    })
    res.end(body)
  }

  async function readBody(req) {
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > BODY_LIMIT) {
        const error = new Error('请求内容过大')
        error.statusCode = 413
        throw error
      }
      chunks.push(chunk)
    }
    if (chunks.length === 0) return {}
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      const error = new Error('请求不是有效的 JSON')
      error.statusCode = 400
      throw error
    }
  }

  async function handle(req, res, webCtx, peer) {
    const rejectOwner = (p) => {
      if (p === null || typeof p !== 'object') return undefined
      if (p.principal === null || typeof p.principal !== 'object') return undefined
      return p.principal.kind === 'owner' ? undefined : 403
    }
    let rejection
    if (peer !== undefined) rejection = rejectOwner(peer)
    else if (typeof webCtx.connection.requestRejection === 'function') rejection = webCtx.connection.requestRejection(req)
    else if (typeof webCtx.connection.admit === 'function') {
      const admission = webCtx.connection.admit(req)
      rejection = 'rejection' in admission ? admission.rejection : rejectOwner(admission.peer)
    }
    if (rejection !== undefined) {
      res.writeHead(rejection)
      res.end(rejection === 401 ? 'unauthorized' : 'forbidden')
      return
    }
    try {
      await load()
      const pathname = new URL(req.url || '/', 'http://dsh.internal').pathname
      const endpoint = pathname.startsWith(ROUTE_PREFIX) ? pathname.slice(ROUTE_PREFIX.length) || '/' : pathname
      if (req.method === 'GET' && endpoint === '/state') {
        json(res, 200, publicState())
        return
      }
      if (req.method !== 'POST') {
        json(res, 405, { ok: false, error: '只支持 GET /state 或 POST 操作' })
        return
      }
      const body = await readBody(req)
      switch (endpoint) {
        case '/add': {
          const result = await addParcels(body.numbers, body.carrier || '')
          json(res, 200, { ...publicState(), action: 'add', result })
          break
        }
        case '/refresh': {
          const id = typeof body.id === 'string' ? body.id : ''
          if (id) {
            requireParcel(id)
            enqueue([id], { force: true })
          } else {
            const ids = activeIds()
            if (ids.length > 0) {
              state.lastSweepAt = isoNow()
              enqueue(ids, { force: true })
              await persist()
            }
          }
          json(res, 200, publicState())
          break
        }
        case '/remove': {
          const removed = await removeParcel(String(body.id || ''))
          json(res, 200, { ...publicState(), action: 'remove', removed })
          break
        }
        case '/update': {
          const parcel = await updateParcel(body)
          json(res, 200, { ...publicState(), action: 'update', parcelId: parcel.id })
          break
        }
        case '/settings': {
          const settings = await updateSettings(body)
          json(res, 200, { ...publicState(), action: 'settings', settings })
          break
        }
        default:
          json(res, 404, { ok: false, error: '未知操作' })
      }
    } catch (error) {
      const code = error && error.statusCode ? error.statusCode : 400
      if (code >= 500) console.error('[dsh-parcel-radar]', error)
      json(res, code, { ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  function start() {
    stopped = false
    load().then(() => {
      if (stopped) return
      schedule()
      // Background monitoring works even if the user never opens the page.
      // First sweep runs shortly after host start; manual refresh is immediate.
      const bootTimer = setTimeout(() => {
        if (stopped) return
        const stale = state.parcels
          .filter((p) => p.status !== 'delivered')
          .filter((p) => !p.lastCheckedAt || Date.now() - new Date(p.lastCheckedAt).getTime() > 30_000)
          .map((p) => p.id)
        if (stale.length > 0) queueActiveRefresh({ force: false })
      }, 1200)
      bootTimer.unref?.()
      if (timer) timer.unref?.()
    })
  }

  function stop() {
    stopped = true
    if (timer) clearInterval(timer)
    timer = null
  }

  return {
    start,
    stop,
    load,
    handle,
    publicState,
    queueActiveRefresh,
  }
}

export function apply(ctx, config = {}) {
  const service = createParcelService({ dataDir: config && config.dataDir })
  ctx.effect(() => {
    service.start()
    return () => service.stop()
  }, 'dsh-parcel-radar: background polling')
  ctx.inject(['connection', 'webServer'], (webCtx) => {
    webCtx.effect(
      () =>
        webCtx.webServer.register({
          kind: 'prefix',
          path: ROUTE_PREFIX,
          auth: 'required',
          handler: (req, res, peer) => service.handle(req, res, webCtx, peer),
        }),
      'dsh-parcel-radar: authenticated API',
    )
  })
}
