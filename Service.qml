import QtQuick
import Quickshell
import Quickshell.Io
import qs.Commons
import "Model.js" as Model

Item {
  id: root
  visible: false

  property var shell: null
  property var manifest: null

  readonly property string pluginId: "xyzlab.pigeon"
  readonly property string home: Quickshell.env("HOME") || ""
  readonly property string stateDir: (Quickshell.env("XDG_STATE_HOME") || home + "/.local/state") + "/omarchy/pigeon"
  readonly property string statePath: stateDir + "/state.json"
  readonly property string previewDir: (Quickshell.env("XDG_CACHE_HOME") || home + "/.cache") + "/omarchy/pigeon/previews"

  readonly property var defaults: manifest && manifest.barWidget && manifest.barWidget.defaults ? manifest.barWidget.defaults : ({})
  readonly property var widgetEntry: findEntry(shell ? (shell.barConfig || shell.shellConfig) : null)
  readonly property var settings: resolveSettings(widgetEntry)

  function resolveSettings(entry) {
    var merged = {}
    for (var d in defaults) merged[d] = defaults[d]
    if (entry) for (var k in entry) if (k !== "id") merged[k] = entry[k]
    return merged
  }

  function findEntry(config) {
    if (!config || typeof config !== "object") return null
    var key = Util.canonicalWidgetId(pluginId)
    var bar = config.bar && typeof config.bar === "object" ? config.bar : config
    var layout = bar && bar.layout && typeof bar.layout === "object" ? bar.layout : null
    var sections = Util.barSections
    if (layout) {
      for (var s = 0; s < sections.length; s++) {
        var arr = layout[sections[s]]
        if (!Array.isArray(arr)) continue
        for (var i = 0; i < arr.length; i++) {
          var e = Util.normalizeLayoutEntry(arr[i])
          if (e && Util.canonicalWidgetId(e.id) === key) return e
        }
      }
    }
    if (Array.isArray(config.plugins)) {
      for (var p = 0; p < config.plugins.length; p++) {
        var pe = config.plugins[p]
        if (pe && Util.canonicalWidgetId(pe.id) === key) return pe
      }
    }
    return null
  }

  function setting(name, fallback) {
    var v = settings ? settings[name] : undefined
    return v === undefined || v === null ? fallback : v
  }

  function boolSetting(name, fallback) {
    var v = setting(name, fallback)
    if (typeof v === "boolean") return v
    var s = String(v).toLowerCase()
    if (s === "true" || s === "1" || s === "yes" || s === "on") return true
    if (s === "false" || s === "0" || s === "no" || s === "off") return false
    return fallback
  }

  readonly property string server: Model.normalizeServer(setting("server", "https://ntfy.sh"))
  readonly property var configuredTopics: widgetEntry
    ? Model.parseTopics(widgetEntry.topics ?? defaults.topics) : null
  readonly property var topics: configuredTopics || []
  readonly property string authMode: String(setting("auth", "none")).toLowerCase()
  readonly property string origin: Model.serverOrigin(server)
  readonly property string authServer: Model.serverOrigin(setting("authServer", ""))
  readonly property string savedAuthHeader: Model.authHeader(authMode, setting("token", ""), setting("username", ""), setting("password", ""))
  readonly property bool plainHttp: Model.plainHttp(server)
  readonly property bool urlCredentials: Model.splitServer(server).credentials
  readonly property string authHeader: Model.credentialsBound(server, authServer) && Model.credentialsAllowed(server) ? savedAuthHeader : ""
  readonly property bool toastsEnabled: boolSetting("toasts", true)
  readonly property bool soundEnabled: boolSetting("sound", false)
  readonly property string soundPath: String(Qt.resolvedUrl("sounds/pigeon.wav")).replace(/^file:\/\//, "")
  readonly property int toastMinPriority: Model.clampPriority(setting("toastMinPriority", 2))
  readonly property string backfill: String(setting("backfill", "all"))
  readonly property int maxMessages: Math.min(2000, Math.max(20, parseInt(setting("maxMessages", 200), 10) || 200))
  readonly property bool allowHttpActions: boolSetting("allowHttpActions", false)
  readonly property bool syncRead: boolSetting("syncRead", false)
  readonly property bool configured: server !== "" && topics.length > 0

  property var subscribedTopics: []
  onConfiguredTopicsChanged: if (stateLoaded) reconcileTopics()

  function reconcileTopics() {
    if (configuredTopics === null) return
    var current = configuredTopics.slice()
    if (current.join(",") === subscribedTopics.join(",")) return
    var removed = subscribedTopics.filter(function(t) { return current.indexOf(t) === -1 })
    if (removed.length) {
      dismissAllToasts()
      var next = {}
      for (var k in cursors) if (removed.indexOf(k) === -1) next[k] = cursors[k]
      cursors = next
      var kept = {}
      for (var b in baselines) if (removed.indexOf(b) === -1) kept[b] = baselines[b]
      baselines = kept
      var hidden = {}
      for (var h in stash) hidden[h] = Model.filterCursors(stash[h], removed, false)
      stash = hidden
      if (legacyInbox) legacyInbox = Model.filterCursors(legacyInbox, removed, false)
    }
    subscribedTopics = current
    scheduleSave()
  }

  readonly property var visibleMessages: Model.visibleMessages(messages, topics)
  onVisibleMessagesChanged: recount()
  readonly property bool authIncomplete: (authMode !== "none" && authHeader === "") || (urlCredentials && plainHttp)
  readonly property string authProblem: {
    if (!authIncomplete) return ""
    if (plainHttp) return "Credentials are only sent over https, " + origin + " is plain http"
    if (!savedAuthHeader) return "Auth mode " + authMode + " needs credentials"
    if (authServer) return "Credentials belong to " + authServer + ", enter them again for " + origin
    return "Confirm the credentials for " + origin + " in settings"
  }

  readonly property string accountKey: {
    if (!widgetEntry) return ""
    var id = authIncomplete ? "" : Model.accountId(server, authMode, setting("token", ""), setting("username", ""))
    return id ? Qt.md5(id) : "incomplete"
  }
  property string stateAccount: ""
  onAccountKeyChanged: if (stateLoaded) reconcileAccount()

  readonly property int stashLimit: 3
  property var stash: ({})
  property var legacyInbox: null
  readonly property int legacyCount: legacyInbox ? Model.capMessages(legacyInbox.messages, topics, maxMessages).length : 0
  readonly property bool legacyPending: legacyInbox !== null && Model.isAccountKey(accountKey)

  function currentSnapshot() {
    return Model.inboxSnapshot({ savedAt: Date.now(), cursorTime: cursorTime, cursors: cursors, tombstones: tombstones, messages: messages }, Model.LIMITS.storedMessages)
  }

  function relatedKeysNow() {
    if (!widgetEntry || authIncomplete) return []
    var ids = Model.relatedAccountIds(server, authMode, setting("token", ""), setting("username", ""), setting("password", ""))
    var keys = []
    for (var i = 0; i < ids.length; i++) keys.push(Qt.md5(ids[i]))
    return keys
  }

  function reconcileAccount() {
    if (!accountKey) return
    var related = relatedKeysNow()
    var adopt = related.indexOf(stateAccount) !== -1
    if (adopt) stateAccount = accountKey
    var rest = stash
    var found = []
    if (Model.isAccountKey(accountKey)) {
      var keys = related.slice().reverse().concat([accountKey])
      for (var i = 0; i < keys.length; i++) {
        var taken = Model.stashTake(rest, keys[i])
        rest = taken.stash
        if (taken.snapshot) found.push(taken.snapshot)
      }
    }
    if (accountKey !== stateAccount) {
      rest = Model.isAccountKey(stateAccount) ? Model.stashPut(rest, stateAccount, currentSnapshot(), stashLimit) : rest
      stateAccount = accountKey
      resetInbox()
    } else if (!adopt && !found.length) {
      return
    }
    stash = rest
    var merged = Model.mergeSnapshots(found.concat([{ messages: messages, tombstones: tombstones, cursors: cursors, cursorTime: cursorTime }]), Model.LIMITS.storedMessages)
    messages = merged.messages
    tombstones = merged.tombstones
    cursors = merged.cursors
    cursorTime = merged.cursorTime
    recount()
    scheduleSave()
  }

  function resetInbox() {
    dismissAllToasts()
    dropPreviews()
    messages = []
    cursors = ({})
    baselines = ({})
    cursorTime = 0
    tombstones = ({})
    actionStates = ({})
    ownIds = ({})
    ownPending = []
    recount()
  }

  function applySnapshot(snapshot) {
    var restored = Model.restoreSnapshot({ messages: messages, tombstones: tombstones, cursors: cursors, cursorTime: cursorTime }, snapshot, Model.LIMITS.storedMessages)
    messages = restored.messages
    tombstones = restored.tombstones
    cursors = restored.cursors
    cursorTime = restored.cursorTime
  }

  function restoreLegacy() {
    if (!legacyPending) return false
    var snapshot = Model.filterCursors(legacyInbox, topics, true)
    legacyInbox = null
    applySnapshot(snapshot)
    recount()
    scheduleSave()
    return true
  }

  function discardLegacy() {
    if (legacyInbox === null) return
    legacyInbox = null
    scheduleSave()
  }

  property bool forgetPending: false

  function forgetHidden() {
    if (!stateLoaded) {
      forgetPending = true
      return
    }
    forgetPending = false
    stash = ({})
    legacyInbox = null
    if (configuredTopics !== null) messages = visibleMessages
    scheduleSave()
  }

  readonly property string connectionKey: accountKey + "\n" + server + "\n" + topics.join(",") + "\n" + authHeader + "\n" + backfill
  onConnectionKeyChanged: if (stateLoaded) reconnectSoon.restart()

  property var messages: []
  property int unreadCount: 0
  property int urgentUnreadCount: 0
  property var cursors: ({})
  property double cursorTime: 0
  property var tombstones: ({})
  property double muteUntil: 0
  property double nowMs: Date.now()
  readonly property bool muted: muteUntil < 0 || muteUntil > nowMs

  property bool stateLoaded: false
  property bool dirReady: false

  property string status: "unconfigured"
  property string lastError: ""
  property double connectedSince: 0
  property double lastEventAt: 0
  property int backoffMs: 2000
  property int reconnectAttempts: 0
  property bool forceBackfill: false
  property var streamCursors: ({})
  property double streamStartedAt: 0
  property double streamBase: 0
  property var streamTopics: []
  property string streamBackfill: ""
  property bool streamReload: false
  property bool streamSettled: false
  property var heldCursors: ({})
  property var baselines: ({})
  property var streamDelivered: null
  property var historyDelivered: null
  property int lastHttpCode: 0
  property string lastHttpBody: ""
  property string lastStderr: ""

  property bool publishing: false
  property string publishStatus: ""
  property bool publishOk: false

  property var actionStates: ({})

  property var ownIds: ({})
  property var ownPending: []

  function isOwnMessage(raw) {
    if (ownIds[String(raw.id || "")] === true) return true
    var now = Date.now()
    var keep = []
    var hit = false
    for (var i = 0; i < ownPending.length; i++) {
      var p = ownPending[i]
      if (now - p.at > 60000) continue
      if (!hit && p.topic === String(raw.topic || "") && p.message === String(raw.message || "") && p.title === String(raw.title || "")) {
        hit = true
        continue
      }
      keep.push(p)
    }
    if (hit || keep.length !== ownPending.length) ownPending = keep
    return hit
  }

  signal messageArrived(var message)
  signal publishFinished(bool ok, string text)

  readonly property string statusLine: {
    if (!configured) return topics.length === 0 ? "No topics configured" : "No server configured"
    if (authIncomplete) return authProblem
    if (status === "connected") return "Connected"
    if (status === "connecting") return "Connecting"
    if (status === "reconnecting") return "Reconnecting" + (lastError ? " · " + lastError : "")
    if (status === "error") return lastError || "Error"
    return "Idle"
  }

  Timer {
    interval: 30000
    running: true
    repeat: true
    onTriggered: root.nowMs = Date.now()
  }

  function recount() {
    var c = Model.countUnread(visibleMessages, "")
    unreadCount = c.unread
    urgentUnreadCount = c.urgent
  }

  function unreadFor(topic) {
    return Model.countUnread(visibleMessages, topic).unread
  }

  Process {
    id: mkdirProc
    command: ["bash", "-c", 'mkdir -p -- "$1" && chmod 700 -- "$1" && { umask 077; [[ -e $1/state.json ]] || : > "$1/state.json"; chmod 600 -- "$1/state.json"; }',
      "pigeon-state", root.stateDir]
    onExited: root.dirReady = true
  }

  FileView {
    id: stateFile
    path: root.dirReady ? root.statePath : ""
    atomicWrites: true
    printErrors: false
    onLoaded: root.applyState(text())
    onLoadFailed: {
      root.stateReadFailed = true
      root.applyState("")
    }
  }

  function applyState(raw) {
    var parsed = null
    try { parsed = JSON.parse(String(raw || "")) } catch (e) { parsed = null }
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      subscribedTopics = Model.parseTopics(Array.isArray(parsed.subscribedTopics) ? parsed.subscribedTopics : [])
      var owned = typeof parsed.account === "string" && parsed.account !== ""
      stash = Model.cleanStash(parsed.stash, Model.LIMITS.storedMessages, stashLimit)
      legacyInbox = Model.inboxSnapshot(parsed.legacy, Model.LIMITS.storedMessages)
      if (owned) {
        var own = Model.inboxSnapshot(parsed, Model.LIMITS.storedMessages)
        messages = own ? own.messages : []
        cursorTime = own ? own.cursorTime : 0
        cursors = Model.validCursors(parsed.cursors)
        baselines = Model.validCursors(parsed.baselines)
        tombstones = own ? own.tombstones : ({})
      } else {
        if (!legacyInbox) legacyInbox = Model.inboxSnapshot(parsed, Model.LIMITS.storedMessages)
        messages = []
        cursorTime = 0
        cursors = ({})
        tombstones = ({})
      }
      muteUntil = Number(parsed.muteUntil || 0)
      if (muteUntil > 0 && muteUntil < Date.now()) muteUntil = 0
      stateAccount = owned ? parsed.account : ""
    }
    recount()
    if (!stateLoaded) {
      stateLoaded = true
      reconcileAccount()
      reconcileTopics()
      if (forgetPending) forgetHidden()
      reconnectSoon.restart()
    }
  }

  Timer {
    id: saveTimer
    interval: 400
    onTriggered: root.saveNow()
  }

  function scheduleSave() { saveTimer.restart() }

  property bool stateReadFailed: false

  function saveNow() {
    if (stateReadFailed) return
    if (!dirReady || !stateLoaded) { saveTimer.restart(); return }
    var payload = {
      version: 2,
      savedAt: Date.now(),
      account: stateAccount,
      cursorTime: cursorTime,
      cursors: cursors,
      baselines: baselines,
      subscribedTopics: subscribedTopics,
      tombstones: tombstones,
      muteUntil: muteUntil,
      messages: messages.slice(0, Model.LIMITS.storedMessages),
      stash: stash,
      legacy: legacyInbox
    }
    stateFile.setText(JSON.stringify(payload))
  }

  Timer {
    id: reconnectSoon
    interval: 250
    onTriggered: root.restartStream()
  }

  Timer {
    id: backoffTimer
    onTriggered: root.startStream()
  }

  Timer {
    id: watchdog
    interval: 120000
    onTriggered: {
      if (!streamProc.running) return
      root.lastError = "No data for 2 minutes"
      streamProc.running = false
    }
  }

  function restartStream() {
    backoffTimer.stop()
    backoffMs = 2000
    reconnectAttempts = 0
    if (streamProc.running) {
      restartRequested = true
      streamProc.running = false
      return
    }
    startStream()
  }
  property bool restartRequested: false

  function reconnect() {
    lastError = ""
    restartStream()
  }

  function startStream() {
    if (!stateLoaded) return
    if (streamProc.running) return
    if (!configured || authIncomplete) {
      status = "unconfigured"
      return
    }
    streamReload = forceBackfill || (streamBackfill !== "" && streamBackfill !== backfill)
    forceBackfill = false
    streamTopics = topics.slice()
    streamBackfill = backfill
    var snap = {}
    for (var t in cursors) snap[t] = cursors[t]
    streamCursors = snap
    streamStartedAt = Date.now() / 1000
    streamBase = 0
    streamSettled = false
    heldCursors = ({})
    streamDelivered = null
    historyDelivered = null
    var since = Model.replaySince(streamTopics, cursors, baselines, streamBackfill, streamStartedAt, streamReload)
    lastHttpCode = 0
    lastHttpBody = ""
    lastStderr = ""
    status = reconnectAttempts > 0 ? "reconnecting" : "connecting"
    streamProc.account = accountKey
    streamProc.streamUrl = Model.subscribeUrl(server, streamTopics, since)
    streamProc.running = true
    watchdog.restart()
  }

  function scheduleReconnect() {
    if (restartRequested) {
      restartRequested = false
      startStream()
      return
    }
    reconnectAttempts++
    var configError = lastHttpCode === 401 || lastHttpCode === 403 || lastHttpCode === 404
    var delay = configError ? 60000 : backoffMs
    backoffMs = Math.min(60000, backoffMs * 2)
    backoffTimer.interval = delay
    backoffTimer.restart()
  }

  Process {
    id: streamProc
    property string account: ""
    property string streamUrl: ""
    environment: ({ PIGEON_AUTH: root.authHeader, PIGEON_URL: Model.curlUrlConfig(streamUrl) })
    command: ["bash", "-c",
      '[[ -n ${PIGEON_URL:-} ]] || exit 2; exec 4< <(printf "%s" "$PIGEON_URL"); '
      + 'args=(-sS -N -g --no-buffer --connect-timeout 15 --keepalive-time 30 -L --max-redirs 3 --proto =http,https --proto-redir =http,https -A "omarchy-pigeon/1.0" -K /dev/fd/4); '
      + 'if [[ -n ${PIGEON_AUTH:-} ]]; then exec 3< <(printf "Authorization: %s\\n" "$PIGEON_AUTH"); args+=(-H @/dev/fd/3); fi; '
      + 'max=65536; drain=1048576; '
      + 'trap "pkill -TERM -P $$; exit 143" TERM; '
      + 'curl "${args[@]}" -w \'\\n{"event":"pigeon_exit","http":%{http_code}}\\n\' | LC_ALL=C bash -c \''
      + 'max=$1; drain=$2; '
      + 'while IFS= read -r -n "$max" line; do '
      + 'if (( ${#line} == max )); then '
      + 'IFS= read -r -n 1 c || break; '
      + 'if [[ -n $c ]]; then '
      + 'used=$(( max + 1 )); fatal=1; '
      + 'while IFS= read -r -n "$max" chunk; do '
      + 'used=$(( used + ${#chunk} )); '
      + 'if (( ${#chunk} < max )); then fatal=0; break; fi; '
      + 'IFS= read -r -n 1 c || break; '
      + 'if [[ -z $c ]]; then fatal=0; break; fi; '
      + 'used=$(( used + 1 )); '
      + 'if (( used > drain )); then break; fi; '
      + 'done; '
      + 'if (( fatal )); then printf "%s\\n" "{\\"event\\":\\"pigeon_overflow\\",\\"fatal\\":true}"; exit 1; fi; '
      + 'printf "%s\\n" "{\\"event\\":\\"pigeon_overflow\\"}"; continue; '
      + 'fi; fi; '
      + 'printf "%s\\n" "$line"; '
      + 'done\' pigeon-reader "$max" "$drain" & wait $!']
    stdout: SplitParser {
      onRead: function(line) { root.handleLine(line) }
    }
    stderr: SplitParser {
      onRead: function(line) {
        var s = String(line || "").trim()
        if (s && !root.lastStderr) root.lastStderr = Model.clip(s.replace(/^curl:\s*\(\d+\)\s*/, ""), Model.LIMITS.errorText)
      }
    }
    onExited: function(exitCode) {
      watchdog.stop()
      var wasConnected = root.status === "connected"
      if (root.lastHttpCode >= 400) {
        root.lastError = Model.describeHttpError(root.lastHttpCode, root.lastHttpBody)
        root.status = "error"
      } else if (!root.restartRequested) {
        if (!root.lastError) root.lastError = root.lastStderr || (wasConnected ? "Connection closed" : "Could not connect")
        root.status = "reconnecting"
      }
      root.scheduleReconnect()
    }
  }

  function handleLine(line) {
    if (streamProc.account !== accountKey) return
    watchdog.restart()
    lastEventAt = Date.now()
    var parsed = Model.parseStreamLine(line)
    switch (parsed.kind) {
    case "open":
      streamBase = Model.streamBase(parsed.time, streamStartedAt, Date.now() / 1000)
      cursors = Model.lowerCursors(cursors, parsed.time, streamBase)
      streamCursors = Model.lowerCursors(streamCursors, parsed.time, streamBase)
      if (parsed.time > 0) baselines = Model.addBaselines(baselines, streamTopics, cursors, streamBase)
      if (Model.backfillStart(streamBackfill, 1) === 1) settleTopics({}, 0)
      scheduleSave()
      status = "connected"
      lastError = ""
      backoffMs = 2000
      reconnectAttempts = 0
      connectedSince = Date.now()
      break
    case "keepalive":
      streamSettled = true
      settleTopics(heldCursors, parsed.time)
      heldCursors = ({})
      break
    case "message":
      ingest(parsed.data)
      break
    case "error":
      lastHttpBody = Model.clip(JSON.stringify(parsed.data), Model.LIMITS.errorText)
      if (parsed.data.http) lastHttpCode = Number(parsed.data.http)
      break
    case "overflow":
      lastError = "Dropped an oversized message"
      break
    case "clear":
      applyRemoteClear(parsed.sequenceId, parsed.topic, parsed.time)
      break
    case "delete":
      applyRemoteDelete(parsed.sequenceId, parsed.topic, parsed.time)
      break
    case "exit":
      if (parsed.http) lastHttpCode = parsed.http
      break
    default:
      break
    }
  }

  function settleTopics(held, time) {
    var active = streamTopics.filter(function(t) { return topics.indexOf(t) !== -1 })
    var next = Model.advanceCursors(Model.settleCursors(cursors, baselines, held, active), active, time)
    if (next === cursors && !Object.keys(baselines).length) return
    cursors = next
    baselines = ({})
    scheduleSave()
  }

  function ingest(raw) {
    var id = String(raw.id || "")
    if (!id || tombstones[id] === true) return
    var topic = String(raw.topic || "")
    if (topics.indexOf(topic) === -1) return
    if (raw.time < Math.floor(streamBase)) historyDelivered = Model.noteDelivered(historyDelivered, id, raw.time)
    else streamDelivered = Model.noteDelivered(streamDelivered, id, raw.time)
    var cursor = Number(cursors[topic] || 0)
    var time = Number(raw.time || 0)
    var snap = Number(streamCursors[topic] || 0)
    var baseline = Number(baselines[topic] || 0)
    if (!streamSettled && Model.beforeReplay(time, snap, baseline, streamBackfill, streamBase, streamReload)) return
    var isNew = Model.arrivedNew(time, snap, baseline, streamBase)
    var own = isOwnMessage(raw)
    var msg = Model.normalizeMessage(raw, isNew && !own)
    if (!msg) return
    if (!streamSettled && time >= Math.floor(streamBase)) {
      if (time > Number(heldCursors[topic] || 0)) heldCursors[topic] = time
    } else if (time > cursor) {
      var next = {}
      for (var k in cursors) next[k] = cursors[k]
      next[topic] = time
      cursors = next
    }
    if (Model.hasMessage(messages, msg.id)) return
    messages = Model.capMessages(Model.mergeMessage(messages, msg, messages.length + 1), topics, maxMessages)
    if (msg.time > cursorTime) cursorTime = msg.time
    recount()
    scheduleSave()
    messageArrived(msg)
    if (isNew && !own) maybeToast(msg)
  }

  property var toastBatch: []
  property double batchStartedAt: 0
  property int toastSerial: 0
  property var toastTags: []
  property var toastByMessage: ({})
  property var toastQueue: []
  property int summaryToastId: 0
  property int summaryCount: 0
  property int summaryPriority: 0
  property var summaryTitles: []
  property var summaryUnread: ({})
  property int summaryUnreadCount: 0
  property bool summaryUntracked: false
  property string summaryTag: ""
  property bool summarySending: false
  property bool summaryDirty: false
  readonly property string toastScript: String(Qt.resolvedUrl("toast.py")).replace(/^file:\/\//, "")

  function maybeToast(msg) {
    if (!toastsEnabled || muted) return
    if (msg.priority < toastMinPriority) return
    var now = Date.now()
    if (!toastTimer.running) batchStartedAt = now
    toastBatch = toastBatch.concat([msg])
    if (now - batchStartedAt > 5000) flushToasts()
    else toastTimer.restart()
  }

  Timer {
    id: toastTimer
    interval: 2000
    onTriggered: root.flushToasts()
  }

  function flushToasts() {
    toastTimer.stop()
    var batch = toastBatch
    toastBatch = []
    if (!batch.length) return
    playSound()
    if (batch.length === 1 && summaryCount === 0) {
      sendToast(batch[0])
      return
    }
    var titles = summaryTitles.slice()
    for (var i = 0; i < batch.length; i++) {
      titles.push(Model.displayTitle(batch[i]))
      if (batch[i].priority > summaryPriority) summaryPriority = batch[i].priority
    }
    summaryTitles = titles.slice(-3)
    var unread = {}
    for (var u in summaryUnread) unread[u] = true
    for (var b = 0; b < batch.length; b++) {
      if (unread[batch[b].id] === true) continue
      if (summaryUnreadCount >= Model.LIMITS.tombstones) {
        summaryUntracked = true
        continue
      }
      unread[batch[b].id] = true
      summaryUnreadCount++
    }
    summaryUnread = unread
    summaryCount += batch.length
    sendSummaryToast()
  }

  function playSound() {
    if (!soundEnabled) return
    Quickshell.execDetached(["bash", "-c", 'if command -v pw-play >/dev/null 2>&1; then exec pw-play -- "$1"; fi; exec aplay -q -- "$1"', "pigeon-sound", soundPath])
  }

  function nextToastTag() {
    toastSerial = (toastSerial + 1) % 65536
    return Model.toastTag(toastSerial)
  }

  function rememberToast(id, tag) {
    toastTags = toastTags.concat([tag]).slice(-Model.LIMITS.toasts)
    var next = {}
    for (var k in toastByMessage) if (toastTags.indexOf(toastByMessage[k]) !== -1) next[k] = toastByMessage[k]
    if (id) next[id] = tag
    toastByMessage = next
  }

  function sendToast(msg) {
    var tag = nextToastTag()
    rememberToast(msg.id, tag)
    queueToast(Model.toastRequest(msg, pluginId, tag), null, tag)
  }

  function sendSummaryToast() {
    if (summarySending) {
      summaryDirty = true
      return
    }
    summaryDirty = false
    summarySending = true
    if (!summaryTag) summaryTag = nextToastTag()
    var request = Model.summaryToastRequest(summaryCount, summaryTitles, summaryPriority, pluginId, summaryTag, summaryToastId)
    queueToast(request, function(id) {
      root.summarySending = false
      if (id > 0) root.summaryToastId = id
      if (root.summaryDirty) root.sendSummaryToast()
    }, summaryTag)
  }

  property int toastEpoch: 0

  function queueToast(request, done, tag) {
    toastQueue = toastQueue.concat([{ request: request, done: done, tag: tag }])
    runToastQueue()
  }

  function runToastQueue() {
    if (toastProc.running || !toastQueue.length) return
    var next = toastQueue[0]
    toastQueue = toastQueue.slice(1)
    toastProc.request = next.request
    toastProc.done = next.done
    toastProc.tag = next.tag
    toastProc.epoch = toastEpoch
    toastProc.running = true
  }

  function fallbackToast(request) {
    Quickshell.execDetached(["omarchy-notification-send", "--app-name", "Pigeon", "-g", "󰂚", "-u", ["low", "normal", "critical"][request.urgency] || "normal",
      request.fallback, "--exec", "omarchy-shell", "shell", "summon", pluginId, "{}"])
  }

  Process {
    id: toastProc
    property var request: null
    property var done: null
    property string tag: ""
    property int epoch: 0
    environment: ({ PIGEON_TOAST: request ? JSON.stringify(request) : "" })
    command: ["bash", "-c", 'exec 0<<<"$PIGEON_TOAST"; unset PIGEON_TOAST; exec python3 -I "$1"', "pigeon-toast", root.toastScript]
    stdout: StdioCollector {
      id: toastOut
      waitForEnd: true
    }
    onExited: function(exitCode) {
      var stale = epoch !== root.toastEpoch
      var id = !stale && exitCode === 0 ? parseInt(String(toastOut.text || "").trim(), 10) || 0 : 0
      if (stale) root.dismissToast(tag)
      else if (!(id > 0) && request) root.fallbackToast(request)
      var finished = done
      request = null
      done = null
      tag = ""
      if (finished) finished(id)
      root.runToastQueue()
    }
  }

  function dismissToast(tag) {
    if (!tag) return
    Quickshell.execDetached(["omarchy-shell", "-q", "notifications", "dismiss", tag])
  }

  onWidgetEntryChanged: if (!widgetEntry) dismissAllToasts()

  function dismissSummary() {
    var tag = summaryTag
    summaryDirty = false
    summaryTag = ""
    summaryToastId = 0
    summaryCount = 0
    summaryPriority = 0
    summaryTitles = []
    summaryUnread = ({})
    summaryUnreadCount = 0
    summaryUntracked = false
    if (!tag) return
    var keep = []
    var dropped = []
    for (var q = 0; q < toastQueue.length; q++) {
      if (toastQueue[q].tag === tag) dropped.push(toastQueue[q])
      else keep.push(toastQueue[q])
    }
    toastQueue = keep
    for (var d = 0; d < dropped.length; d++) if (dropped[d].done) dropped[d].done(0)
    if (toastProc.running && toastProc.tag === tag) {
      toastProc.epoch = -1
      toastProc.running = false
    }
    dismissToast(tag)
  }

  function dismissToastFor(id) {
    if (summaryUnread[id] === true) {
      var left = {}
      for (var k0 in summaryUnread) if (k0 !== id) left[k0] = true
      summaryUnread = left
      summaryUnreadCount--
      if (summaryUnreadCount <= 0 && !summaryUntracked) dismissSummary()
    }
    if (toastBatch.length) toastBatch = toastBatch.filter(function(m) { return m.id !== id })
    var tag = toastByMessage[id]
    if (!tag) return
    var next = {}
    for (var k in toastByMessage) if (k !== id) next[k] = toastByMessage[k]
    toastByMessage = next
    toastTags = toastTags.filter(function(t) { return t !== tag })
    dismissToast(tag)
  }

  function dismissAllToasts() {
    toastTimer.stop()
    toastBatch = []
    var list = toastTags
    toastTags = []
    toastByMessage = {}
    for (var i = 0; i < list.length; i++) dismissToast(list[i])
    if (summaryTag) dismissToast(summaryTag)
    summaryTag = ""
    summaryToastId = 0
    summaryCount = 0
    summaryPriority = 0
    summaryTitles = []
    summaryUnread = ({})
    summaryUnreadCount = 0
    summaryUntracked = false
    summaryDirty = false
    var queued = toastQueue
    toastQueue = []
    for (var q = 0; q < queued.length; q++) if (queued[q].done) queued[q].done(0)
    toastEpoch++
    if (toastProc.running) toastProc.running = false
  }

  function messageById(id) {
    for (var i = 0; i < messages.length; i++) if (messages[i] && messages[i].id === id) return messages[i]
    return null
  }

  property var clearQueue: []
  property var clearStopped: ({})
  property string syncError: ""
  property int clearEpoch: 0
  property string clearScope: ""
  readonly property string clearKey: widgetEntry ? server + "\n" + authHeader + "\n" + syncRead : ""
  onClearKeyChanged: {
    if (clearKey === clearScope) return
    clearEpoch++
    clearQueue = []
    if (clearProc.running) clearProc.running = false
    if (!clearKey) return
    clearScope = clearKey
    clearStopped = ({})
    syncError = ""
  }

  function queueClears(list) {
    if (!clearKey || !syncRead || clearStopped["*"] === true || !server || authIncomplete) return
    var jobs = []
    for (var i = 0; i < list.length; i++) {
      var topic = list[i].topic
      if (clearStopped[topic] === true) continue
      var url = Model.clearUrl(server, topic, Model.sequenceOf(list[i]))
      if (url) jobs.push({ topic: topic, url: url, auth: authHeader, epoch: clearEpoch })
    }
    if (!jobs.length) return
    clearQueue = clearQueue.concat(jobs).slice(-Model.LIMITS.clearQueue)
    runNextClear()
  }

  function runNextClear() {
    while (!clearProc.running && clearQueue.length) {
      var job = clearQueue[0]
      clearQueue = clearQueue.slice(1)
      if (job.epoch !== clearEpoch) continue
      var config = Model.curlUrlConfig(job.url)
      if (!config) continue
      clearProc.epoch = job.epoch
      clearProc.topic = job.topic
      clearProc.auth = job.auth
      clearProc.urlConfig = config
      clearProc.running = true
    }
  }

  function finishClear(exitCode, code, topic, epoch) {
    if (epoch !== clearEpoch) {
      runNextClear()
      return
    }
    var outcome = Model.clearOutcome(exitCode, code, topic)
    if (outcome.ok) {
      if (syncError && Object.keys(clearStopped).length === 0) syncError = ""
    } else {
      syncError = outcome.error
      if (outcome.stop) {
        var stopped = {}
        for (var k in clearStopped) stopped[k] = true
        stopped[outcome.stop === "all" ? "*" : topic] = true
        clearStopped = stopped
      }
      if (outcome.drop === "all") clearQueue = []
      else if (outcome.drop === "topic") clearQueue = clearQueue.filter(function(j) { return j.topic !== topic })
    }
    runNextClear()
  }

  Process {
    id: clearProc
    property int epoch: 0
    property string topic: ""
    property string auth: ""
    property string urlConfig: ""
    environment: ({ PIGEON_AUTH: auth, PIGEON_URL: urlConfig })
    command: ["bash", "-c",
      '[[ -n ${PIGEON_URL:-} ]] || exit 2; exec 4< <(printf "%s" "$PIGEON_URL"); '
      + 'args=(-sS -g -X PUT -o /dev/null --proto =http,https --connect-timeout 15 --max-time 30 -A "omarchy-pigeon/1.0" -K /dev/fd/4); '
      + 'if [[ -n ${PIGEON_AUTH:-} ]]; then exec 3< <(printf "Authorization: %s\\n" "$PIGEON_AUTH"); args+=(-H @/dev/fd/3); fi; '
      + 'curl "${args[@]}" -w "%{http_code}"']
    stdout: StdioCollector {
      id: clearOut
      waitForEnd: true
    }
    onExited: function(exitCode) { root.finishClear(exitCode, parseInt(String(clearOut.text || "").trim(), 10) || 0, topic, epoch) }
  }

  function deliveredAt(time) {
    return time < Math.floor(streamBase) ? historyDelivered : streamDelivered
  }

  function applyRemoteClear(sequenceId, topic, time) {
    if (!sequenceId || topics.indexOf(topic) === -1) return
    var changed = false
    var ids = []
    var next = messages.map(function(m) {
      if (!m || !m.unread || !Model.remoteEventMatches(m, sequenceId, topic, time, deliveredAt(time))) return m
      changed = true
      ids.push(m.id)
      var copy = Util.cloneJson(m)
      copy.unread = false
      return copy
    })
    if (!changed) return
    messages = next
    for (var i = 0; i < ids.length; i++) dismissToastFor(ids[i])
    recount()
    scheduleSave()
  }

  function applyRemoteDelete(sequenceId, topic, time) {
    if (!sequenceId || topics.indexOf(topic) === -1) return
    var ids = []
    var older = []
    var next = messages.filter(function(m) {
      if (!Model.remoteEventMatches(m, sequenceId, topic, time, deliveredAt(time))) return true
      ids.push(m.id)
      if (m.time !== time) older.push(m.id)
      return false
    })
    if (!ids.length) return
    tombstones = Model.buryRemote(tombstones, older, Model.LIMITS.tombstones)
    messages = next
    for (var i = 0; i < ids.length; i++) dismissToastFor(ids[i])
    recount()
    scheduleSave()
  }

  function markRead(id, read) {
    var changed = false
    var cleared = []
    var next = messages.map(function(m) {
      if (!m || m.id !== id || topics.indexOf(m.topic) === -1) return m
      var want = read !== false
      if (m.unread === !want) return m
      changed = true
      var copy = Util.cloneJson(m)
      copy.unread = !want
      if (want) cleared.push(copy)
      return copy
    })
    if (!changed) return
    messages = next
    if (read !== false) dismissToastFor(id)
    recount()
    scheduleSave()
    queueClears(cleared)
  }

  function markAllRead(topic) {
    var changed = false
    var cleared = []
    var next = messages.map(function(m) {
      if (!m || !m.unread || topics.indexOf(m.topic) === -1) return m
      if (topic && m.topic !== topic) return m
      changed = true
      var copy = Util.cloneJson(m)
      copy.unread = false
      cleared.push(copy)
      return copy
    })
    if (!changed) return
    messages = next
    if (topic) {
      for (var i = 0; i < messages.length; i++) if (messages[i] && messages[i].topic === topic) dismissToastFor(messages[i].id)
    } else {
      dismissAllToasts()
    }
    recount()
    scheduleSave()
    queueClears(cleared)
  }

  function bury(ids) {
    var next = {}
    var keys = Object.keys(tombstones)
    var start = Math.max(0, keys.length + ids.length - Model.LIMITS.tombstones)
    for (var i = start; i < keys.length; i++) next[keys[i]] = true
    for (var j = 0; j < ids.length; j++) next[ids[j]] = true
    tombstones = next
  }

  function remove(id) {
    var next = messages.filter(function(m) { return m && (m.id !== id || topics.indexOf(m.topic) === -1) })
    if (next.length === messages.length) return
    bury([id])
    messages = next
    dismissToastFor(id)
    recount()
    scheduleSave()
  }

  function clear(topic) {
    var gone = []
    var next = messages.filter(function(m) {
      if (!m) return false
      var hit = topics.indexOf(m.topic) !== -1 && (!topic || m.topic === topic)
      if (hit) gone.push(m.id)
      return !hit
    })
    if (next.length === messages.length) return
    bury(gone)
    messages = next
    if (topic) {
      for (var g = 0; g < gone.length; g++) dismissToastFor(gone[g])
    } else {
      dismissAllToasts()
    }
    recount()
    scheduleSave()
  }

  function reload() {
    lastError = ""
    forceBackfill = true
    restartStream()
  }

  function setMute(seconds) {
    var s = Number(seconds)
    if (!isFinite(s) || s === 0) muteUntil = 0
    else if (s < 0) muteUntil = -1
    else muteUntil = Date.now() + s * 1000
    nowMs = Date.now()
    scheduleSave()
  }

  function toggleMute() {
    setMute(muted ? 0 : -1)
  }

  function openUrl(url) {
    var safe = Model.safeHttpUrl(url)
    if (!safe) return false
    Util.execArgv(["omarchy-launch-browser", safe])
    return true
  }

  function openClick(msg) {
    if (!msg) return false
    if (openUrl(msg.click)) { markRead(msg.id, true); return true }
    return false
  }

  function openAttachment(msg) {
    if (!msg || !msg.attachment) return false
    if (openUrl(msg.attachment.url)) { markRead(msg.id, true); return true }
    return false
  }

  property bool previewDirReady: false
  property var previews: ({})
  property var previewOrder: []
  property string previewPending: ""
  property int previewEpoch: 0

  function dropPreviews() {
    previewEpoch++
    var paths = []
    for (var u in previews) if (previews[u] && previews[u].state === "ready") paths.push(previews[u].path)
    previews = ({})
    previewOrder = []
    previewPending = ""
    if (paths.length) Quickshell.execDetached(["rm", "-f", "--"].concat(paths))
  }

  function previewState(url) {
    var p = url ? previews[url] : null
    return p ? p.state : ""
  }

  function previewSource(url) {
    var p = url ? previews[url] : null
    return p && p.state === "ready" ? "file://" + p.path : ""
  }

  function setPreview(url, entry) {
    var next = {}
    for (var k in previews) if (k !== url) next[k] = previews[k]
    if (entry) next[url] = entry
    previews = next
  }

  function requestPreview(att) {
    fetchPreview(Model.previewUrl(att))
  }

  function fetchPreview(url) {
    if (!url || (previews[url] && previews[url].state !== "failed")) return
    if (!previewDirReady || previewProc.running) {
      previewPending = url
      return
    }
    var path = previewDir + "/" + Qt.md5(previewEpoch + "\n" + url)
    setPreview(url, { state: "loading", path: path })
    previewProc.url = url
    previewProc.path = path
    previewProc.epoch = previewEpoch
    previewProc.running = true
  }

  function finishPreview(url, path, ok, epoch) {
    if (epoch !== previewEpoch) {
      Quickshell.execDetached(["rm", "-f", "--", path])
      fetchPendingPreview()
      return
    }
    setPreview(url, { state: ok ? "ready" : "failed", path: path })
    var order = previewOrder.filter(function(u) { return u !== url }).concat([url])
    while (order.length > Model.LIMITS.previews) {
      var old = order.shift()
      var gone = previews[old]
      setPreview(old, null)
      if (gone && gone.state === "ready") Quickshell.execDetached(["rm", "-f", "--", gone.path])
    }
    previewOrder = order
    fetchPendingPreview()
  }

  function fetchPendingPreview() {
    var pending = previewPending
    previewPending = ""
    fetchPreview(pending)
  }

  Process {
    id: previewDirProc
    command: ["bash", "-c", 'mkdir -p -- "$1" && chmod 700 -- "${1%/*}" "$1" && rm -f -- "$1"/*', "pigeon-previews", root.previewDir]
    onExited: {
      root.previewDirReady = true
      root.fetchPendingPreview()
    }
  }

  Process {
    id: previewProc
    property string url: ""
    property string path: ""
    property int epoch: 0
    environment: ({ PIGEON_URL: Model.curlUrlConfig(url) })
    command: ["bash", "-c",
      'set -o pipefail; umask 077; max=$1; out=$2; '
      + '[[ -n ${PIGEON_URL:-} ]] || exit 1; exec 4< <(printf "%s" "$PIGEON_URL"); '
      + 'curl -sS -f -g -L --max-redirs 3 --proto =http,https --proto-redir =http,https --connect-timeout 15 --max-time 60 --max-filesize "$max" -A "omarchy-pigeon/1.0" -K /dev/fd/4 '
      + '| head -c "$(( max + 1 ))" > "$out.part" '
      + '&& (( $(stat -c %s -- "$out.part") <= max )) && mv -f -- "$out.part" "$out" && exit 0; '
      + 'rm -f -- "$out.part"; exit 1',
      "pigeon-preview", String(Model.LIMITS.preview), path]
    onExited: function(exitCode) { root.finishPreview(url, path, exitCode === 0, epoch) }
  }

  function copyMessage(msg) {
    if (!msg) return
    var text = msg.title ? msg.title + "\n" + msg.message : msg.message
    Quickshell.execDetached({
      command: ["bash", "-c", 'printf "%s" "$PIGEON_TEXT" | { unset PIGEON_TEXT; exec wl-copy; }'],
      environment: { PIGEON_TEXT: text }
    })
  }

  function actionKey(msg, index) { return String(msg ? msg.id : "") + ":" + index }

  function actionState(msg, index) {
    return actionStates[actionKey(msg, index)] || ""
  }

  function setActionState(key, value) {
    var next = {}
    for (var k in actionStates) next[k] = actionStates[k]
    next[key] = value
    actionStates = Model.lastKeys(next, Model.LIMITS.actionStates)
  }

  function runAction(msg, index) {
    if (!msg) return
    var action = Model.toList(msg.actions)[index]
    if (!action) return
    if (action.action === "view") {
      if (openUrl(action.url)) markRead(msg.id, true)
      return
    }
    if (action.action === "http") {
      if (!allowHttpActions) {
        setActionState(actionKey(msg, index), "HTTP actions are disabled in settings")
        return
      }
      var url = Model.safeHttpUrl(action.url)
      if (!Model.curlUrlConfig(url)) return
      if (httpActionProc.running) return
      httpActionProc.account = stateAccount
      httpActionProc.stateKey = actionKey(msg, index)
      httpActionProc.clearAfter = action.clear === true ? msg.id : ""
      httpActionProc.method = action.method || "POST"
      httpActionProc.headersJson = JSON.stringify(action.headers || {})
      httpActionProc.body = action.body || ""
      httpActionProc.targetUrl = url
      setActionState(httpActionProc.stateKey, "running")
      httpActionProc.running = true
      markRead(msg.id, true)
    }
  }

  Process {
    id: httpActionProc
    property string account: ""
    property string stateKey: ""
    property string clearAfter: ""
    property string method: "POST"
    property string headersJson: "{}"
    property string body: ""
    property string targetUrl: ""
    environment: ({ PIGEON_METHOD: method, PIGEON_HEADERS: headersJson, PIGEON_BODY: body, PIGEON_URL: Model.curlUrlConfig(targetUrl) })
    command: ["bash", "-c",
      'LC_ALL=C; [[ $PIGEON_METHOD =~ ^[A-Z]{1,16}$ ]] || exit 2; '
      + '[[ -n ${PIGEON_URL:-} ]] || exit 2; exec 4< <(printf "%s" "$PIGEON_URL"); '
      + 'args=(-sS -g --proto =http,https --connect-timeout 15 --max-time 30 --max-filesize 1048576 -X "$PIGEON_METHOD" -A "omarchy-pigeon/1.0" -K /dev/fd/4); '
      + 're=$\'^[!#$%&\\\'*+.^_`|~0-9A-Za-z-]+: [[:print:]]*$\'; '
      + 'hdrs=(); while IFS= read -r h; do [[ $h =~ $re ]] && hdrs+=("$h"); done < <(jq -r \'to_entries[] | "\\(.key): \\(.value)" | select(test("[[:cntrl:]]") | not)\' <<<"$PIGEON_HEADERS" 2>/dev/null); '
      + 'if (( ${#hdrs[@]} )); then exec 3< <(printf "%s\\n" "${hdrs[@]}"); args+=(-H @/dev/fd/3); fi; '
      + 'if [[ -n ${PIGEON_BODY:-} ]]; then args+=(--data-binary @-); fi; '
      + 'printf "%s" "${PIGEON_BODY:-}" | curl "${args[@]}" -o /dev/null -w "%{http_code}"']
    stdout: StdioCollector {
      id: actionOut
      waitForEnd: true
    }
    onExited: function(exitCode) {
      var code = parseInt(String(actionOut.text || "").trim(), 10) || 0
      var ok = exitCode === 0 && code >= 200 && code < 300
      if (!Model.isAccountKey(account) || account !== root.stateAccount) return
      root.setActionState(stateKey, ok ? "ok" : ("failed" + (code ? " (" + code + ")" : "")))
      if (ok && clearAfter) root.remove(clearAfter)
    }
  }

  function publish(topic, title, message, priority, tags) {
    var t = String(topic || "").trim()
    if (!widgetEntry) return failPublish("Pigeon is not on the bar")
    if (!Model.validTopic(t)) return failPublish("Invalid topic name")
    if (!server) return failPublish("No server configured")
    if (authIncomplete) return failPublish(authProblem)
    var body = String(message || "")
    var heading = String(title || "").trim()
    if (!body && !heading) return failPublish("Nothing to send")
    if (publishProc.running) return failPublish("Still sending the previous message")
    var payload = { topic: t, message: body || heading }
    if (heading && body) payload.title = heading
    var p = Model.clampPriority(priority || 3)
    if (p !== 3) payload.priority = p
    var tagList = Model.parseTopics(tags)
    if (tagList.length) payload.tags = tagList
    publishProc.payload = JSON.stringify(payload)
    publishProc.account = stateAccount
    ownPending = ownPending.concat([{ topic: t, message: payload.message, title: payload.title || "", at: Date.now() }])
    publishing = true
    publishOk = false
    publishStatus = "Sending…"
    publishProc.running = true
    return true
  }

  function failPublish(text) {
    publishing = false
    publishOk = false
    publishStatus = text
    publishFinished(false, text)
    return false
  }

  Process {
    id: publishProc
    property string account: ""
    property string payload: ""
    environment: ({ PIGEON_AUTH: root.authHeader, PIGEON_BODY: payload, PIGEON_URL: Model.curlUrlConfig(root.server) })
    command: ["bash", "-c",
      '[[ -n ${PIGEON_URL:-} ]] || exit 2; exec 4< <(printf "%s" "$PIGEON_URL"); '
      + 'args=(-sS -g --proto =http,https --connect-timeout 15 --max-time 30 --max-filesize 1048576 -H "Content-Type: application/json" -A "omarchy-pigeon/1.0" -K /dev/fd/4); '
      + 'if [[ -n ${PIGEON_AUTH:-} ]]; then exec 3< <(printf "Authorization: %s\\n" "$PIGEON_AUTH"); args+=(-H @/dev/fd/3); fi; '
      + 'printf "%s" "$PIGEON_BODY" | curl "${args[@]}" -w \'\\n%{http_code}\' --data-binary @-']
    stdout: StdioCollector {
      id: publishOut
      waitForEnd: true
    }
    stderr: StdioCollector {
      id: publishErr
      waitForEnd: true
    }
    onExited: function(exitCode) {
      var out = String(publishOut.text || "")
      var nl = out.lastIndexOf("\n")
      var code = parseInt(out.slice(nl + 1).trim(), 10) || 0
      var body = nl >= 0 ? out.slice(0, nl) : ""
      var ok = exitCode === 0 && code >= 200 && code < 300
      if (ok && account === root.stateAccount) {
        try {
          var sent = JSON.parse(body)
          if (sent && sent.id) {
            var next = {}
            for (var k in root.ownIds) next[k] = root.ownIds[k]
            next[String(sent.id)] = true
            root.ownIds = Model.lastKeys(next, Model.LIMITS.ownIds)
          }
        } catch (e) {}
      }
      root.publishing = false
      root.publishOk = ok
      if (ok) root.publishStatus = "Sent"
      else if (code) root.publishStatus = Model.describeHttpError(code, Model.clip(body, Model.LIMITS.errorText))
      else root.publishStatus = Model.clip(String(publishErr.text || "").trim().replace(/^curl:\s*\(\d+\)\s*/, ""), Model.LIMITS.errorText) || "Send failed"
      root.publishFinished(ok, root.publishStatus)
      publishStatusReset.restart()
    }
  }

  Timer {
    id: publishStatusReset
    interval: 6000
    onTriggered: if (!root.publishing) root.publishStatus = ""
  }

  IpcHandler {
    target: "pigeon"

    function status(): string {
      return JSON.stringify({
        status: root.status,
        statusLine: root.statusLine,
        server: Model.displayServer(root.server),
        topics: root.topics,
        unread: root.unreadCount,
        urgent: root.urgentUnreadCount,
        total: root.visibleMessages.length,
        hiddenInboxes: Object.keys(root.stash).length + (root.legacyInbox ? 1 : 0),
        muted: root.muted,
        lastError: root.lastError,
        syncError: root.syncError
      })
    }

    function publish(topic: string, title: string, message: string): string {
      return root.publish(topic, title, message, 3, "") ? "ok" : root.publishStatus
    }

    function markAllRead(): void { root.markAllRead("") }
    function clear(): void { root.clear("") }
    function forgetHidden(): void { root.forgetHidden() }
    function reconnect(): void { root.reconnect() }
    function reload(): void { root.reload() }
    function mute(seconds: string): void { root.setMute(parseInt(seconds, 10)) }
    function unmute(): void { root.setMute(0) }
  }

  Component.onCompleted: {
    clearScope = clearKey
    mkdirProc.running = true
    previewDirProc.running = true
  }

  Component.onDestruction: {
    dropPreviews()
    toastTimer.stop()
    watchdog.stop()
    backoffTimer.stop()
    restartRequested = true
    streamProc.running = false
  }
}
