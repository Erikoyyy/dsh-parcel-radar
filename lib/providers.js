/**
 * Free, keyless parcel lookup providers for 快递雷达.
 *
 * This JavaScript implementation is independently written. Public request
 * shapes and protocol details were checked against community references
 * (see README.md and THIRD_PARTY_NOTICES.md):
 *   - mykohuang/kuaidi-skill (MIT): anonymous Cainiao / Taobao MTOP route
 *   - ha-parcel-integrations/ha-cainiao (MIT): public carrier status vocabulary
 *   - wrecallo/mcp_express_tracker (no license at review): only the public
 *     kuaidi100 free-query endpoint/parameter names and general status terms;
 *     no source code or documentation from that repository is copied.
 *
 * Nothing in this module reads local files or credentials. It sends only the
 * supplied tracking number to the two public logistics endpoints above.
 */
import { createHash, randomBytes } from 'node:crypto'

const UA_MTOP =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36'
const UA_DESKTOP =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'

const MTOP_HOST = 'https://h5api.m.taobao.com'
const MTOP_APP_KEY = '12574478'
const MTOP_REFERER = 'https://h5.m.taobao.com/'
const API_PID = 'mtop.cainiao.logisticsdetail.packages.pid.orderCode.mailNo.get'
const API_CP = 'mtop.taobao.logisticsDetailTraceQueryService.queryCpByMailNo'
const API_TRACE = 'mtop.taobao.logisticstracedetailservice.queryalltrace'

const KUAIDI100_REFERER = 'https://www.kuaidi100.com/'

export const CARRIER_OPTIONS = [
  { code: 'shunfeng', name: '顺丰速运' },
  { code: 'zhongtong', name: '中通快递' },
  { code: 'yuantong', name: '圆通速递' },
  { code: 'shentong', name: '申通快递' },
  { code: 'yunda', name: '韵达快递' },
  { code: 'jtexpress', name: '极兔速递' },
  { code: 'jd', name: '京东物流' },
  { code: 'ems', name: 'EMS' },
  { code: 'youzhengguonei', name: '邮政快递包裹' },
  { code: 'debangwuliu', name: '德邦快递' },
  { code: 'huitongkuaidi', name: '百世快递' },
  { code: 'kye', name: '跨越速运' },
]

export const STATUS_LABELS = {
  in_transit: '运输中',
  out_for_delivery: '派送中',
  pickup: '待取件',
  delivered: '已签收',
  returning: '退回中',
  exception: '异常',
  unknown: '状态未知',
  no_info: '暂无物流信息',
}

export class ProviderError extends Error {
  constructor(message, { code = 'provider_error', cause } = {}) {
    super(message, cause ? { cause } : undefined)
    this.name = 'ProviderError'
    this.code = code
  }
}

function timeout(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms)
  }
  const controller = new AbortController()
  setTimeout(() => controller.abort(), ms).unref?.()
  return controller.signal
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// ───────────────────────── canonical status mapping ─────────────────────────

const STATUS_CODE_KIND = {
  SIGN: 'delivered',
  SIGNED: 'delivered',
  AGENT_SIGN: 'delivered',
  DELIVERED: 'delivered',
  RECEIPT: 'delivered',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  OUTSIDE_DELIVERY: 'out_for_delivery',
  DELIVERING: 'out_for_delivery',
  DELIVERY: 'out_for_delivery',
  DELIVERYING: 'out_for_delivery',
  SENDING: 'out_for_delivery',
  DISPATCH: 'out_for_delivery',
  ARRIVAL_PICKUP: 'pickup',
  ARRIVED_PICKUP: 'pickup',
  TO_BE_PICKED_UP: 'pickup',
  WAIT_FOR_PICKUP: 'pickup',
  PICKUP: 'pickup',
  RETURN: 'returning',
  RETURNING: 'returning',
  RETURNING_SIGN: 'returning',
  REJECT: 'returning',
  REJECTED: 'returning',
  CANCEL: 'exception',
  CANCELLED: 'exception',
  CANCELED: 'exception',
  FAILED: 'exception',
  FAILURE: 'exception',
  EXCEPTION: 'exception',
  PROBLEM: 'exception',
  LOST: 'exception',
  DAMAGED: 'exception',
  DAMAGE: 'exception',
  ABNORMAL: 'exception',
  ACCEPT: 'in_transit',
  ACCEPTED: 'in_transit',
  GOT: 'in_transit',
  TRANSPORT: 'in_transit',
  TRANSIT: 'in_transit',
  IN_TRANSIT: 'in_transit',
  SENDING_CITY: 'in_transit',
  SENT_CITY: 'in_transit',
  ARRIVAL: 'in_transit',
  ARRIVED: 'in_transit',
  DEPART: 'in_transit',
  DEPARTED: 'in_transit',
  SENT: 'in_transit',
  WAIT_SEND: 'in_transit',
}

/**
 * Map a normalized or human-readable carrier status to our small vocabulary.
 * Chinese descriptions come first; they are what both upstreams actually show.
 */
export function classifyStatus(code, description = '') {
  const c = String(code || '').toUpperCase().replace(/[\s-]+/g, '_')
  const d = String(description || '')
  const codeKind = STATUS_CODE_KIND[c]

  if (codeKind === 'returning' || /退回|退件|退签|退回中|拒收|拒签/.test(d)) return 'returning'
  if (codeKind === 'exception' || /失败|异常|问题件|问题包裹|滞留|延误|破损|丢失|无法联系|派送不成功|拒收后/.test(d)) return 'exception'
  if (codeKind === 'delivered' || /已签收|签收成功|签收人|本人签收|他人代签|代签收|已妥投|妥投/.test(d)) return 'delivered'
  if (codeKind === 'pickup' || /待取件|待自提|待领取|已代收|请.*取件|驿站.*签收|已到.*驿站/.test(d)) return 'pickup'
  if (codeKind === 'out_for_delivery' || /派送中|派件中|正在派送|正在为你派送|快递员.*派送|安排派送|即将派送|派送|派件/.test(d)) return 'out_for_delivery'
  if (codeKind === 'in_transit' || /已揽收|已揽件|已收件|揽收|运输中|在途|已发出|已离开|已到达|已到.*网点|已到达.*中心|转运|装车|发往|发出|已发货|离开.*网点|离开.*中心|已进入.*派送/.test(d)) return 'in_transit'
  if (/已下单|待揽收|等待揽收|待发货|已下单，待揽收/.test(d)) return 'unknown'
  return 'unknown'
}

const KUAIDI100_STATE = {
  0: 'in_transit', // 在途
  1: 'in_transit', // 已揽收
  2: 'out_for_delivery', // 派送中
  3: 'delivered', // 已签收
  4: 'returning', // 退签
  5: 'exception', // 问题件
  6: 'returning', // 退回
  7: 'in_transit', // 转投
  8: 'in_transit',
  9: 'exception', // 退件签收?
  10: 'exception',
  11: 'in_transit',
  12: 'in_transit',
  13: 'in_transit',
}

function normalizeTime(raw) {
  if (raw === null || raw === undefined) return ''
  const s = String(raw).trim()
  if (!s) return ''
  // Both providers use YYYY-MM-DD HH:mm:ss; trim milliseconds/timezone noise.
  const m = s.match(/^(\d{4}[-/]\d{1,2}[-/]\d{1,2})[ T](\d{1,2}:\d{2}(?::\d{2})?)/)
  if (!m) return s
  const extra = s.match(/\.(\d{2,3})/)
  return `${m[1].replace(/\//g, '-')} ${m[2]}${extra ? '.' + extra[1].slice(0, 3) : ''}`
}

function sortNodesDesc(nodes) {
  const seen = new Set()
  const cleaned = []
  nodes.forEach((node, i) => {
    const text = String(node.text || '').replace(/\r/g, '').trim()
    if (!text) return
    const time = normalizeTime(node.time)
    const key = `${time}|${text}`
    if (seen.has(key)) return
    seen.add(key)
    cleaned.push({
      time,
      text,
      ...(node.location ? { location: String(node.location).trim() } : {}),
      ...(node.code ? { code: String(node.code) } : {}),
      _ord: i,
    })
  })
  cleaned.sort((a, b) => {
    if (a.time && b.time && a.time !== b.time) return a.time < b.time ? 1 : -1
    if (a.time && !b.time) return -1
    if (!a.time && b.time) return 1
    return a._ord - b._ord
  })
  return cleaned.map(({ _ord, ...rest }) => rest)
}

// ───────────────────────── Cainiao / Taobao MTOP (keyless) ─────────────────────────

/** Short-lived MTOP device cookies. Kept in memory only, never written to disk. */
const mtopCookies = new Map()

function absorbCookies(headers) {
  let list = []
  if (headers && typeof headers.getSetCookie === 'function') list = headers.getSetCookie()
  else if (headers && typeof headers.get === 'function') {
    const raw = headers.get('set-cookie')
    if (raw) list = [raw]
  }
  for (const raw of list || []) {
    const first = String(raw).split(';')[0]
    const eq = first.indexOf('=')
    if (eq <= 0) continue
    const name = first.slice(0, eq).trim()
    const value = first.slice(eq + 1).trim()
    if (value) mtopCookies.set(name, value)
    else mtopCookies.delete(name)
  }
}

function mtopCookieHeader() {
  return [...mtopCookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
}

const MTOP_RETRY_MARKERS = ['TOKEN_EMPTY', 'TOKEN_EXPIRED', 'TOKEN_EXOIRED', 'ILLEGAL_ACCESS']
const MTOP_RATE_MARKERS = ['TRAFFIC_LIMIT', 'RGV587_ERROR', 'FAIL_SYS_USER_VALIDATE', 'PUNISH', 'ACCESS_LIMIT']

async function mtopCall(api, data, { version = '1.0', retries = 4, timeoutMs = 18_000 } = {}) {
  const ds = JSON.stringify(data)
  let last = null
  let lastError = null
  for (let attempt = 0; attempt < retries; attempt++) {
    const t = String(Date.now())
    const rawToken = mtopCookies.get('_m_h5_tk') || ''
    const token = rawToken.includes('_') ? rawToken.split('_')[0] : rawToken
    const sign = createHash('md5').update(`${token}&${t}&${MTOP_APP_KEY}&${ds}`).digest('hex')
    const query = new URLSearchParams({
      jsv: '2.7.4',
      appKey: MTOP_APP_KEY,
      t,
      sign,
      api,
      v: version,
      type: 'originaljson',
      dataType: 'json',
      data: ds,
    })
    const url = `${MTOP_HOST}/h5/${api.toLowerCase()}/${version}/?${query.toString()}`
    let response
    try {
      const headers = {
        'User-Agent': UA_MTOP,
        Referer: MTOP_REFERER,
        Accept: 'application/json, text/plain, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      }
      const cookie = mtopCookieHeader()
      if (cookie) headers.Cookie = cookie
      response = await fetch(url, { headers, signal: timeout(timeoutMs) })
    } catch (error) {
      lastError = error
      await sleep(600 + attempt * 500)
      continue
    }
    absorbCookies(response.headers)
    const raw = await response.text().catch(() => '')
    if (!response.ok) {
      lastError = new ProviderError(`菜鸟网关 HTTP ${response.status}`, { code: 'http_error' })
      await sleep(600 + attempt * 500)
      continue
    }
    let json
    try {
      json = JSON.parse(raw)
    } catch (error) {
      lastError = new ProviderError('菜鸟网关返回了无法解析的内容', { code: 'bad_response', cause: error })
      await sleep(600 + attempt * 500)
      continue
    }
    last = json
    const ret = String((json.ret && json.ret[0]) || '').toUpperCase()
    if (MTOP_RETRY_MARKERS.some((marker) => ret.includes(marker))) {
      await sleep(250 + attempt * 200)
      continue
    }
    if (MTOP_RATE_MARKERS.some((marker) => ret.includes(marker))) {
      throw new ProviderError('菜鸟免费查询接口暂时触发了频率限制，请稍后再试', { code: 'rate_limited' })
    }
    return json
  }
  if (last) return last
  throw new ProviderError('连接菜鸟免费查询接口失败，请检查网络', { code: 'network', cause: lastError })
}

function mtopSuccess(json) {
  return String((json && json.ret && json.ret[0]) || '').toUpperCase().startsWith('SUCCESS')
}

function extractMtopResult(json) {
  const result = json && json.data && json.data.result
  if (!Array.isArray(result) || result.length === 0) return null
  const pkg = result.find((item) => item && typeof item === 'object' && item.mailNo) || result[0]
  if (!pkg || typeof pkg !== 'object' || !pkg.mailNo) return null
  const company = Array.isArray(pkg.companyList) && pkg.companyList[0] ? pkg.companyList[0] : {}
  const rawDetails = Array.isArray(pkg.detailList) ? pkg.detailList : []
  const nodes = sortNodesDesc(
    rawDetails.map((node) => ({
      time:
        node.time ||
        node.occurTimeStr ||
        node.ocurrTimeStr ||
        node.gmtCreate ||
        node.statusTime ||
        '',
      text:
        node.standerdDesc ||
        node.standardDesc ||
        node.desc ||
        node.statusDesc ||
        node.content ||
        node.action ||
        '',
      code: node.status || node.action || '',
      statusDesc: node.statusDesc || '',
    })),
  )
  if (nodes.length === 0) return null
  const top = pkg.status || {}
  const latest = nodes[0]
  const topCode = typeof top === 'string' ? top : top.statusCode || top.code || ''
  const topDesc = typeof top === 'string' ? top : top.statusDesc || top.desc || ''
  let status = classifyStatus(topCode, topDesc)
  if (status === 'unknown') status = classifyStatus(latest.code, latest.statusDesc || latest.text)
  const carrierName = company.companyName || pkg.cpName || pkg.companyName || pkg.carrierName || '快递'
  const carrierCode = company.brandCode || company.resCode || pkg.brandCodeOrResCode || pkg.cpCode || ''
  const statusLabel = topDesc || latest.statusDesc || STATUS_LABELS[status]
  return {
    provider: 'cainiao',
    providerLabel: '菜鸟',
    carrierName,
    carrierCode,
    status,
    statusLabel,
    nodes,
  }
}

async function cainiaoLookup(mailNo) {
  let primary
  try {
    primary = await mtopCall(API_PID, { mailNo })
  } catch (error) {
    // A rate limit / network error here should still allow the second provider.
    throw error
  }
  if (mtopSuccess(primary)) {
    const parsed = extractMtopResult(primary)
    if (parsed) return parsed
  }
  // Fallback route used by the community skill: find carrier, then query trace.
  let cp = ''
  try {
    const byCarrier = await mtopCall(API_CP, { mailNo })
    const rows = byCarrier && byCarrier.data && byCarrier.data.result
    if (Array.isArray(rows) && rows[0] && typeof rows[0] === 'object') {
      cp = rows[0].tpCode || rows[0].cpCode || rows[0].code || ''
    }
  } catch (error) {
    if (error && error.code === 'rate_limited') throw error
  }
  const trace = await mtopCall(API_TRACE, {
    mailNo,
    cpCode: cp,
    actor: 'RECEIVER',
    isShowAllDetail: true,
    isShowExceptionDetail: true,
    isShowExpressMan: true,
    isShowConsignDetail: true,
    isShowDeliveryProgress: true,
    isShowStationProxyOrder: true,
    isShowServiceProvider: true,
    isStandard: true,
    isUnique: true,
    ignoreInvalidNode: true,
  })
  if (mtopSuccess(trace)) {
    const parsed = extractMtopResult(trace)
    if (parsed) {
      if (!parsed.carrierName || parsed.carrierName === '快递') {
        const match = CARRIER_OPTIONS.find((c) => c.code === cp)
        if (match) {
          parsed.carrierName = match.name
          parsed.carrierCode = cp
        }
      }
      return parsed
    }
  }
  return null
}

// ───────────────────────── kuaidi100 free query (keyless) ─────────────────────────

async function kuaidi100Json(url) {
  let response
  try {
    response = await fetch(url, {
      headers: {
        'User-Agent': UA_DESKTOP,
        Referer: KUAIDI100_REFERER,
        Accept: 'application/json,text/plain,*/*',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
      signal: timeout(15_000),
    })
  } catch (error) {
    throw new ProviderError('连接快递100免费查询接口失败', { code: 'network', cause: error })
  }
  const text = await response.text()
  if (!response.ok) throw new ProviderError(`快递100接口 HTTP ${response.status}`, { code: 'http_error' })
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new ProviderError('快递100返回了无法解析的内容，可能暂时被限流', { code: 'bad_response', cause: error })
  }
}

export async function detectKuaidi100Carriers(mailNo) {
  const url = `https://www.kuaidi100.com/autonumber/autoComNum?resultv2=1&text=${encodeURIComponent(mailNo)}`
  try {
    const json = await kuaidi100Json(url)
    if (Array.isArray(json.auto)) {
      return json.auto
        .filter((x) => x && x.comCode)
        .map((x) => ({ code: x.comCode, name: x.name || x.comCode }))
    }
    if (json.comCode) return [{ code: json.comCode, name: json.autoDest && json.autoDest[0] && json.autoDest[0].name || json.comCode }]
    return []
  } catch {
    return []
  }
}

export async function queryKuaidi100(mailNo, carrierCode) {
  const url = `https://www.kuaidi100.com/query?type=${encodeURIComponent(carrierCode)}&postid=${encodeURIComponent(mailNo)}&temp=${randomBytes(6).readUIntBE(0, 6) / 0xffffffff}`
  const json = await kuaidi100Json(url)
  if (String(json.status) !== '200') {
    const message = json.message || json.returnCode || '未查到'
    return { ok: false, message, noInfo: json.returnCode === '400' && /找不到|无此单号|查无/.test(message) }
  }
  const rows = Array.isArray(json.data) ? json.data : []
  const usable = rows.filter((r) => r && r.context && !/^查无结果$/.test(String(r.context).trim()))
  if (usable.length === 0) return { ok: false, message: '暂无物流信息', noInfo: true }
  const nodes = sortNodesDesc(
    usable.map((r) => ({
      time: r.ftime || r.time || '',
      text: r.context || r.desc || '',
      location: r.location || '',
      code: r.status || '',
    })),
  )
  if (nodes.length === 0) return { ok: false, message: '暂无物流信息', noInfo: true }
  const stateNumber = String(json.state ?? '')
  // Prefer the newest human-readable event: the legacy numeric state is often
  // less specific than the latest scan (and demo fixtures can disagree).
  const fromText = classifyStatus('', nodes[0].text)
  const status = fromText !== 'unknown' ? fromText : KUAIDI100_STATE[stateNumber] || 'unknown'
  const com = CARRIER_OPTIONS.find((c) => c.code === carrierCode)
  return {
    ok: true,
    provider: 'kuaidi100',
    providerLabel: '快递100',
    carrierName: com ? com.name : json.com || carrierCode,
    carrierCode: json.com || carrierCode,
    status,
    statusLabel: STATUS_LABELS[status],
    nodes,
    stateRaw: stateNumber,
  }
}

async function kuaidi100Lookup(mailNo, carrierCode = '') {
  let candidates = []
  if (carrierCode) {
    candidates = [{ code: carrierCode, name: (CARRIER_OPTIONS.find((c) => c.code === carrierCode) || {}).name || carrierCode }]
  } else {
    candidates = await detectKuaidi100Carriers(mailNo)
  }
  if (candidates.length === 0) return { result: null, errors: [], info: '未能自动识别快递公司，可以在下拉选项里手动指定后重试。' }
  const errors = []
  let info = ''
  for (const candidate of candidates.slice(0, 4)) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const out = await queryKuaidi100(mailNo, candidate.code)
        if (out.ok) return { result: out, errors, info: '' }
        info = out.message || info
        // The free endpoint occasionally answers "查无结果" for one request and
        // real trace data on the next; one quiet retry avoids false alarm.
        if (!out.noInfo || attempt === 1) break
        await sleep(650)
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error))
        break
      }
    }
  }
  return { result: null, errors, info: info || '暂无物流信息' }
}

// ───────────────────────── coordinated lookup ─────────────────────────

/**
 * Query one tracking number. First try the keyless Cainiao MTOP route, then
 * kuaidi100's free query with its automatic carrier detection as a fallback.
 *
 * Returns a normalized result. Throws ProviderError only when every usable
 * route had a network/service failure; an unknown/not-yet-scanned number is
 * returned as status "unknown" with a helpful note, not as an exception.
 */
export async function lookupParcel(mailNo, { carrierCode = '' } = {}) {
  const number = String(mailNo || '').trim().toUpperCase()
  const errors = []
  if (!number) throw new ProviderError('请输入快递单号', { code: 'invalid_input' })

  // If the user explicitly picked a carrier, kuaidi100 uses that directly.
  // Still allow Cainiao's automatic route first because its trace text is rich.
  if (!carrierCode) {
    try {
      const cainiao = await cainiaoLookup(number)
      if (cainiao) return cainiao
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error))
    }
  }

  const second = await kuaidi100Lookup(number, carrierCode)
  if (second.result) return second.result
  errors.push(...second.errors)

  if (errors.length > 0) {
    // If one provider had a hard failure and the other simply had no data,
    // distinguish a likely outage from a genuinely unscanned parcel.
    const hard = errors.find((m) => /失败|网络|限流|无法解析|HTTP/.test(m))
    if (hard && !second.info) throw new ProviderError(hard, { code: 'provider_unavailable' })
    if (hard) {
      // We still may have useful carrier info from the second provider; return
      // an unknown parcel with the reason attached in `note`.
    }
  }

  let carrierName = ''
  let detectedCode = carrierCode
  if (!detectedCode) {
    const auto = await detectKuaidi100Carriers(number)
    if (auto[0]) {
      detectedCode = auto[0].code
      carrierName = auto[0].name
    }
  } else {
    carrierName = (CARRIER_OPTIONS.find((c) => c.code === carrierCode) || {}).name || carrierCode
  }
  return {
    provider: 'none',
    providerLabel: '',
    carrierName: carrierName || '',
    carrierCode: detectedCode || '',
    status: 'no_info',
    statusLabel: STATUS_LABELS.no_info,
    nodes: [],
    // This is only a missing-data result. Never attach a guessed status or
    // speculative scan text here; callers may render the explicit no-info state.
    note: '',
  }
}
