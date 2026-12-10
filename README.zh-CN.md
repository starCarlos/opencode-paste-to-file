# opencode-paste-to-file

[English](README.md) | **简体中文**

[![test](https://github.com/starCarlos/opencode-paste-to-file/actions/workflows/test.yml/badge.svg)](https://github.com/starCarlos/opencode-paste-to-file/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**在 [OpenCode](https://opencode.ai) 桌面版里粘贴长文本，自动变成文件附件**，和 Claude 的做法一样。日志、报错堆栈、需求文档粘进去，输入框还是空的，留给那句「帮我看看这个」。

![粘贴前：长文本塞满输入框。粘贴后：输入框里只有一个 txt 附件，没有正文](docs/before-after.png)

<sub>两张都是在 macOS 的 OpenCode 桌面版 2.4.6 里实际粘贴截的，日志内容是编的。</sub>

```sh
opencode plugin add github:starCarlos/opencode-paste-to-file#main
```

OpenCode 2.x 桌面版 · 直接从 Git 安装，没有构建步骤 · 粘贴内容不会丢 · MIT

## 为什么要做

日志、报错堆栈、会议记录、别人发来的需求文档，随便粘一份进 OpenCode 桌面版，全文都会进输入框。接下来想写一句「帮我看看这个」，得先翻过几百行。

OpenCode 不会把长粘贴变成附件。官方仓库里有一条[需求](https://github.com/anomalyco/opencode/issues/40312)，到 2026 年 12 月还没实现。这个插件现在就把它补上。

## 粘贴之后会怎样

粘贴的纯文本超过阈值（默认 2000 字符或 40 行）时，输入框保持为空。文本去了哪里，取决于你粘在什么地方：

| 粘贴的位置 | 你看到的 | 文本存在哪 |
| --- | --- | --- |
| 本机上已经打开的会话 | 一个以 `pastes/20261202-212522.txt` 命名的附件，发出去后在会话里也显示 | 项目里的 `pastes/` 目录 |
| 还没发出第一条消息的新会话 | 一个 `paste-20261202-220515.txt` 附件（[整窗截图](docs/new-session.png)） | OpenCode 自己存放粘贴文件的地方 |
| 跑在远端服务器上的会话 | 一个 `paste-….txt` 附件 | OpenCode 自己存放粘贴文件的地方 |

其余情况都不受影响：短文本、图片、文件、命令模式，以及输入框以外的文本框。

**粘贴内容不会丢。** 写文件失败时，文本按普通粘贴的方式插进输入框；OpenCode 没收下附件时，改成把存好的文件按路径挂到输入框。

## 安装

用命令行：

```sh
opencode plugin add github:starCarlos/opencode-paste-to-file#main
```

或者自己在 `~/.config/opencode/opencode.json` 的 `plugins` 数组里加一项：

```jsonc
{
  "plugins": ["github:starCarlos/opencode-paste-to-file#main"]
}
```

带上 `#main` 表示跟随本仓库，之后 `opencode plugin update` 能拿到新版本；不带则停在安装时的那次提交。

然后把目录加进项目的 `.gitignore`，粘贴内容里常有不该提交的东西：

```gitignore
pastes/
```

## 配置

选项写在插件条目的对象形式里，全部可选。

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

| 选项 | 默认值 | 作用 |
| --- | --- | --- |
| `maxChars` | `2000` | 字符数达到这个值就转成文件 |
| `maxLines` | `40` | 换行数达到这个值就转成文件 |
| `dir` | `"pastes"` | 存放目录，相对项目根目录；绝对路径和 `..` 会被忽略 |
| `mode` | `"project"` | `"project"`：能存进项目就存进项目；`"attachment"`：一律交给 OpenCode 保存，不往项目里写 |
| `previewChars` | `200` | 文件标签上预览的长度 |
| `toast` | `true` | 处理完弹一条提示；出错的提示始终显示 |
| `rewriteOnSend` | `false` | 发送时也把长消息存档，见下 |

### `rewriteOnSend`

插件的桌面部分只管得到桌面版输入框里的粘贴。打开 `rewriteOnSend` 后，从**终端界面或命令行**发出的长消息也会处理：消息存进 `pastes/`，正文被**替换**成「文件路径 + 开头预览」，模型需要其余内容时再用读文件工具去读。

默认关闭，因为它会改变模型收到的内容，并多一次工具调用。好处是长对话里不必每一轮都带着整段粘贴。

## 兼容性

- **OpenCode 2.x** 桌面版。在 Windows 上的桌面版 2.4.4 开发和使用。macOS 上在桌面版 2.4.6 的新会话里实际粘贴过（就是上面的截图）；往已打开的会话里粘贴只在 Windows 上试过。Linux 上只跑过自动测试，覆盖的是写文件那部分。代码里没有只对某个平台成立的写法，理应可用，不行请提 issue。
- 不支持 OpenCode V1。
- 桌面部分用的是 OpenCode 的 `gui-experimental` 插件接口，附件这条路依赖 OpenCode 处理「粘贴文件」的方式，两者都可能随桌面版升级而变。变了之后长粘贴会退回成直接插入文本，不影响别的功能。

## 需要知道的

- 存下的文件不会自动清理，用不着了自己删 `pastes/`。
- 新会话里得到的是 OpenCode 的附件，不是项目里的文件。会话建出来之前，OpenCode 既不告诉插件当前是哪个输入框，也不告诉它会话会用哪个目录。
- 子代理会话没有自己的输入框，不处理。

## 实现原理

插件只带一个手写的 CommonJS 文件 `gui-experimental.cjs`，OpenCode 会在两处运行它。

**在每个桌面窗口里**，它在捕获阶段监听 `paste` 事件，所以比输入框先看到这次粘贴。只有全部检查通过才接管。

- **存进项目**：窗口碰不了磁盘，于是通过插件的 IPC 通道把文本交给**主进程**那一半。主进程用 `wx` 标志写文件（绝不覆盖已有文件）并返回路径，窗口再调用 `composer.attach({ type: "file", path })`。
- **附件**：窗口用文本造一个 `File`，放进 `DataTransfer`，在真实粘贴落点的元素上派发一个合成的 `paste` 事件。OpenCode 自己的粘贴处理会把它当成普通的粘贴文件。只有合成事件被取消，才去取消原事件，插件就是靠这一点知道 OpenCode 收下了文件。

整个插件没有构建步骤，所以能直接从 Git 安装。

## 开发

```sh
npm test
```

测试按 OpenCode 加载它的方式运行桌面那一半（一段 CommonJS 字符串，加上宿主提供的 `require`），对着一个假窗口跑；主进程和服务端那两半对着真实的临时目录跑。测试不会启动 OpenCode。

## 不好用怎么办

到 [Issues](https://github.com/starCarlos/opencode-paste-to-file/issues) 提一条，写上 OpenCode 桌面版的版本、操作系统，以及粘贴的位置（已打开的会话、新会话、远端服务器）。Linux 上的反馈尤其有用，真实窗口里的粘贴目前只在 Windows 和 macOS 上试过。

## 卸载

把条目从 `plugins` 里删掉即可。已经存在 `pastes/` 下的文件不会动。

## 许可证

[MIT](LICENSE)
