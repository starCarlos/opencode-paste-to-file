/**
 * opencode-paste-to-file — server half (optional, off by default).
 *
 * With `rewriteOnSend: true`, a long message that still reaches the server as plain text
 * (sent from the TUI, the CLI, or a desktop session the window half could not cover) is
 * saved to `<project>/<dir>/` and replaced by the file's path plus a short preview, so the
 * model reads the file on demand instead of carrying the whole text in every turn.
 *
 * It rewrites what the model receives, which is why it is opt-in.
 */
import * as nodeFs from "node:fs/promises"
import { join } from "node:path"
import { MARK, display, isLarge, readOptions, rewrite, stamp } from "./core.js"

async function writeUnique(fs, dir, text, now) {
  const base = stamp(now)
  for (let i = 0; i < 50; i++) {
    const name = i === 0 ? `${base}.txt` : `${base}-${i + 1}.txt`
    try {
      await fs.writeFile(join(dir, name), text, { encoding: "utf8", flag: "wx" })
      return name
    } catch (err) {
      if (!err || err.code !== "EEXIST") throw err
    }
  }
  throw new Error("could not find a free file name")
}

/**
 * Builds the plugin's `setup`. `deps` exists for tests.
 *
 * @param {{ fs?: Pick<typeof nodeFs, "mkdir" | "writeFile">, now?: () => Date }} [deps]
 */
export function createSetup(deps = {}) {
  const fs = deps.fs ?? nodeFs
  const now = deps.now ?? (() => new Date())

  return async function setup(ctx) {
    const options = readOptions(ctx.options)
    if (!options.rewriteOnSend) return

    const dir = join(ctx.location.directory, ...options.dir.split("/"))

    await ctx.session.hook("prompt", async (event) => {
      const text = event.prompt.text ?? ""
      if (!text || text.startsWith(MARK)) return
      if (!isLarge(text, options)) return

      try {
        await fs.mkdir(dir, { recursive: true })
        const name = await writeUnique(fs, dir, text, now())
        const relPath = `${options.dir}/${name}`
        event.prompt.text = rewrite(text, relPath, options)
        // The desktop timeline shows metadata.displayText rather than prompt.text.
        event.metadata = { ...(event.metadata ?? {}), displayText: display(text, relPath, options) }
      } catch (err) {
        // Never swallow the user's input: on any failure the message goes through unchanged.
        console.error("[paste-to-file] could not save, sending the message unchanged:", err)
      }
    })
  }
}
