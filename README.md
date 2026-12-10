# opencode-paste-to-file

**English** | [简体中文](README.zh-CN.md)

[![test](https://github.com/starCarlos/opencode-paste-to-file/actions/workflows/test.yml/badge.svg)](https://github.com/starCarlos/opencode-paste-to-file/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Long pastes become file attachments in [OpenCode](https://opencode.ai) Desktop**, the way they do in Claude. Paste a log, a stack trace or a spec, and the prompt box stays empty for the one sentence that says what you want done.

![Before: a long paste fills the prompt box. After: the prompt box holds one .txt attachment and no text](docs/before-after.png)

<sub>Both shots are real pastes in OpenCode Desktop 2.4.6 on macOS. The log is made up.</sub>

```sh
opencode plugin add github:starCarlos/opencode-paste-to-file#main
```

OpenCode 2.x Desktop · installs straight from Git, no build step · a paste is never lost · MIT

## Why

Logs, stack traces, meeting notes, a spec someone sent you: paste any of them into OpenCode Desktop and the whole thing lands in the prompt box. You then have to scroll past hundreds of lines to write the one sentence that says what you want done.

OpenCode does not turn a long paste into an attachment. There is a [request](https://github.com/anomalyco/opencode/issues/40312) for it, still open as of December 2026. This plugin adds it today.

## What happens to a paste

Paste plain text over the threshold (2000 characters or 40 lines by default) and the prompt box stays empty. Where the text goes depends on where you pasted it:

| Where you paste | What you see | Where the text is kept |
| --- | --- | --- |
| A session that is already open, on your own machine | A file attachment named after `pastes/20261202-212522.txt`, also shown in the conversation once sent | In your project, under `pastes/` |
| A new session you have not sent yet | A `paste-20261202-220515.txt` attachment ([full window](docs/new-session.png)) | Wherever OpenCode keeps pasted files |
| A session on a remote server | A `paste-….txt` attachment | Wherever OpenCode keeps pasted files |

Everything else is untouched: short pastes, images, files, shell mode, and text fields that are not the prompt.

**A paste is never lost.** If the file cannot be written, the text is inserted the way a normal paste would insert it. If OpenCode does not accept the attachment, the saved file is attached to the prompt by path instead.

## Install

Run:

```sh
opencode plugin add github:starCarlos/opencode-paste-to-file#main
```

or add the plugin to the `plugins` array in `~/.config/opencode/opencode.json` yourself:

```jsonc
{
  "plugins": ["github:starCarlos/opencode-paste-to-file#main"]
}
```

`#main` makes the plugin follow this repository, so `opencode plugin update` picks up new versions. Leave it off to stay on the commit you installed.

Then add the folder to your project's `.gitignore`. Pasted text often holds things you do not want to commit:

```gitignore
pastes/
```

## Configure

Options go in the object form of the plugin entry. All of them are optional.

```jsonc
{
  "plugins": [
    {
      "package": "github:starCarlos/opencode-paste-to-file#main",
      "options": {
        "maxChars": 600,
        "maxLines": 40,
        "dir": "pastes"
      }
    }
  ]
}
```

| Option | Default | What it does |
| --- | --- | --- |
| `maxChars` | `2000` | A paste with at least this many characters becomes a file. |
| `maxLines` | `40` | A paste with at least this many line breaks becomes a file. |
| `dir` | `"pastes"` | Folder for saved files, relative to the project. Absolute paths and `..` are ignored. |
| `mode` | `"project"` | `"project"` saves into the project whenever it can. `"attachment"` always hands the file to OpenCode and never writes into the project. |
| `previewChars` | `200` | Length of the preview on the file chip. |
| `toast` | `true` | Show a short confirmation. Errors are always shown. |
| `rewriteOnSend` | `false` | Also archive long messages when they are sent. See below. |

### `rewriteOnSend`

The desktop part of the plugin only sees pastes in the desktop prompt box. Turn `rewriteOnSend` on and long messages sent from the **terminal UI or the CLI** are handled too: the message is saved under `pastes/` and **replaced** with the file's path and a short preview. The model reads the file with its read tool when it needs the rest.

It is off by default because it changes what the model receives and costs one extra tool call. The benefit is that a long paste is no longer carried in full on every turn of the conversation.

## Compatibility

- **OpenCode 2.x**, Desktop. Developed and used on Desktop 2.4.4 on Windows. On macOS, pasting in a real window was tried on Desktop 2.4.6 in a new session (the screenshot above); pasting into an already-open session has only been tried on Windows. On Linux only the automated tests have run, which covers writing the files. Nothing in the code is specific to one platform, so it should work. Please open an issue if it does not.
- OpenCode V1 is not supported.
- The desktop part uses OpenCode's `gui-experimental` plugin interface, and the attachment route relies on how OpenCode handles a pasted file. Both can change in a desktop update. If either does, long pastes go back to being inserted as text; nothing else breaks.

## Good to know

- Saved files are never cleaned up. Delete `pastes/` when you no longer need it.
- In a new session the file is an OpenCode attachment, not a file in your project. Before a session exists, OpenCode tells plugins neither which prompt box is active nor which folder the session will use.
- Subagent sessions have no prompt box of their own and are left alone.

## How it works

The plugin ships one hand-written CommonJS file, `gui-experimental.cjs`, which OpenCode runs in two places.

**In each desktop window** it registers a capture-phase `paste` listener, so it sees the event before the prompt box does. It claims the event only after every check passes.

- **Project file.** The window cannot touch the disk, so it sends the text over the plugin's IPC channel to the **main-process** half. That half writes the file with the `wx` flag, which never overwrites, and returns the path. The window then calls `composer.attach({ type: "file", path })`.
- **Attachment.** The window builds a `File` from the text, puts it in a `DataTransfer`, and dispatches a synthetic `paste` event on the element the real paste landed in. OpenCode's own paste handler treats it like any pasted file. The original event is cancelled only if the synthetic one was, which is how the plugin knows OpenCode took the file.

There is no build step, which is what lets the plugin install straight from Git.

## Development

```sh
npm test
```

The tests run the desktop half the way OpenCode loads it (one CommonJS string and a host-provided `require`) against a fake window, and the main-process and server halves against a real temporary directory. They do not start OpenCode.

## Something not working?

Open an [issue](https://github.com/starCarlos/opencode-paste-to-file/issues) with your OpenCode Desktop version, your operating system, and where you pasted (open session, new session, or remote server). Reports from Linux are especially useful, since real-window pasting has only been tried on Windows and macOS.

## Uninstall

Remove the entry from `plugins`. Files already saved under `pastes/` stay where they are.

## License

[MIT](LICENSE)
