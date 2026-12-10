"use strict"
/**
 * opencode-paste-to-file — desktop half.
 *
 * Turns a long paste in the OpenCode Desktop composer into a file attachment. A capture-phase
 * `paste` listener in the window claims long plain-text pastes before the composer inserts
 * them, then takes one of two routes:
 *
 *   project file   In an open session on a local server: the main process writes the text to
 *                  `<project>/<dir>/YYYYMMDD-HHmmss.txt`, then the window hands the same text
 *                  back to the app as a file paste so the conversation shows the attachment.
 *                  If the app does not take that file, the window attaches the saved path with
 *                  `composer.attach` instead, so the project stays the one place storing it.
 *
 *   attachment     Everywhere the plugin interface gives no composer or no local directory
 *                  (a new session that has not been sent yet, Home, a remote server), and
 *                  always with `mode: "attachment"`: the text is wrapped in a `.txt` File and
 *                  handed back to the app as a file paste. The app stores it the way it
 *                  stores any pasted file and attaches it.
 *
 * The paste is left to the app untouched when it is short, when the clipboard already holds
 * files or images, in shell mode, in a subagent session, and outside the prompt editor.
 * Nothing is ever dropped: if the app does not take the file, the original paste goes through
 * unchanged, and if saving fails the text is inserted as a normal paste would insert it.
 *
 * This file is hand-written CommonJS on purpose: OpenCode loads `./gui-experimental` as one
 * prebuilt CommonJS file, and keeping it build-free lets the plugin install straight from Git.
 * It must stay self-contained (no local `require`).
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
  mode: "project",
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
    mode: o.mode === "attachment" ? "attachment" : DEFAULTS.mode,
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

// The element a paste landed in, when it is a rich-text editor and not a plain form field.
function editableTarget(event) {
  const node = event.target
  const element = node && node.nodeType === 1 ? node : node && node.parentElement
  if (!element || typeof element.dispatchEvent !== "function") return undefined
  if (typeof element.closest === "function" && element.closest("input, textarea")) return undefined
  return element.isContentEditable ? element : undefined
}

const en = {
  "saved.title": "Long paste saved to {{path}}",
  "saved.description": "{{chars}} characters / {{lines}} lines, attached to the prompt",
  "attached.title": "Long paste attached as {{name}}",
  "failed.title": "Could not save the long paste; inserted it as text",
}

const zh = {
  "saved.title": "长粘贴已存为 {{path}}",
  "saved.description": "{{chars}} 字 / {{lines}} 行，已作为附件挂到输入框",
  "attached.title": "长粘贴已作为附件 {{name}} 挂上",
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
    // True while our own synthetic file paste travels through the listeners.
    let dispatching = false

    // Decides what to do with a long paste. Returns undefined to leave it to the app.
    const plan = (event) => {
      const screen = ctx.screen.current()
      const session = ctx.sessions.current()
      const element = editableTarget(event)

      if (screen && session) {
        if (!screen.composer.focused()) return undefined
        // False in shell mode and in a subagent's session, which has no composer.
        if (!screen.composer.quotable()) return undefined
        if (options.mode === "project" && session.directory && isLocalServer(session.server))
          return { route: "project", composer: screen.composer, directory: session.directory, element }
        return element ? { route: "attachment", element } : undefined
      }

      // No session screen: a new session that has not been sent yet, or Home. The plugin
      // interface exposes neither a composer nor a directory there, so the only way in is
      // the app's own handling of a pasted file.
      return element ? { route: "attachment", element } : undefined
    }

    // Wraps the text in a .txt File and pastes that instead. Returns the file's name, or
    // undefined, having changed nothing, when the app did not take it.
    const pasteAsFile = (element, text, name = `paste-${stamp(new Date())}.txt`) => {
      if (typeof File !== "function" || typeof DataTransfer !== "function" || typeof ClipboardEvent !== "function")
        return undefined
      if (!element || typeof element.dispatchEvent !== "function") return undefined
      const data = new DataTransfer()
      data.items.add(new File([text], name, { type: "text/plain" }))
      const synthetic = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })

      dispatching = true
      try {
        // dispatchEvent returns false when a listener called preventDefault: the app took the file.
        return element.dispatchEvent(synthetic) ? undefined : name
      } finally {
        dispatching = false
      }
    }

    const onPaste = (event) => {
      if (dispatching) return

      let text = ""
      let action
      try {
        const clipboard = event.clipboardData
        if (!clipboard) return
        if (Array.from(clipboard.items ?? []).some((item) => item.kind === "file")) return
        text = (clipboard.getData("text/plain") ?? "").replace(/\r\n?/g, "\n")
        if (!text || !isLarge(text, options)) return
        action = plan(event)
        if (!action) return
      } catch (err) {
        console.error("[paste-to-file] check failed, leaving the paste to the app:", err)
        return
      }

      if (action.route === "attachment") {
        let name
        try {
          name = pasteAsFile(action.element, text)
        } catch (err) {
          console.error("[paste-to-file] could not paste as a file, leaving the paste to the app:", err)
          return
        }
        // Not taken: the original paste has not been touched and goes through as usual.
        if (!name) return
        event.preventDefault()
        event.stopImmediatePropagation()
        if (options.toast)
          ctx.toast.show({ title: ctx.t("attached.title", { name }), variant: "success", duration: 3000 })
        return
      }

      // Project file. Only now is the paste ours; every check above hands it back to the app.
      event.preventDefault()
      event.stopImmediatePropagation()

      const composer = action.composer
      const element = action.element
      const lines = text.split("\n").length
      const preview = text.length > options.previewChars ? `${text.slice(0, options.previewChars)}…` : text

      main
        .save({ directory: action.directory, text })
        .then((saved) => {
          // The conversation draws an attachment card only for a file the app took itself; a
          // path the plugin attaches stays a composer tag. Hand the saved text back as a file
          // paste, so the archive and the attachment the log shows are the same paste.
          const name = saved.path.slice(saved.path.lastIndexOf("/") + 1)
          let taken
          try {
            taken = pasteAsFile(element, text, name)
          } catch (err) {
            console.error("[paste-to-file] could not paste the saved file, attaching it instead:", err)
          }
          // Nothing to paste into, or the app declined the file: the composer tag still carries
          // the path to the model, and the project keeps the only copy.
          if (!taken) composer.attach({ type: "file", path: saved.path, preview })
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
