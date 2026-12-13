# Codex 自动压缩配置助手 · Codex Auto-Compaction Setup

[下载 / Download v1.1.0](https://github.com/lonehsigle/codexhost-auto-compact/releases/download/v1.1.0/context-check-1.1.0.zip) · [English](#english) · [源码 / Source](https://github.com/lonehsigle/codexhost-auto-compact/tree/v1.1.0) · [验证 / Verification](https://github.com/lonehsigle/codexhost-auto-compact/blob/v1.1.0/API.md)

**确认目录，设置阈值，点击「应用配置」。** 无需编辑 TOML。v1.1.0 修复了 v1.0.0 安装时的 `Unsupported extension package file: licenses/COPYING`，新增共享 Host 的 Node 后台。请仅在信任的 Host 和客户端上启用。后台以 Host 账户权限运行，安装、启用、打开页面和调整输入均不会写入引擎配置。

## 安装与应用

1. 在 Codex Desktop「设置 → 插件」或 CH Web「插件」中更新 `context-check`，也可以「导入插件 → 本地 .zip」选择 `context-check-1.1.0.zip`。不要选 GitHub 自动生成的源码 ZIP。若试装过同 ID 的旧原型，请先卸载原型。核对权限，打开「自动压缩配置」。
2. 核实**所连 Host 上运行原生引擎的账户和目录**。Host 0.45.0 不向插件提供引擎实际路径。按 `--codex-home`、`CODEX_HOME`、默认 `~/.codex` 的优先级核对。页面显示该账户上次选择的目录，未选过时显示默认候选。若路径不同，先按下节选择。无法确认时请勿应用。点击「确认这是引擎目录，读取两项」。
3. 输入可用窗口和整数比例（1–99），或直接填正整数 token 数。核对位置、旧值和预览，点击「应用配置」。页面只在写入并读回核对后显示成功。共享此配置的客户端均可能受影响。
4. 等任务结束，完整重启 Host 和原生 app-server，再开新对话。仅刷新页面可能复用旧引擎。插件不会停止任务、执行压缩或检测引擎版本。

当可用窗口为 272000，输入 80% 会向下取整为固定的 217600。只修改两个顶级键，保留 `model_context_window`。

```toml
model_auto_compact_token_limit = 217600
model_auto_compact_token_limit_scope = "total"
```

`total` 统计完整活动上下文。比例仅用于换算，换模型后阈值保持固定，实际触发时间受引擎、有效窗口、输出预留、项目和启动参数影响。

## 自定义目录及受限环境

默认目录正确时无需额外操作。自定义目录只需在**运行 Host 的机器和账户**上选一次。解压正式插件 ZIP，在解压目录打开终端，使用 Node.js 24.2+。macOS 可通过系统目录选择器选择实际引擎目录（必要时按 ⌘⇧. 显示隐藏目录）。

```sh
node setup.mjs choose "$(osascript -e 'POSIX path of (choose folder with prompt "Select Codex home")')"
```

Linux、SSH 或已知路径时，若当前终端的 `CODEX_HOME` 与目标一致，可用 `node setup.mjs choose "$CODEX_HOME"`，也可传入绝对目录。切回默认目录用 `node setup.mjs choose "$HOME/.codex"`。工具仅在本机保存私有目录选择 `~/.context-check-target.json`，同一账户下的 Host 共用；选择目录不会修改引擎配置。回页面点击「刷新位置」再核对。目录被替换后需要重选。

如果 Host 禁用插件后台且允许本机文件操作，可在同一解压目录运行 `node setup.mjs apply 217600` 或 `node setup.mjs undo`。核对路径和新旧值后输入 `YES`，完成后重启。插件不会调用终端、启动选择器或自行申请权限。

## 撤销与边界

「撤销上次应用」恢复最近一次有效应用前的两项，原本不存在的键会移除，再次重启生效。首次创建的空文件会保留。备份为配置旁的 `.context-check-undo.json`，仅含两项值和校验信息。相同设置不写入也不覆盖备份。修改其他字段后请重新读取再撤销。若目标值已被另行修改，撤销会禁用。停用或卸载插件不会还原文件或删除外部备份和目录选择。

支持 macOS 和 Linux 上当前账户拥有的安全本地目录，实际离线验证为 macOS、CodexHost 0.45.0 和 codex-cli 0.177.3。原生 Windows 未开放写入。要求目录已存在且无符号链接，文件可读写，禁止组或其他人写入。新文件权限为 `0600`。仅支持常见的 UTF-8 TOML 子集（≤1 MiB），不支持多行字符串、数组表、日期等，校验失败时停止。避免与其他程序同时保存。详见[验证边界](https://github.com/lonehsigle/codexhost-auto-compact/blob/v1.1.0/API.md)。

## English

**Confirm the directory, choose a threshold and click 应用配置 (Apply).** v1.1.0 fixes the v1.0.0 ZIP rejection and adds a shared Node backend with the Host account's filesystem privileges. Use trusted Hosts and clients only. Installation, activation, page load and typing leave engine settings untouched. The extension makes no network requests and reads no conversations.

1. Update `context-check` or import `context-check-1.1.0.zip` in Codex Desktop settings or CH Web extensions. Use the release asset. Remove any same-ID prototype first. Review the backend change and open Auto-Compaction Setup.
2. Verify the account and directory **on the connected engine Host**. Host 0.45.0 does not expose the engine path to this API. Check `--codex-home`, then `CODEX_HOME`, then `~/.codex`. The page offers the last local selection or the default candidate. If uncertain, stop. Confirm the correct path with **确认这是引擎目录，读取两项** to read the two settings.
3. Use the Chinese page to enter usable window tokens and a whole percentage (1–99) or a fixed token count. Review old and new values, then click **应用配置**. Success requires a matching readback. Other clients sharing this file may be affected. Wait for tasks to finish, restart the Host and native app-server fully, then start a new conversation. This page never stops tasks or triggers compaction.
4. **撤销上次应用** (Undo) restores the last two values or removes previously absent keys. Restart again. First creation can leave an empty file. A private `.context-check-undo.json` next to the config stores only the two settings and verification metadata. Repeated identical writes leave it intact. Reload after unrelated edits. Changes to the target values disable undo. Disabling or removing the extension leaves settings, selection and backup in place.

The example above uses 272000 × 80%, rounded down to a fixed 217600. `total` counts the full active context. Model changes do not recalculate the limit. Actual timing depends on the engine, effective window, output reserve, project and launch overrides.

**Custom directories or disabled backend.** Extract the release ZIP on the engine Host as the Host user. In that directory use Node.js 24.2+ and the macOS picker command above, or `node setup.mjs choose "$CODEX_HOME"` if the shell points to the correct directory. An absolute directory also works. The local helper saves a private `~/.context-check-target.json` shared by that account's Hosts. Click **刷新位置** (Refresh) and recheck. Reselect after replacing a directory. To return to the default, choose `"$HOME/.codex"`. If backend use is disabled and local access is permitted, run `node setup.mjs apply 217600` or `node setup.mjs undo`, review the target and values, type `YES` and restart. The plugin runs no commands.

Supports existing, user-owned, secure macOS and Linux local directories. Native Windows writes are disabled. Symlinks, unsafe or read-only files and unsupported TOML are rejected. Replacements use mode `0600`. Avoid concurrent external writers. Common UTF-8 TOML up to 1 MiB is supported, excluding multiline strings, arrays of tables and dates. Offline checks covered macOS, CodexHost 0.45.0 and codex-cli 0.177.3. No live compaction test was performed.

## 许可证 / License

Copyright © 2026 lonehsigle. SPDX-License-Identifier: `LGPL-3.0-only`

本项目仅按 GNU 宽通用公共许可证第 3 版授权，不提供担保。仓库保留 [LGPLv3](LICENSE) 和 [GPLv3](licenses/COPYING) 全文，安装包内分别为 `LICENSE` 和 `licenses/COPYING.txt`。

You may redistribute and modify this project under the GNU Lesser General Public License, version 3 only, without warranty. The ZIP includes both complete texts in `LICENSE` and `licenses/COPYING.txt`. [Corresponding source and build scripts](https://github.com/lonehsigle/codexhost-auto-compact/tree/v1.1.0).
