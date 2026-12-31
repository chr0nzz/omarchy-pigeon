const test = require("node:test")
const assert = require("node:assert/strict")
const { Model } = require("./load")

function msg(overrides) {
  return Object.assign({
    id: "m1", time: 1000, topic: "alerts", title: "", message: "hello",
    priority: 3, tags: [], click: "", unread: true, attachment: null, actions: []
  }, overrides || {})
}

test("clampPriority keeps 1 to 5 and defaults to 3", () => {
  assert.equal(Model.clampPriority(4), 4)
  assert.equal(Model.clampPriority("5"), 5)
  assert.equal(Model.clampPriority(0), 1)
  assert.equal(Model.clampPriority(99), 5)
  assert.equal(Model.clampPriority("x"), 3)
  assert.equal(Model.clampPriority(undefined), 3)
})

test("priorityName and urgencyFor follow ntfy levels", () => {
  assert.equal(Model.priorityName(1), "min")
  assert.equal(Model.priorityName(3), "default")
  assert.equal(Model.priorityName(5), "urgent")
  assert.equal(Model.priorityName("junk"), "default")
  assert.equal(Model.urgencyFor(1), "low")
  assert.equal(Model.urgencyFor(2), "low")
  assert.equal(Model.urgencyFor(3), "normal")
  assert.equal(Model.urgencyFor(4), "critical")
  assert.equal(Model.urgencyFor(5), "critical")
})

test("priorityGlyph gives distinct glyphs for urgent, high and min", () => {
  const glyphs = [1, 4, 5].map(Model.priorityGlyph)
  assert.equal(new Set(glyphs).size, 3)
  assert.equal(Model.priorityGlyph(2), Model.priorityGlyph(3))
  assert.notEqual(Model.priorityGlyph(3), Model.priorityGlyph(5))
})

test("splitTags separates emoji tags from plain tags", () => {
  const out = Model.splitTags(["warning", "backup", " ", "fire", ""])
  assert.deepEqual(out.emoji, ["⚠️", "🔥"])
  assert.deepEqual(out.plain, ["backup"])
})

test("splitTags tolerates non-array input", () => {
  assert.deepEqual(Model.splitTags(null), { emoji: [], plain: [] })
  assert.deepEqual(Model.splitTags("warning"), { emoji: [], plain: [] })
})

test("normalizeServer adds https and strips trailing slashes", () => {
  assert.equal(Model.normalizeServer("ntfy.example.com"), "https://ntfy.example.com")
  assert.equal(Model.normalizeServer("https://ntfy.example.com///"), "https://ntfy.example.com")
  assert.equal(Model.normalizeServer("http://10.0.0.5:8080/ntfy/"), "http://10.0.0.5:8080/ntfy")
  assert.equal(Model.normalizeServer("  ntfy.sh  "), "https://ntfy.sh")
  assert.equal(Model.normalizeServer(""), "")
  assert.equal(Model.normalizeServer(null), "")
})

test("parseTopics splits on commas and whitespace, dedupes and validates", () => {
  assert.deepEqual(Model.parseTopics("alerts, home  backups,alerts"), ["alerts", "home", "backups"])
  assert.deepEqual(Model.parseTopics("ok_topic-1,bad/topic,bad.topic"), ["ok_topic-1"])
  assert.deepEqual(Model.parseTopics(["a", "b"]), ["a", "b"])
  assert.deepEqual(Model.parseTopics(""), [])
  assert.deepEqual(Model.parseTopics(null), [])
  assert.deepEqual(Model.parseTopics("x".repeat(65)), [])
  assert.deepEqual(Model.parseTopics("x".repeat(64)), ["x".repeat(64)])
})

test("validTopic rejects anything that could change the request path", () => {
  assert.equal(Model.validTopic("alerts"), true)
  assert.equal(Model.validTopic("a/b"), false)
  assert.equal(Model.validTopic("a?x=1"), false)
  assert.equal(Model.validTopic("../etc"), false)
  assert.equal(Model.validTopic(""), false)
  assert.equal(Model.validTopic(null), false)
})

test("authHeader builds bearer and basic headers", () => {
  assert.equal(Model.authHeader("token", " tk_abc "), "Bearer tk_abc")
  assert.equal(Model.authHeader("bearer", "tk_abc"), "Bearer tk_abc")
  assert.equal(Model.authHeader("token", ""), "")
  assert.equal(Model.authHeader("token", "tk_abc\nX-Injected: 1"), "")
  assert.equal(Model.authHeader("token", "tk_é"), "")
  assert.equal(Model.authHeader("basic", "", "user", "pass"), "Basic " + Buffer.from("user:pass").toString("base64"))
  assert.equal(Model.authHeader("password", "", "user", ""), "Basic " + Buffer.from("user:").toString("base64"))
  assert.equal(Model.authHeader("basic", "", "", "pass"), "")
  assert.equal(Model.authHeader("none", "tk", "user", "pass"), "")
  assert.equal(Model.authHeader(undefined, "tk"), "")
})

test("accountId separates servers and logins but not passwords", () => {
  const anon = Model.accountId("ntfy.sh/", "none", "tk_a", "alice")
  assert.equal(anon, "https://ntfy.sh\nnone")
  assert.equal(Model.accountId("https://ntfy.sh", undefined), anon)
  assert.notEqual(Model.accountId("https://ntfy.example", "none"), anon)
  assert.equal(Model.accountId("https://ntfy.sh", "token", " tk_a "), "https://ntfy.sh\ntoken\ntk_a")
  assert.equal(Model.accountId("https://ntfy.sh", "bearer", "tk_a"), Model.accountId("https://ntfy.sh", "token", "tk_a"))
  assert.notEqual(Model.accountId("https://ntfy.sh", "token", "tk_b"), Model.accountId("https://ntfy.sh", "token", "tk_a"))
  assert.equal(Model.accountId("https://ntfy.sh", "basic", "tk_a", "alice"), "https://ntfy.sh\nbasic\nalice")
  assert.equal(Model.accountId("https://ntfy.sh", "password", "", "alice"), Model.accountId("https://ntfy.sh", "basic", "", "alice"))
  assert.notEqual(Model.accountId("https://ntfy.sh", "basic", "", "bob"), Model.accountId("https://ntfy.sh", "basic", "", "alice"))
  assert.equal(Model.accountId("https://ntfy.sh", "token", ""), "")
  assert.equal(Model.accountId("https://ntfy.sh", "basic", "", ""), "")
  assert.equal(Model.accountId("", "none"), "")
})

test("accountId treats credentials in the server URL as the matching login", () => {
  assert.equal(Model.accountId("https://alice:pw@ntfy.example.com/", "none"), Model.accountId("https://ntfy.example.com", "basic", "", "alice"))
  assert.equal(Model.accountId("https://alice@ntfy.example.com", "none"), "https://ntfy.example.com\nbasic\nalice")
  assert.equal(Model.accountId("https://a%40b.c:p%3Aw@ntfy.example.com", "none"), "https://ntfy.example.com\nbasic\na@b.c")
  assert.equal(Model.accountId("https://:tk_a@ntfy.example.com", "none"), Model.accountId("https://ntfy.example.com", "token", "tk_a"))
  assert.notEqual(Model.accountId("https://:tk_b@ntfy.example.com", "none"), Model.accountId("https://:tk_a@ntfy.example.com", "none"))
  assert.notEqual(Model.accountId("https://bob:pw@ntfy.example.com", "none"), Model.accountId("https://alice:pw@ntfy.example.com", "none"))
  assert.equal(Model.accountId("https://:@ntfy.example.com", "none"), "https://ntfy.example.com\nnone")
  assert.equal(Model.accountId("https://alice:pw@ntfy.example.com", "token", "tk_a"), Model.accountId("https://ntfy.example.com", "token", "tk_a"))
  assert.equal(Model.accountId("https://%zz:pw@ntfy.example.com", "none"), "https://ntfy.example.com\nbasic\n%zz")
})

test("plainHttp flags unencrypted servers except this machine", () => {
  assert.equal(Model.plainHttp("http://ntfy.example.com"), true)
  assert.equal(Model.plainHttp("http://10.0.0.5:8080/ntfy"), true)
  assert.equal(Model.plainHttp("HTTP://Ntfy.Example.com:80/"), true)
  assert.equal(Model.plainHttp("http://alice:pw@ntfy.example.com"), true)
  assert.equal(Model.plainHttp("http://127.0.0.1.evil.test"), true)
  assert.equal(Model.plainHttp("http://localhost.evil.test"), true)
  assert.equal(Model.plainHttp("http://localhost@evil.test"), true)
  assert.equal(Model.plainHttp("http://[::2]"), true)
  assert.equal(Model.plainHttp("http://127.0.0.256"), true)
  assert.equal(Model.plainHttp("http://127.999.0.1"), true)
  assert.equal(Model.plainHttp("http://127.0.0.08"), true)
  assert.equal(Model.plainHttp("http://127.0.0.099"), true)
  assert.equal(Model.plainHttp("http://127.1"), true)
  assert.equal(Model.plainHttp("http://localhost."), true)
  assert.equal(Model.plainHttp("http://127.255.0.9"), false)
  assert.equal(Model.plainHttp("http://localhost:8080"), false)
  assert.equal(Model.plainHttp("http://LOCALHOST"), false)
  assert.equal(Model.plainHttp("http://127.0.0.1"), false)
  assert.equal(Model.plainHttp("http://127.10.20.30:2586/ntfy"), false)
  assert.equal(Model.plainHttp("http://[::1]:8080"), false)
  assert.equal(Model.plainHttp("http://evil.test@localhost"), false)
  assert.equal(Model.plainHttp("https://ntfy.example.com"), false)
  assert.equal(Model.plainHttp("ntfy.example.com"), false)
  assert.equal(Model.plainHttp(""), false)
})

test("credentialsAllowed needs https or this machine and a valid server", () => {
  assert.equal(Model.credentialsAllowed("https://ntfy.example.com"), true)
  assert.equal(Model.credentialsAllowed("ntfy.sh"), true)
  assert.equal(Model.credentialsAllowed("http://localhost:2586"), true)
  assert.equal(Model.credentialsAllowed("http://ntfy.example.com"), false)
  assert.equal(Model.credentialsAllowed("https:///x"), false)
  assert.equal(Model.credentialsAllowed(""), false)
  assert.equal(Model.credentialsAllowed(null), false)
})

test("previousAccountId gives the key older versions used for credentials in the server URL", () => {
  assert.equal(Model.previousAccountId("https://alice:pw@ntfy.example.com/", "none"), "https://alice:pw@ntfy.example.com\nnone")
  assert.equal(Model.previousAccountId("https://:tk_a@ntfy.example.com", "token", "tk_b"), "https://:tk_a@ntfy.example.com\ntoken\ntk_b")
  assert.equal(Model.previousAccountId("https://u@ntfy.example.com", "basic", "", "alice"), "https://u@ntfy.example.com\nbasic\nalice")
  assert.equal(Model.previousAccountId("https://u@ntfy.example.com", "token", ""), "")
  assert.equal(Model.previousAccountId("https://ntfy.example.com", "none"), "")
  assert.equal(Model.previousAccountId("", "none"), "")
  assert.notEqual(Model.previousAccountId("https://alice:pw@ntfy.example.com", "none"), Model.accountId("https://alice:pw@ntfy.example.com", "none"))
})

test("relatedAccountIds finds the same login saved for plain http or by an older version", () => {
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "token", "tk_a"), ["http://a.test\ntoken\ntk_a", "https://:tk_a@a.test\nnone", "http://:tk_a@a.test\nnone"])
  assert.deepEqual(Model.relatedAccountIds("a.test/ntfy/", "basic", "", "alice"), ["http://a.test/ntfy\nbasic\nalice", "https://alice@a.test/ntfy\nnone", "http://alice@a.test/ntfy\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "basic", "", "a@b", "p w"), ["http://a.test\nbasic\na@b", "https://a@b:p w@a.test\nnone", "https://a%40b:p%20w@a.test\nnone", "http://a@b:p w@a.test\nnone", "http://a%40b:p%20w@a.test\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "basic", "", "b.test", "8080/x"), ["http://a.test\nbasic\nb.test", "https://b.test:8080%2Fx@a.test\nnone", "http://b.test:8080%2Fx@a.test\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "basic", "", "a:x", "pw"), ["http://a.test\nbasic\na:x", "https://a%3Ax:pw@a.test\nnone", "http://a%3Ax:pw@a.test\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "basic", "", "alice", "p%41"), ["http://a.test\nbasic\nalice", "https://alice:p%2541@a.test\nnone", "http://alice:p%2541@a.test\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "basic", "", "alice", "x\ud800"), ["http://a.test\nbasic\nalice", "https://alice:x\ud800@a.test\nnone", "http://alice:x\ud800@a.test\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "none"), [])
  assert.deepEqual(Model.relatedAccountIds("https://alice:pw@a.test", "none"), ["https://alice:pw@a.test\nnone", "http://a.test\nbasic\nalice", "http://alice:pw@a.test\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://localhost:2586", "token", "tk_a"), ["https://:tk_a@localhost:2586\nnone"])
  assert.deepEqual(Model.relatedAccountIds("http://localhost:2586", "token", "tk_a"), ["http://:tk_a@localhost:2586\nnone"])
  assert.deepEqual(Model.relatedAccountIds("https://a.test", "token", ""), [])
  assert.deepEqual(Model.relatedAccountIds("", "none"), [])
  assert.equal(Model.relatedAccountIds("https://a.test", "token", "tk_a").indexOf(Model.accountId("http://a.test", "token", "tk_b")), -1)
  assert.equal(Model.relatedAccountIds("https://a.test", "token", "tk_a").indexOf(Model.accountId("http://b.test", "token", "tk_a")), -1)
})

test("mergeSnapshots lets the last snapshot win read state and keeps every row", () => {
  const older = { messages: [msg({ id: "x", time: 30, unread: true }), msg({ id: "o", time: 10, unread: true })], tombstones: { d: true }, cursors: { alerts: 30 }, cursorTime: 30 }
  const current = { messages: [msg({ id: "x", time: 30, unread: false }), msg({ id: "d", time: 20 }), msg({ id: "c", time: 40, unread: false })], tombstones: {}, cursors: { alerts: 40 }, cursorTime: 40 }
  const r = Model.mergeSnapshots([older, current], 200)
  assert.deepEqual(r.messages.map(m => m.id), ["c", "x", "o"])
  assert.equal(r.messages[1].unread, false)
  assert.equal(r.messages[2].unread, true)
  assert.deepEqual(r.tombstones, { d: true })
  assert.deepEqual(r.cursors, { alerts: 40 })
  assert.equal(r.cursorTime, 40)
  const back = Model.mergeSnapshots([current, older], 200)
  assert.equal(back.messages.find(m => m.id === "x").unread, true)
  assert.deepEqual(Model.mergeSnapshots([null, current], 200).messages.map(m => m.id), ["c", "x", "d"])
  assert.deepEqual(Model.mergeSnapshots(null, 200).messages, [])
})

test("mergeSnapshots keeps the latest deletions when tombstones overflow", () => {
  const many = {}
  for (let i = 0; i < 1000; i++) many["t" + i] = true
  const older = { messages: [msg({ id: "X", time: 30, unread: true }), msg({ id: "t5", time: 20 })], tombstones: many, cursors: {}, cursorTime: 0 }
  const current = { messages: [msg({ id: "c", time: 40 })], tombstones: { X: true }, cursors: {}, cursorTime: 0 }
  const r = Model.mergeSnapshots([older, current], 200)
  assert.deepEqual(r.messages.map(m => m.id), ["c"])
  assert.equal(r.tombstones.X, true)
  assert.equal(Object.keys(r.tombstones).length, 1000)
  assert.equal(r.tombstones.t0, undefined)
  assert.equal(r.tombstones.t999, true)
})

test("splitServer and displayServer drop credentials from the server URL", () => {
  assert.deepEqual(Model.splitServer("https://alice:p%40w@ntfy.example.com:8443/ntfy/"), { server: "https://ntfy.example.com:8443/ntfy", credentials: true, user: "alice", password: "p@w" })
  assert.deepEqual(Model.splitServer("ntfy.sh"), { server: "https://ntfy.sh", credentials: false, user: "", password: "" })
  assert.equal(Model.splitServer("https://ntfy.example.com/a@b").credentials, false)
  assert.equal(Model.splitServer("https://@ntfy.example.com").credentials, true)
  assert.equal(Model.displayServer("https://a@b:c@ntfy.example.com/x"), "https://ntfy.example.com/x")
  assert.equal(Model.displayServer("https://ntfy.example.com/a@b?c=d@e"), "https://ntfy.example.com/a@b?c=d@e")
  assert.equal(Model.displayServer(""), "")
  assert.equal(Model.displayServer(null), "")
})

test("serverOrigin keeps scheme, host and port only", () => {
  assert.equal(Model.serverOrigin("ntfy.sh"), "https://ntfy.sh")
  assert.equal(Model.serverOrigin("HTTPS://Ntfy.Example.com:443/prefix/"), "https://ntfy.example.com")
  assert.equal(Model.serverOrigin("http://ntfy.example.com:80"), "http://ntfy.example.com")
  assert.equal(Model.serverOrigin("https://ntfy.example.com:8443/x?y#z"), "https://ntfy.example.com:8443")
  assert.equal(Model.serverOrigin("http://ntfy.example.com:443"), "http://ntfy.example.com:443")
  assert.equal(Model.serverOrigin("https://user:pw@ntfy.example.com/"), "https://ntfy.example.com")
  assert.equal(Model.serverOrigin("https://[::1]:443"), "https://[::1]")
  assert.equal(Model.serverOrigin(""), "")
  assert.equal(Model.serverOrigin(null), "")
  assert.equal(Model.serverOrigin("https:///path"), "")
})

test("credentialsBound needs the same origin on both sides", () => {
  assert.equal(Model.credentialsBound("https://ntfy.example.com/prefix", "https://NTFY.example.com"), true)
  assert.equal(Model.credentialsBound("ntfy.example.com", "https://ntfy.example.com:443/"), true)
  assert.equal(Model.credentialsBound("https://other.example.com", "https://ntfy.example.com"), false)
  assert.equal(Model.credentialsBound("http://ntfy.example.com", "https://ntfy.example.com"), false)
  assert.equal(Model.credentialsBound("https://ntfy.example.com:8443", "https://ntfy.example.com"), false)
  assert.equal(Model.credentialsBound("https://ntfy.example.com.evil.test", "https://ntfy.example.com"), false)
  assert.equal(Model.credentialsBound("https://ntfy.example.com", ""), false)
  assert.equal(Model.credentialsBound("https://ntfy.example.com", undefined), false)
  assert.equal(Model.credentialsBound("", ""), false)
})

test("pickCursors keeps only allowed topics with a positive time", () => {
  const raw = { alerts: 100, home: "200", evil: 1, "a/b": 5, zero: 0, junk: "x" }
  assert.deepEqual(Model.pickCursors(raw, ["alerts", "home", "zero", "junk", "a/b", "missing"]), { alerts: 100, home: 200 })
  assert.deepEqual(Model.pickCursors(raw, []), {})
  assert.deepEqual(Model.pickCursors(null, ["alerts"]), {})
  assert.deepEqual(Model.pickCursors([1, 2], ["0"]), {})
  assert.deepEqual(Model.pickCursors({ __proto__: { inherited: 5 } }, ["inherited"]), {})
})

test("lastKeys keeps the most recent entries", () => {
  assert.deepEqual(Model.lastKeys({ a: 1, b: 2, c: 3 }, 2), { b: 2, c: 3 })
  assert.deepEqual(Model.lastKeys({ a: 1 }, 5), { a: 1 })
  assert.deepEqual(Model.lastKeys(null, 5), {})
  assert.deepEqual(Model.lastKeys([1], 5), {})
  const big = {}
  for (let i = 0; i < 5000; i++) big["k" + i] = true
  const kept = Model.lastKeys(big, Model.LIMITS.tombstones)
  assert.equal(Object.keys(kept).length, 1000)
  assert.ok(kept.k4999 && !kept.k3999)
})

test("sinceParam prefers the cursor and falls back to the backfill window", () => {
  assert.equal(Model.sinceParam(1700000000.9, "12h"), "1700000000")
  assert.equal(Model.sinceParam(0, "12h"), "12h")
  assert.equal(Model.sinceParam(0, ""), "all")
  assert.equal(Model.sinceParam(0, undefined), "all")
  assert.equal(Model.sinceParam(0, "none"), "")
  assert.equal(Model.sinceParam(0, "0"), "")
  assert.equal(Model.sinceParam("bad", "3d"), "259200s")
  assert.equal(Model.sinceParam(0, "1w2d"), "777600s")
  assert.equal(Model.sinceParam(0, "latest"), "latest")
})

test("replaySince resumes from the oldest cursor even when a topic has none", () => {
  const now = 1000000
  assert.equal(Model.replaySince(["a", "b"], { a: 500000, b: 400000 }, {}, "all", now, false), "400000")
  assert.equal(Model.replaySince(["a", "b"], { a: 500000 }, {}, "none", now, false), "500000")
  assert.equal(Model.replaySince(["a", "b"], { a: 500000 }, {}, "12h", now, false), "500000")
  assert.equal(Model.replaySince(["a", "b"], { a: 999000 }, {}, "12h", now, false), "870400")
  assert.equal(Model.replaySince(["a", "b"], { a: 500000 }, {}, "all", now, false), "all")
  assert.equal(Model.replaySince(["a", "b"], {}, {}, "12h", now, false), "12h")
  assert.equal(Model.replaySince(["a", "b"], {}, {}, "none", now, false), "913600")
})

test("a topic whose first load was cut off resumes from its first connection", () => {
  const now = 1000000
  assert.equal(Model.replaySince(["a", "b"], { a: 990000 }, { b: 700000 }, "1h", now, false), "700000")
  assert.equal(Model.replaySince(["b"], {}, { b: 700000 }, "all", now, false), "all")
  assert.equal(Model.beforeReplay(700001, 0, 700000, "1h", now, false), false)
  assert.equal(Model.beforeReplay(600000, 0, 700000, "1h", now, false), true)
})

test("replaySince on reload never starts after the oldest cursor", () => {
  const now = 1000000
  assert.equal(Model.replaySince(["a"], { a: 500000 }, {}, "none", now, true), "500000")
  assert.equal(Model.replaySince(["a"], { a: 500000 }, {}, "12h", now, true), "500000")
  assert.equal(Model.replaySince(["a"], { a: 999000 }, {}, "12h", now, true), "870400")
  assert.equal(Model.replaySince(["a"], { a: 500000 }, {}, "all", now, true), "all")
})

test("beforeReplay keeps each topic to its own starting point", () => {
  const base = 1000000
  assert.equal(Model.beforeReplay(900000, 0, 0, "none", base, false), true)
  assert.equal(Model.beforeReplay(base + 1, 0, 0, "none", base, false), false)
  assert.equal(Model.beforeReplay(base - 10, 0, 0, "none", base, false), true)
  assert.equal(Model.beforeReplay(base - 50000, 0, 0, "12h", base, false), true)
  assert.equal(Model.beforeReplay(base - 40000, 0, 0, "12h", base, false), false)
  assert.equal(Model.beforeReplay(100, 0, 0, "all", base, false), false)
  assert.equal(Model.beforeReplay(400000, 500000, 0, "none", base, false), true)
  assert.equal(Model.beforeReplay(499990, 500000, 0, "none", base, false), false)
  assert.equal(Model.beforeReplay(400000, 500000, 0, "all", base, true), false)
  assert.equal(Model.beforeReplay(base + 1, base + 7200, 0, "all", base, false), false)
  assert.equal(Model.beforeReplay(0, 500000, 0, "none", base, false), false)
})

test("streamBase is the server time when the connection started", () => {
  assert.equal(Model.streamBase(5010, 1000, 1010), 5000)
  assert.equal(Model.streamBase(5000, 1000, 990), 5000)
  assert.equal(Model.streamBase(5000, 1000, 30000), 4880)
  assert.equal(Model.streamBase(0, 1000, 1010), 1000)
})

test("arrivedNew uses the first connection time of a topic that has no cursor yet", () => {
  assert.equal(Model.arrivedNew(1500, 0, 1000, 2000), true)
  assert.equal(Model.arrivedNew(900, 0, 1000, 2000), false)
  assert.equal(Model.arrivedNew(900, 500, 1000, 2000), false)
  assert.equal(Model.arrivedNew(1500, 0, 0, 2000), false)
  assert.equal(Model.arrivedNew(1500, 1400, 0, 2000), true)
})

test("addBaselines and settleCursors give a quiet topic a cursor once", () => {
  const first = Model.addBaselines({}, ["a", "b"], { a: 500 }, 1000.7)
  assert.deepEqual(first, { b: 1000.7 })
  assert.deepEqual(Model.addBaselines(first, ["a", "b"], { a: 500 }, 2000), { b: 1000.7 })
  assert.deepEqual(Model.settleCursors({ a: 500 }, first, {}, ["a", "b"]), { a: 500, b: 1000 })
  assert.deepEqual(Model.settleCursors({ a: 500, b: 1200 }, first, {}, ["a", "b"]), { a: 500, b: 1200 })
  assert.deepEqual(Model.settleCursors({ a: 500 }, first, {}, ["a"]), { a: 500 })
})

test("settleCursors applies held live messages once the replay is done", () => {
  const cursors = { a: 500, b: 900 }
  assert.deepEqual(Model.settleCursors(cursors, {}, { a: 800, b: 700, gone: 950 }, ["a", "b"]), { a: 800, b: 900 })
  assert.equal(Model.settleCursors(cursors, {}, {}, ["a", "b"]), cursors)
})

test("advanceCursors moves quiet topics forward about once an hour", () => {
  const cursors = { a: 1000, b: 99000, off: 1000 }
  assert.deepEqual(Model.advanceCursors(cursors, ["a", "b", "fresh"], 100000), { a: 99400, b: 99000, off: 1000 })
  assert.equal(Model.advanceCursors(cursors, ["b"], 100000), cursors)
  assert.equal(Model.advanceCursors(cursors, ["a"], 0), cursors)
})

test("lowerCursors pulls back cursors from a server clock that ran ahead", () => {
  const cursors = { a: 5000, b: 900 }
  assert.deepEqual(Model.lowerCursors(cursors, 1000, 998.5), { a: 998, b: 900 })
  assert.equal(Model.lowerCursors(cursors, 6000, 5999), cursors)
  assert.equal(Model.lowerCursors(cursors, 0, 0), cursors)
})

test("subscribeUrl joins topics and encodes since", () => {
  assert.equal(Model.subscribeUrl("https://ntfy.sh", ["a", "b"], "12h"), "https://ntfy.sh/a,b/json?since=12h")
  assert.equal(Model.subscribeUrl("https://ntfy.sh", ["a"], ""), "https://ntfy.sh/a/json")
  assert.equal(Model.subscribeUrl("https://x", ["a"], "a&b"), "https://x/a/json?since=a%26b")
})

test("normalizeMessage drops non-message events and messages without id", () => {
  assert.equal(Model.normalizeMessage({ event: "open" }), null)
  assert.equal(Model.normalizeMessage({ event: "keepalive", id: "x" }), null)
  assert.equal(Model.normalizeMessage({ event: "message" }), null)
  assert.equal(Model.normalizeMessage(null), null)
})

test("normalizeMessage produces the inbox shape with safe defaults", () => {
  const out = Model.normalizeMessage({ event: "message", id: 42, topic: "alerts", message: "hi" })
  assert.deepEqual(out, {
    id: "42", sequenceId: "42", time: 0, expires: 0, topic: "alerts", title: "", message: "hi", priority: 3,
    tags: [], click: "", icon: "", contentType: "", attachment: null, actions: [], unread: true
  })
})

test("normalizeMessage keeps attachments, clamps priority and honours unread flag", () => {
  const out = Model.normalizeMessage({
    event: "message", id: "a", time: 1700000000, priority: 9, tags: ["warning", 7],
    click: "https://example.com", content_type: "text/markdown",
    attachment: { name: "pic.png", url: "https://x/pic.png", type: "image/png", size: "1234", expires: 1 }
  }, false)
  assert.equal(out.priority, 5)
  assert.deepEqual(out.tags, ["warning", "7"])
  assert.equal(out.contentType, "text/markdown")
  assert.equal(out.unread, false)
  assert.deepEqual(out.attachment, { name: "pic.png", url: "https://x/pic.png", type: "image/png", size: 1234, expires: 1 })
  assert.equal(Model.normalizeMessage({ event: "message", id: "b", attachment: { name: "x" } }).attachment, null)
})

test("normalizeMessage keeps at most three view or http actions", () => {
  const out = Model.normalizeMessage({
    event: "message", id: "a", actions: [
      { action: "broadcast", label: "nope" },
      { action: "VIEW", url: "https://a" },
      { action: "http", url: "https://b", method: "put", headers: { "X-A": "1" }, body: 5, clear: true },
      { action: "http", url: "https://c", headers: "junk" },
      { action: "view", url: "https://d" }
    ]
  })
  assert.equal(out.actions.length, 3)
  assert.deepEqual(out.actions[0], { action: "view", label: "Open", url: "https://a", method: "POST", headers: {}, body: "", clear: false })
  assert.deepEqual(out.actions[1], { action: "http", label: "Run", url: "https://b", method: "PUT", headers: { "X-A": "1" }, body: "5", clear: true })
  assert.deepEqual(out.actions[2].headers, {})
  assert.equal(out.actions[2].url, "https://c")
})

test("mergeMessage inserts newest first, replaces duplicates and enforces the cap", () => {
  const list = [msg({ id: "c", time: 300 }), msg({ id: "a", time: 100 })]
  const merged = Model.mergeMessage(list, msg({ id: "b", time: 200 }), 200)
  assert.deepEqual(merged.map(m => m.id), ["c", "b", "a"])
  const top = Model.mergeMessage(merged, msg({ id: "d", time: 400 }), 200)
  assert.equal(top[0].id, "d")
  const replaced = Model.mergeMessage(top, msg({ id: "b", time: 250, message: "edited" }), 200)
  assert.equal(replaced.filter(m => m.id === "b").length, 1)
  assert.equal(replaced.find(m => m.id === "b").message, "edited")
  const capped = Model.mergeMessage(replaced, msg({ id: "e", time: 500 }), 2)
  assert.deepEqual(capped.map(m => m.id), ["e", "d"])
  assert.equal(Model.mergeMessage([], msg(), "junk").length, 1)
})

test("hasMessage and countUnread", () => {
  const list = [
    msg({ id: "a", priority: 5 }),
    msg({ id: "b", topic: "home", priority: 4 }),
    msg({ id: "c", unread: false, priority: 5 }),
    null
  ]
  assert.equal(Model.hasMessage(list, "b"), true)
  assert.equal(Model.hasMessage(list, "zzz"), false)
  assert.deepEqual(Model.countUnread(list, ""), { unread: 2, urgent: 2 })
  assert.deepEqual(Model.countUnread(list, "home"), { unread: 1, urgent: 1 })
  assert.deepEqual(Model.countUnread([], ""), { unread: 0, urgent: 0 })
})

test("displayTitle, toastTitle and toastBody", () => {
  assert.equal(Model.displayTitle(msg({ title: " Disk full " })), "Disk full")
  assert.equal(Model.displayTitle(msg({ title: "" })), "alerts")
  assert.equal(Model.displayTitle(msg({ title: "", topic: "" })), "Message")
  assert.equal(Model.displayTitle(null), "")
  assert.equal(Model.toastTitle(msg({ title: "Backup", tags: ["tada", "nightly"] })), "🎉 Backup")
  assert.equal(Model.toastTitle(msg({ title: "Backup", tags: ["nightly"] })), "Backup")
  assert.equal(Model.toastBody(msg({ title: "T", message: "body" })), "body")
  assert.equal(Model.toastBody(msg({ message: "" })), "")
})

test("toastTag is zero width, fixed length and distinct per serial", () => {
  const a = Model.toastTag(1)
  assert.match(a, /^[​‌]{16}$/)
  assert.notEqual(Model.toastTag(2), a)
  assert.equal(Model.toastTag(65537), a)
  assert.equal(Model.toastTag("junk"), Model.toastTag(0))
})

test("escapeMarkup keeps toast bodies plain text", () => {
  assert.equal(Model.escapeMarkup('<b>a</b> & <img src="http://x">'), '&lt;b&gt;a&lt;/b&gt; &amp; &lt;img src="http://x"&gt;')
  assert.equal(Model.escapeMarkup(null), "")
})

test("toastRequest carries the content, a tag for dismissal and nothing private in the fallback", () => {
  const tag = Model.toastTag(7)
  const r = Model.toastRequest(msg({ title: "Disk full", message: "<b>95%</b>", tags: ["warning"], priority: 5,
    attachment: { name: "df.txt" } }), "xyzlab.pigeon", tag)
  assert.equal(r.summary, "⚠️ Disk full" + tag)
  assert.equal(r.body, "&lt;b&gt;95%&lt;/b&gt;\n󰁦 df.txt")
  assert.equal(r.glyph, "⚠️")
  assert.equal(r.urgency, 2)
  assert.deepEqual(r.exec, ["omarchy-shell", "shell", "summon", "xyzlab.pigeon", "{}"])
  assert.equal(r.replaces, 0)
  assert.equal(r.fallback, "New message" + tag)
  const low = Model.toastRequest(msg({ priority: 2, click: "https://x/y" }), "p", "")
  assert.equal(low.urgency, 0)
  assert.equal(low.glyph, "󰂚")
  assert.deepEqual(low.exec, ["omarchy-launch-browser", "https://x/y"])
  assert.equal(Model.toastRequest(msg({ priority: 3, click: "file:///etc" }), "p", "").exec[0], "omarchy-shell")
  assert.equal(Model.toastRequest(msg({ priority: 3 }), "p", "").urgency, 1)
})

test("summaryToastRequest counts messages and replaces the previous summary", () => {
  const tag = Model.toastTag(3)
  const r = Model.summaryToastRequest(4, ["a<b", "c"], 4, "xyzlab.pigeon", tag, 12)
  assert.equal(r.summary, "4 new messages" + tag)
  assert.equal(r.body, "a&lt;b\nc\nand 2 more")
  assert.equal(r.urgency, 2)
  assert.equal(r.replaces, 12)
  assert.equal(r.fallback, "4 new messages" + tag)
  assert.equal(Model.summaryToastRequest(2, [], 3, "p", "", 0).replaces, 0)
})

test("truncate keeps short text and ends long text with an ellipsis", () => {
  assert.equal(Model.truncate("short", 10), "short")
  const out = Model.truncate("a".repeat(50), 10)
  assert.equal(out.length, 10)
  assert.ok(out.endsWith("…"))
  assert.equal(Model.truncate(null, 5), "")
})

test("fileSize formats bytes", () => {
  assert.equal(Model.fileSize(0), "")
  assert.equal(Model.fileSize(512), "512 B")
  assert.equal(Model.fileSize(2048), "2 KB")
  assert.equal(Model.fileSize(1.5 * 1024 * 1024), "1.5 MB")
  assert.equal(Model.fileSize("junk"), "")
})

test("isImageAttachment uses content type then file name", () => {
  assert.equal(Model.isImageAttachment({ url: "https://x/f", type: "image/png" }), true)
  assert.equal(Model.isImageAttachment({ url: "https://x/f.JPG", type: "" }), true)
  assert.equal(Model.isImageAttachment({ url: "https://x/f.webp?token=1", type: "" }), true)
  assert.equal(Model.isImageAttachment({ url: "https://x/f", name: "shot.gif" }), true)
  assert.equal(Model.isImageAttachment({ url: "https://x/f.pdf", type: "application/pdf" }), false)
  assert.equal(Model.isImageAttachment({ type: "image/png" }), false)
  assert.equal(Model.isImageAttachment(null), false)
})

test("previewUrl only passes http images within the size cap", () => {
  assert.equal(Model.previewUrl({ url: "https://x/f.png", size: 1024 }), "https://x/f.png")
  assert.equal(Model.previewUrl({ url: " http://x/f", type: "image/jpeg" }), "http://x/f")
  assert.equal(Model.previewUrl({ url: "https://x/f.png", size: Model.LIMITS.preview }), "https://x/f.png")
  assert.equal(Model.previewUrl({ url: "https://x/f.png", size: Model.LIMITS.preview + 1 }), "")
  assert.equal(Model.previewUrl({ url: "file:///etc/passwd.png" }), "")
  assert.equal(Model.previewUrl({ url: "image://provider/x.png" }), "")
  assert.equal(Model.previewUrl({ url: "https://x/f.png\nb" }), "")
  assert.equal(Model.previewUrl({ url: "https://x/f.pdf", type: "application/pdf" }), "")
  assert.equal(Model.previewUrl(null), "")
})

test("relativeTime steps from now to minutes, hours, clock, yesterday, weekday and date", () => {
  const now = new Date(2026, 8, 9, 12, 0, 0)
  const nowMs = now.getTime()
  const at = shift => (nowMs - shift) / 1000
  assert.equal(Model.relativeTime(0, nowMs), "")
  assert.equal(Model.relativeTime("junk", nowMs), "")
  assert.equal(Model.relativeTime(at(20000), nowMs), "now")
  assert.equal(Model.relativeTime(at(5 * 60000), nowMs), "5m")
  assert.equal(Model.relativeTime(at(3 * 3600000), nowMs), "3h")
  assert.equal(Model.relativeTime(at(7 * 3600000), nowMs), "05:00")
  assert.equal(Model.relativeTime(at(30 * 3600000), nowMs), "Yesterday 06:00")
  assert.equal(Model.relativeTime(at(3 * 86400000), nowMs), "Sun 12:00")
  assert.equal(Model.relativeTime(at(10 * 86400000), nowMs), "30 Aug")
  assert.equal(Model.relativeTime(at(-3600000), nowMs), "now")
})

test("absoluteTime renders a local date", () => {
  const d = new Date(2026, 8, 6, 9, 5, 0)
  assert.equal(Model.absoluteTime(d.getTime() / 1000), "6 Sep 2026 09:05")
  assert.equal(Model.absoluteTime(0), "")
})

test("muteLabel", () => {
  const nowMs = 1_000_000_000
  assert.equal(Model.muteLabel(0, nowMs), "")
  assert.equal(Model.muteLabel(-1, nowMs), "Muted")
  assert.equal(Model.muteLabel(nowMs + 30 * 60000, nowMs), "Muted 30m")
  assert.equal(Model.muteLabel(nowMs + 1000, nowMs), "Muted 1m")
  assert.equal(Model.muteLabel(nowMs + 150 * 60000, nowMs), "Muted 3h")
})

test("filterMessages by topic and case insensitive query", () => {
  const list = [
    msg({ id: "a", title: "Disk Full", message: "server one", topic: "alerts" }),
    msg({ id: "b", title: "", message: "door open", topic: "home", tags: ["Camera"] }),
    msg({ id: "c", title: "Backup", message: "done", topic: "alerts" }),
    null
  ]
  assert.deepEqual(Model.filterMessages(list, "home", "").map(m => m.id), ["b"])
  assert.deepEqual(Model.filterMessages(list, "", "disk").map(m => m.id), ["a"])
  assert.deepEqual(Model.filterMessages(list, "", "CAMERA").map(m => m.id), ["b"])
  assert.deepEqual(Model.filterMessages(list, "", "alerts").map(m => m.id), ["a", "c"])
  assert.deepEqual(Model.filterMessages(list, "alerts", "done").map(m => m.id), ["c"])
  assert.deepEqual(Model.filterMessages(list, "", "  ").map(m => m.id), ["a", "b", "c"])
})

test("safeHttpUrl only passes http and https", () => {
  assert.equal(Model.safeHttpUrl("https://example.com/x?y=1"), "https://example.com/x?y=1")
  assert.equal(Model.safeHttpUrl("  http://10.0.0.1  "), "http://10.0.0.1")
  assert.equal(Model.safeHttpUrl("javascript:alert(1)"), "")
  assert.equal(Model.safeHttpUrl("file:///etc/passwd"), "")
  assert.equal(Model.safeHttpUrl("ftp://x"), "")
  assert.equal(Model.safeHttpUrl("example.com"), "")
  assert.equal(Model.safeHttpUrl(""), "")
  assert.equal(Model.safeHttpUrl(null), "")
})

test("curlUrlConfig quotes one http url and rejects anything that could add a config line", () => {
  assert.equal(Model.curlUrlConfig(" https://ntfy.sh/a,b/json?since=all "), 'url = "https://ntfy.sh/a,b/json?since=all"\n')
  assert.equal(Model.curlUrlConfig('https://x/a"b\\c'), 'url = "https://x/a\\"b\\\\c"\n')
  assert.equal(Model.curlUrlConfig("https://x/a\noutput = /tmp/pwn"), "")
  assert.equal(Model.curlUrlConfig("https://x/a\rb"), "")
  assert.equal(Model.curlUrlConfig("https://x/\x7f"), "")
  assert.equal(Model.curlUrlConfig("file:///etc/passwd"), "")
  assert.equal(Model.curlUrlConfig(""), "")
})

test("parseStreamLine classifies ntfy stream lines", () => {
  assert.deepEqual(Model.parseStreamLine(""), { kind: "empty" })
  assert.deepEqual(Model.parseStreamLine("   "), { kind: "empty" })
  assert.deepEqual(Model.parseStreamLine("not json"), { kind: "invalid", raw: "not json" })
  assert.deepEqual(Model.parseStreamLine("42"), { kind: "invalid", raw: "42" })
  assert.deepEqual(Model.parseStreamLine("null"), { kind: "invalid", raw: "null" })
  assert.deepEqual(Model.parseStreamLine('{"event":"open"}'), { kind: "open", time: 0 })
  assert.deepEqual(Model.parseStreamLine('{"event":"open","time":1764072000}'), { kind: "open", time: 1764072000 })
  assert.deepEqual(Model.parseStreamLine('{"event":"keepalive"}'), { kind: "keepalive", time: 0 })
  assert.deepEqual(Model.parseStreamLine('{"event":"keepalive","time":1764072000}'), { kind: "keepalive", time: 1764072000 })
  assert.deepEqual(Model.parseStreamLine('{"event":"pigeon_exit","http":"401"}'), { kind: "exit", http: 401 })
  assert.deepEqual(Model.parseStreamLine('{"event":"pigeon_exit"}'), { kind: "exit", http: 0 })
  const message = Model.parseStreamLine('{"event":"message","id":"a"}')
  assert.equal(message.kind, "message")
  assert.equal(message.data.id, "a")
  assert.equal(Model.parseStreamLine('{"code":40301,"http":403,"error":"forbidden"}').kind, "error")
  assert.equal(Model.parseStreamLine('{"error":"x"}').kind, "error")
  assert.equal(Model.parseStreamLine('{"event":"poll_request"}').kind, "other")
})

test("describeHttpError turns codes into hints", () => {
  assert.equal(Model.describeHttpError(401, '{"error":"unauthorized"}'), "Unauthorized: unauthorized (check token / credentials)")
  assert.equal(Model.describeHttpError(401, ""), "Unauthorized (check token / credentials)")
  assert.equal(Model.describeHttpError(403, "junk"), "Forbidden (no read access to this topic)")
  assert.equal(Model.describeHttpError(404, ""), "Not found (check the server URL)")
  assert.equal(Model.describeHttpError(429, ""), "Rate limited by the server")
  assert.equal(Model.describeHttpError(502, ""), "Server error 502")
  assert.equal(Model.describeHttpError(418, '{"error":"teapot"}'), "HTTP 418: teapot")
  assert.equal(Model.describeHttpError(0, '{"error":"dns"}'), "dns")
  assert.equal(Model.describeHttpError(0, ""), "Connection failed")
  assert.equal(Model.describeHttpError("abc", ""), "Connection failed")
})

test("toList copies array-likes and rejects everything else", () => {
  assert.deepEqual(Model.toList([1, 2]), [1, 2])
  assert.deepEqual(Model.toList({ length: 2, 0: "a", 1: "b" }), ["a", "b"])
  assert.deepEqual(Model.toList("ab"), [])
  assert.deepEqual(Model.toList(null), [])
  assert.deepEqual(Model.toList(5), [])
})

test("fitLabel returns the full label when it fits and truncates the name otherwise", () => {
  assert.equal(Model.fitLabel("traefik", "  2", 80, 80, 12), "traefik  2")
  assert.equal(Model.fitLabel("traefik", "", 80, 120, 12), "traefik")
  assert.equal(Model.fitLabel("traefik", "", 0, 10, 12), "traefik")
  const cut = Model.fitLabel("Media-Server", "  3", 120, 80, 12)
  assert.ok(cut.endsWith("…  3"))
  assert.ok(cut.length < "Media-Server  3".length)
  assert.ok(cut.startsWith("Media"))
  const tiny = Model.fitLabel("Media-Server", "  3", 120, 30, 12)
  assert.ok(!tiny.endsWith("3"))
  assert.ok(tiny.endsWith("…"))
  assert.equal(Model.fitLabel("ab", "", 40, 20, 12), "a…")
})

test("toastSummary counts messages and lists the last three titles", () => {
  assert.deepEqual(Model.toastSummary(1, ["Disk full"]), { title: "1 new message", body: "Disk full" })
  assert.deepEqual(Model.toastSummary(2, ["A", "B"]), { title: "2 new messages", body: "A\nB" })
  assert.deepEqual(Model.toastSummary(5, ["A", "B", "C", "D"]), { title: "5 new messages", body: "B\nC\nD\nand 2 more" })
  assert.deepEqual(Model.toastSummary(3, ["", " "]), { title: "3 new messages", body: "" })
  assert.deepEqual(Model.toastSummary("junk", null), { title: "1 new message", body: "" })
})

test("clip and clipHeaders enforce the documented caps", () => {
  assert.equal(Model.clip("abc", 5), "abc")
  assert.equal(Model.clip("abcdef", 3), "abc")
  assert.equal(Model.clip(null, 3), "")
  assert.equal(Model.clip(12345, 3), "123")
  const many = {}
  for (let i = 0; i < 40; i++) many["H" + i] = "v"
  assert.equal(Object.keys(Model.clipHeaders(many)).length, Model.LIMITS.headers)
  const long = Model.clipHeaders({ ["k".repeat(500)]: "v".repeat(5000), "": "x" })
  const keys = Object.keys(long)
  assert.equal(keys.length, 1)
  assert.equal(keys[0].length, Model.LIMITS.headerKey)
  assert.equal(long[keys[0]].length, Model.LIMITS.headerValue)
  assert.deepEqual(Model.clipHeaders(["a"]), {})
  assert.deepEqual(Model.clipHeaders("junk"), {})
})

test("normalizeMessage caps every retained field", () => {
  const huge = "h".repeat(100000)
  const out = Model.normalizeMessage({
    event: "message", id: huge, topic: huge, title: huge, message: huge, click: huge, icon: huge, content_type: huge,
    tags: Array.from({ length: 50 }, () => huge),
    attachment: { name: huge, url: huge, type: huge },
    actions: [{ action: "http", label: huge, url: huge, method: huge, body: huge, headers: { [huge]: huge } }]
  })
  assert.equal(out.id.length, Model.LIMITS.name)
  assert.equal(out.topic.length, Model.LIMITS.tag)
  assert.equal(out.title.length, Model.LIMITS.title)
  assert.equal(out.message.length, Model.LIMITS.message)
  assert.equal(out.click.length, Model.LIMITS.url)
  assert.equal(out.icon.length, Model.LIMITS.url)
  assert.equal(out.contentType.length, Model.LIMITS.name)
  assert.equal(out.tags.length, Model.LIMITS.tags)
  assert.equal(out.tags[0].length, Model.LIMITS.tag)
  assert.equal(out.attachment.name.length, Model.LIMITS.name)
  assert.equal(out.attachment.url.length, Model.LIMITS.url)
  assert.equal(out.actions[0].label.length, Model.LIMITS.actionLabel)
  assert.equal(out.actions[0].url.length, Model.LIMITS.url)
  assert.equal(out.actions[0].method, "POST")
  assert.equal(out.actions[0].body.length, Model.LIMITS.actionBody)
  assert.equal(Object.keys(out.actions[0].headers)[0].length, Model.LIMITS.headerKey)
})

test("parseStreamLine recognises overflow markers", () => {
  assert.deepEqual(Model.parseStreamLine('{"event":"pigeon_overflow"}'), { kind: "overflow", fatal: false })
  assert.deepEqual(Model.parseStreamLine('{"event":"pigeon_overflow","fatal":true}'), { kind: "overflow", fatal: true })
})

test("clipHeaders drops names and values curl could misread", () => {
  const out = Model.clipHeaders({
    "X-Ok": "fine value",
    "@/etc/passwd": "x",
    "X-Colon:": "x",
    "X Space": "x",
    "X-Newline": "a\r\nInjected: b",
    "X-Unicode": "é",
    "X-Tab": "a\tb",
    "": "x"
  })
  assert.deepEqual(out, { "X-Ok": "fine value", "X-Tab": "a\tb" })
})

test("httpMethod accepts letters only and falls back to POST", () => {
  assert.equal(Model.httpMethod("put"), "PUT")
  assert.equal(Model.httpMethod("DELETE"), "DELETE")
  assert.equal(Model.httpMethod("@x"), "POST")
  assert.equal(Model.httpMethod("GET HTTP/1.1"), "POST")
  assert.equal(Model.httpMethod(""), "POST")
  assert.equal(Model.httpMethod("A".repeat(17)), "POST")
})

test("parseStreamLine classifies message_clear events", () => {
  assert.deepEqual(Model.parseStreamLine('{"event":"message_clear","topic":"alerts","sequence_id":"abc","time":1764072000}'), { kind: "clear", topic: "alerts", sequenceId: "abc", time: 1764072000 })
  assert.deepEqual(Model.parseStreamLine('{"event":"message_clear"}'), { kind: "clear", topic: "", sequenceId: "", time: 0 })
})

test("parseStreamLine classifies message_delete events", () => {
  assert.deepEqual(Model.parseStreamLine('{"event":"message_delete","topic":"alerts","sequence_id":"abc","time":1764072000}'), { kind: "delete", topic: "alerts", sequenceId: "abc", time: 1764072000 })
  assert.deepEqual(Model.parseStreamLine('{"event":"message_delete"}'), { kind: "delete", topic: "", sequenceId: "", time: 0 })
})

test("remoteEventMatches keeps revived messages newer than the delete event", () => {
  const deleted = { id: "m1", topic: "alerts", sequenceId: "job", time: 100 }
  const revived = { id: "m2", topic: "alerts", sequenceId: "job", time: 105 }
  assert.equal(Model.remoteEventMatches(deleted, "job", "alerts", 103), true)
  assert.equal(Model.remoteEventMatches(revived, "job", "alerts", 103), false)
  assert.equal(Model.remoteEventMatches(revived, "job", "alerts", 0), true)
  assert.equal(Model.remoteEventMatches(revived, "other", "alerts", 100), false)
  assert.equal(Model.remoteEventMatches(revived, "job", "other", 100), false)
})

test("remoteEventMatches removes a same second message only when it was delivered before the delete", () => {
  const sent = { id: "m1", topic: "alerts", sequenceId: "job", time: 100 }
  const revived = { id: "m2", topic: "alerts", sequenceId: "job", time: 100 }
  const delivered = Model.noteDelivered(null, "m1", 100)
  assert.equal(Model.remoteEventMatches(sent, "job", "alerts", 100, delivered), true)
  assert.equal(Model.remoteEventMatches(revived, "job", "alerts", 100, delivered), false)
  assert.equal(Model.remoteEventMatches(revived, "job", "alerts", 100, null), false)
  assert.equal(Model.remoteEventMatches(sent, "job", "alerts", 100, Model.noteDelivered(null, "m1", 99)), false)
})

test("noteDelivered keeps the ids of the latest second only", () => {
  const first = Model.noteDelivered(null, "m1", 100)
  assert.deepEqual(first, { time: 100, count: 1, ids: { m1: true } })
  const second = Model.noteDelivered(first, "m2", 100)
  assert.deepEqual(second, { time: 100, count: 2, ids: { m1: true, m2: true } })
  assert.deepEqual(Model.noteDelivered(second, "late", 94), { time: 100, count: 2, ids: { m1: true, m2: true } })
  assert.deepEqual(Model.noteDelivered(second, "m3", 101), { time: 101, count: 1, ids: { m3: true } })
})

test("noteDelivered stops recording at the cap", () => {
  let delivered = null
  for (let i = 0; i < Model.LIMITS.tombstones + 50; i++) delivered = Model.noteDelivered(delivered, "m" + i, 100)
  assert.equal(Object.keys(delivered.ids).length, Model.LIMITS.tombstones)
})

test("buryRemote never pushes out local deletions", () => {
  assert.deepEqual(Object.keys(Model.buryRemote({ mine: true }, ["r1", "r2"], 3)), ["r1", "r2", "mine"])
  assert.deepEqual(Object.keys(Model.buryRemote({ mine: true }, ["r1", "r2"], 2)), ["r1", "mine"])
  assert.deepEqual(Model.buryRemote({ mine: true }, ["r1"], 1), { mine: true })
  assert.deepEqual(Model.buryRemote({ mine: true }, [], 3), { mine: true })
})

test("clearUrl builds the ntfy clear path and rejects bad input", () => {
  assert.equal(Model.clearUrl("https://ntfy.example/", "alerts", "abc"), "https://ntfy.example/alerts/abc/clear")
  assert.equal(Model.clearUrl("https://ntfy.example", "alerts", "a b/c"), "")
  assert.equal(Model.clearUrl("https://ntfy.example", "alerts", "x".repeat(65)), "")
  assert.equal(Model.clearUrl("ftp://ntfy.example", "alerts", "abc"), "")
  assert.equal(Model.clearUrl("https://ntfy.example", "bad topic", "abc"), "")
  assert.equal(Model.clearUrl("https://ntfy.example", "alerts", ""), "")
})

test("sequenceOf prefers the sequence id and falls back to the message id", () => {
  assert.equal(Model.sequenceOf({ id: "m1", sequenceId: "s1" }), "s1")
  assert.equal(Model.sequenceOf({ id: "m1" }), "m1")
  assert.equal(Model.sequenceOf(null), "")
})

test("normalizeMessage keeps the sequence id, defaulting to the message id", () => {
  assert.equal(Model.normalizeMessage({ event: "message", id: "m1" }).sequenceId, "m1")
  assert.equal(Model.normalizeMessage({ event: "message", id: "m1", sequence_id: "s1" }).sequenceId, "s1")
})

test("validSequenceId matches the ntfy sequence id pattern", () => {
  assert.equal(Model.validSequenceId("my-seq_123"), true)
  assert.equal(Model.validSequenceId("x".repeat(64)), true)
  assert.equal(Model.validSequenceId("x".repeat(65)), false)
  assert.equal(Model.validSequenceId("a b"), false)
  assert.equal(Model.validSequenceId("a/b"), false)
  assert.equal(Model.validSequenceId(""), false)
  assert.equal(Model.validSequenceId(null), false)
})

test("clearOutcome accepts 2xx only when curl exits cleanly", () => {
  assert.deepEqual(Model.clearOutcome(0, 200, "alerts"), { ok: true, stop: "", drop: "", error: "" })
  assert.equal(Model.clearOutcome(28, 200, "alerts").ok, false)
  assert.equal(Model.clearOutcome(0, 0, "alerts").error, "Read sync could not reach the server")
})

test("clearOutcome stops read sync on 401, 403 and 404", () => {
  const unauthorized = Model.clearOutcome(0, 401, "alerts")
  assert.equal(unauthorized.stop, "all")
  assert.equal(unauthorized.drop, "all")
  const forbidden = Model.clearOutcome(0, 403, "alerts")
  assert.equal(forbidden.stop, "topic")
  assert.equal(forbidden.drop, "topic")
  assert.match(forbidden.error, /#alerts/)
  const missing = Model.clearOutcome(0, 404, "alerts")
  assert.equal(missing.stop, "all")
  assert.match(missing.error, /2\.16/)
})

test("clearOutcome drops the queue on 429 and keeps going on other errors", () => {
  const limited = Model.clearOutcome(0, 429, "alerts")
  assert.equal(limited.stop, "")
  assert.equal(limited.drop, "all")
  const server = Model.clearOutcome(0, 502, "alerts")
  assert.equal(server.stop, "")
  assert.equal(server.drop, "")
  assert.match(server.error, /502/)
  assert.equal(Model.clearOutcome(0, 400, "alerts").error, "Read sync failed: HTTP 400")
})

const KEY_A = "0123456789abcdef0123456789abcdef"
const KEY_B = "fedcba9876543210fedcba9876543210"
const KEY_C = "00000000000000000000000000000000"
const KEY_D = "11111111111111111111111111111111"

test("isAccountKey accepts md5 hex only", () => {
  assert.equal(Model.isAccountKey(KEY_A), true)
  assert.equal(Model.isAccountKey("incomplete"), false)
  assert.equal(Model.isAccountKey(""), false)
  assert.equal(Model.isAccountKey(KEY_A.toUpperCase()), false)
  assert.equal(Model.isAccountKey(undefined), false)
})

test("inboxSnapshot keeps valid rows and drops empty inboxes", () => {
  assert.equal(Model.inboxSnapshot(null, 200), null)
  assert.equal(Model.inboxSnapshot([], 200), null)
  assert.equal(Model.inboxSnapshot({ messages: [], tombstones: {} }, 200), null)
  const snap = Model.inboxSnapshot({
    savedAt: 5, cursorTime: "9", cursors: { alerts: 9, "bad/topic": 3, home: -1 },
    tombstones: { x: true }, messages: [msg({ id: "a" }), null, { title: "no id" }, [1], msg({ id: "b" }), msg({ id: "c" })]
  }, 2)
  assert.deepEqual(snap.messages.map(m => m.id), ["a", "b"])
  assert.deepEqual(snap.cursors, { alerts: 9 })
  assert.deepEqual(snap.tombstones, { x: true })
  assert.equal(snap.cursorTime, 9)
  assert.equal(snap.savedAt, 5)
  assert.notEqual(Model.inboxSnapshot({ tombstones: { x: true } }, 200), null)
})

test("stashPut keeps the newest accounts and ignores bad keys", () => {
  const s = (t) => ({ savedAt: t, messages: [msg()], tombstones: {}, cursors: {}, cursorTime: 0 })
  let stash = Model.stashPut({}, KEY_A, s(1), 3)
  stash = Model.stashPut(stash, KEY_B, s(2), 3)
  stash = Model.stashPut(stash, KEY_C, s(3), 3)
  stash = Model.stashPut(stash, KEY_D, s(4), 3)
  assert.deepEqual(Object.keys(stash).sort(), [KEY_B, KEY_C, KEY_D].sort())
  assert.deepEqual(Object.keys(Model.stashPut(stash, "incomplete", s(9), 3)).sort(), Object.keys(stash).sort())
  assert.deepEqual(Object.keys(Model.stashPut(stash, KEY_B, null, 3)).sort(), [KEY_C, KEY_D].sort())
  assert.deepEqual(Model.stashPut(stash, KEY_A, s(5), 0), {})
})

test("cleanStash validates keys and snapshots from disk", () => {
  const raw = {}
  raw[KEY_A] = { savedAt: 1, messages: [msg()] }
  raw[KEY_B] = { savedAt: 2, messages: [] }
  raw.incomplete = { savedAt: 3, messages: [msg()] }
  raw["../x"] = { savedAt: 4, messages: [msg()] }
  assert.deepEqual(Object.keys(Model.cleanStash(raw, 200, 3)), [KEY_A])
  assert.deepEqual(Model.cleanStash([raw], 200, 3), {})
  assert.deepEqual(Model.cleanStash(null, 200, 3), {})
})

test("stashTake removes and returns one account", () => {
  const stash = {}
  stash[KEY_A] = { savedAt: 1 }
  stash[KEY_B] = { savedAt: 2 }
  const taken = Model.stashTake(stash, KEY_A)
  assert.deepEqual(taken.snapshot, { savedAt: 1 })
  assert.deepEqual(Object.keys(taken.stash), [KEY_B])
  assert.equal(Model.stashTake(stash, KEY_C).snapshot, null)
  assert.equal(Object.keys(stash).length, 2)
})

test("restoreSnapshot brings back read state, deletions, expired rows and other topics", () => {
  const current = {
    messages: [msg({ id: "new", time: 50, unread: true }), msg({ id: "kept", time: 30, unread: false }), msg({ id: "deleted", time: 20, unread: false })],
    tombstones: { gone: true },
    cursors: { alerts: 50 },
    cursorTime: 50
  }
  const snapshot = {
    messages: [msg({ id: "kept", time: 30, unread: true, title: "old copy" }), msg({ id: "expired", time: 10, unread: true }), msg({ id: "other", time: 40, topic: "removed" }), msg({ id: "gone", time: 5 })],
    tombstones: { deleted: true },
    cursors: { alerts: 30, home: 25, removed: 40 },
    cursorTime: 30
  }
  const r = Model.restoreSnapshot(current, snapshot, 200)
  assert.deepEqual(r.messages.map(m => m.id), ["new", "other", "kept", "expired"])
  assert.equal(r.messages[2].unread, true)
  assert.equal(r.messages[2].title, "")
  assert.equal(current.messages[1].unread, false)
  assert.equal(r.messages[0].unread, true)
  assert.deepEqual(r.tombstones, { deleted: true, gone: true })
  assert.deepEqual(r.cursors, { alerts: 50, home: 25, removed: 40 })
  assert.equal(r.cursorTime, 50)
})

test("restoreSnapshot into an empty inbox restores the account as saved", () => {
  const snapshot = {
    messages: [msg({ id: "b", time: 20 }), msg({ id: "a", time: 10, unread: false })],
    tombstones: { z: true }, cursors: { alerts: 20 }, cursorTime: 20
  }
  const r = Model.restoreSnapshot({ messages: [], tombstones: {}, cursors: {}, cursorTime: 0 }, snapshot, 200)
  assert.deepEqual(r.messages.map(m => [m.id, m.unread]), [["b", true], ["a", false]])
  assert.deepEqual(r.tombstones, { z: true })
  assert.deepEqual(r.cursors, { alerts: 20 })
  const capped = Model.restoreSnapshot({ messages: [] }, snapshot, 1)
  assert.deepEqual(capped.messages.map(m => m.id), ["b"])
  assert.deepEqual(Model.restoreSnapshot(null, null, 200).messages, [])
})

test("visibleMessages shows configured topics only and keeps the rest", () => {
  const list = [msg({ id: "a", topic: "alerts" }), null, msg({ id: "h", topic: "home" })]
  assert.deepEqual(Model.visibleMessages(list, ["alerts"]).map(m => m.id), ["a"])
  assert.deepEqual(Model.visibleMessages(list, ["alerts", "home"]).map(m => m.id), ["a", "h"])
  assert.deepEqual(Model.visibleMessages(list, []), [])
  assert.deepEqual(Model.visibleMessages(list, null), [])
  assert.equal(list.length, 3)
})

test("validCursors keeps valid topics from any saved map", () => {
  assert.deepEqual(Model.validCursors({ alerts: 5, home: "7", "a/b": 3, neg: -1 }), { alerts: 5, home: 7 })
  assert.deepEqual(Model.validCursors(null), {})
  assert.deepEqual(Model.validCursors([5]), {})
})

test("switching to the oldest hidden inbox restores it when the stash is full", () => {
  const s = (t) => ({ savedAt: t, messages: [msg({ id: "x" + t })], tombstones: {}, cursors: {}, cursorTime: 0 })
  let stash = {}
  stash[KEY_A] = s(1)
  stash[KEY_B] = s(2)
  stash[KEY_C] = s(3)
  const taken = Model.stashTake(stash, KEY_A)
  const next = Model.stashPut(taken.stash, KEY_D, s(4), 3)
  assert.equal(taken.snapshot.messages[0].id, "x1")
  assert.deepEqual(Object.keys(next).sort(), [KEY_B, KEY_C, KEY_D].sort())
})

test("capMessages caps shown and hidden topics separately", () => {
  const list = []
  for (let i = 0; i < 15; i++) list.push(msg({ id: "h" + i, topic: "removed", time: 100 - i }))
  for (let i = 0; i < 5; i++) list.push(msg({ id: "v" + i, topic: "alerts", time: 50 - i }))
  const merged = Model.mergeMessage(list, msg({ id: "new", topic: "alerts", time: 60 }), list.length + 1)
  const kept = Model.capMessages(merged, ["alerts"], 20)
  assert.equal(kept.filter(m => m.topic === "alerts").length, 6)
  assert.equal(kept.filter(m => m.topic === "removed").length, 15)
  const tight = Model.capMessages(merged, ["alerts"], 4)
  assert.deepEqual(tight.filter(m => m.topic === "alerts").map(m => m.id), ["new", "v0", "v1", "v2"])
  assert.deepEqual(tight.filter(m => m.topic === "removed").map(m => m.id), ["h0", "h1", "h2", "h3"])
  assert.equal(Model.capMessages([null, msg()], [], 1).length, 1)
  assert.equal(Model.capMessages(merged, [], 5).length, 10)
})

test("filterCursors keeps or drops listed topics without touching the snapshot", () => {
  const snap = { savedAt: 1, messages: [msg()], tombstones: {}, cursors: { alerts: 5, home: 6, old: 7 }, cursorTime: 7 }
  assert.deepEqual(Model.filterCursors(snap, ["home"], false).cursors, { alerts: 5, old: 7 })
  assert.deepEqual(Model.filterCursors(snap, ["alerts", "home"], true).cursors, { alerts: 5, home: 6 })
  assert.equal(Model.filterCursors(snap, ["home"], false).messages, snap.messages)
  assert.deepEqual(snap.cursors, { alerts: 5, home: 6, old: 7 })
  assert.equal(Model.filterCursors(null, ["home"], false), null)
  assert.deepEqual(Model.filterCursors({ messages: [] }, ["home"], true).cursors, {})
})
