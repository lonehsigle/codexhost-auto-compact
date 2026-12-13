# 接口与离线验证 / Interfaces and offline checks

## 入口 / Entry point

`context-check` 使用 CodexHost 的 `manifestVersion: 2` 和 `page.apiVersion: 1`。`page.mjs` 导出 `mount(root, api)`，仅使用根节点及 `api.signal`，在卸载或中止时移除页面。没有后台、挂件或宿主脚本注入。插件不会执行压缩，也不会探测引擎版本或现有配置。

The extension provides a single page. `mount(root, api)` builds the UI under the supplied root and returns a cleanup callback. Aborting `api.signal` also removes the page. There is no backend, widget, host injection or engine detection. Native Codex handles compaction.

| `generate(input)` | 结果 / Result |
| --- | --- |
| `{ mode: 'percent', windowSize: '272000', percent: '80' }` | `limit: '217600'`, `reserve: '54400'` |
| `{ mode: 'tokens', tokens: '217600' }` | `limit: '217600'`, `reserve: null` |
| 无效输入 / Invalid input | `error`，无 `snippet` / no `snippet` |

输入采用十进制整数字符串。窗口和阈值范围为 1 到 9223372036854775807，比例范围为 1 到 99。通过 `BigInt` 计算并向下取整，拒绝结果为零的输入。`reserve` 只表示输入窗口和阈值之差，不修改模型窗口。`snippet` 包含 [README](README.md) 所示两个顶层键。

Pass decimal strings for the positive signed 64-bit window or limit and a percentage from 1 to 99. `BigInt` division rounds down. A zero result is rejected. `reserve` is the arithmetic difference only. `snippet` contains the two top-level keys shown in the [README](README.md) and leaves model capacity unchanged.

## 复测 / Reproduce

在仓库根目录运行。需 Node.js 24.2+、Info-ZIP 的 `zip` 和 `unzip`，无第三方包依赖。构建仅从明确列出的文件生成安装 ZIP。`PLUGIN_ZIP` 测试会导入包内模块，仅对可信构建运行。

Run from the repository root with Node.js 24.2+ and Info-ZIP `zip` and `unzip`. No package installation is required. The build stages an explicit file list in a temporary directory. Run the `PLUGIN_ZIP` tests only on a trusted build because they import its page module.

```sh
node --test test/plugin.test.mjs
node build.mjs
unzip -t dist/context-check-1.0.0.zip
PLUGIN_ZIP=dist/context-check-1.0.0.zip node --test test/plugin.test.mjs
shasum -a 256 dist/context-check-1.0.0.zip
```

以下两条是可选的 macOS 集成检查。`verify-host.mjs` 接受 CodexHost 应用包路径，`verify-engine.mjs` 接受原生 Codex CLI 可执行文件路径。默认使用系统应用目录中的 CodexHost 和 ChatGPT 随附 CLI。只使用可信本地发行包，静态匹配与版本相关。

These optional macOS checks accept a CodexHost application bundle path and a native Codex CLI executable path, respectively. Defaults use the standard CodexHost and ChatGPT installations. Only use trusted local builds. Static checks are version-specific.

```sh
node verify-host.mjs
node verify-engine.mjs
```

## 验证边界 / Scope of verification

**CodexHost 0.45.0**

- 静态检查启动器、`host-runtime.mjs`、Desktop 与 Web 的页面生命周期。在隔离上下文中用宿主清单解析和 ZIP 读取函数校验包、入口、资源大小及逐字节一致性。未启动 GUI 或安装插件。
- The verifier checks static launcher and page signatures and uses the bundled manifest and ZIP parsers in isolated contexts. It compares every file to source and imports the packaged module. It does not start the GUI or install the extension.
- 原生路径可通过 `--stock-codex` 选择引擎。配置目录依次考虑 `--codex-home`、`CODEX_HOME` 和默认 `~/.codex`。实际运行环境可能不同。
- The native launch path accepts `--stock-codex`. The Host resolves `--codex-home` before `CODEX_HOME` and the default `~/.codex`. A running installation may use a different engine or configuration.

**codex-cli 0.177.3**

`verify-engine.mjs` 在临时目录内使用独立的 `HOME`、`CODEX_HOME` 和 `TMPDIR`。macOS `sandbox-exec` 禁止网络并限制文件读写。脚本仅向测试进程的标准输入发送初始化和 `config/read` 请求。

The verifier uses disposable home and temporary directories. macOS `sandbox-exec` denies network access and restricts file access. The test app-server receives only initialization and `config/read` messages over stdio.

| 检查 / Check | 预期 / Expected |
| --- | --- |
| `app-server generate-json-schema` → `v2/ConfigReadResponse.json` | `model_auto_compact_token_limit` 支持 `int64`。`total` 统计完整活动上下文 / counts the full active context. |
| `app-server --strict-config --print-startup-config` 和 / and `config/read` | 自定义用户目录 / Custom user layer → `217600`, `total`, `model_context_window: null` |
| 默认用户目录 / Default home | 直填阈值 / Direct limit → `175000` |
| 受信任项目和启动参数分别覆盖 / Separate project and flag overrides | `104000` (`project`), `142000` (`sessionFlags`) |
| 百分数字符串、小数、重复键、无效范围 / Percentage string, decimal, duplicate key, unknown scope | 严格加载拒绝 / Strict loading rejects each case |
| 移除两个键并重启测试进程 / Remove both keys and restart | 两项恢复为 / Both return `null` |

这些检查仅验证配置读取与优先级。未创建真实对话、调用模型或测量压缩触发时点。The checks establish configuration loading and precedence. They do not create live conversations, call a model or measure compaction timing.
