.pragma library
.import "Emojis.js" as Emojis

var PRIORITY_NAMES = { 1: "min", 2: "low", 3: "default", 4: "high", 5: "urgent" }

var LIMITS = {
  line: 65536,
  title: 256,
  message: 8192,
  url: 2048,
  name: 256,
  tags: 16,
  tag: 64,
  actions: 3,
  actionLabel: 64,
  actionBody: 4096,
  headers: 16,
  headerKey: 128,
  headerValue: 1024,
  errorText: 1024,
  preview: 10485760,
  previews: 16,
  tombstones: 1000,
  toasts: 50,
  ownIds: 200,
  storedMessages: 4000,
  actionStates: 50,
  clearQueue: 200
}

function clip(value, max) {
  var s = String(value === undefined || value === null ? "" : value)
  return s.length > max ? s.slice(0, max) : s
}

var HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/
var HEADER_VALUE = /^[\x20-\x7E\t]*$/
var METHOD = /^[A-Z]{1,16}$/

function clipHeaders(headers) {
  var out = {}
  if (!headers || typeof headers !== "object" || Array.isArray(headers)) return out
  var keys = Object.keys(headers)
  var kept = 0
  for (var i = 0; i < keys.length && kept < LIMITS.headers; i++) {
    var key = clip(keys[i], LIMITS.headerKey)
    if (!HEADER_NAME.test(key)) continue
    var value = clip(headers[keys[i]], LIMITS.headerValue)
    if (!HEADER_VALUE.test(value)) continue
    out[key] = value
    kept++
  }
  return out
}

function httpMethod(value) {
  var m = String(value || "").toUpperCase()
  return METHOD.test(m) ? m : "POST"
}

function toList(value) {
  if (!value || typeof value !== "object" || typeof value.length !== "number") return []
  var out = []
  for (var i = 0; i < value.length; i++) out.push(value[i])
  return out
}

function clampPriority(value) {
  var n = parseInt(value, 10)
  if (!isFinite(n)) return 3
  return Math.max(1, Math.min(5, n))
}

function priorityName(value) {
  return PRIORITY_NAMES[clampPriority(value)] || "default"
}

function urgencyFor(priority) {
  var p = clampPriority(priority)
  if (p <= 2) return "low"
  if (p === 3) return "normal"
  return "critical"
}

function priorityGlyph(priority) {
  var p = clampPriority(priority)
  if (p === 5) return "󱅫"
  if (p === 4) return "󰂞"
  if (p === 1) return "󰂛"
  return "󰍡"
}

function splitTags(tags) {
  var emoji = []
  var plain = []
  var list = toList(tags)
  for (var i = 0; i < list.length; i++) {
    var tag = String(list[i] || "").trim()
    if (!tag) continue
    var e = Emojis.forTag(tag)
    if (e) emoji.push(e)
    else plain.push(tag)
  }
  return { emoji: emoji, plain: plain }
}

function normalizeServer(value) {
  var s = String(value || "").trim()
  if (!s) return ""
  if (!/^https?:\/\//i.test(s)) s = "https://" + s
  return s.replace(/\/+$/, "")
}

function parseTopics(value) {
  var raw = typeof value === "string" ? value : toList(value).join(",")
  var out = []
  var seen = {}
  var parts = raw.split(/[,\s]+/)
  for (var i = 0; i < parts.length; i++) {
    var t = parts[i].trim()
    if (!t || seen[t]) continue
    if (!/^[-_A-Za-z0-9]{1,64}$/.test(t)) continue
    seen[t] = true
    out.push(t)
  }
  return out
}

function validTopic(value) {
  return /^[-_A-Za-z0-9]{1,64}$/.test(String(value || ""))
}

function pickCursors(cursors, allowed) {
  var out = {}
  if (!cursors || typeof cursors !== "object" || Array.isArray(cursors)) return out
  var list = toList(allowed)
  for (var i = 0; i < list.length; i++) {
    var t = String(list[i])
    if (!validTopic(t) || !Object.prototype.hasOwnProperty.call(cursors, t)) continue
    var v = Number(cursors[t])
    if (isFinite(v) && v > 0) out[t] = v
  }
  return out
}

function lastKeys(map, max) {
  var out = {}
  if (!map || typeof map !== "object" || Array.isArray(map)) return out
  var keys = Object.keys(map)
  for (var i = Math.max(0, keys.length - max); i < keys.length; i++) out[keys[i]] = map[keys[i]]
  return out
}

function authHeader(mode, token, username, password) {
  var m = String(mode || "none").toLowerCase()
  if (m === "token" || m === "bearer") {
    var t = String(token || "").trim()
    return t && HEADER_VALUE.test(t) ? "Bearer " + t : ""
  }
  if (m === "basic" || m === "password") {
    var u = String(username || "")
    if (!u) return ""
    return "Basic " + Qt.btoa(u + ":" + String(password || ""))
  }
  return ""
}

function decodeUserinfo(value) {
  try { return decodeURIComponent(value) } catch (e) { return value }
}

function splitServer(value) {
  var s = normalizeServer(value)
  var m = /^(https?:\/\/)([^\/?#]*)([\s\S]*)$/i.exec(s)
  var at = m ? m[2].lastIndexOf("@") : -1
  if (at < 0) return { server: s, credentials: false, user: "", password: "" }
  var info = m[2].slice(0, at)
  var colon = info.indexOf(":")
  return {
    server: m[1] + m[2].slice(at + 1) + m[3],
    credentials: true,
    user: decodeUserinfo(colon < 0 ? info : info.slice(0, colon)),
    password: colon < 0 ? "" : decodeUserinfo(info.slice(colon + 1))
  }
}

function displayServer(value) {
  return splitServer(value).server
}

function loginId(mode, token, username) {
  var m = String(mode || "none").toLowerCase()
  if (m === "token" || m === "bearer") {
    var t = String(token || "").trim()
    return t ? "token\n" + t : ""
  }
  if (m === "basic" || m === "password") {
    var u = String(username || "")
    return u ? "basic\n" + u : ""
  }
  return "none"
}

function accountId(server, mode, token, username) {
  var parts = splitServer(server)
  if (!parts.server) return ""
  var login = loginId(mode, token, username)
  var p = parts.password.trim()
  if (login === "none" && parts.user) login = "basic\n" + parts.user
  else if (login === "none" && p) login = "token\n" + p
  return login ? parts.server + "\n" + login : ""
}

function previousAccountId(server, mode, token, username) {
  var s = normalizeServer(server)
  var login = loginId(mode, token, username)
  return s && login && splitServer(s).credentials ? s + "\n" + login : ""
}

function encodeUserinfo(value) {
  try { return encodeURIComponent(value) } catch (e) { return null }
}

function urlLoginIds(scheme, rest, mode, token, username, password) {
  var m = String(mode || "none").toLowerCase()
  var u = ""
  var p = ""
  if (m === "token" || m === "bearer") p = String(token || "").trim()
  else if (m === "basic" || m === "password") {
    u = String(username || "")
    p = String(password || "")
  }
  if (!u && !p) return []
  var forms = [u + (p ? ":" + p : "")]
  var eu = encodeUserinfo(u)
  var ep = encodeUserinfo(p)
  if (eu !== null && ep !== null) forms.push(eu + (p ? ":" + ep : ""))
  var base = splitServer(scheme + "://" + rest).server
  var out = []
  for (var i = 0; i < forms.length; i++) {
    var url = scheme + "://" + forms[i] + "@" + rest
    var parts = splitServer(url)
    var id = url + "\nnone"
    if (parts.credentials && parts.server === base && parts.user === u && parts.password === p && out.indexOf(id) === -1) out.push(id)
  }
  return out
}

function relatedAccountIds(server, mode, token, username, password) {
  var s = normalizeServer(server)
  var own = accountId(s, mode, token, username)
  var out = []
  var candidates = [previousAccountId(s, mode, token, username)]
  var bare = /^(https?):\/\/([\s\S]*)$/i.exec(splitServer(s).server)
  if (own && bare && !/\nnone$/.test(own)) {
    var schemes = [bare[1]]
    if (/^https$/i.test(bare[1]) && plainHttp("http://" + bare[2])) {
      var plain = "http://" + s.slice(8)
      candidates.push(accountId(plain, mode, token, username), previousAccountId(plain, mode, token, username))
      schemes.push("http")
    }
    for (var k = 0; k < schemes.length; k++) candidates = candidates.concat(urlLoginIds(schemes[k], bare[2], mode, token, username, password))
  }
  for (var i = 0; i < candidates.length; i++) {
    var id = candidates[i]
    if (id && id !== own && out.indexOf(id) === -1) out.push(id)
  }
  return out
}

function mergeSnapshots(list, cap) {
  var merged = { messages: [], tombstones: {}, cursors: {}, cursorTime: 0 }
  var items = Array.isArray(list) ? list : []
  var dead = {}
  for (var i = 0; i < items.length; i++) {
    if (!items[i]) continue
    merged = restoreSnapshot(merged, items[i], cap)
    var t = items[i].tombstones || {}
    for (var k in t) {
      if (t[k] !== true) continue
      delete dead[k]
      dead[k] = true
    }
  }
  dead = lastKeys(dead, LIMITS.tombstones)
  merged.messages = merged.messages.filter(function(msg) { return dead[msg.id] !== true })
  merged.tombstones = dead
  return merged
}

function serverOrigin(value) {
  var m = /^(https?):\/\/([^\/?#]*)/i.exec(normalizeServer(value))
  if (!m) return ""
  var scheme = m[1].toLowerCase()
  var host = m[2].slice(m[2].lastIndexOf("@") + 1).toLowerCase().replace(/:$/, "")
  if (!host || /[\s\\]/.test(host)) return ""
  if ((scheme === "https" && /:443$/.test(host)) || (scheme === "http" && /:80$/.test(host))) host = host.replace(/:\d+$/, "")
  return scheme + "://" + host
}

function credentialsBound(server, authServer) {
  var origin = serverOrigin(server)
  return origin !== "" && serverOrigin(authServer) === origin
}

function loopbackHost(host) {
  var h = String(host || "").replace(/:\d+$/, "")
  var octet = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)"
  return h === "localhost" || h === "[::1]" || new RegExp("^127\\." + octet + "\\." + octet + "\\." + octet + "$").test(h)
}

function plainHttp(server) {
  var m = /^http:\/\/(.+)$/.exec(serverOrigin(server))
  return !!m && !loopbackHost(m[1])
}

function credentialsAllowed(server) {
  return serverOrigin(server) !== "" && !plainHttp(server)
}

function isAccountKey(value) {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value)
}

function validCursors(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {}
  return pickCursors(raw, Object.keys(raw))
}

function capMessages(list, topics, cap) {
  var limit = Math.max(1, parseInt(cap, 10) || 200)
  var allowed = toList(topics)
  var rows = toList(list)
  if (!allowed.length) return rows.filter(function(m) { return !!m }).slice(0, limit * 2)
  var out = []
  var shown = 0
  var hidden = 0
  for (var i = 0; i < rows.length; i++) {
    var m = rows[i]
    if (!m) continue
    if (allowed.indexOf(m.topic) !== -1) {
      if (shown >= limit) continue
      shown++
    } else {
      if (hidden >= limit) continue
      hidden++
    }
    out.push(m)
  }
  return out
}

function filterCursors(snapshot, topics, keep) {
  if (!snapshot || typeof snapshot !== "object") return snapshot
  var listed = toList(topics)
  var src = snapshot.cursors && typeof snapshot.cursors === "object" ? snapshot.cursors : {}
  var cursors = {}
  for (var k in src) if ((listed.indexOf(k) !== -1) === (keep === true)) cursors[k] = src[k]
  var out = {}
  for (var f in snapshot) out[f] = snapshot[f]
  out.cursors = cursors
  return out
}

function visibleMessages(list, topics) {
  var allowed = toList(topics)
  var rows = toList(list)
  var out = []
  for (var i = 0; i < rows.length; i++) if (rows[i] && allowed.indexOf(rows[i].topic) !== -1) out.push(rows[i])
  return out
}

function inboxSnapshot(raw, cap) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  var limit = Math.max(1, parseInt(cap, 10) || 200)
  var list = Array.isArray(raw.messages) ? raw.messages : []
  var messages = []
  for (var i = 0; i < list.length && messages.length < limit; i++) {
    var m = list[i]
    if (m && typeof m === "object" && !Array.isArray(m) && m.id) messages.push(m)
  }
  var tombstones = lastKeys(raw.tombstones, LIMITS.tombstones)
  if (!messages.length && !Object.keys(tombstones).length) return null
  var cursors = validCursors(raw.cursors)
  var cursorTime = Number(raw.cursorTime)
  var savedAt = Number(raw.savedAt)
  return {
    savedAt: isFinite(savedAt) && savedAt > 0 ? savedAt : 0,
    cursorTime: isFinite(cursorTime) && cursorTime > 0 ? cursorTime : 0,
    cursors: cursors,
    tombstones: tombstones,
    messages: messages
  }
}

function stashPut(stash, key, snapshot, max) {
  var all = {}
  if (stash && typeof stash === "object" && !Array.isArray(stash)) {
    for (var k in stash) if (k !== key && isAccountKey(k) && stash[k]) all[k] = stash[k]
  }
  if (isAccountKey(key) && snapshot) all[key] = snapshot
  var keys = Object.keys(all).sort(function(a, b) { return (all[b].savedAt || 0) - (all[a].savedAt || 0) || (a < b ? -1 : 1) })
  var limit = Math.max(0, parseInt(max, 10) || 0)
  var out = {}
  for (var i = 0; i < keys.length && i < limit; i++) out[keys[i]] = all[keys[i]]
  return out
}

function cleanStash(raw, cap, max) {
  var out = {}
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out
  for (var k in raw) {
    if (!isAccountKey(k)) continue
    var snapshot = inboxSnapshot(raw[k], cap)
    if (snapshot) out[k] = snapshot
  }
  return stashPut(out, "", null, max)
}

function stashTake(stash, key) {
  var rest = {}
  var found = null
  if (stash && typeof stash === "object" && !Array.isArray(stash)) {
    for (var k in stash) {
      if (k === key) found = stash[k]
      else rest[k] = stash[k]
    }
  }
  return { snapshot: found, stash: rest }
}

function restoreSnapshot(current, snapshot, cap) {
  var cur = current || {}
  var messages = Array.isArray(cur.messages) ? cur.messages : []
  var tombstones = {}
  var oldDead = snapshot && snapshot.tombstones ? snapshot.tombstones : {}
  var curDead = cur.tombstones || {}
  for (var a in oldDead) if (oldDead[a] === true) tombstones[a] = true
  for (var b in curDead) if (curDead[b] === true) tombstones[b] = true
  tombstones = lastKeys(tombstones, LIMITS.tombstones)
  var older = snapshot && Array.isArray(snapshot.messages) ? snapshot.messages : []
  var byId = {}
  for (var i = 0; i < older.length; i++) if (older[i] && older[i].id) byId[older[i].id] = older[i]
  var seen = {}
  var merged = []
  for (var j = 0; j < messages.length; j++) {
    var m = messages[j]
    if (!m || !m.id || tombstones[m.id] === true || seen[m.id]) continue
    seen[m.id] = true
    var old = byId[m.id]
    if (old && (old.unread === true) !== (m.unread === true)) {
      var copy = JSON.parse(JSON.stringify(m))
      copy.unread = old.unread === true
      m = copy
    }
    merged.push(m)
  }
  for (var n = 0; n < older.length; n++) {
    var o = older[n]
    if (!o || !o.id || seen[o.id] || tombstones[o.id] === true) continue
    seen[o.id] = true
    merged.push(o)
  }
  var order = merged.map(function(msg, index) { return { msg: msg, index: index } })
  order.sort(function(x, y) { return (Number(y.msg.time) || 0) - (Number(x.msg.time) || 0) || x.index - y.index })
  var limit = Math.max(1, parseInt(cap, 10) || 200)
  var cursors = {}
  var curCursors = cur.cursors || {}
  var oldCursors = snapshot && snapshot.cursors ? snapshot.cursors : {}
  for (var c in curCursors) cursors[c] = curCursors[c]
  for (var d in oldCursors) if (!(Number(cursors[d]) >= Number(oldCursors[d]))) cursors[d] = oldCursors[d]
  return {
    messages: order.slice(0, limit).map(function(entry) { return entry.msg }),
    tombstones: tombstones,
    cursors: cursors,
    cursorTime: Math.max(Number(cur.cursorTime) || 0, snapshot ? Number(snapshot.cursorTime) || 0 : 0)
  }
}

function sinceParam(cursorTime, backfill) {
  var c = Number(cursorTime)
  if (isFinite(c) && c > 0) return String(Math.floor(c))
  var b = String(backfill || "").trim()
  if (!b) return "all"
  if (b === "none" || b === "0") return ""
  if (/[dw]/i.test(b) && spanSeconds(b) > 0) return Math.round(spanSeconds(b)) + "s"
  return b
}

function spanSeconds(value) {
  var s = String(value || "").trim().toLowerCase()
  if (!/^(\d+(\.\d+)?[smhdw])+$/.test(s)) return 0
  var units = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }
  var parts = s.match(/\d+(\.\d+)?[smhdw]/g)
  var total = 0
  for (var i = 0; i < parts.length; i++) total += Number(parts[i].slice(0, -1)) * units[parts[i].slice(-1)]
  return total
}

function backfillStart(backfill, now) {
  var b = String(backfill || "").trim()
  if (b === "none" || b === "0") return now
  var span = spanSeconds(b)
  return span > 0 ? Math.max(0, now - span) : 0
}

function replayStart(cursor, baseline, backfill, now, reload) {
  var c = Number(cursor || 0)
  var start = backfillStart(backfill, now)
  if (!(c > 0)) return baseline > 0 ? Math.min(baseline, start) : start
  return reload ? Math.min(c, start) : c
}

function replaySince(topics, cursors, baselines, backfill, now, reload) {
  var known = false
  var oldest = Infinity
  for (var i = 0; i < topics.length; i++) {
    var c = Number(cursors[topics[i]] || 0)
    var b = Number(baselines[topics[i]] || 0)
    if (c > 0 || b > 0) known = true
    oldest = Math.min(oldest, replayStart(c, b, backfill, now - 86400, reload))
  }
  if (!known && sinceParam(0, backfill)) return sinceParam(0, backfill)
  return oldest > 0 ? sinceParam(oldest, backfill) : "all"
}

function beforeReplay(time, cursor, baseline, backfill, base, reload) {
  if (!(time > 0)) return false
  var slack = cursor > 0 ? 60 : 5
  return time < Math.min(replayStart(cursor, baseline, backfill, base, reload), base) - slack
}

function streamBase(openTime, startedAt, now) {
  if (!(openTime > 0)) return startedAt
  return openTime - Math.min(120, Math.max(0, now - startedAt))
}

function arrivedNew(time, cursor, baseline, base) {
  if (baseline > 0) return time > Math.max(cursor, baseline - 5)
  return cursor > 0 ? time > cursor : time > base - 5
}

function addBaselines(baselines, topics, cursors, base) {
  var next = {}
  for (var k in baselines) next[k] = baselines[k]
  for (var i = 0; i < topics.length; i++) {
    var t = topics[i]
    if (!(Number(cursors[t]) > 0) && !(next[t] > 0)) next[t] = base
  }
  return next
}

function settleCursors(cursors, baselines, held, topics) {
  var next = {}
  var changed = false
  for (var k in cursors) next[k] = cursors[k]
  for (var i = 0; i < topics.length; i++) {
    var t = topics[i]
    var c = Number(next[t] || 0)
    var settled = Math.max(c, Number(held[t] || 0))
    if (!(settled > 0) && baselines[t] > 0) settled = Math.floor(baselines[t])
    if (settled === c) continue
    next[t] = settled
    changed = true
  }
  return changed ? next : cursors
}

function advanceCursors(cursors, topics, time) {
  var target = Math.floor(Number(time || 0)) - 600
  var next = {}
  var changed = false
  for (var k in cursors) next[k] = cursors[k]
  for (var i = 0; i < topics.length; i++) {
    var c = Number(next[topics[i]] || 0)
    if (!(c > 0) || target - c < 3000) continue
    next[topics[i]] = target
    changed = true
  }
  return changed ? next : cursors
}

function lowerCursors(cursors, openTime, base) {
  if (!(openTime > 0)) return cursors
  var next = {}
  var changed = false
  for (var k in cursors) {
    var ahead = Number(cursors[k]) > openTime
    next[k] = ahead ? Math.max(1, Math.floor(base)) : cursors[k]
    if (ahead) changed = true
  }
  return changed ? next : cursors
}

function subscribeUrl(server, topics, since) {
  var url = server + "/" + topics.join(",") + "/json"
  if (since) url += "?since=" + encodeURIComponent(since)
  return url
}

function normalizeMessage(raw, unread) {
  if (!raw || raw.event !== "message") return null
  var id = String(raw.id || "")
  if (!id) return null
  var attachment = null
  if (raw.attachment && raw.attachment.url) {
    attachment = {
      name: clip(raw.attachment.name, LIMITS.name),
      url: clip(raw.attachment.url, LIMITS.url),
      type: clip(raw.attachment.type, LIMITS.name),
      size: Number(raw.attachment.size || 0),
      expires: Number(raw.attachment.expires || 0)
    }
  }
  var actions = []
  if (Array.isArray(raw.actions)) {
    for (var i = 0; i < raw.actions.length && actions.length < LIMITS.actions; i++) {
      var a = raw.actions[i] || {}
      var kind = String(a.action || "").toLowerCase()
      if (kind !== "view" && kind !== "http") continue
      actions.push({
        action: kind,
        label: clip(a.label || (kind === "view" ? "Open" : "Run"), LIMITS.actionLabel),
        url: clip(a.url, LIMITS.url),
        method: httpMethod(a.method || "POST"),
        headers: clipHeaders(a.headers),
        body: clip(a.body, LIMITS.actionBody),
        clear: a.clear === true
      })
    }
  }
  var tags = []
  if (Array.isArray(raw.tags)) {
    for (var t = 0; t < raw.tags.length && tags.length < LIMITS.tags; t++) tags.push(clip(raw.tags[t], LIMITS.tag))
  }
  return {
    id: clip(id, LIMITS.name),
    sequenceId: clip(raw.sequence_id || id, LIMITS.name),
    time: Number(raw.time || 0),
    expires: Number(raw.expires || 0),
    topic: clip(raw.topic, LIMITS.tag),
    title: clip(raw.title, LIMITS.title),
    message: clip(raw.message, LIMITS.message),
    priority: clampPriority(raw.priority || 3),
    tags: tags,
    click: clip(raw.click, LIMITS.url),
    icon: clip(raw.icon, LIMITS.url),
    contentType: clip(raw.content_type, LIMITS.name),
    attachment: attachment,
    actions: actions,
    unread: unread !== false
  }
}

function mergeMessage(list, msg, cap) {
  var out = []
  var placed = false
  for (var i = 0; i < list.length; i++) {
    var m = list[i]
    if (!m || m.id === msg.id) continue
    if (!placed && m.time <= msg.time) {
      out.push(msg)
      placed = true
    }
    out.push(m)
  }
  if (!placed) out.push(msg)
  var limit = Math.max(1, parseInt(cap, 10) || 200)
  if (out.length > limit) out = out.slice(0, limit)
  return out
}

function hasMessage(list, id) {
  for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === id) return true
  return false
}

function countUnread(list, topic) {
  var unread = 0
  var urgent = 0
  for (var i = 0; i < list.length; i++) {
    var m = list[i]
    if (!m || !m.unread) continue
    if (topic && m.topic !== topic) continue
    unread++
    if (m.priority >= 4) urgent++
  }
  return { unread: unread, urgent: urgent }
}

function displayTitle(msg) {
  if (!msg) return ""
  var t = String(msg.title || "").trim()
  if (t) return t
  return msg.topic || "Message"
}

function toastTitle(msg) {
  var tags = splitTags(msg.tags)
  var title = displayTitle(msg)
  return tags.emoji.length ? tags.emoji.join("") + " " + title : title
}

function toastBody(msg) {
  return String(msg.message || "")
}

function toastSummary(count, titles) {
  var n = Math.max(1, parseInt(count, 10) || 1)
  var list = toList(titles).filter(function(t) { return String(t || "").trim() !== "" })
  var lines = list.slice(-3)
  var extra = n - lines.length
  if (extra > 0 && lines.length) lines.push("and " + extra + " more")
  return { title: n + " new " + (n === 1 ? "message" : "messages"), body: lines.join("\n") }
}

var URGENCY_BYTES = { low: 0, normal: 1, critical: 2 }

function escapeMarkup(text) {
  return String(text || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function toastTag(serial) {
  var n = Math.abs(parseInt(serial, 10) || 0) % 65536
  var out = ""
  for (var i = 15; i >= 0; i--) out += (n >> i) & 1 ? "‌" : "​"
  return out
}

function toastRequest(msg, pluginId, tag) {
  var tags = splitTags(msg.tags)
  var body = truncate(toastBody(msg), 400)
  if (msg.attachment && msg.attachment.name) body = (body ? body + "\n" : "") + "󰁦 " + msg.attachment.name
  var click = safeHttpUrl(msg.click)
  return {
    summary: toastTitle(msg) + tag,
    body: escapeMarkup(body),
    glyph: tags.emoji.length ? tags.emoji[0] : (msg.priority >= 4 ? priorityGlyph(msg.priority) : "󰂚"),
    urgency: URGENCY_BYTES[urgencyFor(msg.priority)],
    exec: click ? ["omarchy-launch-browser", click] : ["omarchy-shell", "shell", "summon", pluginId, "{}"],
    replaces: 0,
    fallback: "New message" + tag
  }
}

function summaryToastRequest(count, titles, priority, pluginId, tag, replaces) {
  var text = toastSummary(count, titles)
  return {
    summary: text.title + tag,
    body: escapeMarkup(text.body),
    glyph: priority >= 4 ? priorityGlyph(priority) : "󰂚",
    urgency: URGENCY_BYTES[urgencyFor(priority)],
    exec: ["omarchy-shell", "shell", "summon", pluginId, "{}"],
    replaces: replaces > 0 ? replaces : 0,
    fallback: text.title + tag
  }
}

function truncate(text, max) {
  var s = String(text || "")
  if (s.length <= max) return s
  return s.slice(0, Math.max(0, max - 1)) + "…"
}

function fileSize(value) {
  var bytes = Number(value || 0)
  if (!bytes) return ""
  if (bytes < 1024) return bytes + " B"
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + " KB"
  return (bytes / (1024 * 1024)).toFixed(1) + " MB"
}

function isImageAttachment(att) {
  if (!att || !att.url) return false
  if (/^image\//i.test(String(att.type || ""))) return true
  return /\.(png|jpe?g|gif|webp|bmp)(\?.*)?$/i.test(String(att.name || att.url))
}

function previewUrl(att) {
  if (!isImageAttachment(att)) return ""
  if (Number(att.size || 0) > LIMITS.preview) return ""
  var url = safeHttpUrl(att.url)
  return curlUrlConfig(url) ? url : ""
}

function pad2(n) { return (n < 10 ? "0" : "") + n }

function relativeTime(unixSeconds, nowMs) {
  var t = Number(unixSeconds) * 1000
  if (!isFinite(t) || t <= 0) return ""
  var now = Number(nowMs) || Date.now()
  var diff = Math.max(0, now - t)
  var mins = Math.floor(diff / 60000)
  if (mins < 1) return "now"
  if (mins < 60) return mins + "m"
  var hours = Math.floor(mins / 60)
  if (hours < 6) return hours + "h"
  var d = new Date(t)
  var n = new Date(now)
  var sameDay = d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate()
  var hm = pad2(d.getHours()) + ":" + pad2(d.getMinutes())
  if (sameDay) return hm
  var y = new Date(now - 86400000)
  if (d.getFullYear() === y.getFullYear() && d.getMonth() === y.getMonth() && d.getDate() === y.getDate()) return "Yesterday " + hm
  if (diff < 6 * 86400000) return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()] + " " + hm
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return d.getDate() + " " + months[d.getMonth()]
}

function absoluteTime(unixSeconds) {
  var t = Number(unixSeconds) * 1000
  if (!isFinite(t) || t <= 0) return ""
  var d = new Date(t)
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  return d.getDate() + " " + months[d.getMonth()] + " " + d.getFullYear() + " " + pad2(d.getHours()) + ":" + pad2(d.getMinutes())
}

function muteLabel(muteUntil, nowMs) {
  if (!muteUntil) return ""
  if (muteUntil < 0) return "Muted"
  var mins = Math.max(1, Math.ceil((muteUntil - nowMs) / 60000))
  if (mins < 60) return "Muted " + mins + "m"
  return "Muted " + Math.ceil(mins / 60) + "h"
}

function filterMessages(list, topic, query) {
  var q = String(query || "").trim().toLowerCase()
  var out = []
  for (var i = 0; i < list.length; i++) {
    var m = list[i]
    if (!m) continue
    if (topic && m.topic !== topic) continue
    if (q) {
      var hay = (m.title + " " + m.message + " " + m.topic + " " + (m.tags || []).join(" ")).toLowerCase()
      if (hay.indexOf(q) === -1) continue
    }
    out.push(m)
  }
  return out
}

function safeHttpUrl(url) {
  var s = String(url || "").trim()
  return /^https?:\/\//i.test(s) ? s : ""
}

function sequenceOf(msg) {
  return String((msg && (msg.sequenceId || msg.id)) || "")
}

function noteDelivered(delivered, id, time) {
  var at = Number(time || 0)
  if (delivered && at < delivered.time) return delivered
  var current = delivered && delivered.time === at ? delivered : { time: at, count: 0, ids: {} }
  if (current.count >= LIMITS.tombstones) return current
  current.count++
  current.ids[clip(id, LIMITS.name)] = true
  return current
}

function remoteEventMatches(message, sequenceId, topic, time, delivered) {
  if (!message || message.topic !== topic) return false
  if (sequenceOf(message) !== String(sequenceId || "")) return false
  var eventAt = Number(time || 0)
  var sentAt = Number(message.time || 0)
  if (eventAt > 0 && sentAt > eventAt) return false
  if (eventAt > 0 && sentAt === eventAt) return !!delivered && delivered.time === eventAt && delivered.ids[message.id] === true
  return true
}

function buryRemote(tombstones, ids, cap) {
  var keys = Object.keys(tombstones)
  var room = Math.max(0, cap - keys.length)
  if (!room || !ids.length) return tombstones
  var next = {}
  for (var i = 0; i < ids.length && i < room; i++) next[ids[i]] = true
  for (var j = 0; j < keys.length; j++) next[keys[j]] = true
  return next
}

function validSequenceId(value) {
  return /^[-_A-Za-z0-9]{1,64}$/.test(String(value || ""))
}

function clearUrl(server, topic, sequenceId) {
  var base = String(server || "").replace(/\/+$/, "")
  if (!safeHttpUrl(base) || !validTopic(topic) || !validSequenceId(sequenceId)) return ""
  return base + "/" + String(topic) + "/" + String(sequenceId) + "/clear"
}

function clearOutcome(exitCode, code, topic) {
  var c = Number(code || 0)
  if (Number(exitCode) === 0 && c >= 200 && c < 300) return { ok: true, stop: "", drop: "", error: "" }
  if (c === 401) return { ok: false, stop: "all", drop: "all", error: "Read sync stopped: unauthorized (401), check token / credentials" }
  if (c === 403) return { ok: false, stop: "topic", drop: "topic", error: "Read sync stopped for #" + String(topic || "") + ": no write access (403)" }
  if (c === 404) return { ok: false, stop: "all", drop: "all", error: "Read sync stopped: the server needs ntfy 2.16 or newer (404)" }
  if (c === 429) return { ok: false, stop: "", drop: "all", error: "Read sync rate limited by the server (429), some messages stay unread there" }
  if (c >= 500) return { ok: false, stop: "", drop: "", error: "Read sync failed: server error " + c }
  if (c > 0) return { ok: false, stop: "", drop: "", error: "Read sync failed: HTTP " + c }
  return { ok: false, stop: "", drop: "", error: "Read sync could not reach the server" }
}

function curlUrlConfig(url) {
  var s = safeHttpUrl(url)
  if (!s || /[\x00-\x1f\x7f]/.test(s)) return ""
  return 'url = "' + s.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"\n'
}

function parseStreamLine(line) {
  var raw = String(line || "").trim()
  if (!raw) return { kind: "empty" }
  var obj
  try { obj = JSON.parse(raw) } catch (e) { return { kind: "invalid", raw: raw } }
  if (!obj || typeof obj !== "object") return { kind: "invalid", raw: raw }
  if (obj.event === "pigeon_exit") return { kind: "exit", http: Number(obj.http || 0) }
  if (obj.event === "pigeon_overflow") return { kind: "overflow", fatal: obj.fatal === true }
  if (obj.event === "message") return { kind: "message", data: obj }
  if (obj.event === "open") return { kind: "open", time: Number(obj.time || 0) }
  if (obj.event === "keepalive") return { kind: "keepalive", time: Number(obj.time || 0) }
  if (obj.event === "message_clear") return { kind: "clear", topic: String(obj.topic || ""), sequenceId: String(obj.sequence_id || ""), time: Number(obj.time || 0) }
  if (obj.event === "message_delete") return { kind: "delete", topic: String(obj.topic || ""), sequenceId: String(obj.sequence_id || ""), time: Number(obj.time || 0) }
  if (obj.error || obj.http) return { kind: "error", data: obj }
  return { kind: "other", data: obj }
}

function describeHttpError(code, body) {
  var c = Number(code || 0)
  var hint = ""
  try {
    var parsed = JSON.parse(String(body || ""))
    if (parsed && parsed.error) hint = String(parsed.error)
  } catch (e) {}
  if (c === 401) return "Unauthorized" + (hint ? ": " + hint : "") + " (check token / credentials)"
  if (c === 403) return "Forbidden" + (hint ? ": " + hint : "") + " (no read access to this topic)"
  if (c === 404) return "Not found (check the server URL)"
  if (c === 429) return "Rate limited by the server"
  if (c >= 500) return "Server error " + c
  if (c > 0) return "HTTP " + c + (hint ? ": " + hint : "")
  return hint || "Connection failed"
}

function fitLabel(label, suffix, naturalWidth, assignedWidth, chrome) {
  var name = String(label || "")
  var tail = String(suffix || "")
  if (!(naturalWidth > 0) || assignedWidth >= naturalWidth) return name + tail
  var textWidth = Math.max(1, naturalWidth - chrome)
  var budget = Math.floor((name.length + tail.length) * Math.max(0, assignedWidth - chrome) / textWidth) - 1
  var keep = budget - tail.length
  if (keep < 2) {
    tail = ""
    keep = budget
  }
  keep = Math.max(1, Math.min(name.length - 1, keep))
  return name.slice(0, keep) + "…" + tail
}
