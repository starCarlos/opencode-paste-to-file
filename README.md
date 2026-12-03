# opencode-paste-to-file

An [OpenCode](https://opencode.ai) plugin. Paste a long block of text into the desktop composer and it becomes a **file attachment** instead of filling the prompt: the full text is saved to a file in your project, and the composer keeps only what you type yourself.

[中文说明](#中文说明)

## What it does

When you paste plain text that is longer than the threshold (2000 characters or 40 lines by default) into the OpenCode Desktop composer:

1. the full text is written to `<project>/pastes/YYYYMMDD-HHmmss.txt`;
2. that file is attached to the prompt as a chip;
3. nothing is inserted into the text box.

That is what happens in an open session on your own machine. Where the plugin cannot know the project folder — a **new session you have not sent yet**, or a session on a remote server — the text is instead wrapped in a `paste-YYYYMMDD-HHmmss.txt` file and handed to OpenCode as a pasted file, which OpenCode stores and attaches itself. Either way the composer stays empty.

Short pastes, images and files behave exactly as before. A paste is never lost: if the file cannot be written the text is inserted as a normal paste would insert it, and if OpenCode does not take the file the original paste goes through unchanged.

## Status

- Requires **OpenCode 2.x**. Developed and tested on OpenCode Desktop **2.4.4 on Windows**. macOS and Linux should work but have not been tested.
- The desktop half uses OpenCode's `gui-experimental` plugin interface. The name says it: a desktop update may change it. If the plugin stops working, pastes fall back to the app's normal behaviour.
- The attachment route depends on how OpenCode 2.4.4 handles a pasted file. If a later version stops accepting it, long pastes in new sessions simply go back to being inserted as text.
- V1 of OpenCode is not supported.

## Install

Add it to the `plugins` array of your `opencode.json` (global: `~/.config/opencode/opencode.json`):

```jsonc
{
  "plugins": ["github:starCarlos/opencode-paste-to-file"]
}
```

or from the command line:

```sh
opencode plugin add github:starCarlos/opencode-paste-to-file
```

Then add the folder to your project's `.gitignore`, because pasted text often contains things you do not want to commit:

```gitignore
pastes/
```

## Options

Pass options with the object form of a plugin entry:

```jsonc
{
  "plugins": [
    {
      "package": "github:starCarlos/opencode-paste-to-file",
      "options": {
        "maxChars": 600,
        "maxLines": 40,
        "dir": "pastes"
      }
    }
  ]
}
```

| Option | Default | Meaning |
| --- | --- | --- |
| `maxChars` | `2000` | A paste with at least this many characters becomes a file. |
| `maxLines` | `40` | A paste with at least this many line breaks becomes a file. |
| `dir` | `"pastes"` | Folder for the saved files, relative to the session's project directory. Absolute paths and `..` are ignored. |
| `previewChars` | `200` | Length of the preview shown on the attachment chip. |
| `toast` | `true` | Show a short confirmation after a paste is saved. Errors are always shown. |
| `mode` | `"project"` | `"project"` saves into the project folder whenever it can and falls back to an OpenCode attachment. `"attachment"` always lets OpenCode store the file and never writes into the project. |
| `rewriteOnSend` | `false` | See below. |

### `rewriteOnSend` (optional server half)

The desktop half only sees pastes in the desktop composer. With `rewriteOnSend: true`, a long message that still reaches the server as plain text (sent from the TUI or the CLI, or from a case listed under *Limitations*) is saved the same way and **replaced** by the file path plus a short preview. The model then reads the file with its read tool when it needs the rest.

This changes what the model receives and costs one extra tool call, so it is off by default. It saves context on long conversations, because the full text is not carried in every turn.

## Limitations

- **New sessions and remote servers get an attachment, not a project file.** The plugin interface exposes neither the composer nor the project folder before a session exists, and the desktop app cannot write to a remote machine. In those cases the file lives wherever OpenCode keeps pasted files, not under `pastes/`.
- **Shell mode and subagent sessions** are left alone.
- **Desktop only.** The web app has no main process to write files. The TUI is covered only by `rewriteOnSend`.
- Saved files are never cleaned up. Delete them when you no longer need them.

## How it works

`gui-experimental.cjs` runs in two places. In each desktop window it registers a capture-phase `paste` listener, so it sees the event before the composer does; it claims the event only after every check passes. The window cannot touch the disk, so it sends the text over the plugin's IPC channel to the main-process half, which writes the file with the `wx` flag (it never overwrites) and returns the path. The window then calls `composer.attach({ type: "file", path })`.

The attachment route needs none of that. It builds a `File` from the text, puts it in a `DataTransfer`, and dispatches a synthetic `paste` event on the element the real paste landed in. OpenCode's own paste handler treats it like any pasted file. The original event is cancelled only if that synthetic event was cancelled, which is how the plugin knows the app took the file.

The file is plain hand-written CommonJS with no build step, which is what lets the plugin install straight from Git.

## Development

```sh
npm test
```

The tests run the desktop half the way OpenCode loads it (one CommonJS string with a host-provided `require`) against a fake window, and the main-process and server halves against a real temporary directory. They do not start OpenCode.

## Uninstall

Remove the entry from `plugins`. Files already saved under `pastes/` stay where they are.

## License

[MIT](LICENSE)

---

## 中文说明

[OpenCode](https://opencode.ai) 插件：在桌面版输入框里粘贴长文本时，全文不会塞满输入框，而是**存成文件并作为附件挂上**，输入框里只留你自己打的字。

### 效果

粘贴的纯文本超过阈值（默认 2000 字符或 40 行）时：

1. 全文写入 `<项目>/pastes/YYYYMMDD-HHmmss.txt`；
2. 这个文件作为附件挂到输入框；
3. 输入框里不插入任何内容。

以上是本机已打开的会话里的行为。插件拿不到项目目录的场合——**还没发出第一条消息的新会话**、跑在远端服务器上的会话——改为把文本包成一个 `paste-YYYYMMDD-HHmmss.txt` 文件，当作「粘贴了一个文件」交还给 OpenCode，由它自己保存并挂成附件。两种情况下输入框都是空的。

短文本、图片、文件的粘贴行为不变。粘贴内容不会丢：写文件失败时按原样把文本插进输入框；OpenCode 没收下那个文件时，原本的粘贴照常进行。

### 现状

- 需要 **OpenCode 2.x**。在 **Windows 上的桌面版 2.4.4** 开发和测试，macOS 与 Linux 没测过。
- 桌面这一半用的是 `gui-experimental` 接口，带实验字样，桌面版升级后可能失效；失效时粘贴退回应用原本的行为。
- 不支持 OpenCode V1。

### 安装

在 `opencode.json`（全局是 `~/.config/opencode/opencode.json`）的 `plugins` 里加一项：

```jsonc
{
  "plugins": ["github:starCarlos/opencode-paste-to-file"]
}
```

或者用命令行：

```sh
opencode plugin add github:starCarlos/opencode-paste-to-file
```

记得把目录加进项目的 `.gitignore`，粘贴内容里常有不该提交的东西：

```gitignore
pastes/
```

### 选项

| 选项 | 默认值 | 含义 |
| --- | --- | --- |
| `maxChars` | `2000` | 字符数达到这个值就存成文件 |
| `maxLines` | `40` | 换行数达到这个值就存成文件 |
| `dir` | `"pastes"` | 存放目录，相对会话的项目目录；绝对路径和 `..` 会被忽略 |
| `previewChars` | `200` | 附件上显示的预览长度 |
| `toast` | `true` | 存好后弹一条提示；出错的提示始终显示 |
| `mode` | `"project"` | `"project"`：能存进项目目录就存，不能时退回 OpenCode 自带的附件；`"attachment"`：一律交给 OpenCode 保存，不往项目里写 |
| `rewriteOnSend` | `false` | 见下 |

写法见上面英文部分的 Options 一节。想更早触发，把 `maxChars` 调小即可，例如 `600`。

**`rewriteOnSend`（可选的服务端半边）**：打开后，凡是仍以纯文本发到服务端的长消息（终端版、命令行，或下面「限制」里桌面版管不到的情况），也会存成文件，并把消息**替换**成「文件路径 + 开头预览」，模型需要时再用读文件工具去读。它会改变模型收到的内容，并多一次工具调用，所以默认关闭；好处是长对话里不用每轮都带着全文。

### 限制

- **新会话和远端服务器得到的是附件，不是项目文件**：会话建出来之前，插件接口既不给输入框也不给项目目录；桌面应用也写不了远端机器。这两种情况文件存在 OpenCode 自己放粘贴文件的地方，不在 `pastes/` 下。
- **命令模式和子代理会话**不接管。
- **只支持桌面版**：网页版没有能写文件的主进程，终端版只能靠 `rewriteOnSend`。
- 存下的文件不会自动清理。
