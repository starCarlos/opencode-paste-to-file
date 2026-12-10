"use strict"
// Runs gui-experimental.cjs the way OpenCode does (one CommonJS string, a host-provided
// `require`), against a fake window and context. The main half writes to a real temp dir.
const test = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const os = require("node:os")
const path = require("node:path")

const code = fs.readFileSync(path.join(__dirname, "..", "gui-experimental.cjs"), "utf8")

function load() {
  const provided = {
    "@opencode/plugin/gui": {
      Plugin: { define: (definition) => definition },
      Ipc: { define: (spec) => ({ kind: "ipc", id: spec.id, spec }) },
    },
    effect: { Schema: { Struct: (fields) => ({ fields }), String: { type: "string" } } },
  }
  const hostRequire = (name) => {
    if (name in provided) return provided[name]
    if (name.startsWith("node:")) return require(name)
    throw new Error(`the host does not provide ${name}`)
  }
  const module = { exports: {} }
  new Function("require", "module", "exports", code)(hostRequire, module, module.exports)
  return module.exports
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

// The browser pieces the attachment route needs. Node has File; the rest are minimal fakes.
class FakeDataTransfer {
  constructor() {
    const files = []
    this.files = files
    this.items = {
      add: (file) => files.push(file),
      [Symbol.iterator]: () => files.map((file) => ({ kind: "file", getAsFile: () => file }))[Symbol.iterator](),
    }
  }
  getData() {
    return ""
  }
}
class FakeClipboardEvent {
  constructor(type, init) {
    this.type = type
    this.clipboardData = init.clipboardData
    this.bubbles = init.bubbles
    this.cancelable = init.cancelable
  }
}
globalThis.DataTransfer = FakeDataTransfer
globalThis.ClipboardEvent = FakeClipboardEvent

// An element a paste can land in. `takesFiles` is whether the app's own handler claims a file paste.
function element({ editable = true, field = false, takesFiles = true } = {}) {
  const el = {
    nodeType: 1,
    isContentEditable: editable,
    received: [],
    closest: (selector) => (field && selector.includes("textarea") ? el : null),
    // Like the DOM: returns false when a listener called preventDefault.
    dispatchEvent(event) {
      el.received.push(event)
      el.relay?.(event)
      return !takesFiles
    },
  }
  return el
}

function pasteEvent(text, { items = [], target = element() } = {}) {
  return {
    target,
    prevented: false,
    stopped: false,
    clipboardData: { items, getData: (type) => (type === "text/plain" ? text : "") },
    preventDefault() {
      this.prevented = true
    },
    stopImmediatePropagation() {
      this.stopped = true
    },
  }
}

// A window harness: returns the registered paste handler and what the plugin did.
function windowHarness(overrides = {}) {
  const calls = { attach: [], insert: [], toast: [], save: [] }
  const listeners = []
  globalThis.window = {
    addEventListener: (type, handler, capture) => listeners.push({ type, handler, capture }),
    removeEventListener: (type, handler) => {
      const i = listeners.findIndex((l) => l.type === type && l.handler === handler)
      if (i >= 0) listeners.splice(i, 1)
    },
  }
  const composer = {
    focused: () => overrides.focused ?? true,
    quotable: () => overrides.quotable ?? true,
    attach: (part) => calls.attach.push(part),
    insert: (text) => calls.insert.push(text),
  }
  const session =
    "session" in overrides
      ? overrides.session
      : { directory: "C:\\work\\project", server: overrides.server ?? { builtin: true, url: "http://127.0.0.1:1" } }
  const ctx = {
    id: "opencode-paste-to-file",
    options: overrides.options ?? {},
    desktop: "desktop" in overrides ? overrides.desktop : { os: "windows" },
    screen: { current: () => ("screen" in overrides ? overrides.screen : { composer }) },
    sessions: { current: () => session },
    toast: { show: (options) => calls.toast.push(options) },
    t: (key, params) => `${key} ${JSON.stringify(params ?? {})}`,
    main: (token) => ({
      save: (input) => {
        calls.save.push({ token, input })
        return overrides.saveFails
          ? Promise.reject(new Error("disk full"))
          : Promise.resolve({ file: "C:\\work\\project\\pastes\\x.txt", path: "pastes/x.txt" })
      },
    }),
  }
  const cleanup = load().default.setup(ctx)
  return { calls, listeners, cleanup, paste: (event) => listeners[0]?.handler(event) }
}

const LONG = "line of text\n".repeat(200)
const DRAFT = { screen: undefined, session: undefined }

test("a long paste in the focused composer is saved and pasted back as that file", async () => {
  const h = windowHarness()
  assert.equal(h.listeners.length, 1)
  assert.equal(h.listeners[0].type, "paste")
  assert.equal(h.listeners[0].capture, true)

  const event = pasteEvent(LONG)
  h.paste(event)
  assert.equal(event.prevented, true)
  assert.equal(event.stopped, true)
  await tick()

  assert.equal(h.calls.save.length, 1)
  assert.deepEqual(h.calls.save[0].input, { directory: "C:\\work\\project", text: LONG })
  assert.equal(h.calls.save[0].token.id, "opencode-paste-to-file")
  // No path tag: the app is handed the saved text as a file, which is what the log draws.
  assert.equal(h.calls.attach.length, 0)
  assert.equal(h.calls.insert.length, 0)

  assert.equal(event.target.received.length, 1)
  const synthetic = event.target.received[0]
  assert.equal(synthetic.type, "paste")
  const file = [...synthetic.clipboardData.items][0].getAsFile()
  // Named after the file the project keeps, so the card matches pastes/x.txt.
  assert.equal(file.name, "x.txt")
  assert.equal(file.type, "text/plain")
  assert.equal(await file.text(), LONG)

  assert.equal(h.calls.toast.length, 1)
  assert.equal(h.calls.toast[0].variant, "success")
  assert.equal(h.calls.toast[0].title.includes("pastes/x.txt"), true)
})

test("if the app does not take the saved file, the path is attached instead", async () => {
  const h = windowHarness()
  const event = pasteEvent(LONG, { target: element({ takesFiles: false }) })
  h.paste(event)
  await tick()

  assert.equal(event.prevented, true)
  assert.equal(event.target.received.length, 1)
  assert.equal(h.calls.attach.length, 1)
  assert.equal(h.calls.attach[0].type, "file")
  assert.equal(h.calls.attach[0].path, "pastes/x.txt")
  assert.equal(h.calls.attach[0].preview.length, 201)
  assert.equal(h.calls.insert.length, 0)
  assert.equal(h.calls.toast[0].variant, "success")
})

test("a project paste with no editor to paste into still attaches the path", async () => {
  const h = windowHarness()
  const event = pasteEvent(LONG, { target: element({ editable: false }) })
  h.paste(event)
  await tick()

  assert.equal(event.prevented, true)
  assert.equal(event.target.received.length, 0)
  assert.equal(h.calls.attach.length, 1)
  assert.equal(h.calls.attach[0].path, "pastes/x.txt")
  assert.equal(h.calls.insert.length, 0)
})

test("CRLF is normalised before saving", async () => {
  const h = windowHarness()
  h.paste(pasteEvent("a\r\n".repeat(100)))
  await tick()
  assert.equal(h.calls.save[0].input.text, "a\n".repeat(100))
})

test("the paste is left to the app when it should not be claimed", async () => {
  const cases = {
    "short text": [{}, pasteEvent("hello")],
    "empty clipboard": [{}, pasteEvent("")],
    "clipboard holds a file": [{}, pasteEvent(LONG, { items: [{ kind: "file" }] })],
    "prompt not focused": [{ focused: false }, pasteEvent(LONG)],
    "shell mode or subagent": [{ quotable: false }, pasteEvent(LONG)],
    "draft, but not in an editor": [DRAFT, pasteEvent(LONG, { target: element({ editable: false }) })],
    "draft, in a plain form field": [DRAFT, pasteEvent(LONG, { target: element({ field: true }) })],
    "draft, no target": [DRAFT, pasteEvent(LONG, { target: null })],
    "remote server, not in an editor": [
      { server: { builtin: false, local: false, url: "https://example.com" } },
      pasteEvent(LONG, { target: element({ editable: false }) }),
    ],
  }
  for (const [name, [overrides, event]] of Object.entries(cases)) {
    const h = windowHarness(overrides)
    h.paste(event)
    await tick()
    assert.equal(event.prevented, false, name)
    assert.equal(event.stopped, false, name)
    assert.equal(h.calls.save.length, 0, name)
    assert.equal(h.calls.attach.length, 0, name)
    assert.equal(event.target?.received.length ?? 0, 0, name)
  }
})

test("in a new session that has not been sent, the text is pasted as a .txt file", async () => {
  const h = windowHarness(DRAFT)
  const event = pasteEvent(LONG)
  h.paste(event)
  await tick()

  assert.equal(event.prevented, true)
  assert.equal(event.stopped, true)
  assert.equal(h.calls.save.length, 0)
  assert.equal(h.calls.attach.length, 0)

  assert.equal(event.target.received.length, 1)
  const synthetic = event.target.received[0]
  assert.equal(synthetic.type, "paste")
  assert.equal(synthetic.bubbles, true)
  assert.equal(synthetic.cancelable, true)
  const items = [...synthetic.clipboardData.items]
  assert.equal(items.length, 1)
  assert.equal(items[0].kind, "file")
  const file = items[0].getAsFile()
  assert.match(file.name, /^paste-\d{8}-\d{6}\.txt$/)
  assert.equal(file.type, "text/plain")
  assert.equal(await file.text(), LONG)

  assert.equal(h.calls.toast.length, 1)
  assert.equal(h.calls.toast[0].variant, "success")
  assert.ok(h.calls.toast[0].title.includes(file.name))
})

test("a paste on a text node inside the editor uses its parent element", async () => {
  const h = windowHarness(DRAFT)
  const parent = element()
  const event = pasteEvent(LONG, { target: { nodeType: 3, parentElement: parent } })
  h.paste(event)
  await tick()
  assert.equal(event.prevented, true)
  assert.equal(parent.received.length, 1)
})

test("if the app does not take the file, the original paste goes through untouched", async () => {
  const h = windowHarness(DRAFT)
  const event = pasteEvent(LONG, { target: element({ takesFiles: false }) })
  h.paste(event)
  await tick()
  assert.equal(event.target.received.length, 1)
  assert.equal(event.prevented, false)
  assert.equal(event.stopped, false)
  assert.equal(h.calls.toast.length, 0)
})

test("the plugin ignores its own synthetic paste", async () => {
  const h = windowHarness(DRAFT)
  const target = element()
  // The synthetic event reaches the window's capture listener first, like a real one.
  target.relay = (synthetic) => h.paste({ ...pasteEvent(LONG, { target }), clipboardData: synthetic.clipboardData })
  const event = pasteEvent(LONG, { target })
  h.paste(event)
  await tick()
  assert.equal(target.received.length, 1)
  assert.equal(event.prevented, true)
})

test("a session on a remote server gets an attachment instead of a project file", async () => {
  const h = windowHarness({ server: { builtin: false, local: false, url: "https://example.com" } })
  const event = pasteEvent(LONG)
  h.paste(event)
  await tick()
  assert.equal(event.prevented, true)
  assert.equal(h.calls.save.length, 0)
  assert.equal(event.target.received.length, 1)
})

test("mode: attachment never writes a project file", async () => {
  const h = windowHarness({ options: { mode: "attachment" } })
  const event = pasteEvent(LONG)
  h.paste(event)
  await tick()
  assert.equal(event.prevented, true)
  assert.equal(h.calls.save.length, 0)
  assert.equal(h.calls.attach.length, 0)
  assert.equal(event.target.received.length, 1)
})

test("a loopback server counts as local", async () => {
  const h = windowHarness({ server: { builtin: false, local: false, url: "http://localhost:4096" } })
  const event = pasteEvent(LONG)
  h.paste(event)
  await tick()
  assert.equal(event.prevented, true)
  assert.equal(h.calls.save.length, 1)
  assert.equal(event.target.received.length, 1)
})

test("when saving fails the text is inserted, never dropped", async () => {
  const h = windowHarness({ saveFails: true })
  const event = pasteEvent(LONG)
  const error = console.error
  console.error = () => {}
  try {
    h.paste(event)
    await tick()
  } finally {
    console.error = error
  }
  assert.equal(event.prevented, true)
  assert.equal(h.calls.attach.length, 0)
  assert.deepEqual(h.calls.insert, [LONG])
  assert.equal(h.calls.toast[0].variant, "error")
})

test("options change the threshold and silence the toast", async () => {
  const h = windowHarness({ options: { maxChars: 10, toast: false } })
  const event = pasteEvent("twelve chars")
  h.paste(event)
  await tick()
  assert.equal(event.prevented, true)
  assert.equal(h.calls.save.length, 1)
  assert.equal(event.target.received.length, 1)
  assert.equal(h.calls.toast.length, 0)
})

test("nothing is registered outside the desktop app, and cleanup removes the listener", () => {
  const web = windowHarness({ desktop: undefined })
  assert.equal(web.listeners.length, 0)

  const desktop = windowHarness()
  assert.equal(desktop.listeners.length, 1)
  desktop.cleanup()
  assert.equal(desktop.listeners.length, 0)
})

function mainHarness(options) {
  let impl
  let token
  load().default.main({
    id: "opencode-paste-to-file",
    options: options ?? {},
    provide: (t, i) => {
      token = t
      impl = i
    },
  })
  return { impl, token }
}

test("main writes the full text under <directory>/<dir> and never overwrites", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "paste-to-file-"))
  try {
    const { impl, token } = mainHarness()
    assert.equal(token.id, "opencode-paste-to-file")

    const text = "第一行\nsecond line\n" + "x".repeat(5000)
    const a = await impl.save({ directory: root, text })
    const b = await impl.save({ directory: root, text: "other" })

    assert.match(a.path, /^pastes\/\d{8}-\d{6}(-\d+)?\.txt$/)
    assert.notEqual(a.file, b.file)
    assert.equal(path.dirname(a.file), path.join(root, "pastes"))
    assert.equal(fs.readFileSync(a.file, "utf8"), text)
    assert.equal(fs.readFileSync(b.file, "utf8"), "other")
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("main honours a nested dir option and rejects bad directories", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "paste-to-file-"))
  try {
    const { impl } = mainHarness({ dir: ".opencode/pasted" })
    const saved = await impl.save({ directory: root, text: "hi" })
    assert.match(saved.path, /^\.opencode\/pasted\//)
    assert.equal(path.dirname(saved.file), path.join(root, ".opencode", "pasted"))

    await assert.rejects(impl.save({ directory: "relative/dir", text: "hi" }), /absolute/)
    await assert.rejects(impl.save({ directory: path.join(root, "missing"), text: "hi" }))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test("a dir option that escapes the project falls back to the default", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "paste-to-file-"))
  try {
    for (const dir of ["../outside", "/etc", "C:\\Windows", "a/../../b", ""]) {
      const { impl } = mainHarness({ dir })
      const saved = await impl.save({ directory: root, text: "hi" })
      assert.match(saved.path, /^pastes\//, dir)
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
