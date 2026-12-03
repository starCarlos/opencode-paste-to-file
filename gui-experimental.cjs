"use strict"
/**
 * opencode-paste-to-file — desktop half.
 *
 * Turns a long paste in the OpenCode Desktop composer into a file attachment:
 *   1. a capture-phase `paste` listener in the window claims long plain-text pastes
 *      before the composer inserts them;
 *   2. the main process writes the full text to `<project>/<dir>/YYYYMMDD-HHmmss.txt`;
 *   3. the window attaches that file to the prompt with `composer.attach`.
 *
 * The paste is left to the app untouched when it is short, when the clipboard holds
 * files or images, when the prompt is not focused, in shell mode, in a subagent
 * session, on a remote server, and in a session that has not been created yet.
 * If saving fails, the text is inserted as a normal paste would: nothing is dropped.
 *
 * This file is hand-written CommonJS on purpose: OpenCode loads `./gui-experimental`
 * as one prebuilt CommonJS file, and keeping it build-free lets the plugin install
 * straight from Git. It must stay self-contained (no local `require`).
 */
const { Plugin, Ipc } = require("@opencode/plugin/gui")
const { Schema } = require("effect")

// Keep in sync with src/core.js. test/consistency.test.js checks that they agree.
const DEFAULTS = Object.freeze({
  maxChars: 2000,
  maxLines: 40,
  previewChars: 200,
  dir: "pastes",
  toast: true,
})

function positiveInt(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback
}

function safeDir(value, fallback) {
  if (typeof value !== "string") return fallback
  const dir = value
    .trim()
    .replace(/\\/g, "/")
    .replace(/^(\.\/)+/, "")
    .replace(/\/+$/, "")
  if (!dir) return fallback
  if (dir.startsWith("/") || /^[a-zA-Z]:/.test(dir)) return fallback
  if (dir.split("/").some((part) => part === ".." || part === "." || part === "")) return fallback
  return dir
}

function readOptions(raw) {
  const o = raw && typeof raw === "object" ? raw : {}
  return {
    maxChars: positiveInt(o.maxChars, DEFAULTS.maxChars),
    maxLines: positiveInt(o.maxLines, DEFAULTS.maxLines),
    previewChars: positiveInt(o.previewChars, DEFAULTS.previewChars),
    dir: safeDir(o.dir, DEFAULTS.dir),
    toast: typeof o.toast === "boolean" ? o.toast : DEFAULTS.toast,
  }
}

function isLarge(text, options) {
  if (text.length >= options.maxChars) return true
  return text.split("\n").length - 1 >= options.maxLines
}

function stamp(d) {
  const p = (n) => String(n).padStart(2, "0")
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  )
}

// The window and the main process each define the token; the same id is the same channel.
function saveIpc(id) {
  return Ipc.define({
    id,
    methods: {
      save: {
        input: Schema.Struct({ directory: Schema.String, text: Schema.String }),
        output: Schema.Struct({ file: Schema.String, path: Schema.String }),
      },
    },
  })
}

function isLocalServer(server) {
  if (!server) return false
  if (server.builtin || server.local) return true
  try {
    const host = new URL(server.url).hostname
    return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1"
  } catch {
    return false
  }
}

const en = {
  "saved.title": "Long paste saved to {{path}}",
  "saved.description": "{{chars}} characters / {{lines}} lines, attached to the prompt",
  "failed.title": "Could not save the long paste; inserted it as text",
}

const zh = {
  "saved.title": "长粘贴已存为 {{path}}",
  "saved.description": "{{chars}} 字 / {{lines}} 行，已作为附件挂到输入框",
  "failed.title": "长粘贴存档失败，已按原文插入",
}

module.exports.default = Plugin.define({
  i18n: { en, zh, "zh-CN": zh },

  // Main process: writes the text under <directory>/<dir>/. The directory name comes from
  // the plugin's own options and the file name is generated here; a window cannot choose either.
  main(ctx) {
    const fs = require("node:fs/promises")
    const path = require("node:path")
    const options = readOptions(ctx.options)

    ctx.provide(saveIpc(ctx.id), {
      async save(input) {
        if (!path.isAbsolute(input.directory)) throw new Error("directory must be absolute")
        const stat = await fs.stat(input.directory)
        if (!stat.isDirectory()) throw new Error("directory is not a directory")

        const dir = path.join(input.directory, ...options.dir.split("/"))
        await fs.mkdir(dir, { recursive: true })

        const base = stamp(new Date())
        // Two pastes in the same second get a numeric suffix; `wx` never overwrites a file.
        for (let i = 0; i < 50; i++) {
          const name = i === 0 ? `${base}.txt` : `${base}-${i + 1}.txt`
          const file = path.join(dir, name)
          try {
            await fs.writeFile(file, input.text, { encoding: "utf8", flag: "wx" })
            return { file, path: `${options.dir}/${name}` }
          } catch (err) {
            if (!err || err.code !== "EEXIST") throw err
          }
        }
        throw new Error("could not find a free file name")
      },
    })
  },

  // Window: claims long pastes aimed at the composer.
  setup(ctx) {
    if (!ctx.desktop) return
    if (typeof window === "undefined") return

    const options = readOptions(ctx.options)
    const main = ctx.main(saveIpc(ctx.id))

    const onPaste = (event) => {
      let text = ""
      let screen
      let session
      try {
        const clipboard = event.clipboardData
        if (!clipboard) return
        if (Array.from(clipboard.items ?? []).some((item) => item.kind === "file")) return
        text = (clipboard.getData("text/plain") ?? "").replace(/\r\n?/g, "\n")
        if (!text || !isLarge(text, options)) return

        screen = ctx.screen.current()
        session = ctx.sessions.current()
        if (!screen || !session || !session.directory) return
        if (!screen.composer.focused()) return
        if (!screen.composer.quotable()) return
        if (!isLocalServer(session.server)) return
      } catch (err) {
        console.error("[paste-to-file] check failed, leaving the paste to the app:", err)
        return
      }

      // Only now is the paste ours. Every check above hands it back to the app instead.
      event.preventDefault()
      event.stopImmediatePropagation()

      const composer = screen.composer
      const lines = text.split("\n").length
      const preview = text.length > options.previewChars ? `${text.slice(0, options.previewChars)}…` : text

      main
        .save({ directory: session.directory, text })
        .then((saved) => {
          composer.attach({ type: "file", path: saved.path, preview })
          if (!options.toast) return
          ctx.toast.show({
            title: ctx.t("saved.title", { path: saved.path }),
            description: ctx.t("saved.description", { chars: text.length, lines }),
            variant: "success",
            duration: 3000,
          })
        })
        .catch((err) => {
          console.error("[paste-to-file] could not save, inserting the text instead:", err)
          try {
            composer.insert(text)
          } catch (inner) {
            console.error("[paste-to-file] inserting the text failed too:", inner)
          }
          ctx.toast.show({
            title: ctx.t("failed.title"),
            description: String((err && err.message) || err),
            variant: "error",
          })
        })
    }

    window.addEventListener("paste", onPaste, true)
    return () => window.removeEventListener("paste", onPaste, true)
  },
})

// Exposed for tests only; OpenCode reads the default export.
module.exports.__internal = { DEFAULTS, readOptions, isLarge, stamp }
