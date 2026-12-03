// gui-experimental.cjs must be one self-contained file, so it duplicates the option and
// threshold logic from src/core.js. These tests keep the two copies from drifting apart.
import test from "node:test"
import assert from "node:assert/strict"
import fs from "node:fs"
import { createRequire } from "node:module"
import * as core from "../src/core.js"

const require = createRequire(import.meta.url)

function loadGui() {
  const code = fs.readFileSync(new URL("../gui-experimental.cjs", import.meta.url), "utf8")
  const provided = {
    "@opencode/plugin/gui": { Plugin: { define: (d) => d }, Ipc: { define: (spec) => spec } },
    effect: { Schema: { Struct: (f) => f, String: {} } },
  }
  const module = { exports: {} }
  new Function("require", "module", "exports", code)(
    (name) => provided[name] ?? require(name),
    module,
    module.exports,
  )
  return module.exports
}

const gui = loadGui().__internal

test("defaults agree", () => {
  for (const key of Object.keys(gui.DEFAULTS)) assert.equal(gui.DEFAULTS[key], core.DEFAULTS[key], key)
})

test("options are read the same way", () => {
  const samples = [
    undefined,
    null,
    {},
    { maxChars: 600, maxLines: 10, previewChars: 50, dir: "notes/pastes", toast: false },
    { maxChars: 0, maxLines: -1, previewChars: 1.5, dir: "../x", toast: "yes" },
    { maxChars: "600", dir: "./a/b/" },
    { dir: "a\\b" },
    { dir: "C:\\temp" },
    { dir: "/abs" },
    { dir: "   " },
    { mode: "attachment" },
    { mode: "project" },
    { mode: "something else" },
  ]
  for (const sample of samples) {
    const fromCore = core.readOptions(sample)
    const fromGui = gui.readOptions(sample)
    for (const key of Object.keys(fromGui)) assert.deepEqual(fromGui[key], fromCore[key], JSON.stringify(sample))
  }
})

test("thresholds and file names agree", () => {
  const options = core.readOptions({ maxChars: 100, maxLines: 5 })
  for (const text of ["", "short", "x".repeat(99), "x".repeat(100), "a\nb\nc\nd\ne", "a\nb\nc\nd\ne\nf"]) {
    assert.equal(gui.isLarge(text, options), core.isLarge(text, options), JSON.stringify(text.slice(0, 20)))
  }
  const date = new Date(2026, 11, 2, 21, 25, 22)
  assert.equal(gui.stamp(date), core.stamp(date))
  assert.equal(core.stamp(date), "20261202-212522")
})

test("the bundle only requires what OpenCode provides", () => {
  const code = fs.readFileSync(new URL("../gui-experimental.cjs", import.meta.url), "utf8")
  const names = [...code.matchAll(/require\("([^"]+)"\)/g)].map((m) => m[1])
  const allowed = new Set(["@opencode/plugin/gui", "effect", "node:fs/promises", "node:path"])
  for (const name of names) assert.ok(allowed.has(name), name)
})
