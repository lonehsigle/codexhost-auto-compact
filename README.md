# Codex 自动压缩配置助手 · Codex Auto-Compaction Setup

[下载 / Download v1.0.0](https://github.com/lonehsigle/codexhost-auto-compact/releases/download/v1.0.0/context-check-1.0.0.zip) · [English](#english) · [源码 / Source v1.0.0](https://github.com/lonehsigle/codexhost-auto-compact/tree/v1.0.0) · [验证 / Verification](https://github.com/lonehsigle/codexhost-auto-compact/blob/v1.0.0/API.md)

**插件只生成两行 TOML。** 手动备份、合并一次并重启后，由支持这两个键的原生 Codex 按固定 token 阈值管理上下文压缩。插件无需常驻，不访问会话、文件、剪贴板或网络。

以实际可用窗口 272000 token 和默认比例 80% 为例，换算结果为 217600 token。直接输入 217600 会得到相同配置。

```toml
model_auto_compact_token_limit = 217600
model_auto_compact_token_limit_scope = "total"
```

## 一次设置

1. 下载 `context-check-1.0.0.zip`，在 Codex Desktop「设置 → 插件」或 CH Web「插件」中选择「导入插件 → 本地 .zip」，启用并打开页面。**试装过同一 ID `context-check` 的原型时，请先卸载原型，再重新安装正式包。** 旧包的版本号可能相同或更高。正式版打开的是配置页，没有提醒挂件。
2. 确认 Host 使用支持两个键的原生 Codex。输入当前模型实际可用的窗口和 1–99 的整数百分比，或直接输入正整数 token 阈值。留出足够的输出空间。点击「选中配置」，按 ⌘C 或 Ctrl+C 复制。账户用量、累计消耗或理论最大窗口不适合用作换算基数。
3. 在**运行引擎的机器**上备份 `$CODEX_HOME/config.toml`，默认为 `~/.codex/config.toml`。Host 的 `--codex-home` 可指定其他目录。把两行放在文件顶层、第一个 `[表]` 之前。替换已有同名顶层键，避免重复，并保留原有 `model_context_window`。
4. 等当前任务结束，保存并完整重启所连接的 Host 和原生 app-server，再开新对话。刷新页面可能复用旧进程。要撤销，恢复旧值，删除原本不存在的键，然后再次重启。停用或卸载插件不会撤销手动修改。

`total` 按完整活动上下文计数，与 `body_after_prefix` 口径不同。**80% 只用于向下取整换算，无法保证恰在 80% 触发。** 切换模型后固定数值不会跟随窗口变化。实际触发时机由引擎决定，也可能受有效窗口、输出预留以及项目或启动参数覆盖影响。共享该配置的其他客户端也可能受影响。

在 macOS 上检查了 CodexHost 0.45.0 的静态契约，使用 `codex-cli 0.177.3` 在隔离、禁网环境中验证配置加载、覆盖与回滚。未用真实对话测试压缩时机或效果。

## English

**This CodexHost page only generates two TOML lines.** After a one-time manual backup, merge and restart, a native Codex engine that supports both keys manages compaction using a fixed token threshold. You can close the page. It has no conversation, file, clipboard or network access.

1. Import `context-check-1.0.0.zip` as a local ZIP in Codex Desktop settings or the CH Web extensions workspace. Enable it and open the page. **If you tested a prototype with the same ID (`context-check`), uninstall it first and reinstall from this release.** A prototype may have an equal or higher version number. This release provides a setup page without a reminder widget.
2. Confirm that the Host runs a compatible native Codex engine. On the Chinese-language page, choose **按窗口比例换算** to enter the usable window in tokens and a whole percentage from 1 to 99. Alternatively, choose **直接指定 token 数** to enter a positive whole token count. Leave room for output. The example above uses 272000 × 80% to produce the same two lines as a direct limit of 217600. Click **选中配置** and press ⌘C or Ctrl+C.
3. **On the machine running the engine**, back up `$CODEX_HOME/config.toml` (default `~/.codex/config.toml`). Check for a Host `--codex-home` override. Merge both lines at the top level before the first `[table]`. Replace any existing top-level values for those keys, avoid duplicates and leave `model_context_window` unchanged.
4. Let current tasks finish, save, fully restart the Host and native app-server, then start a new conversation. A page refresh can reuse the old process. To undo, restore the previous values, remove any keys you added and restart again. Disabling or uninstalling the extension leaves manual edits in place.

`total` counts the full active context and changes the counting basis if you used `body_after_prefix`. **The default 80% is only a conversion factor.** The result is rounded down and stays fixed across model changes. The engine decides when to compact. The effective window, output reserve, project overrides and startup flags can affect the result. Other clients sharing that configuration may also be affected.

Checks covered the static CodexHost 0.45.0 contract on macOS and offline config loading, overrides and rollback with `codex-cli 0.177.3`. No live conversation or model compaction was tested.

## 许可证 / License

Copyright © 2026 lonehsigle. SPDX-License-Identifier: `LGPL-3.0-only`

本项目仅按 GNU 宽通用公共许可证第 3 版授权，不提供担保。随附 [LGPLv3 全文](LICENSE) 及其引用的 [GPLv3 全文](licenses/COPYING)。[对应源码和构建脚本](https://github.com/lonehsigle/codexhost-auto-compact/tree/v1.0.0) 可直接下载。

You may redistribute and modify this project under the GNU Lesser General Public License, version 3 only, without warranty. The ZIP includes the [LGPLv3](LICENSE) and the [GPLv3 terms it incorporates](licenses/COPYING). [Corresponding source and build scripts](https://github.com/lonehsigle/codexhost-auto-compact/tree/v1.0.0) are available for this release.
