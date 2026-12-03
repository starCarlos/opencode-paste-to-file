import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { MARK } from "../src/core.js"
import { createSetup } from "../src/server.js"

// Runs the real setup against a fake plugin context and returns the registered prompt hook.
async function harness(options, deps) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "paste-to-file-"))
  const hooks = []
  const ctx = {
    options,
    location: { directory: root },
    session: { hook: async (name, callback) => void hooks.push({ name, callback }) },
  }
  await createSetup(deps)(ctx)
  return { root, hooks, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }
}

const LONG = "a line of the request\n".repeat(300)

test("registers nothing unless rewriteOnSend is on", async () => {
  const h = await harness({})
  try {
    assert.equal(h.hooks.length, 0)
  } finally {
    h.cleanup()
  }
})

test("a long message is saved in full and replaced by its path and a preview", async () => {
  const h = await harness({ rewriteOnSend: true })
  try {
    assert.equal(h.hooks.length, 1)
    assert.equal(h.hooks[0].name, "prompt")

    const event = { prompt: { text: LONG }, metadata: { keep: 1 } }
    await h.hooks[0].callback(event)

    const files = fs.readdirSync(path.join(h.root, "pastes"))
    assert.equal(files.length, 1)
    assert.equal(fs.readFileSync(path.join(h.root, "pastes", files[0]), "utf8"), LONG)

    assert.ok(event.prompt.text.startsWith(`${MARK} pastes/${files[0]}`))
    assert.ok(event.prompt.text.length < 1000)
    assert.ok(event.prompt.text.includes(LONG.slice(0, 200)))
    assert.equal(event.metadata.keep, 1)
    assert.ok(event.metadata.displayText.includes(`pastes/${files[0]}`))
  } finally {
    h.cleanup()
  }
})

test("short messages and already rewritten ones are left alone", async () => {
  const h = await harness({ rewriteOnSend: true })
  try {
    const short = { prompt: { text: "fix the typo" } }
    await h.hooks[0].callback(short)
    assert.equal(short.prompt.text, "fix the typo")

    const marked = { prompt: { text: `${MARK} pastes/x.txt\n${LONG}` } }
    const before = marked.prompt.text
    await h.hooks[0].callback(marked)
    assert.equal(marked.prompt.text, before)

    assert.equal(fs.existsSync(path.join(h.root, "pastes")), false)
  } finally {
    h.cleanup()
  }
})

test("two messages in the same second get different files", async () => {
  const fixed = new Date(2026, 0, 2, 3, 4, 5)
  const h = await harness({ rewriteOnSend: true }, { now: () => fixed })
  try {
    await h.hooks[0].callback({ prompt: { text: LONG } })
    await h.hooks[0].callback({ prompt: { text: `${LONG}second` } })
    assert.deepEqual(fs.readdirSync(path.join(h.root, "pastes")).sort(), [
      "20260102-030405-2.txt",
      "20260102-030405.txt",
    ])
  } finally {
    h.cleanup()
  }
})

test("if saving fails the message goes through unchanged", async () => {
  const failing = {
    mkdir: async () => {},
    writeFile: async () => {
      throw Object.assign(new Error("read-only file system"), { code: "EROFS" })
    },
  }
  const h = await harness({ rewriteOnSend: true }, { fs: failing })
  const error = console.error
  console.error = () => {}
  try {
    const event = { prompt: { text: LONG } }
    await h.hooks[0].callback(event)
    assert.equal(event.prompt.text, LONG)
    assert.equal(event.metadata, undefined)
  } finally {
    console.error = error
    h.cleanup()
  }
})
