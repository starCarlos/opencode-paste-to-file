/**
 * Pure helpers shared by the server half. The desktop half (gui-experimental.cjs) must be a
 * single self-contained file, so it carries its own copy of the option and threshold logic;
 * test/consistency.test.js checks that the two agree.
 */

export const MARK = "[paste-to-file]"

export const DEFAULTS = Object.freeze({
  maxChars: 2000,
  maxLines: 40,
  previewChars: 200,
  dir: "pastes",
  toast: true,
  mode: "project",
  rewriteOnSend: false,
})

function positiveInt(value, fallback) {
  return Number.isInteger(value) && value > 0 ? value : fallback
}

/** A relative, forward-slash directory inside the project, or the fallback. */
export function safeDir(value, fallback) {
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

export function readOptions(raw) {
  const o = raw && typeof raw === "object" ? raw : {}
  return {
    maxChars: positiveInt(o.maxChars, DEFAULTS.maxChars),
    maxLines: positiveInt(o.maxLines, DEFAULTS.maxLines),
    previewChars: positiveInt(o.previewChars, DEFAULTS.previewChars),
    dir: safeDir(o.dir, DEFAULTS.dir),
    toast: typeof o.toast === "boolean" ? o.toast : DEFAULTS.toast,
    mode: o.mode === "attachment" ? "attachment" : DEFAULTS.mode,
    rewriteOnSend: o.rewriteOnSend === true,
  }
}

export function isLarge(text, options) {
  if (text.length >= options.maxChars) return true
  return text.split("\n").length - 1 >= options.maxLines
}

export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0")
  return (
    `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
    `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
  )
}

/** What the model receives instead of the long message. */
export function rewrite(text, relPath, options) {
  const lines = text.split("\n").length
  const head = text.slice(0, options.previewChars)
  return [
    `${MARK} ${relPath}`,
    `The original message (${text.length} characters / ${lines} lines) was saved to that file in full.`,
    `What follows is only the beginning, not the whole request. Read ${relPath} with the read tool before answering` +
      ` (use offset/limit for long files).`,
    "",
    `--- first ${Math.min(options.previewChars, text.length)} characters ---`,
    head,
    text.length > options.previewChars ? "… (truncated, see the file)" : "",
  ]
    .join("\n")
    .trimEnd()
}

/** What the desktop timeline shows for the rewritten message. */
export function display(text, relPath, options) {
  const lines = text.split("\n").length
  const head = text.slice(0, options.previewChars)
  return [
    `📎 ${relPath} (${text.length} characters / ${lines} lines, saved in full)`,
    "",
    text.length > options.previewChars ? `${head}…` : head,
  ].join("\n")
}
